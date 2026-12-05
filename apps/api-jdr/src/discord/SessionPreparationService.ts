import { LEGACY_JDR_TABLE_ID, isJdrTableId, type JdrTableId } from '../pf2-tables/JdrTables'
import { BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { DataSource } from 'typeorm'
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder } from 'discord.js'
import { PlayerCodexService } from '../pf2-mj/PlayerCodexService'
import { DiscordService } from './DiscordService'
import { DiscordCommandsService } from './DiscordCommandsService'

import { FoundryRelayService } from '../foundry/FoundryRelayService'
import { hydratePreparationCounters, normalizePreparationBody, type PrepBody } from './PreparationBody'
export type { PrepBlock, PrepStage, PrepBody } from './PreparationBody'
type PrepRow = { jdr_table_id: JdrTableId; id: string; title: string; campaign_id: string | null; scenario_id: string | null; session_id: string | null; body_json: string; revision: number; created_at: string; updated_at: string }
type Asset = { id: string; kind: 'personnage' | 'illustration'; campaignId: string; campaignTitle: string; title: string; portraitUrl: string; ascendance: string; revision: number }
const ASSET_SELECT = 'SELECT id,kind,campaign_id AS campaignId,campaign_title AS campaignTitle,title,portrait_url AS portraitUrl,ascendance,revision FROM pf2_preparation_asset'
type ContextRow = { session_id: string; channel_id: string; guild_id: string; ended_at: string | null }

@Injectable()
export class SessionPreparationService {
  constructor(
    @InjectDataSource('pf2-sqlite') private readonly db: DataSource,
    private readonly codex: PlayerCodexService,
    private readonly discord: DiscordService,
    private readonly commands: DiscordCommandsService,
    private readonly foundry: FoundryRelayService,
  ) {}

  private trim(value: unknown, label: string, max: number, required = false): string {
    if (value !== undefined && value !== null && typeof value !== 'string') throw new BadRequestException(`${label} doit être du texte.`)
    const text = (value ?? '').toString().trim()
    if ((required && !text) || text.length > max) throw new BadRequestException(`${label} invalide (maximum ${max} caractères).`)
    return text
  }
  private optionalId(value: unknown, label: string): string | null { return this.trim(value, label, 160) || null }
  private body(value: unknown): PrepBody { return normalizePreparationBody(value) }
  private dto(row: PrepRow): Record<string, unknown> { return {
    id: row.id, jdrTableId:row.jdr_table_id, title: row.title, campaignId: row.campaign_id, scenarioId: row.scenario_id,
    sessionId: row.session_id, body: hydratePreparationCounters(JSON.parse(row.body_json) as PrepBody),
    revision: row.revision, createdAt: row.created_at, updatedAt: row.updated_at,
  } }
  private table(value: string): JdrTableId { if (!isJdrTableId(value)) throw new BadRequestException('Table de JDR inconnue.'); return value }
  async list(tableId: string = LEGACY_JDR_TABLE_ID): Promise<unknown[]> {
    const rows = await this.db.query('SELECT * FROM pf2_session_preparation WHERE jdr_table_id=? ORDER BY updated_at DESC',[this.table(tableId)]) as PrepRow[]
    return rows.map(row => this.dto(row))
  }
  async get(id: string, tableId: string = LEGACY_JDR_TABLE_ID): Promise<Record<string, unknown>> {
    const rows = await this.db.query('SELECT * FROM pf2_session_preparation WHERE id=? AND jdr_table_id=?', [id,this.table(tableId)]) as PrepRow[]
    if (!rows.length) throw new NotFoundException('Préparation introuvable.')
    return this.dto(rows[0])
  }
  async listAssets(): Promise<Asset[]> {
    return this.db.query(ASSET_SELECT + ' ORDER BY campaign_title COLLATE NOCASE,title COLLATE NOCASE')
  }
  private async getAsset(id: string, kind?: string): Promise<Asset> {
    const rows = await this.db.query(ASSET_SELECT + ' WHERE id=?', [id]) as Asset[]
    if (!rows[0] || (kind && rows[0].kind !== kind)) throw new BadRequestException('Ressource partagée introuvable ou incompatible.')
    return rows[0]
  }
  async saveAsset(id: string | null, input: Record<string, unknown>): Promise<Asset> {
    const kind = input.kind
    if (kind !== 'personnage' && kind !== 'illustration') throw new BadRequestException('Type de ressource invalide.')
    const campaignId = this.trim(input.campaignId, 'Campagne', 160, true)
    const campaignTitle = this.trim(input.campaignTitle, 'Nom de campagne', 220, true)
    const title = this.trim(input.title, 'Titre', kind === 'personnage' ? 160 : 220, true)
    const portraitUrl = this.trim(input.portraitUrl, 'Image', 1200, kind === 'illustration')
    const ascendance = kind === 'personnage' ? this.trim(input.ascendance, 'Ascendance', 120) : ''
    if (portraitUrl && !/^(https:\/\/|assets\/l7r\/)/i.test(portraitUrl)) throw new BadRequestException('Image invalide.')
    if (!id) {
      id = randomUUID()
      await this.db.query('INSERT INTO pf2_preparation_asset(id,kind,campaign_id,campaign_title,title,portrait_url,ascendance) VALUES (?,?,?,?,?,?,?)', [id,kind,campaignId,campaignTitle,title,portraitUrl,ascendance])
    } else {
      const assetId = id
      await this.db.transaction(async manager => {
        const [current] = await manager.query('SELECT kind,revision FROM pf2_preparation_asset WHERE id=?', [assetId])
        if (!current || current.kind !== kind) throw new BadRequestException('Ressource introuvable ou incompatible.')
        if (current.revision !== Number(input.revision)) throw new ConflictException('Ressource modifiée ailleurs. Recharge la page.')
        await manager.query('UPDATE pf2_preparation_asset SET campaign_id=?,campaign_title=?,title=?,portrait_url=?,ascendance=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND revision=?', [campaignId,campaignTitle,title,portraitUrl,ascendance,assetId,current.revision])
      })
    }
    return this.getAsset(id)
  }
  private async validateAssets(body: PrepBody): Promise<void> {
    for (const block of body.stages.flatMap(stage => stage.blocks)) if (block.assetId) await this.getAsset(block.assetId, block.kind)
  }
  async sessions(tableId: string = LEGACY_JDR_TABLE_ID): Promise<unknown[]> {
    const rows = await this.db.query(`SELECT s.id, s.session_number, s.title, c.channel_id, c.guild_id, c.ended_at
      FROM pf2_session s LEFT JOIN pf2_session_discord_context c ON c.session_id=s.id
      WHERE s.jdr_table_id=? ORDER BY s.session_number DESC LIMIT 80`,[this.table(tableId)]) as Array<{ id: string; session_number: number; title: string; channel_id: string | null; guild_id: string | null; ended_at: string | null }>
    return rows.map(row => ({ id: row.id, number: row.session_number, title: row.title, channelName: row.channel_id ? (() => { const ch = this.discord.requestClient()?.channels.cache.get(row.channel_id); return ch && 'name' in ch ? ch.name : null })() : null, channelId: row.channel_id, guildId: row.guild_id, ended: Boolean(row.ended_at) }))
  }
  private async validateSession(id: string | null, tableId: JdrTableId): Promise<void> {
    if (!id) return
    const rows = await this.db.query('SELECT 1 FROM pf2_session WHERE id=? AND jdr_table_id=?', [id,tableId]) as unknown[]
    if (!rows.length) throw new BadRequestException('La séance sélectionnée est introuvable.')
  }
  private validateCampaignScope(tableId:JdrTableId,campaignId:string|null,scenarioId:string|null,body:PrepBody) {
    const ghostWork=(id:string|null)=>id==='season-of-ghosts'||/^season-of-ghosts-volume-[1-4]$/.test(id??'')
    if(tableId==='season-of-ghosts') {
      if(campaignId!=='season-of-ghosts'||(scenarioId&&!ghostWork(scenarioId))||body.stages.some(stage=>stage.blocks.some(block=>block.counter?.broadcast))) throw new BadRequestException('Préparation Fantômes : campagne dédiée, sans diffusion Foundry.')
    } else if(ghostWork(campaignId)||ghostWork(scenarioId)) throw new BadRequestException('Cette campagne appartient à la table Saison des Fantômes.')
  }
  async create(input: Record<string, unknown>, table: string = LEGACY_JDR_TABLE_ID): Promise<unknown> {
    const tableId=this.table(table)
    const id = randomUUID()
    const title = this.trim(input?.title, 'Titre de la préparation', 220, true)
    const campaignId = this.optionalId(input?.campaignId, 'Campagne')
    const scenarioId = this.optionalId(input?.scenarioId, 'Scénario')
    const sessionId = this.optionalId(input?.sessionId, 'Séance')
    await this.validateSession(sessionId,tableId)
    const body = this.body(input?.body ?? { stages: [], summary: '' })
    this.validateCampaignScope(tableId,campaignId,scenarioId,body)
    await this.validateAssets(body)
    await this.db.query('INSERT INTO pf2_session_preparation(id,title,campaign_id,scenario_id,session_id,body_json,jdr_table_id) VALUES (?,?,?,?,?,?,?)', [id, title, campaignId, scenarioId, sessionId, JSON.stringify(body),tableId])
    return this.get(id,tableId)
  }
  async update(id: string, input: Record<string, unknown>, table: string = LEGACY_JDR_TABLE_ID): Promise<unknown> {
    const tableId=this.table(table)
    const current = await this.get(id,tableId)
    const revision = Number(input?.revision)
    if (!Number.isInteger(revision) || revision !== current.revision) throw new ConflictException('Cette préparation a été modifiée ailleurs. Recharge la page avant de sauvegarder.')
    const title = this.trim(input.title, 'Titre', 220, true)
    const campaignId = this.optionalId(input.campaignId, 'Campagne')
    const scenarioId = this.optionalId(input.scenarioId, 'Scénario')
    const sessionId = this.optionalId(input.sessionId, 'Séance')
    await this.validateSession(sessionId,tableId)
    const body = this.body(input.body)
    this.validateCampaignScope(tableId,campaignId,scenarioId,body)
    await this.validateAssets(body)
    await this.db.transaction(async manager => {
      const rows = await manager.query('SELECT revision FROM pf2_session_preparation WHERE id=? AND jdr_table_id=?', [id,tableId]) as Array<{ revision: number }>
      if (rows[0]?.revision !== revision) throw new ConflictException('Conflit de sauvegarde. Recharge la page.')
      await manager.query(`UPDATE pf2_session_preparation SET title=?,campaign_id=?,scenario_id=?,session_id=?,body_json=?,
        revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND revision=? AND jdr_table_id=?`, [title, campaignId, scenarioId, sessionId, JSON.stringify(body), id, revision,tableId])
    })
    return this.get(id,tableId)
  }
  /**
   * Promote a temporary character to the global MJ PNJ directory.
   * Both writes occur in the SAME SQLite transaction: never leave an orphan
   * PNJ if linking it to this preparation fails. This does not publish to
   * Discord, Foundry or the player wiki.
   */
  async promoteCharacter(preparationId: string, blockId: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const expectedRevision = Number(input?.revision)
    if (!Number.isInteger(expectedRevision)) throw new BadRequestException('Révision de préparation manquante.')
    const outcome = await this.db.transaction(async manager => {
      const rows = await manager.query('SELECT * FROM pf2_session_preparation WHERE id=? AND jdr_table_id=?', [preparationId,LEGACY_JDR_TABLE_ID]) as PrepRow[]
      if (!rows.length) throw new NotFoundException('Préparation introuvable.')
      const row = rows[0]
      const body = this.body(JSON.parse(row.body_json) as unknown)
      const block = body.stages.flatMap(stage => stage.blocks).find(item => item.id === blockId && item.kind === 'personnage')
      if (!block) throw new NotFoundException('Personnage absent de la préparation.')
      // Retrying the request after a successful conversion must never
      // create a duplicate, even when the caller still has the old revision.
      if (block.npcId) return { npcId: block.npcId, created: false }
      if (row.revision !== expectedRevision) throw new ConflictException('La préparation a changé. Recharge avant de convertir ce personnage.')
      const [asset] = block.assetId ? await manager.query(ASSET_SELECT + " WHERE id=? AND kind='personnage'", [block.assetId]) as Asset[] : []
      if (block.assetId && !asset) throw new BadRequestException('Personnage partagé introuvable.')
      const name = this.trim(asset?.title ?? block.name, 'Nom du personnage', 160, true)
      const portrait = asset?.portraitUrl ?? block.portraitUrl?.trim() ?? ''
      // The permanent PNJ directory only accepts local Foundry image paths.
      if (portrait && !/^assets\/l7r\/portraits\/pnj\/[^/]+\.(?:webp|gif|png|jpe?g)$/i.test(portrait)) {
        throw new BadRequestException('Pour conserver le portrait, importe d’abord l’image avec « Choisir un portrait » (une URL externe ne suffit pas).')
      }
      const slug = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
        .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 72) || 'personnage'
      const npcId = `npc_${slug}_${randomUUID().slice(0, 8)}`
      const record = {
        id: npcId, nom: name, description: '', factions: [], tags: [], aliases: [],
        lieux: [], regions: [], evenements: [], ...(portrait ? { portrait } : {}),
        ascendance: asset?.ascendance || block.ascendance?.trim() || 'Inconnue', classe: 'Inconnue',
        role: '', roleplay: '', caractere: '', scope: 'global',
        importance: 'Secondaire', statut: 'Actif',
        // Keep scene/role notes as PRIVATE MJ notes, never as a public description.
        notes: block.text || '',
      }
      await manager.query('INSERT INTO pf2_record(kind,id,name,payload) VALUES (?,?,?,?)', ['pnj', npcId, name, JSON.stringify(record)])
      block.npcId = npcId
      delete block.assetId
      await manager.query(
        'UPDATE pf2_session_preparation SET body_json=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND revision=?',
        [JSON.stringify(body), preparationId, expectedRevision]
      )
      const updated = await manager.query('SELECT revision FROM pf2_session_preparation WHERE id=?', [preparationId]) as Array<{ revision: number }>
      if (updated[0]?.revision !== expectedRevision + 1) throw new ConflictException('La préparation a été modifiée pendant la conversion.')
      return { npcId, created: true }
    })
    return { ...outcome, preparation: await this.get(preparationId) }
  }

  async remove(id: string, tableId: string = LEGACY_JDR_TABLE_ID): Promise<{ deleted: true }> {
    await this.get(id,tableId)
    await this.db.query('DELETE FROM pf2_session_preparation WHERE id=? AND jdr_table_id=?', [id,this.table(tableId)])
    return { deleted: true }
  }
  private async channelFor(sessionId: string | null): Promise<ContextRow> {
    if (sessionId) {
      const rows = await this.db.query('SELECT c.* FROM pf2_session_discord_context c JOIN pf2_session s ON s.id=c.session_id WHERE c.session_id=? AND s.jdr_table_id=?', [sessionId,LEGACY_JDR_TABLE_ID]) as ContextRow[]
      if (!rows.length) throw new BadRequestException('Cette séance n’a pas de salon Discord mémorisé par /debut-seance.')
      if (rows[0].ended_at) throw new BadRequestException('Cette séance est terminée. Sélectionne la séance active pour partager.')
      return rows[0]
    }
    const active = await this.db.query('SELECT c.* FROM pf2_session_discord_context c JOIN pf2_session s ON s.id=c.session_id WHERE c.ended_at IS NULL AND s.jdr_table_id=? ORDER BY c.started_at DESC LIMIT 2',[LEGACY_JDR_TABLE_ID]) as ContextRow[]
    if (active.length !== 1) throw new BadRequestException('Associe cette préparation à une séance Discord active (aucune ou plusieurs séances possibles).')
    return active[0]
  }
  async publishCounters(preparationId: string, revision: unknown): Promise<{foundryId:string}> {
    const prep = await this.get(preparationId)
    if (revision !== prep.revision) throw new ConflictException('Préparation modifiée ailleurs : recharge avant de diffuser.')
    const counters = (prep.body as PrepBody).stages.flatMap(s=>s.blocks).filter(b=>b.kind==='compteur' && b.counter?.broadcast)
      .map(b=>({title:b.title,min:b.counter!.min,max:b.counter!.max,value:b.counter!.value}))
    if (!counters.length) throw new BadRequestException('Aucun compteur à diffuser.')
    return {foundryId:await this.foundry.publishPreparationCounters(counters)}
  }
  async share(preparationId: string, blockId: string): Promise<Record<string, unknown>> {
    const prep = await this.get(preparationId)
    const body = prep.body as PrepBody
    const block = body.stages.flatMap(stage => stage.blocks).find(b => b.id === blockId && (b.kind === 'personnage' || b.kind === 'illustration'))
    if (!block) throw new NotFoundException('Personnage absent de la préparation enregistrée.')
    const context = await this.channelFor(prep.sessionId as string | null)
    const client = this.discord.requestClient()
    if (!client?.isReady()) throw new ServiceUnavailableException('Bot Discord indisponible : rien n’a été publié.')
    const channel = await client.channels.fetch(context.channel_id)
    if (!channel || !('send' in channel) || typeof channel.send !== 'function') throw new BadRequestException('Salon Discord non accessible au bot.')
    const asset = block.assetId ? await this.getAsset(block.assetId, block.kind) : null
    const illustration = block.kind === 'illustration'
    const candidate = block.npcId ? await this.codex.characterCandidate(block.npcId) : null
    if (block.npcId && !candidate) throw new BadRequestException('PNJ lié introuvable.')
    const name = asset?.title ?? (illustration ? block.title : candidate?.name ?? block.name ?? '')
    const portrait = asset?.portraitUrl ?? candidate?.portrait ?? block.portraitUrl ?? ''
    if (illustration && !portrait) throw new BadRequestException('Une illustration nécessite une image.')
    if (!name) throw new BadRequestException('Nom du personnage manquant.')
    let profile: { published?: boolean; wikiPageTitle?: string } | null = null
    if (block.npcId) { try { profile = await this.codex.character(block.npcId) as typeof profile } catch { profile = null } }
    const presentation = await this.codex.createPresentation({ name, sourceNpcId: block.npcId, portraitUrl: portrait || null, showName: illustration ? true : block.showName, kind: illustration ? 'illustration' : 'character', channelId: context.channel_id, guildId: context.guild_id })
    const button = profile?.published && profile.wikiPageTitle
      ? new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Voir la fiche').setURL(this.codex.wikiPageUrl(profile.wikiPageTitle))
      : new ButtonBuilder().setStyle(ButtonStyle.Primary).setCustomId(`pf2-character:create:${presentation.id}`).setLabel(profile ? 'Publier la fiche' : 'Créer la fiche')
    const components: Array<ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>> = []
    const factions = illustration ? [] : await this.codex.playerFactionCandidates(true)
    if (!profile?.published && factions.length) {
      const options = [{ label: '(Aucune faction)', value: 'none', default: true }, ...factions.slice(0, 24).map(faction => ({ label: faction.path.slice(0, 100), value: faction.id }))]
      components.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(new StringSelectMenuBuilder().setCustomId(`pf2-character:faction:${presentation.id}`).setPlaceholder('Faction principale (facultative)').addOptions(options)))
    }
    if (!illustration) components.push(new ActionRowBuilder<ButtonBuilder>().addComponents(button))
    let file: string | null = null
    if (/^https:\/\//i.test(portrait)) file = portrait
    else if (portrait.startsWith('assets/l7r/')) {
      const relative = portrait.slice('assets/l7r/'.length)
      if (!relative || relative.split(/[\\/]/).some(part => part === '..' || part === '.')) throw new BadRequestException('Chemin de portrait interdit.')
      const root = resolve(process.env['FOUNDRY_ASSETS_ROOT'] ?? '/app/foundry-assets')
      file = resolve(root, relative)
      if (!file.startsWith(`${root}/`)) throw new BadRequestException('Chemin de portrait interdit.')
    }
    else if (portrait) throw new BadRequestException('Portrait : utiliser une URL HTTPS ou un asset Foundry.')
    let message
    try {
      message = await channel.send({ content: !illustration && block.showName === false ? '\u200b' : name, files: file ? [file] : [], components, allowedMentions: { parse: [] } })
    } catch (error) {
      throw new ServiceUnavailableException(`Partage Discord impossible : ${error instanceof Error ? error.message : String(error)}`)
    }
    try {
      await this.codex.savePresentationMessage(presentation.id, message.id, message.attachments.first()?.url ?? (portrait || null))
      if (!profile?.published && factions.length) this.commands.registerPreparedCharacterFaction(presentation.id)
    } catch (error) {
      throw new ServiceUnavailableException(`Message Discord publié (${message.url}), mais synchronisation Foundry non enregistrée : ${error instanceof Error ? error.message : String(error)}`)
    }
    return { discord: 'sent', foundry: 'queued', discordUrl: message.url, presentationId: presentation.id, channelId: context.channel_id }
  }
}
