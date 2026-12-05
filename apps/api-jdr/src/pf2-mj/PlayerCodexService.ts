import { JDR_TABLES, LEGACY_JDR_TABLE_ID, isJdrTableId, type JdrTableId } from '../pf2-tables/JdrTables'
import { progressionForTable, recordedXpForCharacter } from '../pf2-tables/JdrProgression'
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { DataSource } from 'typeorm'
import { Pf2PersistenceService } from '../pf2-storage/Pf2PersistenceService'
import { claimSessionCoinAward, finishSessionCoinAward, listSessionCoinAwards, requireCoinWorld } from '../pf2-storage/SessionCoinAwards'
import { FoundryRelayService } from '../foundry/FoundryRelayService'
import { CharacterPresentationCard } from '../foundry/FoundryCharacterChat'
import { levelForCareerXp } from '../pf2-sessions/Pf2CareerXp'
import { GUIDED_CHARACTER_IDS, normalizeCharacterHelpName, PlayerHelpField, PlayerHelpLevel } from './PlayerCharacterHelp'
import { MediaWikiClientService } from './MediaWikiClientService'

type ProfileRow = { jdr_table_id: JdrTableId; foundry_actor_uuid: string | null; npc_id: string; wiki_page_title: string; display_name: string; wiki_portrait_filename: string | null; short_description: string; ancestry: string; character_class: string; objective: string; personality: string; is_player: number; is_published: number; created_at: string; updated_at: string }
type MjFaction = Record<string, unknown> & { id: string; nom: string; description: string; description_joueurs?: string; parent_id?: string | null; published?: boolean }
type PlayerFactionRow = { id: string; name: string; normalized_name: string; parent_faction_id: string | null; wiki_page_title: string; description: string; source_mj_faction_id: string | null; published: number; created_at?: string; updated_at?: string }

@Injectable()
export class PlayerCodexService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PlayerCodexService.name)
  private readonly chatDeliveries = new Map<string, Promise<boolean>>()
  private retryTimer: ReturnType<typeof setInterval> | null = null
  private lastDeliveryWarningAt = 0

  constructor(
    @InjectDataSource('pf2-sqlite') private readonly db: DataSource,
    private readonly persistence: Pf2PersistenceService,
    @Optional() private readonly mediaWiki?: MediaWikiClientService,
    @Optional() private readonly foundry?: FoundryRelayService,
  ) {}

  onModuleInit(): void {
    // Recover from a world being closed during /personnage, even when no MJ
    // browser is connected. The queue survives service restarts in SQLite.
    this.retryTimer = setInterval(() => {
      void this.retryPendingFoundryPresentations()
    }, 30_000)
    this.retryTimer.unref?.()
  }
  onModuleDestroy(): void {
    if (this.retryTimer) clearInterval(this.retryTimer)
  }

  async retryPendingFoundryPresentations(): Promise<void> {
    if (!this.foundry) return
    const rows = await this.db.query(
      'SELECT id FROM pf2_character_presentation WHERE foundry_chat_queued=1 AND foundry_chat_message_id IS NULL AND discord_message_id IS NOT NULL ORDER BY created_at ASC LIMIT 15'
    ) as Array<{ id: string }>
    for (const row of rows) {
      if (!(await this.deliverFoundryPresentation(row.id))) break
    }
  }

  wikiPageUrl(title: string): string { return this.mediaWiki?.pageUrl(title) ?? "" }

  /**
   * Snapshot written by the first active Foundry GM after the Toolkit
   * reconciles XP from published sessions. No Actor mutation happens here.
   * The API derives theoretical levels itself from XPC; it never trusts a
   * client-supplied theoreticalLevel.
   */
  async storeFoundryPlayerLevelSnapshot(raw: unknown): Promise<{ cached: number }> {
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > 200) {
      throw new BadRequestException('La synchronisation doit contenir entre 1 et 200 PJ.')
    }
    const seen = new Set<string>()
    const entries: Array<{ uuid: string; foundryLevel: number; theoreticalLevel: number }> = []
    for (const rawPlayer of raw) {
      if (!rawPlayer || typeof rawPlayer !== 'object' || Array.isArray(rawPlayer)) {
        throw new BadRequestException('Entrée PJ invalide.')
      }
      const player = rawPlayer as Record<string, unknown>
      const uuid = player.uuid
      const foundryLevel = player.foundryLevel
      const xpc = player.xpc
      if (typeof uuid !== 'string' || !/^Actor\.[A-Za-z0-9]+$/.test(uuid)
        || seen.has(uuid) || !Number.isInteger(foundryLevel) || (foundryLevel as number) < 1
        || (foundryLevel as number) > 20 || !Number.isSafeInteger(xpc) || (xpc as number) < 0) {
        throw new BadRequestException('UUID, niveau réel ou XPC invalide ou en doublon.')
      }
      seen.add(uuid)
      entries.push({
        uuid,
        foundryLevel: foundryLevel as number,
        theoreticalLevel: Math.min(20, levelForCareerXp(xpc as number)),
      })
    }
    await this.persistence.saveFoundryPlayerLevels(entries)
    return { cached: entries.length }
  }

  async characterCandidates(prefix: string): Promise<Array<{ id: string; name: string; portrait: string | null }>> {
    const term = prefix.trim().toLocaleLowerCase()
    const records = await this.persistence.listRecords('pnj')
    return records.flatMap(record => {
      const id = typeof record.id === 'string' ? record.id : ''
      const name = typeof record.nom === 'string' ? record.nom : typeof record.name === 'string' ? record.name : ''
      if (!id || !name || (term && !name.toLocaleLowerCase().startsWith(term))) return []
      return [{ id, name, portrait: typeof record.portrait === 'string' ? record.portrait : null }]
    }).slice(0, 25)
  }
  async characterCandidate(id: string): Promise<{ id: string; name: string; portrait: string | null } | null> {
    const record = await this.persistence.getRecord('pnj', id)
    if (!record) return null
    const name = typeof record.nom === 'string'
      ? record.nom
      : typeof record.name === 'string'
        ? record.name
        : ''
    if (!name) return null
    return {
      id,
      name,
      portrait: typeof record.portrait === 'string' ? record.portrait : null,
    }
  }

  async createPresentation(input: { kind?: 'character' | 'illustration'; name: string; sourceNpcId?: string | null; portraitUrl?: string | null; showName?: boolean; channelId: string; guildId?: string | null; messageId?: string | null }): Promise<{ id: string; name: string; showName: boolean; portraitUrl: string | null }> {
    const kind = input.kind ?? 'character'
    if (kind === 'illustration' && input.sourceNpcId) throw new BadRequestException('Une illustration ne peut pas être liée à un PNJ.')
    const sourceNpcId = input.sourceNpcId ?? null
    if (sourceNpcId && !(await this.persistence.getRecord('pnj', sourceNpcId))) throw new NotFoundException('PNJ MJ introuvable.')
    if (!sourceNpcId && !input.portraitUrl) throw new BadRequestException('Un portrait est obligatoire pour un personnage improvisé.')
    const id = randomUUID(); const name = this.required(input.name, 'Nom')
    await this.db.query('INSERT INTO pf2_character_presentation (id, discord_message_id, discord_channel_id, discord_guild_id, source_npc_id, presented_name, show_name, presented_image_url, foundry_create_token, presentation_kind) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [id, input.messageId ?? null, input.channelId, input.guildId ?? null, sourceNpcId, name, input.showName === false ? 0 : 1, input.portraitUrl ?? null, kind === 'illustration' ? null : randomUUID(), kind])
    return { id, name, showName: input.showName !== false, portraitUrl: input.portraitUrl ?? null }
  }
  /** Public Discord presentations awaiting/mirroring Foundry chat. No private MJ fields are returned. */
  async foundryPresentations(includeIllustrations = true): Promise<{ active: boolean; presentations: unknown[] }> {
    const rows = await this.db.query(`SELECT p.id, p.presented_name, p.show_name, p.presented_image_url,
      p.discord_channel_id, p.discord_guild_id, p.discord_message_id, p.foundry_create_token, p.created_at, p.presentation_kind, c.wiki_page_title
      FROM pf2_character_presentation p
      LEFT JOIN pf2_player_character_profile c ON c.npc_id = p.source_npc_id AND c.is_published = 1
      WHERE p.discord_message_id IS NOT NULL AND p.discord_guild_id IS NOT NULL AND p.created_at >= datetime('now', '-7 days')
      AND (?=1 OR p.presentation_kind='character')
      ORDER BY p.created_at DESC LIMIT 100`, [includeIllustrations ? 1 : 0]) as Array<{ id: string; presented_name: string; show_name: number; presented_image_url: string | null; discord_channel_id: string; discord_guild_id: string | null; discord_message_id: string; foundry_create_token: string | null; created_at: string; presentation_kind: string; wiki_page_title: string | null }>
    const activeRows = await this.db.query("SELECT active FROM pf2_foundry_chat_state WHERE id = 1") as Array<{ active: number }>
    return { active: Boolean(activeRows[0]?.active), presentations: rows.map(row => ({
      kind: row.presentation_kind, token: row.foundry_create_token, createdAt: row.created_at, id: row.id, name: row.show_name ? row.presented_name : '', showName: Boolean(row.show_name),
      portraitUrl: row.presented_image_url,
      discordUrl: `https://discord.com/channels/${encodeURIComponent(row.discord_guild_id ?? "@me")}/${encodeURIComponent(row.discord_channel_id)}/${encodeURIComponent(row.discord_message_id)}`,
      wikiUrl: row.wiki_page_title && this.mediaWiki ? this.mediaWiki.pageUrl(row.wiki_page_title) : null,
    })) }
  }

  async foundrySessionCoins(world: unknown) {
    requireCoinWorld(world)
    return listSessionCoinAwards(this.db)
  }

  async claimFoundrySessionCoin(world: unknown, session: unknown, actor: unknown) {
    requireCoinWorld(world)
    return claimSessionCoinAward(this.db,session,actor)
  }

  async finishFoundrySessionCoin(world: unknown, token: unknown, status: unknown) {
    requireCoinWorld(world)
    return finishSessionCoinAward(this.db,token,status)
  }

  async foundrySyncState(): Promise<{ active: boolean }> {
    const rows = await this.db.query('SELECT active FROM pf2_foundry_chat_state WHERE id=1') as Array<{ active: number }>
    return { active: Boolean(rows[0]?.active) }
  }

  async setFoundrySessionActive(active: boolean): Promise<void> {
    await this.db.query("INSERT INTO pf2_foundry_chat_state (id, active) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET active=excluded.active", [active ? 1 : 0])
  }

  async publishFoundryPresentation(id: string, token: string, name: string, description: string, factionId: string | null): Promise<{ wikiUrl: string }> {
    const rows = await this.db.query("SELECT foundry_create_token FROM pf2_character_presentation WHERE id=?", [id]) as Array<{ foundry_create_token: string | null }>
    if (!rows[0]?.foundry_create_token || rows[0].foundry_create_token !== token) throw new ForbiddenException("Présentation non autorisée.")
    if (!this.mediaWiki) throw new BadRequestException("Wiki indisponible.")
    const titleName = this.required(name, "Nom")
    if (titleName.length > 160) throw new BadRequestException("Nom trop long.")
    if (description.length > 1000) throw new BadRequestException("Description trop longue.")
    if (factionId) {
      const factions = await this.playerFactionCandidates(true)
      if (!factions.some(faction => faction.id === factionId)) throw new BadRequestException("Faction invalide.")
    }
    const title = `Personnage:${titleName}`
    const presentation = await this.presentation(id)
    let current: { wikiPortraitFilename?: string | null; published?: boolean } | null = null
    if (presentation.sourceNpcId) {
      try { current = await this.character(presentation.sourceNpcId) as typeof current } catch { current = null }
    }
    if (current?.published) {
      const profile = await this.character(presentation.sourceNpcId!) as { wikiPageTitle: string }
      return { wikiUrl: this.mediaWiki.pageUrl(profile.wikiPageTitle) }
    }
    const portrait = current?.wikiPortraitFilename ?? (presentation.portraitUrl ? await this.mediaWiki.uploadFromUrl(presentation.portraitUrl, titleName) : null)
    if (!(await this.mediaWiki.pageExists(title))) await this.mediaWiki.createPage(title, "<!-- Fiche personnage : contenu détaillé à compléter ici. -->")
    const profile = await this.ensurePresentationCharacter(id, titleName, title, description) as { npcId: string; wikiPageTitle: string }
    if (portrait) await this.updateCharacter(profile.npcId, { wikiPortraitFilename: portrait })
    if (factionId) await this.addCharacterFaction(profile.npcId, factionId)
    const wikiUrl = this.mediaWiki.pageUrl(profile.wikiPageTitle)
    await this.updateDiscordPresentationButton(presentation, wikiUrl)
    return { wikiUrl }
  }

  private async updateDiscordPresentationButton(presentation: { channelId: string; messageId: string | null }, wikiUrl: string): Promise<void> {
    const botToken = process.env['DISCORD_BOT_TOKEN']
    if (!botToken || !presentation.messageId) return
    try {
      const response = await fetch(`https://discord.com/api/v10/channels/${encodeURIComponent(presentation.channelId)}/messages/${encodeURIComponent(presentation.messageId)}`, {
        method: 'PATCH',
        headers: { Authorization: `Bot ${botToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ components: [{ type: 1, components: [{ type: 2, style: 5, label: 'Voir la fiche', url: wikiUrl }] }] }),
        signal: AbortSignal.timeout(10000),
      })
      if (!response.ok) console.warn(`Synchronisation bouton Discord impossible : HTTP ${response.status}`)
    } catch (error) {
      console.warn('Synchronisation bouton Discord impossible.', error instanceof Error ? error.message : String(error))
    }
  }

  async presentation(id: string, allowIllustration = false): Promise<{ id: string; sourceNpcId: string | null; name: string; portraitUrl: string | null; channelId: string; messageId: string | null }> {
    const rows = await this.db.query('SELECT id, source_npc_id, presented_name, presented_image_url, discord_channel_id, discord_message_id FROM pf2_character_presentation WHERE id=? AND (?=1 OR presentation_kind=\'character\')', [id, allowIllustration ? 1 : 0]) as Array<{ id: string; source_npc_id: string | null; presented_name: string; presented_image_url: string | null; discord_channel_id: string; discord_message_id: string | null }>
    if (!rows[0]) throw new NotFoundException('Présentation Discord introuvable.')
    return { id: rows[0].id, sourceNpcId: rows[0].source_npc_id, name: rows[0].presented_name, portraitUrl: rows[0].presented_image_url, channelId: rows[0].discord_channel_id, messageId: rows[0].discord_message_id }
  }
  async savePresentationMessage(id: string, messageId: string, portraitUrl: string | null): Promise<boolean> {
    await this.presentation(id, true)
    await this.db.query('UPDATE pf2_character_presentation SET discord_message_id=?, presented_image_url=?, foundry_chat_queued=1, updated_at=CURRENT_TIMESTAMP WHERE id=?', [messageId, portraitUrl, id])
    return this.deliverFoundryPresentation(id)
  }

  /**
   * Immediate best-effort publication through the REST relay. The original
   * Discord message remains valid if the Foundry world is unreachable.
   * The toolkit also checks the same marker on reconnection.
   */
  async deliverFoundryPresentation(id: string): Promise<boolean> {
    if (!this.foundry) return false
    const inFlight = this.chatDeliveries.get(id)
    if (inFlight) return inFlight
    const delivery = (async () => {
      try {
        const data = await this.foundryPresentations()
        const card = data.presentations.find((entry: any) => entry.id === id) as CharacterPresentationCard | undefined
        if (!card) throw new Error('Présentation Foundry introuvable.')
        const rows = await this.db.query('SELECT foundry_chat_queued, foundry_chat_message_id FROM pf2_character_presentation WHERE id=?', [id]) as Array<{ foundry_chat_queued: number; foundry_chat_message_id: string | null }>
        if (!rows[0]?.foundry_chat_queued) return false
        if (rows[0].foundry_chat_message_id) return true
        const messageId = await this.foundry!.ensureCharacterChat(card)
        await this.db.query('UPDATE pf2_character_presentation SET foundry_chat_message_id=? WHERE id=?', [messageId, id])
        return true
      } catch (error) {
        if (Date.now() - this.lastDeliveryWarningAt > 60_000) {
          this.lastDeliveryWarningAt = Date.now()
          this.logger.warn('Publication Foundry du personnage en attente : ' +
            (error instanceof Error ? error.message : String(error)))
        }
        return false
      }
    })()
    this.chatDeliveries.set(id, delivery)
    try { return await delivery } finally { this.chatDeliveries.delete(id) }
  }
  async ensurePresentationCharacter(presentationId: string, displayName: string, wikiPageTitle: string, shortDescription = ''): Promise<unknown> {
    const presentation = await this.presentation(presentationId)
    let npcId = presentation.sourceNpcId
    if (!npcId) {
      npcId = `player-${randomUUID()}`
      // This uses the canonical persistence service, not a parallel player table.
      await this.persistence.saveRecord('pnj', { id: npcId, nom: presentation.name, description: '', aliases: [], factions: [], tags: [], statut: 'Actif', scope: 'global' })
      await this.db.query('UPDATE pf2_character_presentation SET source_npc_id=?, updated_at=CURRENT_TIMESTAMP WHERE id=?', [npcId, presentationId])
    }
    try {
      const profile = await this.createCharacter({ npcId, displayName, wikiPageTitle, shortDescription, published: true })
      return { ...(profile as Record<string, unknown>), created: true, newlyPublished: true }
    } catch (error) {
      if (error instanceof ConflictException) {
        const current = await this.character(npcId) as Record<string, unknown>
        const wasPublished = current.published === true
        const profile = await this.updateCharacter(npcId, { displayName, shortDescription, published: true })
        return { ...(profile as Record<string, unknown>), created: false, newlyPublished: !wasPublished }
      }
      throw error
    }
  }

  async listCharacters(): Promise<unknown[]> {
    const rows = await this.db.query('SELECT * FROM pf2_player_character_profile WHERE is_published = 1 AND jdr_table_id=? ORDER BY display_name COLLATE NOCASE', [LEGACY_JDR_TABLE_ID]) as ProfileRow[]
    return Promise.all(rows.map(row => this.characterDto(row)))
  }
  async listAllCharacters(): Promise<unknown[]> {
    const rows = await this.db.query('SELECT * FROM pf2_player_character_profile ORDER BY display_name COLLATE NOCASE') as ProfileRow[]
    return Promise.all(rows.map(row => this.characterDto(row)))
  }
  async ghostsAdminDirectory() {
    const [players, owners, accounts, identities, sessions] = await Promise.all([
      this.listPlayers('season-of-ghosts'), this.listPlayerAssignments('season-of-ghosts'),
      this.persistence.listWikiAccountLinks(), this.persistence.listPlayerIdentities(),
      this.persistence.listSessions('season-of-ghosts'),
    ])
    return {
      characters: (players as Array<{npcId:string;displayName:string}>).map(player=>({
        ...player, owners:owners.filter(owner=>owner.npcId===player.npcId),
        progression:progressionForTable('season-of-ghosts',recordedXpForCharacter('season-of-ghosts',player.npcId,sessions)),
      })),
      accounts:accounts.map(account=>({discordUserId:account.discordUserId,wikiUsername:account.wikiUsername,
        playerName:identities.find(identity=>identity.discordUserId===account.discordUserId)?.playerName??account.wikiUsername})),
    }
  }

  async createGhostsPlayer(input: {displayName?:unknown;discordUserId?:unknown}) {
    const displayName = this.required(typeof input?.displayName==='string'?input.displayName:'','Nom')
    const discordUserId = typeof input?.discordUserId==='string'?input.discordUserId:''
    if (!await this.persistence.wikiAccountLink(discordUserId)) throw new BadRequestException('Compte Discord/Wiki non associé.')
    if (displayName.length>100 || /[\[\]{}|<>#\r\n]/.test(displayName)) throw new BadRequestException('Nom de personnage invalide.')
    const npcId = 'player-'+randomUUID()
    await this.db.transaction(async manager=>{
      const title='Personnage:Saison des Fantômes/'+displayName
      const existing=await manager.query('SELECT 1 FROM pf2_player_character_profile WHERE wiki_page_title=?',[title])
      if(existing.length) throw new ConflictException('Ce nom de personnage existe déjà dans cette table.')
      await this.persistence.saveRecord('pnj',{id:npcId,nom:displayName,description:'',aliases:[],factions:[],tags:[],statut:'Actif',scope:'global'})
      await manager.query('INSERT INTO pf2_player_character_profile(npc_id,wiki_page_title,display_name,short_description,is_player,is_published,jdr_table_id) VALUES (?,?,?,?,1,0,?)',[npcId,title,displayName,'','season-of-ghosts'])
      await manager.query('INSERT INTO pf2_player_character_owner(discord_user_id,npc_id) VALUES (?,?)',[discordUserId,npcId])
    })
    return this.character(npcId)
  }

  async listPlayers(tableId: JdrTableId = LEGACY_JDR_TABLE_ID): Promise<unknown[]> {
    if (!isJdrTableId(tableId)) throw new BadRequestException('Table de JDR inconnue.')
    const rows = await this.db.query('SELECT * FROM pf2_player_character_profile WHERE is_player = 1 AND jdr_table_id=? ORDER BY display_name COLLATE NOCASE', [tableId]) as ProfileRow[]
    return Promise.all(rows.map(row => this.characterDto(row)))
  }
  async character(npcId: string): Promise<unknown> {
    const rows = await this.db.query('SELECT * FROM pf2_player_character_profile WHERE npc_id = ?', [npcId]) as ProfileRow[]
    if (!rows[0]) throw new NotFoundException('Personnage introuvable dans le carnet joueur.')
    return this.characterDto(rows[0])
  }
  async createCharacter(input: { npcId: string; displayName: string; wikiPageTitle: string; wikiPortraitFilename?: string | null; shortDescription?: string; isPlayer?: boolean; published?: boolean; jdrTableId?: unknown; foundryActorUuid?: unknown }): Promise<unknown> {
    const npc = await this.persistence.getRecord('pnj', input.npcId)
    if (!npc) throw new NotFoundException('PNJ MJ introuvable.')
    const displayName = this.required(input.displayName, 'Nom')
    const title = this.required(input.wikiPageTitle, 'Titre wiki')
    const shortDescription = this.shortDescription(input.shortDescription)
    const isPlayer = typeof input.isPlayer === 'boolean' ? input.isPlayer : this.isTaggedPlayer(npc)
    const tableId = input.jdrTableId === undefined ? LEGACY_JDR_TABLE_ID : input.jdrTableId
    if (!isJdrTableId(tableId)) throw new BadRequestException('Table de JDR inconnue.')
    const foundryActorUuid = input.foundryActorUuid ?? null
    if (foundryActorUuid !== null && (!isPlayer || !JDR_TABLES[tableId].foundryEnabled || typeof foundryActorUuid !== 'string' || !/^Actor\.[A-Za-z0-9]+$/.test(foundryActorUuid))) {
      throw new BadRequestException('UUID Foundry invalide pour cette table.')
    }
    const published = input.published !== false
    try {
      await this.db.query('INSERT INTO pf2_player_character_profile (npc_id, wiki_page_title, display_name, wiki_portrait_filename, short_description, is_player, is_published, jdr_table_id, foundry_actor_uuid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [input.npcId, title, displayName, input.wikiPortraitFilename ?? null, shortDescription, isPlayer ? 1 : 0, published ? 1 : 0, tableId, foundryActorUuid])
    } catch (error) { throw new ConflictException('Une fiche joueur existe déjà pour ce PNJ ou ce titre wiki est déjà utilisé.') }
    return this.character(input.npcId)
  }
  async updateCharacter(npcId: string, input: { displayName?: unknown; wikiPortraitFilename?: unknown; shortDescription?: unknown; isPlayer?: unknown; published?: unknown }): Promise<unknown> {
    await this.character(npcId)
    if (!input || typeof input !== 'object') throw new BadRequestException('Corps de requête manquant.')
    const name = typeof input.displayName === 'string' ? this.required(input.displayName, 'Nom') : null
    const portrait = typeof input.wikiPortraitFilename === 'string' ? input.wikiPortraitFilename.trim() || null : undefined
    if (name !== null) await this.db.query('UPDATE pf2_player_character_profile SET display_name = ?, updated_at = CURRENT_TIMESTAMP WHERE npc_id = ?', [name, npcId])
    if (portrait !== undefined) await this.db.query('UPDATE pf2_player_character_profile SET wiki_portrait_filename = ?, updated_at = CURRENT_TIMESTAMP WHERE npc_id = ?', [portrait, npcId])
    if (typeof input.shortDescription === 'string') await this.db.query('UPDATE pf2_player_character_profile SET short_description = ?, updated_at = CURRENT_TIMESTAMP WHERE npc_id = ?', [this.shortDescription(input.shortDescription), npcId])
    if (typeof input.isPlayer === 'boolean') await this.db.query('UPDATE pf2_player_character_profile SET is_player = ?, updated_at = CURRENT_TIMESTAMP WHERE npc_id = ?', [input.isPlayer ? 1 : 0, npcId])
    if (typeof input.published === 'boolean') await this.db.query('UPDATE pf2_player_character_profile SET is_published = ?, updated_at = CURRENT_TIMESTAMP WHERE npc_id = ?', [input.published ? 1 : 0, npcId])
    return this.character(npcId)
  }
  async addCharacterFaction(npcId: string, factionId: string): Promise<unknown> {
    const character = await this.character(npcId) as {jdrTableId:JdrTableId}
    if (!JDR_TABLES[character.jdrTableId].reputationsEnabled) throw new BadRequestException('Factions désactivées pour cette table.')
    for (const faction of await this.playerFactionAncestors(factionId)) {
      await this.db.query('INSERT OR IGNORE INTO pf2_player_character_faction (npc_id, player_faction_id) VALUES (?, ?)', [npcId, faction.id])
    }
    return this.character(npcId)
  }
  async removeCharacterFaction(npcId: string, factionId: string): Promise<void> { await this.db.query('DELETE FROM pf2_player_character_faction WHERE npc_id = ? AND player_faction_id = ?', [npcId, factionId]) }
  async deleteCharacter(npcId: string): Promise<void> {
    await this.character(npcId)
    await this.db.transaction(async manager => {
      await manager.query('DELETE FROM pf2_player_character_faction WHERE npc_id = ?', [npcId])
      await manager.query('DELETE FROM pf2_player_character_mj_faction WHERE npc_id = ?', [npcId])
      await manager.query('DELETE FROM pf2_player_character_owner WHERE npc_id = ?', [npcId])
      await manager.query('DELETE FROM pf2_player_character_contact WHERE player_npc_id = ?', [npcId])
      await manager.query('DELETE FROM pf2_player_character_background WHERE npc_id = ?', [npcId])
      await manager.query('DELETE FROM pf2_player_character_notes WHERE npc_id = ?', [npcId])
      await manager.query('DELETE FROM pf2_character_presentation WHERE source_npc_id = ?', [npcId])
      await manager.query('DELETE FROM pf2_player_character_profile WHERE npc_id = ?', [npcId])
    })
  }
  async profileCandidates(prefix = ''): Promise<Array<{ id: string; name: string; isPlayer: boolean }>> {
    const term = prefix.trim().toLocaleLowerCase()
    const rows = await this.db.query('SELECT npc_id, display_name, is_player FROM pf2_player_character_profile WHERE is_published = 1 AND jdr_table_id=? ORDER BY display_name COLLATE NOCASE', [LEGACY_JDR_TABLE_ID]) as Array<{ npc_id: string; display_name: string; is_player: number }>
    return rows
      .filter(row => !term || row.display_name.toLocaleLowerCase().includes(term))
      .slice(0, 25)
      .map(row => ({ id: row.npc_id, name: row.display_name, isPlayer: row.is_player === 1 }))
  }

  async assignPlayerOwner(discordUserId: string, npcId: string, tableId: JdrTableId = LEGACY_JDR_TABLE_ID): Promise<{ discordUserId: string; wikiUsername: string; character: unknown }> {
    const link = await this.persistence.wikiAccountLink(discordUserId)
    if (!link) throw new BadRequestException('Ce membre Discord n’est associé à aucun compte Wiki. Utilise d’abord `/wiki-admin associer`.')
    await this.db.transaction(async manager => {
      const rows=await manager.query('SELECT 1 FROM pf2_player_character_profile WHERE npc_id=? AND jdr_table_id=?',[npcId,tableId])
      if (!rows.length) throw new NotFoundException('Personnage introuvable pour cette table.')
      await manager.query('UPDATE pf2_player_character_profile SET is_player = 1, updated_at = CURRENT_TIMESTAMP WHERE npc_id = ? AND jdr_table_id=?', [npcId,tableId])
      await manager.query('INSERT OR IGNORE INTO pf2_player_character_owner (discord_user_id, npc_id) VALUES (?, ?)', [discordUserId, npcId])
    })
    return { discordUserId, wikiUsername: link.wikiUsername, character: await this.character(npcId) }
  }

  async removePlayerOwner(discordUserId: string, npcId: string, tableId: JdrTableId = LEGACY_JDR_TABLE_ID): Promise<boolean> {
    const rows = await this.db.query('SELECT 1 FROM pf2_player_character_owner o JOIN pf2_player_character_profile p ON p.npc_id=o.npc_id WHERE o.discord_user_id = ? AND o.npc_id = ? AND p.jdr_table_id=? LIMIT 1', [discordUserId, npcId,tableId]) as Array<Record<string, unknown>>
    if (!rows.length) return false
    await this.db.query('DELETE FROM pf2_player_character_owner WHERE discord_user_id = ? AND npc_id = ?', [discordUserId, npcId])
    return true
  }

  async listPlayerAssignments(tableId: JdrTableId = LEGACY_JDR_TABLE_ID): Promise<Array<{ discordUserId: string; wikiUsername: string | null; npcId: string; displayName: string }>> {
    if (!isJdrTableId(tableId)) throw new BadRequestException('Table de JDR inconnue.')
    return this.db.query(
      `SELECT o.discord_user_id AS discordUserId, a.wiki_username AS wikiUsername, o.npc_id AS npcId, p.display_name AS displayName
       FROM pf2_player_character_owner o
       JOIN pf2_player_character_profile p ON p.npc_id = o.npc_id
       LEFT JOIN pf2_wiki_account_link a ON a.discord_user_id = o.discord_user_id
       WHERE p.jdr_table_id=?
       ORDER BY COALESCE(a.wiki_username, o.discord_user_id) COLLATE NOCASE, p.display_name COLLATE NOCASE`, [tableId],
    ) as Promise<Array<{ discordUserId: string; wikiUsername: string | null; npcId: string; displayName: string }>>
  }

  async contactPlayers(contactNpcId: string): Promise<Array<{ npcId: string; displayName: string; wikiPageTitle: string; selected: boolean }>> {
    if (!(await this.persistence.getRecord('pnj', contactNpcId))) throw new NotFoundException('PNJ contact introuvable.')
    const rows = await this.db.query(
      `SELECT p.npc_id AS npcId, p.display_name AS displayName, p.wiki_page_title AS wikiPageTitle,
              CASE WHEN c.contact_npc_id IS NULL THEN 0 ELSE 1 END AS selected,
              COALESCE(c.portrait_known, 1) AS portraitKnown
       FROM pf2_player_character_profile p
       LEFT JOIN pf2_player_character_contact c ON c.player_npc_id = p.npc_id AND c.contact_npc_id = ?
       WHERE p.is_player = 1 AND p.jdr_table_id=?
       ORDER BY p.display_name COLLATE NOCASE`,
      [contactNpcId,LEGACY_JDR_TABLE_ID],
    ) as Array<{ npcId: string; displayName: string; wikiPageTitle: string; selected: number; portraitKnown: number }>
    return rows.map(row => ({ ...row, selected: row.selected === 1, portraitKnown: row.portraitKnown === 1 }))
  }

  async setPlayerContact(playerNpcId: string, contactNpcId: string, enabled: boolean): Promise<void> {
    const players = await this.db.query('SELECT 1 FROM pf2_player_character_profile WHERE npc_id = ? AND is_player = 1 AND jdr_table_id=? LIMIT 1', [playerNpcId,LEGACY_JDR_TABLE_ID]) as Array<Record<string, unknown>>
    if (!players.length) throw new BadRequestException('Le personnage choisi n’est pas marqué comme PJ.')
    if (!(await this.persistence.getRecord('pnj', contactNpcId))) throw new NotFoundException('PNJ contact introuvable.')
    if ((await this.db.query('SELECT 1 FROM pf2_player_character_profile WHERE npc_id=? AND jdr_table_id<>?',[contactNpcId,LEGACY_JDR_TABLE_ID])).length) throw new BadRequestException('Contact hors de cette table.')
    if (playerNpcId === contactNpcId) throw new BadRequestException('Un PJ ne peut pas être son propre contact.')
    if (enabled) {
      await this.ensureContactProfile(contactNpcId)
      await this.db.query('INSERT OR IGNORE INTO pf2_player_character_contact (player_npc_id, contact_npc_id) VALUES (?, ?)', [playerNpcId, contactNpcId])
    } else await this.db.query('DELETE FROM pf2_player_character_contact WHERE player_npc_id = ? AND contact_npc_id = ?', [playerNpcId, contactNpcId])
  }

  async setContactPortraitKnown(playerNpcId: string, contactNpcId: string, known: boolean): Promise<{ portraitKnown: boolean }> {
    const result = await this.db.query(
      'UPDATE pf2_player_character_contact SET portrait_known = ? WHERE player_npc_id = ? AND contact_npc_id = ?',
      [known ? 1 : 0, playerNpcId, contactNpcId],
    )
    if (!result?.changes) {
      const row = await this.db.query('SELECT 1 FROM pf2_player_character_contact WHERE player_npc_id = ? AND contact_npc_id = ?', [playerNpcId, contactNpcId]) as Array<Record<string, unknown>>
      if (!row.length) throw new NotFoundException('Associe d’abord ce PNJ comme contact du PJ.')
    }
    return { portraitKnown: known }
  }

  private async authorizedHelpNpc(npcId: string): Promise<{ npcId: string; displayName: string }> {
    if (!(GUIDED_CHARACTER_IDS as readonly string[]).includes(npcId)) {
      throw new NotFoundException('Aide indisponible pour ce personnage.')
    }
    const rows = await this.db.query(
      'SELECT npc_id AS npcId, display_name AS displayName FROM pf2_player_character_profile WHERE npc_id=? AND is_player=1 LIMIT 1',
      [npcId],
    ) as Array<{ npcId: string; displayName: string }>
    if (!rows[0]) throw new NotFoundException('Personnage joueur introuvable.')
    return rows[0]
  }

  /** Discord access relies on persisted owners (and the known MJ ID). */
  async discordCharacterHelps(discordUserId: string): Promise<Array<{ npcId: string; displayName: string }>> {
    if (!/^\d{15,22}$/.test(discordUserId)) return []
    const admin = discordUserId === '492387405760823297'
    const placeholders = GUIDED_CHARACTER_IDS.map(() => '?').join(',')
    const rows = await this.db.query(
      'SELECT p.npc_id AS npcId, p.display_name AS displayName FROM pf2_player_character_profile p '
      + 'WHERE p.is_player=1 AND p.npc_id IN (' + placeholders + ') '
      + 'AND (?=1 OR EXISTS(SELECT 1 FROM pf2_player_character_owner o '
      + 'WHERE o.npc_id=p.npc_id AND o.discord_user_id=?)) ORDER BY p.display_name COLLATE NOCASE',
      [...GUIDED_CHARACTER_IDS, admin ? 1 : 0, discordUserId],
    ) as Array<{ npcId: string; displayName: string }>
    return rows
  }

  /** Wiki access is checked on the backend, never through JavaScript alone. */
  private async requireWikiHelpAccess(wikiUsername: string, npcId: string, isWikiAdmin: boolean): Promise<void> {
    if (!wikiUsername.trim()) throw new ForbiddenException('Connexion Wiki requise.')
    await this.authorizedHelpNpc(npcId)
    if (isWikiAdmin) return
    const rows = await this.db.query(
      'SELECT 1 FROM pf2_player_character_owner o JOIN pf2_wiki_account_link a '
      + 'ON a.discord_user_id=o.discord_user_id '
      + 'WHERE o.npc_id=? AND a.wiki_username=? COLLATE NOCASE LIMIT 1',
      [npcId, wikiUsername],
    ) as Array<Record<string, unknown>>
    if (!rows.length) throw new ForbiddenException('Aide inaccessible pour ce personnage.')
  }

  async playerHelpLevels(npcId: string, unfinishedLevel: number | null = null): Promise<PlayerHelpLevel> {
    const { displayName } = await this.authorizedHelpNpc(npcId)
    const allActors = await this.persistence.readFoundryActorCache()
    // The playable Foundry actor is named 'Neyla (Sameh)', while the wiki
    // profile is 'Neyla Ketta'. The suffix in parentheses excludes archives.
    const name = normalizeCharacterHelpName(npcId === 'npc_pj_neyla_ketta' ? 'Neyla' : displayName)
    const matching = allActors.filter(actor => {
      const actualName = normalizeCharacterHelpName(actor.name)
      return actualName.startsWith(name + ' (')
    })
    const actor = matching.length === 1 ? matching[0] : null
    if (!actor) return { currentLevel: null, theoreticalLevel: null,
      pendingLevelUp: unfinishedLevel !== null, levelToComplete: unfinishedLevel, foundryUuid: null }
    const levels = await this.persistence.readFoundryPlayerLevels()
    const level = levels.get(actor.uuid)
    if (!level) return { currentLevel: null, theoreticalLevel: null,
      pendingLevelUp: unfinishedLevel !== null, levelToComplete: unfinishedLevel, foundryUuid: actor.uuid }
    // An Actor at level 4 may still have all level-4 feat selections to make.
    // Ignore a stale unfinished marker when its level no longer matches Foundry.
    const explicit = unfinishedLevel === level.foundryLevel ? unfinishedLevel : null
    const target = explicit ?? (level.theoreticalLevel > level.foundryLevel ? level.foundryLevel + 1 : null)
    return { currentLevel: level.foundryLevel, theoreticalLevel: level.theoreticalLevel,
      pendingLevelUp: target !== null, levelToComplete: target, foundryUuid: actor.uuid }
  }

  async characterHelp(npcId: string): Promise<{
    npcId: string; displayName: string; howToPlay: string; nextLevel: string;
    nextLevelFor: number | null; unfinishedLevel: number | null; progression: string;
    currentLevel: number | null; theoreticalLevel: number | null;
    pendingLevelUp: boolean; levelToComplete: number | null; foundryUuid: string | null;
  }> {
    const profile = await this.authorizedHelpNpc(npcId)
    const rows = await this.db.query(
      'SELECT how_to_play AS howToPlay, next_level AS nextLevel, progression, '
      + 'next_level_for AS nextLevelFor, unfinished_level AS unfinishedLevel '
      + 'FROM pf2_player_character_help WHERE npc_id=?', [npcId],
    ) as Array<{ howToPlay: string; nextLevel: string; progression: string; nextLevelFor: number | null; unfinishedLevel: number | null }>
    const unfinishedLevel = rows[0]?.unfinishedLevel ?? null
    const levels = await this.playerHelpLevels(npcId, unfinishedLevel)
    return { ...profile, howToPlay: rows[0]?.howToPlay ?? '', nextLevel: rows[0]?.nextLevel ?? '',
      progression: rows[0]?.progression ?? '', nextLevelFor: rows[0]?.nextLevelFor ?? null,
      unfinishedLevel, ...levels }
  }

  async discordCharacterHelp(discordUserId: string, npcId: string) {
    if (!(await this.discordCharacterHelps(discordUserId)).some(item => item.npcId === npcId)) {
      throw new ForbiddenException('Tu ne peux pas consulter ce personnage.')
    }
    return this.characterHelp(npcId)
  }

  async wikiCharacterHelp(wikiUsername: string, npcId: string, isWikiAdmin = false) {
    await this.requireWikiHelpAccess(wikiUsername, npcId, isWikiAdmin)
    return { ...(await this.characterHelp(npcId)), canEdit: isWikiAdmin }
  }

  async updateWikiCharacterHelp(
    wikiUsername: string, npcId: string, field: PlayerHelpField,
    value: unknown, isWikiAdmin = false,
  ) {
    await this.requireWikiHelpAccess(wikiUsername, npcId, isWikiAdmin)
    if (!isWikiAdmin) throw new ForbiddenException('La rédaction des aides appartient au MJ.')
    const columns: Record<PlayerHelpField, string> = {
      howToPlay: 'how_to_play', nextLevel: 'next_level',
      progression: 'progression', nextLevelFor: 'next_level_for', unfinishedLevel: 'unfinished_level',
    }
    if (!Object.prototype.hasOwnProperty.call(columns, field)) {
      throw new BadRequestException('Section d’aide inconnue.')
    }
    const column = columns[field]
    let stored: string | number | null
    if (field === 'nextLevelFor' || field === 'unfinishedLevel') {
      if (value === null || value === '') stored = null
      else if (Number.isInteger(value) && (value as number) >= 2 && (value as number) <= 20) stored = value as number
      else throw new BadRequestException('Le niveau cible doit être compris entre 2 et 20.')
    } else {
      // All three editable texts can be delivered by Discord in multiple private messages.
      const max = 16000
      if (typeof value !== 'string' || value.length > max) {
        throw new BadRequestException('La section est limitée à ' + max + ' caractères.')
      }
      stored = value
    }
    await this.db.query(
      'INSERT INTO pf2_player_character_help (npc_id, ' + column + ') VALUES (?,?) '
      + 'ON CONFLICT(npc_id) DO UPDATE SET ' + column + '=excluded.' + column
      + ', updated_at=CURRENT_TIMESTAMP',
      [npcId, stored],
    )
    return this.wikiCharacterHelp(wikiUsername, npcId, true)
  }

  async myCharacters(wikiUsername: string, isWikiAdmin = false): Promise<{ wikiUsername: string; characters: unknown[] }> {
    const username = this.required(wikiUsername, 'Compte Wiki')
    let rows: ProfileRow[]
    if (isWikiAdmin) {
      rows = await this.db.query('SELECT * FROM pf2_player_character_profile WHERE is_player = 1 ORDER BY display_name COLLATE NOCASE') as ProfileRow[]
    } else {
      const accounts = await this.db.query('SELECT discord_user_id AS discordUserId FROM pf2_wiki_account_link WHERE wiki_username = ? COLLATE NOCASE LIMIT 1', [username]) as Array<{ discordUserId: string }>
      if (!accounts[0]) return { wikiUsername: username, characters: [] }
      rows = await this.db.query(
        `SELECT p.* FROM pf2_player_character_owner o
         JOIN pf2_player_character_profile p ON p.npc_id = o.npc_id
         WHERE o.discord_user_id = ? AND p.is_player = 1
         ORDER BY p.display_name COLLATE NOCASE`,
        [accounts[0].discordUserId],
      ) as ProfileRow[]
    }
    return { wikiUsername: username, characters: await Promise.all(rows.map(row => this.privateCharacterDto(row))) }
  }

  async updateMyText(wikiUsername: string, npcId: string, content: unknown, field: 'background' | 'notes', isWikiAdmin = false): Promise<{ npcId: string; content: string }> {
    const username = this.required(wikiUsername, 'Compte Wiki')
    const value = typeof content === 'string' ? content : ''
    if (value.length > 100_000) throw new BadRequestException('Texte trop long (maximum 100 000 caractères).')
    if (!isWikiAdmin) {
      const owned = await this.db.query(
        `SELECT 1 FROM pf2_player_character_owner o
         JOIN pf2_wiki_account_link a ON a.discord_user_id = o.discord_user_id
         WHERE o.npc_id = ? AND a.wiki_username = ? COLLATE NOCASE LIMIT 1`,
        [npcId, username],
      ) as Array<Record<string, unknown>>
      if (!owned.length) throw new ForbiddenException('Ce personnage ne vous appartient pas.')
    } else {
      const existing = await this.db.query('SELECT 1 FROM pf2_player_character_profile WHERE npc_id = ? AND is_player = 1 LIMIT 1', [npcId]) as Array<Record<string, unknown>>
      if (!existing.length) throw new NotFoundException('Personnage joueur introuvable.')
    }
    const table = field === 'notes' ? 'pf2_player_character_notes' : 'pf2_player_character_background'
    await this.db.query(
      `INSERT INTO ${table} (npc_id, content, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(npc_id) DO UPDATE SET content = excluded.content, updated_at = CURRENT_TIMESTAMP`,
      [npcId, value],
    )
    return { npcId, content: value }
  }

  async mjCharacterMarkdown(npcId: string): Promise<{ npcId: string; markdown: string }> {
    const files: Record<string, string> = {
      npc_pj_eryn: 'PJ-Eryn-Elyn.md', npc_pj_jilkra_adoric_larantis: 'PJ-Jilkra-Adoric-Larantis.md',
      npc_pj_neyla_ketta: 'PJ-Neyla.md', npc_pj_pen_pen: 'PJ-Pen-Pen.md',
      npc_pj_pepin: 'PJ-Pepin.md', npc_pj_ruhtra_sang_du_soleil: 'PJ-Ruhtra-Sang-du-Soleil.md',
      npc_pj_sashka: 'PJ-Sashka.md', npc_pj_tsuyu_nagori: 'PJ-Tsuyu-Nagori.md',
      npc_pj_vaga: 'PJ-Vaga.md', npc_pj_yaz_lorok: 'PJ-Yaz-Lorok.md',
      npc_pj_zab: 'PJ-Zab.md', npc_pj_eos: 'PJ-Eos.md',
    }
    const filename = files[npcId]
    if (!filename) throw new NotFoundException('Fiche MJ introuvable.')
    const root = process.env.PF2_PJ_BACKGROUND_ROOT || resolve(process.cwd(), 'pf2/pj')
    try {
      return { npcId, markdown: await readFile(resolve(root, filename), 'utf8') }
    } catch {
      throw new NotFoundException('Fichier Markdown MJ inaccessible.')
    }
  }

  async updateMyShortDescription(wikiUsername: string, npcId: string, content: unknown, isWikiAdmin = false): Promise<{ npcId: string; shortDescription: string }> {
    const username = this.required(wikiUsername, 'Compte Wiki')
    if (typeof content !== 'string' || content.length > 1000) throw new BadRequestException('Description courte invalide.')
    if (!isWikiAdmin) {
      const owned = await this.db.query(
        `SELECT 1 FROM pf2_player_character_owner o JOIN pf2_wiki_account_link a ON a.discord_user_id = o.discord_user_id
          WHERE o.npc_id = ? AND a.wiki_username = ? COLLATE NOCASE LIMIT 1`,
        [npcId, username],
      ) as Array<Record<string, unknown>>
      if (!owned.length) {
        const relation = await this.db.query(
          `SELECT 1 FROM pf2_player_character_contact c
             JOIN pf2_player_character_owner o ON o.npc_id = c.player_npc_id
             JOIN pf2_wiki_account_link a ON a.discord_user_id = o.discord_user_id
             WHERE c.contact_npc_id = ? AND a.wiki_username = ? COLLATE NOCASE LIMIT 1`,
          [npcId, username],
        ) as Array<Record<string, unknown>>
        if (!relation.length) throw new ForbiddenException('Ce personnage ne vous est pas accessible.')
      }
    }
    const profile = await this.db.query('SELECT 1 FROM pf2_player_character_profile WHERE npc_id = ? LIMIT 1', [npcId]) as Array<Record<string, unknown>>
    if (!profile.length) throw new NotFoundException('Fiche introuvable.')
    const shortDescription = this.shortDescription(content)
    await this.db.query('UPDATE pf2_player_character_profile SET short_description = ?, updated_at = CURRENT_TIMESTAMP WHERE npc_id = ?', [shortDescription, npcId])
    return { npcId, shortDescription }
  }

  async updateMySheet(wikiUsername: string, npcId: string, field: string, value: unknown, isWikiAdmin = false): Promise<{ npcId: string; field: string; value: string }> {
    const username = this.required(wikiUsername, 'Compte Wiki')
    const columns: Record<string, string> = { name: 'display_name', ancestry: 'ancestry', characterClass: 'character_class', objective: 'objective', personality: 'personality' }
    const column = columns[field]
    if (!column) throw new BadRequestException('Champ de fiche inconnu.')
    if (typeof value !== 'string' || value.trim().length > ((field === 'objective' || field === 'personality') ? 1000 : 150)) throw new BadRequestException('Valeur de fiche invalide.')
    if (!isWikiAdmin) {
      const rows = await this.db.query(
        `SELECT 1 FROM pf2_player_character_owner o
         JOIN pf2_wiki_account_link a ON a.discord_user_id = o.discord_user_id
         WHERE o.npc_id = ? AND a.wiki_username = ? COLLATE NOCASE LIMIT 1`,
        [npcId, username],
      ) as Array<Record<string, unknown>>
      if (!rows.length) throw new ForbiddenException('Ce personnage ne vous appartient pas.')
    } else {
      const rows = await this.db.query('SELECT 1 FROM pf2_player_character_profile WHERE npc_id = ? AND is_player = 1', [npcId]) as Array<Record<string, unknown>>
      if (!rows.length) throw new NotFoundException('PJ introuvable.')
    }
    const trimmed = value.trim()
    if (field === 'name' && !trimmed) throw new BadRequestException('Le nom ne peut pas être vide.')
    await this.db.query(`UPDATE pf2_player_character_profile SET ${column} = ?, updated_at = CURRENT_TIMESTAMP WHERE npc_id = ?`, [trimmed, npcId])
    return { npcId, field, value: trimmed }
  }

  async updateMyBackground(wikiUsername: string, npcId: string, content: unknown, isWikiAdmin = false): Promise<{ npcId: string; background: string }> {
    const updated = await this.updateMyText(wikiUsername, npcId, content, 'background', isWikiAdmin)
    return { npcId, background: updated.content }
  }

  private async privateCharacterDto(row: ProfileRow): Promise<unknown> {
    const character = await this.characterDto(row) as Record<string, unknown>
    const tableId = row.jdr_table_id
    const table = JDR_TABLES[tableId]
    let xpIdentity: string | null = row.npc_id
    if (table.foundryEnabled) {
      const links = await this.db.query('SELECT foundry_uuid FROM pf2_foundry_wiki_pj_link WHERE npc_id=?',[row.npc_id]) as Array<{foundry_uuid:string}>
      const name = normalizeCharacterHelpName(row.npc_id === 'npc_pj_neyla_ketta' ? 'Neyla' : row.display_name)
      const candidates = (await this.persistence.readFoundryActorCache()).filter(actor => normalizeCharacterHelpName(actor.name).startsWith(name + ' ('))
      xpIdentity = row.foundry_actor_uuid ?? (links.length === 1 ? links[0].foundry_uuid : links.length === 0 && candidates.length === 1 ? candidates[0].uuid : null)
    }
    const progression = xpIdentity ? progressionForTable(tableId, recordedXpForCharacter(tableId, xpIdentity, await this.persistence.listSessions(tableId))) : null
    const backgrounds = await this.db.query('SELECT content FROM pf2_player_character_background WHERE npc_id = ? LIMIT 1', [row.npc_id]) as Array<{ content: string }>
    const notes = await this.db.query('SELECT content FROM pf2_player_character_notes WHERE npc_id = ? LIMIT 1', [row.npc_id]) as Array<{ content: string }>
    const contacts = await this.db.query('SELECT contact_npc_id AS contactNpcId, portrait_known AS portraitKnown FROM pf2_player_character_contact WHERE player_npc_id = ? ORDER BY created_at, contact_npc_id', [row.npc_id]) as Array<{ contactNpcId: string; portraitKnown: number }>
    return {
      ...character,
      jdrTableId: tableId,
      jdrTableName: table.name,
      progression,
      background: backgrounds[0]?.content ?? '',
      notes: notes[0]?.content ?? '',
      contacts: table.contactsEnabled ? (await Promise.all(contacts.map(contact => this.privateContactDto(contact.contactNpcId, contact.portraitKnown !== 0)))).filter(Boolean) : [],
    }
  }

  private async privateContactDto(npcId: string, portraitKnown = true): Promise<unknown | null> {
    let profiles = await this.db.query('SELECT * FROM pf2_player_character_profile WHERE npc_id = ? LIMIT 1', [npcId]) as ProfileRow[]
    if (!profiles[0]) {
      try {
        await this.ensureContactProfile(npcId)
        profiles = await this.db.query('SELECT * FROM pf2_player_character_profile WHERE npc_id = ? LIMIT 1', [npcId]) as ProfileRow[]
      } catch {
        return null
      }
    }
    const profile = profiles[0]
    if (!profile) return null
    const npc = await this.persistence.getRecord('pnj', npcId)
    const portraitUrl = npc ? this.publicPortraitUrl(npc.portrait) : null
    return {
      npcId,
      portraitUrl: profile.is_published === 1 || portraitKnown ? portraitUrl : null,
      portraitKnown: profile.is_published === 1 || portraitKnown,
      displayName: profile.display_name,
      shortDescription: profile.short_description,
      wikiPortraitFilename: profile.is_published === 1 || portraitKnown ? profile.wiki_portrait_filename : null,
      wikiPageTitle: profile.wiki_page_title,
      published: profile.is_published === 1,
    }
  }

  private async ensureContactProfile(npcId: string): Promise<void> {
    const existing = await this.db.query('SELECT 1 FROM pf2_player_character_profile WHERE npc_id = ? LIMIT 1', [npcId]) as Array<Record<string, unknown>>
    if (existing.length) return
    const npc = await this.persistence.getRecord('pnj', npcId)
    if (!npc) throw new NotFoundException('PNJ contact introuvable.')
    const displayName = typeof npc.nom === 'string' ? npc.nom.trim() : typeof npc.name === 'string' ? npc.name.trim() : ''
    if (!displayName) throw new BadRequestException('Le PNJ contact n’a pas de nom exploitable.')
    const wikiPageTitle = `Personnage:${displayName}`
    let wikiPortraitFilename: string | null = null
    if (this.mediaWiki?.enabled()) {
      if (!(await this.mediaWiki.pageExists(wikiPageTitle))) await this.mediaWiki.createPage(wikiPageTitle, '<!-- Fiche personnage : contenu détaillé à compléter ici. -->')
      const portraitUrl = this.mediaWikiPortraitSource(npc.portrait)
      if (portraitUrl) wikiPortraitFilename = await this.mediaWiki.uploadFromUrl(portraitUrl, displayName)
    }
    await this.createCharacter({ npcId, displayName, wikiPageTitle, wikiPortraitFilename, published: false })
  }

  private publicPortraitUrl(value: unknown): string | null {
    if (typeof value !== 'string') return null
    const match = /^assets\/l7r\/portraits\/pnj\/([^/]+\.(?:webp|gif|png|jpe?g))$/i.exec(value.trim())
    if (!match) return /^https?:\/\//i.test(value.trim()) ? value.trim() : null
    const base = (process.env['PF2_PUBLIC_WEB_BASE'] ?? 'https://l7r.fr').replace(/\/$/, '')
    return `${base}/apil7r/pf2-mj/portraits/${encodeURIComponent(match[1])}`
  }

  private mediaWikiPortraitSource(value: unknown): string | null {
    if (typeof value !== 'string') return null
    const trimmed = value.trim()
    const match = /^assets\/l7r\/portraits\/pnj\/([^/]+\.(?:webp|gif|png|jpe?g))$/i.exec(trimmed)
    if (match) return `http://127.0.0.1:3333/api/pf2-mj/portraits/${encodeURIComponent(match[1])}`
    return /^https?:\/\//i.test(trimmed) ? trimmed : null
  }

  async deleteMjPnj(npcId: string): Promise<void> {
    const pnj = await this.persistence.getRecord('pnj', npcId)
    if (!pnj) throw new NotFoundException('PNJ MJ introuvable.')
    const profiles = await this.db.query('SELECT wiki_page_title FROM pf2_player_character_profile WHERE npc_id = ?', [npcId]) as Array<{ wiki_page_title: string }>
    if (profiles[0]) throw new ConflictException(`Ce personnage possède la fiche Wiki « ${profiles[0].wiki_page_title} ». Supprime-la d’abord depuis le Wiki.`)
    await this.db.transaction(async manager => {
      await manager.query('DELETE FROM pf2_scenario_npc WHERE npc_id = ?', [npcId])
      await manager.query('DELETE FROM pf2_player_character_contact WHERE contact_npc_id = ? OR player_npc_id = ?', [npcId, npcId])
      await manager.query('DELETE FROM pf2_player_character_owner WHERE npc_id = ?', [npcId])
      await manager.query('DELETE FROM pf2_player_character_background WHERE npc_id = ?', [npcId])
      await manager.query('DELETE FROM pf2_player_character_notes WHERE npc_id = ?', [npcId])
      await manager.query('DELETE FROM pf2_character_presentation WHERE source_npc_id = ?', [npcId])
      await manager.query('DELETE FROM pf2_record WHERE kind = ? AND id = ?', ['pnj', npcId])
    })
  }
  async listFactions(): Promise<unknown[]> {
    const rows = await this.db.query('SELECT * FROM pf2_player_faction WHERE published = 1 ORDER BY name COLLATE NOCASE') as PlayerFactionRow[]
    return rows.map(row => this.playerFactionDto(row))
  }

  async listAllPlayerFactions(): Promise<unknown[]> {
    const rows = await this.db.query('SELECT * FROM pf2_player_faction ORDER BY name COLLATE NOCASE') as PlayerFactionRow[]
    return rows.map(row => this.playerFactionDto(row))
  }

  async playerFaction(id: string): Promise<unknown> {
    return this.playerFactionDto(await this.playerFactionRow(id))
  }

  async playerFactionCandidates(publishedOnly = true, unassociatedOnly = false): Promise<Array<{ id: string; name: string; path: string; sourceMjFactionId: string | null; published: boolean }>> {
    const rows = await this.db.query(
      `SELECT * FROM pf2_player_faction${publishedOnly ? ' WHERE published = 1' : ''} ORDER BY name COLLATE NOCASE`,
    ) as PlayerFactionRow[]
    const filtered = rows.filter(row => !unassociatedOnly || !row.source_mj_faction_id)
    const byId = new Map(rows.map(row => [row.id, row]))
    return filtered.map(row => ({
      id: row.id,
      name: row.name,
      path: this.playerFactionPath(row, byId),
      sourceMjFactionId: row.source_mj_faction_id,
      published: row.published === 1,
    })).sort((left, right) => left.path.localeCompare(right.path, 'fr'))
  }

  async createPlayerFaction(input: { name?: unknown; description?: unknown; parentFactionId?: unknown; published?: unknown }): Promise<unknown> {
    const name = this.required(input.name, 'Nom')
    const description = typeof input.description === 'string' ? input.description.trim() : ''
    if (description.length > 4000) throw new BadRequestException('La description est trop longue (maximum 4 000 caractères).')
    const parentFactionId = typeof input.parentFactionId === 'string' && input.parentFactionId.trim() ? input.parentFactionId.trim() : null
    if (parentFactionId) {
      const parent = await this.playerFactionRow(parentFactionId)
      if (parent.published !== 1) throw new BadRequestException('La faction parente doit déjà être publiée.')
    }
    const id = `player-faction-${randomUUID()}`
    const wikiPageTitle = `Faction:${name}`
    const published = input.published !== false
    try {
      await this.db.query(
        'INSERT INTO pf2_player_faction (id, name, normalized_name, parent_faction_id, wiki_page_title, description, source_mj_faction_id, published) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)',
        [id, name, this.normalized(name), parentFactionId, wikiPageTitle, description, published ? 1 : 0],
      )
    } catch {
      throw new ConflictException('Une faction joueur porte déjà ce nom ou ce titre wiki.')
    }
    if (this.mediaWiki) {
      try {
        if (!(await this.mediaWiki.pageExists(wikiPageTitle))) await this.mediaWiki.createPage(wikiPageTitle, description || '<!-- Faction joueur : contenu détaillé à compléter ici. -->')
      } catch {
        // La faction reste disponible dans le carnet si le Wiki est temporairement indisponible.
      }
    }
    return this.playerFaction(id)
  }

  async updatePlayerFaction(id: string, input: { name?: unknown; description?: unknown; parentFactionId?: unknown }): Promise<unknown> {
    const current = await this.playerFactionRow(id)
    const name = typeof input.name === 'string' ? this.required(input.name, 'Nom') : current.name
    const description = typeof input.description === 'string' ? input.description.trim() : current.description
    if (description.length > 4000) throw new BadRequestException('La description est trop longue (maximum 4 000 caractères).')
    let parentFactionId = current.parent_faction_id
    if (Object.prototype.hasOwnProperty.call(input, 'parentFactionId')) parentFactionId = typeof input.parentFactionId === 'string' && input.parentFactionId.trim() ? input.parentFactionId.trim() : null
    if (parentFactionId === id) throw new BadRequestException('Une faction ne peut pas être sa propre parente.')
    if (parentFactionId) {
      const parent = await this.playerFactionRow(parentFactionId)
      if (parent.published !== 1) throw new BadRequestException('La faction parente doit être publiée.')
      if ((await this.playerFactionDescendantIds(id)).has(parentFactionId)) throw new BadRequestException('Cette hiérarchie créerait une boucle.')
    }
    try {
      await this.db.query('UPDATE pf2_player_faction SET name = ?, normalized_name = ?, parent_faction_id = ?, description = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [name, this.normalized(name), parentFactionId, description, id])
    } catch {
      throw new ConflictException('Une autre faction joueur porte déjà ce nom.')
    }
    return this.playerFaction(id)
  }

  async markPlayerFactionPublished(id: string): Promise<void> {
    await this.playerFactionRow(id)
    await this.db.query('UPDATE pf2_player_faction SET published = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [id])
  }

  async factionCandidates(unassociatedOnly = false): Promise<Array<{ id: string; name: string; path: string; associatedPlayerFactionId: string | null }>> {
    const factions = await this.mjFactions()
    const links = await this.db.query('SELECT id, source_mj_faction_id FROM pf2_player_faction WHERE source_mj_faction_id IS NOT NULL') as Array<{ id: string; source_mj_faction_id: string }>
    const byMj = new Map(links.map(link => [link.source_mj_faction_id, link.id]))
    const byId = new Map(factions.map(faction => [faction.id, faction]))
    return factions
      .filter(faction => !unassociatedOnly || !byMj.has(faction.id))
      .map(faction => ({ id: faction.id, name: faction.nom, path: this.factionPath(faction, byId), associatedPlayerFactionId: byMj.get(faction.id) ?? null }))
      .sort((left, right) => left.path.localeCompare(right.path, 'fr'))
  }

  async factionForPublication(id: string): Promise<{ id: string; name: string; description: string; parentName: string | null; wikiPageTitle: string; published: boolean; playerFactionId: string | null }> {
    const faction = await this.mjFaction(id)
    const linked = await this.playerFactionByMjId(id)
    if (linked) {
      const parent = linked.parent_faction_id ? await this.playerFactionRow(linked.parent_faction_id) : null
      return {
        id: faction.id,
        name: linked.name,
        description: linked.description,
        parentName: parent?.name ?? null,
        wikiPageTitle: linked.wiki_page_title,
        published: linked.published === 1,
        playerFactionId: linked.id,
      }
    }
    const parentId = this.parentId(faction)
    let parentName: string | null = null
    if (parentId) {
      const parentMj = await this.mjFaction(parentId)
      const parentPlayer = await this.playerFactionByMjId(parentId)
      if (!parentPlayer || parentPlayer.published !== 1) throw new BadRequestException(`La faction parente « ${parentMj.nom} » doit être publiée avant cette sous-faction.`)
      parentName = parentPlayer.name
    }
    return {
      id: faction.id,
      name: faction.nom,
      description: this.playerDescription(faction),
      parentName,
      wikiPageTitle: `Faction:${faction.nom}`,
      published: false,
      playerFactionId: null,
    }
  }

  async ensurePlayerFactionForMj(id: string): Promise<unknown> {
    const existing = await this.playerFactionByMjId(id)
    if (existing) return this.playerFactionDto(existing)
    const faction = await this.mjFaction(id)
    const parentMjId = this.parentId(faction)
    let parentFactionId: string | null = null
    if (parentMjId) {
      const parentMj = await this.mjFaction(parentMjId)
      const parentPlayer = await this.playerFactionByMjId(parentMjId)
      if (!parentPlayer || parentPlayer.published !== 1) throw new BadRequestException(`La faction parente « ${parentMj.nom} » doit être publiée avant cette sous-faction.`)
      parentFactionId = parentPlayer.id
    }
    const normalized = this.normalized(faction.nom)
    const sameName = await this.db.query('SELECT id FROM pf2_player_faction WHERE normalized_name = ? LIMIT 1', [normalized]) as Array<{ id: string }>
    if (sameName[0]) throw new ConflictException(`Une faction joueur nommée « ${faction.nom} » existe déjà. Associe-la à la faction MJ au lieu de republier.`)
    const playerId = `player-mj-${id}`
    await this.db.query(
      'INSERT INTO pf2_player_faction (id, name, normalized_name, parent_faction_id, wiki_page_title, description, source_mj_faction_id, published) VALUES (?, ?, ?, ?, ?, ?, ?, 0)',
      [playerId, faction.nom, normalized, parentFactionId, `Faction:${faction.nom}`, this.playerDescription(faction), id],
    )
    return this.playerFaction(playerId)
  }

  async associateFaction(playerFactionId: string, mjFactionId: string): Promise<unknown> {
    const player = await this.playerFactionRow(playerFactionId)
    await this.mjFaction(mjFactionId)
    if (player.source_mj_faction_id && player.source_mj_faction_id !== mjFactionId) throw new ConflictException('Cette faction joueur est déjà associée à une autre faction MJ.')
    const other = await this.playerFactionByMjId(mjFactionId)
    if (other && other.id !== playerFactionId) throw new ConflictException('Cette faction MJ est déjà associée à une autre faction joueur.')
    await this.db.query('UPDATE pf2_player_faction SET source_mj_faction_id = ?, published = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [mjFactionId, playerFactionId])
    await this.markMjFactionPublished(mjFactionId)
    return this.playerFaction(playerFactionId)
  }

  async markMjFactionPublished(id: string): Promise<void> {
    const faction = await this.mjFaction(id)
    await this.persistence.saveRecord('faction', { ...faction, published: true })
  }

  async markFactionPublished(id: string): Promise<void> {
    await this.markMjFactionPublished(id)
  }

  private async characterDto(row: ProfileRow): Promise<unknown> {
    const factions = await this.db.query(
      'SELECT f.* FROM pf2_player_faction f JOIN pf2_player_character_faction r ON r.player_faction_id = f.id WHERE r.npc_id = ? AND f.published = 1 ORDER BY f.name COLLATE NOCASE',
      [row.npc_id],
    ) as PlayerFactionRow[]
    return {
      npcId: row.npc_id,
      jdrTableId: row.jdr_table_id,
      wikiPageTitle: row.wiki_page_title,
      displayName: row.display_name,
      ancestry: row.ancestry ?? '',
      characterClass: row.character_class ?? '',
      objective: row.objective ?? '',
      personality: row.personality ?? '',
      wikiPortraitFilename: row.wiki_portrait_filename,
      shortDescription: row.short_description,
      isPlayer: row.is_player === 1,
      published: row.is_published === 1,
      factions: factions.map(faction => this.playerFactionDto(faction)),
    }
  }

  private async playerFactionRow(id: string): Promise<PlayerFactionRow> {
    const rows = await this.db.query('SELECT * FROM pf2_player_faction WHERE id = ?', [id]) as PlayerFactionRow[]
    if (!rows[0]) throw new NotFoundException('Faction joueur introuvable.')
    return rows[0]
  }

  private async playerFactionByMjId(mjFactionId: string): Promise<PlayerFactionRow | null> {
    const rows = await this.db.query('SELECT * FROM pf2_player_faction WHERE source_mj_faction_id = ? LIMIT 1', [mjFactionId]) as PlayerFactionRow[]
    return rows[0] ?? null
  }

  private playerFactionDto(row: PlayerFactionRow): unknown {
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      parentFactionId: row.parent_faction_id,
      wikiPageTitle: row.wiki_page_title,
      published: row.published === 1,
      sourceMjFactionId: row.source_mj_faction_id,
    }
  }

  private playerFactionPath(faction: PlayerFactionRow, byId: Map<string, PlayerFactionRow>): string {
    const labels = [faction.name]
    const seen = new Set([faction.id])
    let parent = faction.parent_faction_id
    while (parent && !seen.has(parent)) {
      seen.add(parent)
      const current = byId.get(parent)
      if (!current) break
      labels.unshift(current.name)
      parent = current.parent_faction_id
    }
    return labels.join(' › ')
  }

  private async playerFactionAncestors(id: string): Promise<PlayerFactionRow[]> {
    const chain: PlayerFactionRow[] = []
    const seen = new Set<string>()
    let current = await this.playerFactionRow(id)
    while (!seen.has(current.id)) {
      if (current.published !== 1) throw new BadRequestException('Cette faction joueur n’est pas publiée.')
      chain.unshift(current)
      seen.add(current.id)
      if (!current.parent_faction_id) break
      current = await this.playerFactionRow(current.parent_faction_id)
    }
    return chain
  }

  private async playerFactionDescendantIds(id: string): Promise<Set<string>> {
    const rows = await this.db.query('SELECT id, parent_faction_id FROM pf2_player_faction') as Array<{ id: string; parent_faction_id: string | null }>
    const descendants = new Set<string>()
    let changed = true
    while (changed) {
      changed = false
      for (const row of rows) {
        if (row.id === id || descendants.has(row.id)) continue
        if (row.parent_faction_id === id || (row.parent_faction_id && descendants.has(row.parent_faction_id))) {
          descendants.add(row.id)
          changed = true
        }
      }
    }
    return descendants
  }

  private async mjFactions(): Promise<MjFaction[]> {
    return (await this.persistence.listRecords('faction')).flatMap(record => {
      const id = typeof record.id === 'string' ? record.id : ''
      const nom = typeof record.nom === 'string' ? record.nom.trim() : ''
      return id && nom ? [{ ...record, id, nom, description: typeof record.description === 'string' ? record.description : '' } as MjFaction] : []
    })
  }

  private async mjFaction(id: string): Promise<MjFaction> {
    const faction = await this.persistence.getRecord('faction', id)
    const nom = typeof faction?.nom === 'string' ? faction.nom.trim() : ''
    if (!faction || !nom) throw new NotFoundException('Faction MJ introuvable.')
    return { ...faction, id, nom, description: typeof faction.description === 'string' ? faction.description : '' } as MjFaction
  }

  private parentId(faction: MjFaction): string | null {
    return typeof faction.parent_id === 'string' && faction.parent_id.trim() ? faction.parent_id.trim() : null
  }

  private factionPath(faction: MjFaction, byId: Map<string, MjFaction>): string {
    const labels = [faction.nom]
    const seen = new Set([faction.id])
    let parent = this.parentId(faction)
    while (parent && !seen.has(parent)) {
      seen.add(parent)
      const current = byId.get(parent)
      if (!current) break
      labels.unshift(current.nom)
      parent = this.parentId(current)
    }
    return labels.join(' › ')
  }

  private playerDescription(faction: MjFaction): string {
    return typeof faction.description_joueurs === 'string' && faction.description_joueurs.trim() ? faction.description_joueurs.trim() : faction.description
  }

  private normalized(value: string): string {
    return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase()
  }

  private isTaggedPlayer(npc: Record<string, unknown>): boolean {
    return Array.isArray(npc.tags) && npc.tags.some(tag => typeof tag === 'string' && tag.trim().toLocaleLowerCase() === 'pj')
  }

  private shortDescription(value: unknown): string {
    const text = typeof value === 'string' ? value.trim() : ''
    if (text.length > 1000) throw new BadRequestException('La description courte est trop longue (maximum 1 000 caractères).')
    return text
  }

  private required(value: unknown, label: string): string {
    const result = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : ''
    if (!result) throw new BadRequestException(`${label} obligatoire.`)
    return result
  }
}
