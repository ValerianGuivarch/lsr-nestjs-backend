import { LEGACY_JDR_TABLE_ID, isJdrTableId, tableForCampaign, type JdrTableId } from '../pf2-tables/JdrTables'
import { migrateFoundryItemEdits } from '../foundry/FoundryItemEdits'
import { Injectable, Logger, OnModuleInit } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { basename, dirname, resolve } from 'node:path'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { DataSource, EntityManager } from 'typeorm'
import { PF2_PLAYER_IDENTITIES } from '../discord/Pf2PlayerIdentity'
import { enqueueSessionCoins, migrateSessionCoinAwards, type SessionCoins } from './SessionCoinAwards'

export type Pf2RecordKind = 'pnj' | 'faction' | 'lieu' | 'region' | 'evenement' | 'scenario' | 'session' | 'catalogue' | 'curation' | 'foundry-actor-cache' | 'foundry-player-level-cache' | 'geography-config' | 'rules-aide'
export type Pf2RecordScope = 'global' | 'scenario'
export type ListRecordOptions = { includeExcluded?: boolean }
export type FoundryActorCacheEntry = { uuid: string; name: string }
export type ScenarioNpcLink = { scenarioId: string; npcId: string; role: string | null; importance: string | null; sourcePage: string | null; notes: string | null }
export type ScenarioRelationTargetKind = 'lieu' | 'region' | 'faction' | 'evenement'
export type ScenarioRelation = { scenarioId: string; targetKind: ScenarioRelationTargetKind; targetId: string; role: string | null; importance: string | null; sourcePage: string | null; notes: string | null }
export type ScenarioDependencyType = 'required' | 'recommended'
export type ScenarioDependency = { scenarioId: string; dependsOnScenarioId: string; relationType: ScenarioDependencyType; source: string | null; sourcePage: string | null; notes: string | null }
export type ScenarioPackageImport = { records: Array<{ kind: Pf2RecordKind; item: Record<string, unknown> }>; npcLinks: ScenarioNpcLink[]; relations: ScenarioRelation[]; replaceRelationKinds: ScenarioRelationTargetKind[]; package: Omit<ScenarioPackage, 'importedAt' | 'updatedAt' | 'deployedVersion' | 'deployedAt'> }
export type ScenarioPackage = { scenarioId: string; packageVersion: number; status: 'available' | 'integrated' | 'deployed' | 'obsolete'; filename: string; manifest: Record<string, unknown>; deployedVersion: number | null; deployedAt: string | null; importedAt: string; updatedAt: string }
export type ScenarioDeploymentStatus = 'pending' | 'claimed' | 'success' | 'failed'
export type ScenarioDeploymentOperation = 'deploy' | 'reset'
export type ScenarioDeploymentEnqueueOptions = { operation?: ScenarioDeploymentOperation; payload?: Record<string, unknown> | null; batchId?: string | null; batchSequence?: number | null }
export type ScenarioDeployment = { id: string; scenarioId: string; packageVersion: number; status: ScenarioDeploymentStatus; operation: ScenarioDeploymentOperation; payload: Record<string, unknown> | null; batchId: string | null; batchSequence: number | null; worldId: string | null; claimedBy: string | null; claimToken: string | null; leaseExpiresAt: string | null; error: string | null; result: Record<string, unknown> | null; createdAt: string; updatedAt: string; completedAt: string | null }
export type ScenarioResetPreview = { scenarioIds: string[]; packages: number; deployments: number; scopedRecords: number; scopedRecordsByKind: Record<string, number>; preservedNpcLinks: number; preservedRelations: number }
export type ScenarioResetResult = ScenarioResetPreview

export type CatalogueEntityKind = 'meta' | 'section' | 'collection' | 'entry' | 'arc' | 'thread'
export type CatalogueEntity = { entityKind: CatalogueEntityKind; id: string; parentId: string | null; subtype: string | null; name: string | null; sortOrder: number; payload: Record<string, unknown> }
export type PlayableComponentContinuityMode = 'free' | 'soft_lock' | 'hard_lock'
export type PlayableComponent = {
  id: string
  title: string
  description: string
  estimatedSessions?: { min: number; max: number }
  continuity: { mode: PlayableComponentContinuityMode; returnToHubPossible: boolean; recommendedSameParty: boolean; notes: string }
  order: number
}
export type CampaignPlayableComponentsScenario = { scenarioId: string; description: string; playableComponents: PlayableComponent[] }
export type LibraryAsset = { id: string; path: string; filename: string; assetType: string; targetId: string | null; targetKind: string | null; role: string | null; language: string | null; variant: string | null; completeness: string | null; translationOf: string | null; associationStatus: string; associationScore: number | null; evidence: string[]; metadata: Record<string, unknown>; present: boolean; lastSeenAt: string | null; sortOrder: number }

const referenceFiles = {
  pnj: 'old/pf2_personnages.json',
  factions: 'old/pf2_factions.json',
  lieux: 'old/pf2_lieux.json',
  regions: 'old/pf2_regions.json',
  evenements: 'old/pf2_evenements.json'
} as const

type ReferenceKind = keyof typeof referenceFiles
type RecordRow = { id: string; name: string | null; payload: string }
type SessionRow = { jdr_table_id: JdrTableId; id: string; session_number: number; date: string; in_game_start_date: string; in_game_end_date: string; title: string; participants: string; long_summary_author: string | null; short_summary_author: string | null; session_xp: number; long_summary_xp: number; short_summary_xp: number; short_summary: string; discord_message_id: string | null; published: number; created_at: string; updated_at: string }
type SessionContentRow = { session_id: string; scenario_id: string; component_id: string; sort_order: number }
export type Pf2SessionContentLink = { scenarioId: string; componentId: string | null; sortOrder: number }
export type Pf2Session = { jdrTableId?: JdrTableId; id: string; sessionNumber: number; date: string; inGameStartDate: string; inGameEndDate: string; title: string; participants: string[]; longSummaryAuthor: string | null; shortSummaryAuthor: string | null; sessionXp: number; longSummaryXp: number; shortSummaryXp: number; shortSummary: string; discordMessageId: string | null; published: boolean; content?: Pf2SessionContentLink[]; createdAt: string; updatedAt: string }
export type Pf2SessionInput = { id?: unknown; sessionNumber?: unknown; date?: unknown; inGameStartDate?: unknown; inGameEndDate?: unknown; endDate?: unknown; title?: unknown; participants?: unknown; longSummaryAuthor?: unknown; shortSummaryAuthor?: unknown; sessionXp?: unknown; longSummaryXp?: unknown; shortSummaryXp?: unknown; shortSummary?: unknown; published?: unknown; content?: unknown }
export type JournalRevelation = { journalNumber: number; revealedAt: string; revealedBy: string | null; discordMessageId: string | null }
export type JournalDefinitionRecord = { number: number; title: string; content: string; dependencies: number[]; createdAt: string; updatedAt: string }
export type WikiAccountLink = { discordUserId: string; wikiUsername: string; createdAt: string; updatedAt: string }
export type Pf2PlayerIdentityRow = { discordUserId: string; playerName: string }
export type DiscordQuestRecapPart = {
  threadId: string; guildId: string; sessionDate: string; partIndex: number; messageId: string;
}
export type DiscordQuestRecapSession = { threadId: string; guildId: string; sessionDate: string }

export type DiscordQuestSnapshot = {
  id: string; title: string; completed: boolean; archived: boolean; obsolete?: boolean;
  url: string; createdAt: string;
}
export type MapQuestLink = {
  placeId: string; questId: string; legacyName: string | null;
  title: string; completed: boolean; archived: boolean; obsolete?: boolean; url: string;
}
export type ConsumedWikiLoginGrant = { discordUserId: string; wikiUsername: string }

@Injectable()
export class Pf2PersistenceService implements OnModuleInit {
  private readonly logger = new Logger(Pf2PersistenceService.name)
  readonly storageRoot = resolve(process.env['STORAGE_PATH'] ?? 'storage')
  private readonly seedRoot = resolve(process.env['PF2_DATA_ROOT'] ?? 'apps/web-misc/src/pf2-mj/data')
  private migrationBackupHandled = false
  private migrationBackupRequired = false
  /** Post-commit notifications. Discord rendering must never block or undo a successful map edit. */
  private readonly questLinkListeners = new Set<(threadIds: string[]) => Promise<void>>()

  onQuestMapLinksChanged(listener: (threadIds: string[]) => Promise<void>): () => void {
    this.questLinkListeners.add(listener)
    return () => this.questLinkListeners.delete(listener)
  }

  private notifyQuestMapLinksChanged(ids: string[]): void {
    const threadIds = [...new Set(ids.filter(id => /^\d{15,22}$/.test(id)))]
    if (!threadIds.length) return
    for (const listener of this.questLinkListeners) {
      void Promise.resolve().then(() => listener(threadIds)).catch(error =>
        this.logger.warn('Actualisation des fiches Discord impossible : ' + (error instanceof Error ? error.message : String(error))))
    }
  }

  constructor(@InjectDataSource('pf2-sqlite') private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await this.migrate()
    await this.ensureStorageDirectories()
    await this.seedCurrentData()
    await this.seedQuestMapExamples()
  }

  async health(): Promise<{ sqlite: true; database: string }> {
    await this.dataSource.query('SELECT 1')
    return { sqlite: true, database: this.dataSource.options.database as string }
  }

  async readReference(kind: ReferenceKind, options: ListRecordOptions = {}): Promise<Record<string, unknown>[]> {
    return this.listRecords(kind === 'factions' ? 'faction' : kind === 'lieux' ? 'lieu' : kind === 'regions' ? 'region' : kind === 'evenements' ? 'evenement' : 'pnj', options)
  }

  async replaceReference(kind: ReferenceKind, items: Record<string, unknown>[]): Promise<void> {
    const recordKind = kind === 'factions' ? 'faction' : kind === 'lieux' ? 'lieu' : kind === 'regions' ? 'region' : kind === 'evenements' ? 'evenement' : 'pnj'
    // A normal editor only sees global records. Preserve scenario-owned records
    // here so an import of the visible reference list never deletes hidden data.
    const scenarioOwned = (await this.listAll(recordKind)).filter((item) => this.scopeOf(item) === 'scenario')
    const merged = [...new Map([...scenarioOwned, ...items].map((item) => [this.identifier(item), item])).values()]
    await this.dataSource.transaction(async (manager) => {
      await manager.query('DELETE FROM pf2_record WHERE kind = ?', [recordKind])
      for (const item of merged) await this.upsert(recordKind, this.identifier(item), this.name(item), item, manager)
    })
  }

  async readCuration(): Promise<Record<string, unknown>> {
    return (await this.get('curation', 'user-curation')) ?? {}
  }

  async saveCuration(value: Record<string, unknown>): Promise<void> {
    await this.upsert('curation', 'user-curation', 'user-curation', value)
  }

  async saveFoundryActorCache(actors: FoundryActorCacheEntry[]): Promise<void> {
    await this.upsert('foundry-actor-cache', 'latest', 'Derniers Actors Foundry', {
      actors,
      cachedAt: new Date().toISOString()
    })
  }

  async saveFoundryPlayerLevels(levels: Array<{ uuid: string; foundryLevel: number; theoreticalLevel: number }>): Promise<void> {
    const previous = await this.readFoundryPlayerLevels()
    for (const entry of levels) previous.set(entry.uuid, { foundryLevel: entry.foundryLevel, theoreticalLevel: entry.theoreticalLevel })
    await this.upsert('foundry-player-level-cache', 'latest', 'Derniers niveaux des PJ Foundry', {
      levels: [...previous].map(([uuid, value]) => ({ uuid, ...value })),
      cachedAt: new Date().toISOString()
    })
  }

  async readFoundryPlayerLevels(): Promise<Map<string, { foundryLevel: number; theoreticalLevel: number }>> {
    const cached = await this.get('foundry-player-level-cache', 'latest')
    const result = new Map<string, { foundryLevel: number; theoreticalLevel: number }>()
    if (!Array.isArray(cached?.levels)) return result
    for (const item of cached.levels) {
      if (!this.isObject(item)) continue
      if (typeof item.uuid !== 'string' || !Number.isInteger(item.foundryLevel) || !Number.isInteger(item.theoreticalLevel)) continue
      result.set(item.uuid, { foundryLevel: item.foundryLevel as number, theoreticalLevel: item.theoreticalLevel as number })
    }
    return result
  }

  async readFoundryActorCache(): Promise<FoundryActorCacheEntry[]> {
    const cached = await this.get('foundry-actor-cache', 'latest')
    const actors = cached?.actors
    if (!Array.isArray(actors)) return []

    return actors.flatMap((actor) => {
      if (!this.isObject(actor)) return []
      const uuid = typeof actor.uuid === 'string' ? actor.uuid : ''
      const name = typeof actor.name === 'string' ? actor.name : ''
      return uuid && name ? [{ uuid, name }] : []
    })
  }

  async listJournalRevelations(): Promise<JournalRevelation[]> {
    return this.dataSource.query("SELECT journal_number AS journalNumber, revealed_at AS revealedAt, revealed_by AS revealedBy, discord_message_id AS discordMessageId FROM pf2_journal_revelation WHERE status = 'revealed' ORDER BY journal_number") as Promise<JournalRevelation[]>
  }

  async listJournalDefinitions(): Promise<JournalDefinitionRecord[]> {
    const rows = await this.dataSource.query('SELECT number, title, content, dependencies, created_at AS createdAt, updated_at AS updatedAt FROM pf2_journal ORDER BY number') as Array<{ number: number; title: string; content: string; dependencies: string; createdAt: string; updatedAt: string }>
    return rows.map(row => ({ number: Number(row.number), title: row.title, content: row.content, dependencies: this.numberList(row.dependencies), createdAt: row.createdAt, updatedAt: row.updatedAt }))
  }

  async saveJournalDefinition(input: { number: number; title: string; content: string; dependencies: number[] }): Promise<void> {
    await this.dataSource.query('INSERT INTO pf2_journal (number, title, content, dependencies, created_at, updated_at) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(number) DO UPDATE SET title = excluded.title, content = excluded.content, dependencies = excluded.dependencies, updated_at = CURRENT_TIMESTAMP', [input.number, input.title, input.content, JSON.stringify(input.dependencies)])
  }

  async deleteJournalDefinition(number: number): Promise<void> {
    await this.dataSource.transaction(async manager => {
      const revealed = await manager.query("SELECT 1 FROM pf2_journal_revelation WHERE journal_number = ? AND status = 'revealed'", [number]) as Array<{ 1: number }>
      if (revealed.length) throw new Error('Un journal déjà révélé ne peut pas être supprimé.')
      await manager.query('DELETE FROM pf2_journal WHERE number = ?', [number])
    })
  }

  /** Atomically reserves a journal before sending its one Discord publication. */
  async claimJournalReveal(journalNumber: number, revealedBy: string): Promise<'claimed' | 'revealed' | 'busy'> {
    return this.dataSource.transaction(async manager => {
      const existing = await manager.query('SELECT status FROM pf2_journal_revelation WHERE journal_number = ?', [journalNumber]) as Array<{ status: string }>
      if (existing[0]?.status === 'revealed') return 'revealed'
      if (existing[0]?.status === 'publishing') return 'busy'
      await manager.query("INSERT INTO pf2_journal_revelation (journal_number, status, revealed_by, created_at, updated_at) VALUES (?, 'publishing', ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(journal_number) DO UPDATE SET status = 'publishing', revealed_by = excluded.revealed_by, updated_at = CURRENT_TIMESTAMP", [journalNumber, revealedBy])
      return 'claimed'
    })
  }

  async completeJournalReveal(journalNumber: number, revealedBy: string, discordMessageId: string): Promise<boolean> {
    await this.dataSource.query("UPDATE pf2_journal_revelation SET status = 'revealed', revealed_at = CURRENT_TIMESTAMP, revealed_by = ?, discord_message_id = ?, updated_at = CURRENT_TIMESTAMP WHERE journal_number = ? AND status = 'publishing'", [revealedBy, discordMessageId, journalNumber])
    // TypeORM's SQLite driver does not expose a stable `changes` shape across
    // its supported versions, so verify the final persisted state explicitly.
    const rows = await this.dataSource.query("SELECT 1 FROM pf2_journal_revelation WHERE journal_number = ? AND status = 'revealed' AND revealed_by = ? AND discord_message_id = ?", [journalNumber, revealedBy, discordMessageId]) as Array<{ 1: number }>
    return rows.length === 1
  }

  async abandonJournalReveal(journalNumber: number, revealedBy: string): Promise<void> {
    await this.dataSource.query("DELETE FROM pf2_journal_revelation WHERE journal_number = ? AND status = 'publishing' AND revealed_by = ?", [journalNumber, revealedBy])
  }

  async listPlayerIdentities(): Promise<Pf2PlayerIdentityRow[]> {
    return this.dataSource.query(
      'SELECT discord_user_id AS discordUserId, player_name AS playerName FROM pf2_player_identity ORDER BY player_name COLLATE NOCASE',
    ) as Promise<Pf2PlayerIdentityRow[]>
  }

  /** Only a PJ with an explicitly associated private Discord channel receives alerts. */
  async playerPrivateDiscordChannel(discordUserId: string): Promise<string | null> {
    const rows = await this.dataSource.query(
      'SELECT c.channel_id AS channelId FROM pf2_player_character_owner o INNER JOIN pf2_player_discord_channel c ON c.npc_id=o.npc_id WHERE o.discord_user_id=? ORDER BY c.channel_id LIMIT 1',
      [discordUserId],
    ) as Array<{ channelId: string }>
    return rows[0]?.channelId ?? null
  }

  async playerIdentityName(discordId: string): Promise<string | null> {
    const rows = await this.dataSource.query(
      'SELECT player_name AS playerName FROM pf2_player_identity WHERE discord_user_id = ? LIMIT 1',
      [discordId],
    ) as Array<{ playerName: string }>
    return rows[0]?.playerName ?? null
  }

  async listWikiAccountLinks(): Promise<WikiAccountLink[]> {
    return this.dataSource.query(
      'SELECT discord_user_id AS discordUserId, wiki_username AS wikiUsername, created_at AS createdAt, updated_at AS updatedAt FROM pf2_wiki_account_link ORDER BY wiki_username COLLATE NOCASE',
    ) as Promise<WikiAccountLink[]>
  }

  async wikiAccountLink(discordUserId: string): Promise<WikiAccountLink | null> {
    const rows = await this.dataSource.query(
      'SELECT discord_user_id AS discordUserId, wiki_username AS wikiUsername, created_at AS createdAt, updated_at AS updatedAt FROM pf2_wiki_account_link WHERE discord_user_id = ? LIMIT 1',
      [discordUserId],
    ) as WikiAccountLink[]
    return rows[0] ?? null
  }

  async saveWikiAccountLink(discordUserId: string, wikiUsername: string): Promise<WikiAccountLink> {
    const discordId = discordUserId.trim()
    const username = wikiUsername.trim()
    if (!/^\d{5,30}$/.test(discordId)) throw new Error('ID Discord invalide.')
    if (!username) throw new Error('Nom de compte MediaWiki obligatoire.')

    const collision = await this.dataSource.query(
      'SELECT discord_user_id AS discordUserId FROM pf2_wiki_account_link WHERE wiki_username = ? COLLATE NOCASE AND discord_user_id <> ? LIMIT 1',
      [username, discordId],
    ) as Array<{ discordUserId: string }>
    if (collision.length) throw new Error('Ce compte MediaWiki est déjà associé à un autre compte Discord.')

    await this.dataSource.query(
      'INSERT INTO pf2_wiki_account_link (discord_user_id, wiki_username, created_at, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(discord_user_id) DO UPDATE SET wiki_username = excluded.wiki_username, updated_at = CURRENT_TIMESTAMP',
      [discordId, username],
    )
    return (await this.wikiAccountLink(discordId))!
  }

  /** Second-table onboarding may add an account, never replace a shared identity. */
  async addWikiAccountLink(discordUserId: string, wikiUsername: string): Promise<WikiAccountLink> {
    const discordId=discordUserId.trim()
    const username=wikiUsername.trim()
    if (!/^\d{5,30}$/.test(discordId) || !username) throw new Error('Identité Discord/Wiki invalide.')
    await this.dataSource.query('INSERT INTO pf2_wiki_account_link(discord_user_id,wiki_username) VALUES (?,?) ON CONFLICT(discord_user_id) DO NOTHING',[discordId,username])
    const link=await this.wikiAccountLink(discordId)
    if (!link || link.wikiUsername.toLowerCase()!==username.toLowerCase()) throw new Error('Ce membre possède déjà un autre compte Wiki. Modification globale refusée.')
    return link
  }

  async deleteWikiAccountLink(discordUserId: string): Promise<boolean> {
    const current = await this.wikiAccountLink(discordUserId)
    if (!current) return false
    await this.dataSource.transaction(async manager => {
      await manager.query('DELETE FROM pf2_wiki_login_grant WHERE discord_user_id = ?', [discordUserId])
      await manager.query('DELETE FROM pf2_wiki_account_link WHERE discord_user_id = ?', [discordUserId])
    })
    return true
  }

  async createWikiLoginGrant(discordUserId: string, ttlSeconds = 180): Promise<string> {
    const link = await this.wikiAccountLink(discordUserId)
    if (!link) throw new Error('Aucun compte MediaWiki n’est associé à ce compte Discord.')

    const grant = randomBytes(32).toString('base64url')
    const grantHash = createHash('sha256').update(grant).digest('hex')
    const ttl = Math.max(30, Math.min(600, Math.trunc(ttlSeconds)))
    const expiresAtMs = Date.now() + ttl * 1000

    await this.dataSource.transaction(async manager => {
      await manager.query(
        'DELETE FROM pf2_wiki_login_grant WHERE consumed_at IS NOT NULL OR expires_at_ms < ?',
        [Date.now()],
      )
      await manager.query(
        'INSERT INTO pf2_wiki_login_grant (grant_hash, discord_user_id, wiki_username, expires_at_ms, created_at) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)',
        [grantHash, link.discordUserId, link.wikiUsername, expiresAtMs],
      )
    })
    return grant
  }

  async consumeWikiLoginGrant(grant: string): Promise<ConsumedWikiLoginGrant | null> {
    const raw = grant.trim()
    if (!raw || raw.length > 256) return null
    const grantHash = createHash('sha256').update(raw).digest('hex')

    return this.dataSource.transaction(async manager => {
      const rows = await manager.query(
        `SELECT g.discord_user_id AS discordUserId, g.wiki_username AS wikiUsername, g.expires_at_ms AS expiresAtMs
         FROM pf2_wiki_login_grant g
         JOIN pf2_wiki_account_link a
           ON a.discord_user_id = g.discord_user_id
          AND a.wiki_username = g.wiki_username COLLATE NOCASE
         WHERE g.grant_hash = ? AND g.consumed_at IS NULL
         LIMIT 1`,
        [grantHash],
      ) as Array<{ discordUserId: string; wikiUsername: string; expiresAtMs: number }>

      const row = rows[0]
      if (!row || Number(row.expiresAtMs) < Date.now()) {
        if (row) await manager.query('DELETE FROM pf2_wiki_login_grant WHERE grant_hash = ?', [grantHash])
        return null
      }

      await manager.query(
        'UPDATE pf2_wiki_login_grant SET consumed_at = CURRENT_TIMESTAMP WHERE grant_hash = ? AND consumed_at IS NULL',
        [grantHash],
      )
      return { discordUserId: row.discordUserId, wikiUsername: row.wikiUsername }
    })
  }

  async saveDiscordQuestSnapshots(quests: DiscordQuestSnapshot[]): Promise<void> {
    // Incomplete/failed fetches must NEVER mark missing threads as completed or
    // delete old rows. Idempotent upsert touches only returned threads.
    await this.dataSource.transaction(async manager => {
      for (const quest of quests) {
        if (!/^\d{15,22}$/.test(quest.id) || !quest.title.trim() || quest.title.length > 300) {
          throw new Error('Quête Discord invalide.')
        }
        await manager.query(
          `INSERT INTO pf2_discord_quest (thread_id, title, completed, archived, obsolete, url, discord_created_at, synced_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
           ON CONFLICT(thread_id) DO UPDATE SET title=excluded.title, completed=excluded.completed,
           archived=excluded.archived, obsolete=excluded.obsolete, url=excluded.url, synced_at=CURRENT_TIMESTAMP`,
          [quest.id, quest.title, quest.completed ? 1 : 0, quest.archived ? 1 : 0, quest.obsolete ? 1 : 0, quest.url, quest.createdAt],
        )
      }
    })
  }

  async listDiscordQuests(): Promise<Array<DiscordQuestSnapshot & { syncedAt: string }>> {
    const rows = await this.dataSource.query(
      'SELECT thread_id AS id, title, completed, archived, url, discord_created_at AS createdAt, synced_at AS syncedAt FROM pf2_discord_quest WHERE obsolete = 0 ORDER BY completed, title',
    ) as Array<{ id: string; title: string; completed: number; archived: number; url: string; createdAt: string; syncedAt: string }>
    return rows.map(row => ({ ...row, completed: row.completed === 1, archived: row.archived === 1 }))
  }

  async listMapQuestLinks(): Promise<MapQuestLink[]> {
    const rows = await this.dataSource.query(
      `SELECT l.place_id AS placeId, l.thread_id AS questId, l.legacy_name AS legacyName,
        q.title, q.completed, q.archived, q.obsolete, q.url FROM pf2_map_place_quest l
        INNER JOIN pf2_discord_quest q ON q.thread_id = l.thread_id
        ORDER BY l.place_id, q.title`,
    ) as Array<Omit<MapQuestLink, 'completed'|'archived'|'obsolete'> & {completed: number; archived: number; obsolete: number}>
    return rows.map(row => ({ ...row, completed: row.completed === 1, archived: row.archived === 1, obsolete: row.obsolete === 1 }))
  }

  /** Persisted projection of Discord 👍/🔒 users, keyed by quest, user and emoji.
   * Discord remains authoritative; this table is repaired by full reconciliation. */
  async listDiscordQuestVotes(): Promise<Array<{ threadId: string; userId: string; emoji: '👍' | '🔒' }>> {
    return this.dataSource.query(
      'SELECT thread_id AS threadId, user_id AS userId, emoji FROM pf2_discord_quest_vote ORDER BY thread_id, emoji, user_id',
    )
  }

  async setDiscordQuestVote(threadId: string, userId: string, emoji: '👍' | '🔒', added: boolean): Promise<boolean> {
    if (!threadId || !userId || (emoji !== '👍' && emoji !== '🔒')) throw new Error('Vote Discord invalide.')
    const exists = await this.dataSource.query(
      'SELECT 1 FROM pf2_discord_quest_vote WHERE thread_id=? AND user_id=? AND emoji=?',
      [threadId, userId, emoji],
    ) as Array<unknown>
    if (added) {
      if (exists.length) return false
      await this.dataSource.query(
        'INSERT OR IGNORE INTO pf2_discord_quest_vote (thread_id,user_id,emoji) VALUES (?,?,?)',
        [threadId, userId, emoji],
      )
    } else {
      if (!exists.length) return false
      await this.dataSource.query(
        'DELETE FROM pf2_discord_quest_vote WHERE thread_id=? AND user_id=? AND emoji=?',
        [threadId, userId, emoji],
      )
    }
    return true
  }

  /** Reconcile only differences, atomically. A failed Discord read must never
   * call this function, preserving the last successful projection. */
  async reconcileDiscordQuestVotes(
    entries: Array<{ threadId: string; userId: string; emoji: '👍' | '🔒' }>,
  ): Promise<{ added: number; removed: number; unchanged: number }> {
    return this.dataSource.transaction(async manager => {
      const current = await manager.query('SELECT thread_id AS threadId, user_id AS userId, emoji FROM pf2_discord_quest_vote') as typeof entries
      const key = (entry: typeof entries[number]) => JSON.stringify([entry.threadId, entry.userId, entry.emoji])
      const old = new Map(current.map(entry => [key(entry), entry]))
      const next = new Map(entries.map(entry => [key(entry), entry]))
      let added = 0
      let removed = 0
      for (const [id, entry] of old) {
        if (next.has(id)) continue
        await manager.query('DELETE FROM pf2_discord_quest_vote WHERE thread_id=? AND user_id=? AND emoji=?',
          [entry.threadId, entry.userId, entry.emoji])
        removed++
      }
      for (const [id, entry] of next) {
        if (old.has(id)) continue
        await manager.query('INSERT INTO pf2_discord_quest_vote (thread_id,user_id,emoji) VALUES (?,?,?)',
          [entry.threadId, entry.userId, entry.emoji])
        added++
      }
      return { added, removed, unchanged: next.size - added }
    })
  }

  /** The launcher is a forum post, not a quest. Quest cards remain bot-owned across restarts. */
  async questRecapParts(threadId: string): Promise<DiscordQuestRecapPart[]> {
    return this.dataSource.query(
      'SELECT thread_id AS threadId, guild_id AS guildId, session_date AS sessionDate, part_index AS partIndex, message_id AS messageId FROM pf2_discord_quest_recap WHERE thread_id=? ORDER BY part_index',
      [threadId],
    )
  }

  async upcomingQuestRecapSessions(todayParis: string): Promise<DiscordQuestRecapSession[]> {
    return this.dataSource.query(
      'SELECT DISTINCT thread_id AS threadId, guild_id AS guildId, session_date AS sessionDate FROM pf2_discord_quest_recap WHERE session_date >= ? ORDER BY session_date, thread_id',
      [todayParis],
    )
  }

  async saveQuestRecapPart(record: DiscordQuestRecapPart): Promise<void> {
    await this.dataSource.query(
      'INSERT INTO pf2_discord_quest_recap (thread_id, guild_id, session_date, part_index, message_id) VALUES (?, ?, ?, ?, ?) ON CONFLICT(thread_id, part_index) DO UPDATE SET guild_id=excluded.guild_id, session_date=excluded.session_date, message_id=excluded.message_id',
      [record.threadId, record.guildId, record.sessionDate, record.partIndex, record.messageId],
    )
  }

  /** Replace all tracked parts as a unit after fresh Discord messages were
   * sent successfully. The expected IDs guard against stale concurrent writes. */
  async replaceQuestRecapParts(
    threadId: string, expectedMessageIds: string[], replacement: DiscordQuestRecapPart[],
  ): Promise<void> {
    if (!replacement.length || replacement.some((part, index) =>
      part.threadId !== threadId || part.partIndex !== index || !part.messageId)) {
      throw new Error('Parties de récapitulatif de remplacement invalides.')
    }
    await this.dataSource.transaction(async manager => {
      const current = await manager.query(
        'SELECT message_id AS messageId FROM pf2_discord_quest_recap WHERE thread_id=? ORDER BY part_index',
        [threadId],
      ) as Array<{ messageId: string }>
      if (current.map(part => part.messageId).join('\n') !== expectedMessageIds.join('\n')) {
        throw new Error('Le récapitulatif public a changé entre la prévisualisation et la republication.')
      }
      await manager.query('DELETE FROM pf2_discord_quest_recap WHERE thread_id=?', [threadId])
      for (const part of replacement) {
        await manager.query(
          'INSERT INTO pf2_discord_quest_recap (thread_id,guild_id,session_date,part_index,message_id) VALUES (?,?,?,?,?)',
          [part.threadId, part.guildId, part.sessionDate, part.partIndex, part.messageId],
        )
      }
    })
  }

  async questUi(threadId: string): Promise<{ threadId: string; kind: 'launcher' | 'quest'; description: string; icon: string; iconPending: boolean } | null> {
    const rows = await this.dataSource.query(
      'SELECT thread_id AS threadId, kind, description, icon, icon_pending AS iconPending FROM pf2_quest_ui WHERE thread_id=?', [threadId],
    ) as Array<{ threadId: string; kind: 'launcher' | 'quest'; description: string; icon: string; iconPending: number }>
    return rows[0] ? { ...rows[0], iconPending: rows[0].iconPending === 1 } : null
  }

  /** Atomically accept only the first non-👍 Unicode reaction on a new quest. */
  async claimQuestIcon(threadId: string, emoji: string): Promise<boolean> {
    if (!/^\d{15,22}$/.test(threadId) || !emoji || emoji.length > 20) return false
    const token = randomUUID()
    // One atomic conditional UPDATE; no transaction on the shared sqlite3 connection.
    // The token distinguishes two simultaneous reactions even when emojis are equal.
    await this.dataSource.query(
      "UPDATE pf2_quest_ui SET icon=?, icon_pending=0, icon_claim_token=? WHERE thread_id=? AND kind='quest' AND icon_pending=1",
      [emoji, token, threadId],
    )
    const rows = await this.dataSource.query(
      "SELECT icon_claim_token AS claimToken FROM pf2_quest_ui WHERE thread_id=?", [threadId],
    ) as Array<{ claimToken: string }>
    return rows[0]?.claimToken === token
  }

  /** Manual override from /changer-icone-quete: unlocked for any PJ in bot-owned quest threads. */
  async replaceQuestIcon(threadId: string, emoji: string): Promise<void> {
    if (!/^\d{15,22}$/.test(threadId) || !emoji || emoji.length > 32) {
      throw new Error('Identifiant ou icône de quête invalide.')
    }
    const ui = await this.questUi(threadId)
    if (ui?.kind !== 'quest') throw new Error('Cette quête n’est pas gérée par le bot.')
    await this.dataSource.query(
      "UPDATE pf2_quest_ui SET icon=?, icon_pending=0 WHERE thread_id=? AND kind='quest'",
      [emoji, threadId],
    )
  }

  async questLauncherId(): Promise<string | null> {
    const rows = await this.dataSource.query(
      "SELECT thread_id AS threadId FROM pf2_quest_ui WHERE kind='launcher' ORDER BY created_at LIMIT 1",
    ) as Array<{ threadId: string }>
    return rows[0]?.threadId ?? null
  }

  async saveQuestUi(threadId: string, kind: 'launcher' | 'quest', description: string, iconPending = false): Promise<void> {
    await this.dataSource.query(
      `INSERT INTO pf2_quest_ui (thread_id, kind, description, icon_pending) VALUES (?, ?, ?, ?)
       ON CONFLICT(thread_id) DO UPDATE SET description=excluded.description`,
      [threadId, kind, description, iconPending ? 1 : 0],
    )
  }

  async updateQuestUiDescription(threadId: string, description: string): Promise<void> {
    const result = await this.dataSource.query(
      "UPDATE pf2_quest_ui SET description=? WHERE thread_id=? AND kind='quest'", [description, threadId],
    )
    if (!result || !(await this.questUi(threadId))) throw new Error('Fiche de quête inconnue.')
  }

  async questUiPlaces(threadId: string): Promise<Array<{ id: string; name: string }>> {
    const records = await this.listRecords('lieu')
    return records.flatMap(record => {
      if (record.map_visible !== true || typeof record.id !== 'string' || typeof record.nom !== 'string') return []
      return [{ id: record.id, name: record.nom }]
    }).sort((a, b) => a.name.localeCompare(b.name, 'fr'))
  }

  async questUiLinkedPlaceIds(threadId: string): Promise<string[]> {
    const rows = await this.dataSource.query('SELECT place_id AS placeId FROM pf2_map_place_quest WHERE thread_id=?', [threadId]) as Array<{ placeId: string }>
    return rows.map(row => row.placeId)
  }

  async changeQuestUiPlaces(threadId: string, ids: string[], action: 'add' | 'remove'): Promise<void> {
    if (!/^\d{15,22}$/.test(threadId) || ids.length > 25 || new Set(ids).size !== ids.length) throw new Error('Sélection invalide.')
    const available = new Set((await this.questUiPlaces(threadId)).map(place => place.id))
    if (ids.some(id => !available.has(id))) throw new Error('Lieu cartographique inconnu.')
    if (!(await this.questUi(threadId))) throw new Error('Cette quête n’est pas gérée par le bot.')
    await this.dataSource.transaction(async manager => {
      if (action === 'add') {
        for (const id of ids) await manager.query(
          'INSERT OR IGNORE INTO pf2_map_place_quest (place_id, thread_id, legacy_name) VALUES (?, ?, NULL)',
          [id, threadId],
        )
      } else {
        for (const id of ids) await manager.query(
          'DELETE FROM pf2_map_place_quest WHERE place_id=? AND thread_id=?', [id, threadId],
        )
      }
    })
  }

  async setMapQuestLinks(placeId: string, ids: string[]): Promise<void> {
    const priorIds = (await this.dataSource.query(
      'SELECT thread_id AS threadId FROM pf2_map_place_quest WHERE place_id=?', [placeId],
    ) as Array<{threadId: string}>).map(link => link.threadId)
    if (ids.length > 30 || new Set(ids).size !== ids.length || ids.some(id => !/^\d{15,22}$/.test(id))) {
      throw new Error('Liste de quêtes Discord invalide.')
    }
    await this.dataSource.transaction(async manager => {
      const found = await manager.query(
        "SELECT payload FROM pf2_record WHERE kind='lieu' AND id=?", [placeId],
      ) as Array<{payload: string}>
      if (!found.length || JSON.parse(found[0].payload).map_kind !== 'quest') {
        throw new Error('Lieu de quête introuvable.')
      }
      if (ids.length) {
        const exists = await manager.query(
          `SELECT thread_id FROM pf2_discord_quest WHERE thread_id IN (${ids.map(() => '?').join(',')})`, ids,
        ) as Array<{ thread_id: string }>
        if (exists.length !== ids.length) throw new Error('Quête Discord introuvable dans le catalogue synchronisé.')
      }
      // An explicit save from the new selector replaces obsolete manual names.
      // The one-time reconciliation writes legacy_name directly into SQLite,
      // preserving unresolved historical labels until the user reviews them.
      await manager.query('DELETE FROM pf2_map_place_quest WHERE place_id=?', [placeId])
      for (const id of ids) await manager.query(
        'INSERT INTO pf2_map_place_quest (place_id, thread_id, legacy_name) VALUES (?, ?, NULL)',
        [placeId, id],
      )
      const record = JSON.parse(found[0].payload) as Record<string, unknown>
      await manager.query(
        "UPDATE pf2_record SET payload=?, updated_at=CURRENT_TIMESTAMP WHERE kind='lieu' AND id=?",
        [JSON.stringify({ ...record, map_quest_names: [], map_quest_name: '' }), placeId],
      )
    })
    this.notifyQuestMapLinksChanged([...priorIds, ...ids])
  }

  async clearMapQuestLinks(placeId: string): Promise<void> {
    const priorIds = (await this.dataSource.query(
      'SELECT thread_id AS threadId FROM pf2_map_place_quest WHERE place_id=?', [placeId],
    ) as Array<{threadId: string}>).map(link => link.threadId)
    await this.dataSource.query('DELETE FROM pf2_map_place_quest WHERE place_id=?', [placeId])
    this.notifyQuestMapLinksChanged(priorIds)
  }

  async updateCommunityMapPlace(id: string, patch: Record<string, unknown> | null): Promise<void> {
    const priorIds = (await this.dataSource.query(
      'SELECT thread_id AS threadId FROM pf2_map_place_quest WHERE place_id=?', [id],
    ) as Array<{threadId: string}>).map(link => link.threadId)
    await this.dataSource.transaction(async manager => {
      const rows = await manager.query(
        "SELECT payload FROM pf2_record WHERE kind='lieu' AND id=?", [id],
      ) as Array<{payload: string}>
      if (!rows.length) throw new Error('Lieu introuvable.')
      const record = JSON.parse(rows[0].payload) as Record<string, unknown>
      if (record.map_origin !== 'pj') throw new Error('Seuls les lieux ajoutés par les PJ sont modifiables depuis la carte PJ.')
      if (patch === null) {
        await manager.query('DELETE FROM pf2_map_place_quest WHERE place_id=?', [id])
        await manager.query("DELETE FROM pf2_record WHERE kind='lieu' AND id=?", [id])
      } else {
        const next = { ...record, ...patch }
        await manager.query("UPDATE pf2_record SET name=?,payload=?,updated_at=CURRENT_TIMESTAMP WHERE kind='lieu' AND id=?",
          [next.nom, JSON.stringify(next), id])
      }
    })
    this.notifyQuestMapLinksChanged(priorIds)
  }

  async listRecords(kind: Pf2RecordKind, options: ListRecordOptions = {}): Promise<Record<string, unknown>[]> {
    const records = await this.listAll(kind)
    if (options.includeExcluded) return records
    const excluded = await this.excludedScenarioOwners()
    return records.filter((record) => this.scopeOf(record) !== 'scenario' || !excluded.has(this.ownerScenarioIdOf(record)))
  }
  async getRecord(kind: Pf2RecordKind, id: string): Promise<Record<string, unknown> | null> { return this.get(kind, id) }
  async saveRecord(kind: Pf2RecordKind, item: Record<string, unknown>): Promise<void> { await this.upsert(kind, this.identifier(item), this.name(item), item) }

  async replaceScenarioNpcLinks(scenarioId: string, links: ScenarioNpcLink[]): Promise<void> {
    await this.dataSource.transaction(async manager => {
      await manager.query('DELETE FROM pf2_scenario_npc WHERE scenario_id = ?', [scenarioId])
      for (const link of links) await manager.query(
        'INSERT INTO pf2_scenario_npc (scenario_id, npc_id, role, importance, source_page, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)',
        [scenarioId, link.npcId, link.role, link.importance, link.sourcePage, link.notes]
      )
    })
  }

  async listScenarioNpcLinks(scenarioId: string): Promise<ScenarioNpcLink[]> {
    return this.dataSource.query('SELECT scenario_id AS scenarioId, npc_id AS npcId, role, importance, source_page AS sourcePage, notes FROM pf2_scenario_npc WHERE scenario_id = ? ORDER BY importance DESC, npc_id', [scenarioId]) as Promise<ScenarioNpcLink[]>
  }

  async listNpcScenarioLinks(npcId: string): Promise<ScenarioNpcLink[]> {
    return this.dataSource.query('SELECT scenario_id AS scenarioId, npc_id AS npcId, role, importance, source_page AS sourcePage, notes FROM pf2_scenario_npc WHERE npc_id = ? ORDER BY scenario_id', [npcId]) as Promise<ScenarioNpcLink[]>
  }

  /**
   * Read scenario links for a PNJ directory in one query.  The association
   * table remains the single source of truth: callers must not persist a
   * duplicate "transverse" flag alongside these links.
   */
  async listNpcScenarioLinksForNpcs(npcIds: string[]): Promise<ScenarioNpcLink[]> {
    const ids = [...new Set(npcIds.filter(Boolean))]
    if (!ids.length) return []
    const placeholders = ids.map(() => '?').join(',')
    return this.dataSource.query(
      `SELECT scenario_id AS scenarioId, npc_id AS npcId, role, importance, source_page AS sourcePage, notes
       FROM pf2_scenario_npc WHERE npc_id IN (${placeholders}) ORDER BY npc_id, scenario_id`,
      ids
    ) as Promise<ScenarioNpcLink[]>
  }

  async replaceScenarioRelations(scenarioId: string, relations: ScenarioRelation[]): Promise<void> {
    await this.dataSource.transaction(async manager => {
      for (const relation of relations) {
        if (relation.scenarioId !== scenarioId) throw new Error('Relation de scénario incohérente.')
        const records = await manager.query('SELECT 1 FROM pf2_record WHERE kind = ? AND id = ?', [relation.targetKind, relation.targetId]) as Array<{ 1: number }>
        if (!records.length) throw new Error(`${relation.targetKind} inconnu : ${relation.targetId}.`)
      }
      await manager.query('DELETE FROM pf2_scenario_relation WHERE scenario_id = ?', [scenarioId])
      for (const relation of relations) await manager.query(
        'INSERT INTO pf2_scenario_relation (scenario_id, target_kind, target_id, role, importance, source_page, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)',
        [scenarioId, relation.targetKind, relation.targetId, relation.role, relation.importance, relation.sourcePage, relation.notes]
      )
    })
  }

  async importScenarioPackageAtomically(input: ScenarioPackageImport): Promise<void> {
    await this.dataSource.transaction(async manager => {
      for (const record of input.records) await this.upsert(record.kind, this.identifier(record.item), this.name(record.item), record.item, manager)
      for (const relation of input.relations) {
        const records = await manager.query('SELECT 1 FROM pf2_record WHERE kind = ? AND id = ?', [relation.targetKind, relation.targetId]) as Array<{ 1: number }>
        if (!records.length) throw new Error(`${relation.targetKind} inconnu : ${relation.targetId}.`)
      }
      await manager.query('DELETE FROM pf2_scenario_npc WHERE scenario_id = ?', [input.package.scenarioId])
      for (const link of input.npcLinks) await manager.query('INSERT INTO pf2_scenario_npc (scenario_id, npc_id, role, importance, source_page, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)', [link.scenarioId, link.npcId, link.role, link.importance, link.sourcePage, link.notes])
      if (input.replaceRelationKinds.length) {
        await manager.query(`DELETE FROM pf2_scenario_relation WHERE scenario_id = ? AND target_kind IN (${input.replaceRelationKinds.map(() => '?').join(',')})`, [input.package.scenarioId, ...input.replaceRelationKinds])
        for (const relation of input.relations) await manager.query('INSERT INTO pf2_scenario_relation (scenario_id, target_kind, target_id, role, importance, source_page, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)', [relation.scenarioId, relation.targetKind, relation.targetId, relation.role, relation.importance, relation.sourcePage, relation.notes])
      }
      await manager.query("INSERT INTO pf2_scenario_package (scenario_id, package_version, status, filename, manifest, imported_at, updated_at) VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(scenario_id) DO UPDATE SET package_version = excluded.package_version, status = CASE WHEN pf2_scenario_package.deployed_version IS NOT NULL AND pf2_scenario_package.deployed_version <> excluded.package_version THEN 'obsolete' ELSE excluded.status END, filename = excluded.filename, manifest = excluded.manifest, updated_at = CURRENT_TIMESTAMP", [input.package.scenarioId, input.package.packageVersion, input.package.status, input.package.filename, JSON.stringify(input.package.manifest)])
    })
  }

  async listScenarioRelations(scenarioId: string): Promise<ScenarioRelation[]> {
    return this.dataSource.query('SELECT scenario_id AS scenarioId, target_kind AS targetKind, target_id AS targetId, role, importance, source_page AS sourcePage, notes FROM pf2_scenario_relation WHERE scenario_id = ? ORDER BY target_kind, importance DESC, target_id', [scenarioId]) as Promise<ScenarioRelation[]>
  }

  async replaceScenarioDependencies(scenarioId: string, links: ScenarioDependency[]): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await manager.query('DELETE FROM pf2_scenario_dependency WHERE scenario_id = ?', [scenarioId])
      for (const link of links) {
        if (link.scenarioId !== scenarioId) throw new Error(`Dépendance incohérente : ${link.scenarioId} au lieu de ${scenarioId}.`)
        if (link.dependsOnScenarioId === scenarioId) throw new Error('Un scénario ne peut pas dépendre de lui-même.')
        await manager.query(
          'INSERT INTO pf2_scenario_dependency (scenario_id, depends_on_scenario_id, relation_type, source, source_page, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)',
          [scenarioId, link.dependsOnScenarioId, link.relationType, link.source, link.sourcePage, link.notes]
        )
      }
    })
  }

  async listScenarioDependencies(scenarioId: string): Promise<ScenarioDependency[]> {
    return this.dataSource.query(
      'SELECT scenario_id AS scenarioId, depends_on_scenario_id AS dependsOnScenarioId, relation_type AS relationType, source, source_page AS sourcePage, notes FROM pf2_scenario_dependency WHERE scenario_id = ? ORDER BY CASE relation_type WHEN \'required\' THEN 0 ELSE 1 END, depends_on_scenario_id',
      [scenarioId]
    ) as Promise<ScenarioDependency[]>
  }

  async listScenarioDependents(scenarioId: string): Promise<ScenarioDependency[]> {
    return this.dataSource.query(
      'SELECT scenario_id AS scenarioId, depends_on_scenario_id AS dependsOnScenarioId, relation_type AS relationType, source, source_page AS sourcePage, notes FROM pf2_scenario_dependency WHERE depends_on_scenario_id = ? ORDER BY CASE relation_type WHEN \'required\' THEN 0 ELSE 1 END, scenario_id',
      [scenarioId]
    ) as Promise<ScenarioDependency[]>
  }

  async saveScenarioPackage(input: Omit<ScenarioPackage, 'importedAt' | 'updatedAt'>): Promise<void> {
    await this.dataSource.query(
      'INSERT INTO pf2_scenario_package (scenario_id, package_version, status, filename, manifest, deployed_version, deployed_at, imported_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(scenario_id) DO UPDATE SET package_version = excluded.package_version, status = excluded.status, filename = excluded.filename, manifest = excluded.manifest, deployed_version = excluded.deployed_version, deployed_at = excluded.deployed_at, updated_at = CURRENT_TIMESTAMP',
      [input.scenarioId, input.packageVersion, input.status, input.filename, JSON.stringify(input.manifest), input.deployedVersion, input.deployedAt]
    )
  }

  async getScenarioPackage(scenarioId: string): Promise<ScenarioPackage | null> {
    const rows = await this.dataSource.query('SELECT scenario_id, package_version, status, filename, manifest, deployed_version, deployed_at, imported_at, updated_at FROM pf2_scenario_package WHERE scenario_id = ?', [scenarioId]) as Array<{ scenario_id: string; package_version: number; status: ScenarioPackage['status']; filename: string; manifest: string; deployed_version: number | null; deployed_at: string | null; imported_at: string; updated_at: string }>
    const row = rows[0]
    return row ? { scenarioId: row.scenario_id, packageVersion: row.package_version, status: row.status, filename: row.filename, manifest: this.object(JSON.parse(row.manifest)), deployedVersion: row.deployed_version === null ? null : Number(row.deployed_version), deployedAt: row.deployed_at, importedAt: row.imported_at, updatedAt: row.updated_at } : null
  }

  async enqueueScenarioDeployment(scenarioId: string, packageVersion: number, options: ScenarioDeploymentEnqueueOptions = {}): Promise<ScenarioDeployment> {
    const operation: ScenarioDeploymentOperation = options.operation ?? 'deploy'
    const payload = options.payload ?? null
    const batchId = options.batchId ?? null
    const batchSequence = options.batchSequence ?? null
    return this.dataSource.transaction(async (manager) => {
      const rows = await manager.query('SELECT * FROM pf2_scenario_deployment WHERE scenario_id = ? AND package_version = ?', [scenarioId, packageVersion]) as Array<Record<string, unknown>>
      const existing = rows[0]
      const reusableReset = operation === 'reset'
      if (existing && String(existing.status) !== 'failed' && !reusableReset) return this.deployment(existing)
      if (existing) {
        await manager.query("UPDATE pf2_scenario_deployment SET status = 'pending', operation = ?, payload = ?, batch_id = ?, batch_sequence = ?, world_id = NULL, claimed_by = NULL, claim_token = NULL, lease_expires_at = NULL, error = NULL, result = NULL, completed_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [operation, payload ? JSON.stringify(payload) : null, batchId, batchSequence, existing.id])
        return this.deployment((await manager.query('SELECT * FROM pf2_scenario_deployment WHERE id = ?', [existing.id]) as Array<Record<string, unknown>>)[0])
      }
      const id = randomUUID()
      await manager.query("INSERT INTO pf2_scenario_deployment (id, scenario_id, package_version, status, operation, payload, batch_id, batch_sequence, created_at, updated_at) VALUES (?, ?, ?, 'pending', ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)", [id, scenarioId, packageVersion, operation, payload ? JSON.stringify(payload) : null, batchId, batchSequence])
      return this.deployment((await manager.query('SELECT * FROM pf2_scenario_deployment WHERE id = ?', [id]) as Array<Record<string, unknown>>)[0])
    })
  }

  async claimScenarioDeployment(worldId: string, claimedBy: string, leaseMs = 120_000): Promise<ScenarioDeployment | null> {
    const now = new Date().toISOString()
    await this.dataSource.query("UPDATE pf2_scenario_deployment SET status = 'pending', world_id = NULL, claimed_by = NULL, claim_token = NULL, lease_expires_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE status = 'claimed' AND lease_expires_at IS NOT NULL AND lease_expires_at <= ?", [now])
    const token = randomUUID()
    const leaseExpiresAt = new Date(Date.now() + leaseMs).toISOString()
    // One UPDATE selects and claims the oldest pending row. The status guard
    // makes this safe when two GM clients poll the same SQLite database.
    await this.dataSource.query("UPDATE pf2_scenario_deployment SET status = 'claimed', world_id = ?, claimed_by = ?, claim_token = ?, lease_expires_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = (SELECT id FROM pf2_scenario_deployment WHERE status = 'pending' ORDER BY created_at, id LIMIT 1) AND status = 'pending'", [worldId, claimedBy, token, leaseExpiresAt])
    const rows = await this.dataSource.query('SELECT * FROM pf2_scenario_deployment WHERE claim_token = ?', [token]) as Array<Record<string, unknown>>
    return rows[0] ? this.deployment(rows[0]) : null
  }

  async getScenarioDeployment(id: string): Promise<ScenarioDeployment | null> {
    const rows = await this.dataSource.query('SELECT * FROM pf2_scenario_deployment WHERE id = ?', [id]) as Array<Record<string, unknown>>
    return rows[0] ? this.deployment(rows[0]) : null
  }

  async getLatestScenarioDeployment(scenarioId: string): Promise<ScenarioDeployment | null> {
    const rows = await this.dataSource.query('SELECT * FROM pf2_scenario_deployment WHERE scenario_id = ? ORDER BY created_at DESC, id DESC LIMIT 1', [scenarioId]) as Array<Record<string, unknown>>
    return rows[0] ? this.deployment(rows[0]) : null
  }

  async getLatestSuccessfulScenarioDeployment(scenarioId: string): Promise<ScenarioDeployment | null> {
    const rows = await this.dataSource.query("SELECT * FROM pf2_scenario_deployment WHERE scenario_id = ? AND status = 'success' AND operation = 'deploy' ORDER BY completed_at DESC, created_at DESC, id DESC LIMIT 1", [scenarioId]) as Array<Record<string, unknown>>
    return rows[0] ? this.deployment(rows[0]) : null
  }

  async sharedNpcIdsForScenarioReset(scenarioIds: string[], resetScopeIds: string[] = scenarioIds): Promise<string[]> {
    if (!scenarioIds.length) return []
    const placeholders = scenarioIds.map(() => '?').join(',')
    const rows = await this.dataSource.query(`SELECT scenario_id, npc_id FROM pf2_scenario_npc WHERE npc_id IN (SELECT DISTINCT npc_id FROM pf2_scenario_npc WHERE scenario_id IN (${placeholders}))`, scenarioIds) as Array<{ scenario_id: string; npc_id: string }>
    const scope = new Set(resetScopeIds)
    const shared = new Set<string>()
    for (const row of rows) if (!scope.has(row.scenario_id)) shared.add(row.npc_id)
    return [...shared].sort()
  }

  async previewScenarioApplicationReset(scenarioIds: string[]): Promise<ScenarioResetPreview> {
    const ids = [...new Set(scenarioIds.filter(Boolean))]
    if (!ids.length) return { scenarioIds: [], packages: 0, deployments: 0, scopedRecords: 0, scopedRecordsByKind: {}, preservedNpcLinks: 0, preservedRelations: 0 }
    const placeholders = ids.map(() => '?').join(',')
    const packageRows = await this.dataSource.query(`SELECT COUNT(*) AS count FROM pf2_scenario_package WHERE scenario_id IN (${placeholders})`, ids) as Array<{ count: number }>
    const deploymentRows = await this.dataSource.query(`SELECT COUNT(*) AS count FROM pf2_scenario_deployment WHERE scenario_id IN (${placeholders})`, ids) as Array<{ count: number }>
    const npcRows = await this.dataSource.query(`SELECT COUNT(*) AS count FROM pf2_scenario_npc WHERE scenario_id IN (${placeholders})`, ids) as Array<{ count: number }>
    const relationRows = await this.dataSource.query(`SELECT COUNT(*) AS count FROM pf2_scenario_relation WHERE scenario_id IN (${placeholders})`, ids) as Array<{ count: number }>
    const byKind: Record<string, number> = {}
    let scopedRecords = 0
    for (const kind of ['pnj', 'lieu', 'region', 'faction', 'evenement'] as Pf2RecordKind[]) {
      for (const record of await this.listAll(kind)) {
        if (this.scopeOf(record) !== 'scenario' || !ids.includes(this.ownerScenarioIdOf(record))) continue
        scopedRecords += 1
        byKind[kind] = (byKind[kind] ?? 0) + 1
      }
    }
    return { scenarioIds: ids, packages: Number(packageRows[0]?.count ?? 0), deployments: Number(deploymentRows[0]?.count ?? 0), scopedRecords, scopedRecordsByKind: byKind, preservedNpcLinks: Number(npcRows[0]?.count ?? 0), preservedRelations: Number(relationRows[0]?.count ?? 0) }
  }

  async clearScenarioPreparationStatus(scenarioId: string): Promise<void> {
    const curation = await this.readCuration()
    const byId = this.object(curation.byId)
    const entries = this.object(curation.entries)
    for (const source of [byId, entries]) {
      const entry = this.object(source[scenarioId])
      delete entry.preparationStatus
      delete entry.progress
      if (Object.keys(entry).length) source[scenarioId] = entry
      else delete source[scenarioId]
    }
    curation.byId = byId
    if (Object.keys(entries).length) curation.entries = entries
    for (const key of ['progressByCampaign', 'progressByScenario']) {
      const legacy = this.object(curation[key])
      delete legacy[scenarioId]
      curation[key] = legacy
    }
    await this.saveCuration(curation)
  }

  async resetScenarioApplicationState(scenarioId: string, resetScopeIds: string[] = [scenarioId], deleteDeploymentHistory = true): Promise<ScenarioResetResult> {
    const preview = await this.previewScenarioApplicationReset([scenarioId])
    const scopeIds = [...new Set([scenarioId, ...resetScopeIds].filter(Boolean))]
    const scopePlaceholders = scopeIds.map(() => '?').join(',')
    const owned: Array<{ kind: Pf2RecordKind; id: string }> = []
    for (const kind of ['pnj', 'lieu', 'region', 'faction', 'evenement'] as Pf2RecordKind[]) {
      for (const record of await this.listAll(kind)) {
        if (this.scopeOf(record) === 'scenario' && this.ownerScenarioIdOf(record) === scenarioId) owned.push({ kind, id: this.identifier(record) })
      }
    }
    await this.dataSource.transaction(async manager => {
      for (const item of owned) {
        let usedOutsideScope = false
        if (item.kind === 'pnj') {
          const outside = await manager.query(`SELECT 1 FROM pf2_scenario_npc WHERE npc_id = ? AND scenario_id NOT IN (${scopePlaceholders}) LIMIT 1`, [item.id, ...scopeIds]) as unknown[]
          usedOutsideScope = outside.length > 0
        } else if (['lieu','region','faction','evenement'].includes(item.kind)) {
          const outside = await manager.query(`SELECT 1 FROM pf2_scenario_relation WHERE target_kind = ? AND target_id = ? AND scenario_id NOT IN (${scopePlaceholders}) LIMIT 1`, [item.kind, item.id, ...scopeIds]) as unknown[]
          usedOutsideScope = outside.length > 0
        }
        if (usedOutsideScope) continue
        if (item.kind === 'pnj') await manager.query('DELETE FROM pf2_scenario_npc WHERE npc_id = ?', [item.id])
        if (['lieu','region','faction','evenement'].includes(item.kind)) await manager.query('DELETE FROM pf2_scenario_relation WHERE target_kind = ? AND target_id = ?', [item.kind, item.id])
        await manager.query('DELETE FROM pf2_record WHERE kind = ? AND id = ?', [item.kind, item.id])
      }
      await manager.query('DELETE FROM pf2_scenario_package WHERE scenario_id = ?', [scenarioId])
      if (deleteDeploymentHistory) await manager.query('DELETE FROM pf2_scenario_deployment WHERE scenario_id = ?', [scenarioId])
    })
    await this.clearScenarioPreparationStatus(scenarioId)
    return preview
  }

  async finishScenarioDeployment(id: string, claimToken: string, result: Record<string, unknown>): Promise<ScenarioDeployment> {
    return this.dataSource.transaction(async (manager) => {
      const row = (await manager.query('SELECT * FROM pf2_scenario_deployment WHERE id = ?', [id]) as Array<Record<string, unknown>>)[0]
      if (!row || String(row.status) !== 'claimed' || String(row.claim_token) !== claimToken) throw new Error('Demande de déploiement introuvable ou lease expiré.')
      const success = result.success === true
      const error = success ? null : this.deploymentError(result)
      await manager.query("UPDATE pf2_scenario_deployment SET status = ?, error = ?, result = ?, completed_at = CURRENT_TIMESTAMP, lease_expires_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [success ? 'success' : 'failed', error, JSON.stringify(result), id])
      if (success && String(row.operation ?? 'deploy') === 'deploy') await manager.query("UPDATE pf2_scenario_package SET deployed_version = ?, deployed_at = CURRENT_TIMESTAMP, status = CASE WHEN package_version = ? THEN 'deployed' ELSE 'obsolete' END, updated_at = CURRENT_TIMESTAMP WHERE scenario_id = ?", [Number(row.package_version), Number(row.package_version), String(row.scenario_id)])
      if (success && String(row.operation ?? 'deploy') === 'reset') await manager.query("UPDATE pf2_scenario_package SET deployed_version = NULL, deployed_at = NULL, status = 'integrated', updated_at = CURRENT_TIMESTAMP WHERE scenario_id = ?", [String(row.scenario_id)])
      if (!success && row.batch_id) {
        await manager.query("UPDATE pf2_scenario_deployment SET status = 'failed', error = ?, completed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE batch_id = ? AND status = 'pending' AND COALESCE(batch_sequence, 0) > COALESCE(?, 0)", [`Lot interrompu après l'échec de ${String(row.scenario_id)}.`, String(row.batch_id), Number(row.batch_sequence ?? 0)])
      }
      return this.deployment((await manager.query('SELECT * FROM pf2_scenario_deployment WHERE id = ?', [id]) as Array<Record<string, unknown>>)[0])
    })
  }

  async catalogueEntityCount(): Promise<number> {
    const rows = await this.dataSource.query('SELECT COUNT(*) AS count FROM pf2_catalogue_entity') as Array<{ count: number }>
    return Number(rows[0]?.count ?? 0)
  }

  async readCatalogueSnapshot(): Promise<Record<string, unknown>> {
    const rows = await this.dataSource.query('SELECT entity_kind, id, parent_id, subtype, name, sort_order, payload FROM pf2_catalogue_entity ORDER BY entity_kind, sort_order, id') as Array<{ entity_kind: CatalogueEntityKind; id: string; parent_id: string | null; subtype: string | null; name: string | null; sort_order: number; payload: string }>
    const metaRow = rows.find((row) => row.entity_kind === 'meta' && row.id === 'canonical')
    const metaPayload = metaRow ? this.object(JSON.parse(metaRow.payload)) : {}
    const byKind = (kind: CatalogueEntityKind) => rows.filter((row) => row.entity_kind === kind).sort((a, b) => a.sort_order - b.sort_order || a.id.localeCompare(b.id)).map((row) => this.object(JSON.parse(row.payload)))
    const assets = (await this.listLibraryAssets()).filter((asset) => asset.assetType !== 'zip')
    return {
      ...this.object(metaPayload.extras),
      schemaVersion: Number(metaPayload.schemaVersion ?? 2),
      meta: this.object(metaPayload.meta),
      files: assets.map((asset) => this.assetToCatalogueFile(asset)),
      entries: byKind('entry'),
      collections: byKind('collection'),
      arcs: byKind('arc'),
      sections: byKind('section'),
      narrativeThreads: byKind('thread'),
      ...(metaPayload.reconciliation ? { reconciliation: metaPayload.reconciliation } : {})
    }
  }

  async replaceCatalogueSnapshot(value: Record<string, unknown>): Promise<void> {
    const snapshot = this.object(value)
    const rows: CatalogueEntity[] = []
    const push = (entityKind: CatalogueEntityKind, raw: unknown, index: number, parentId: string | null = null, subtype: string | null = null) => {
      if (!this.isObject(raw)) return
      const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `${entityKind}-${index + 1}`
      const name = this.catalogueEntityName(raw)
      rows.push({ entityKind, id, parentId, subtype, name, sortOrder: index, payload: raw })
    }
    const managedKeys = new Set(['schemaVersion', 'meta', 'files', 'entries', 'collections', 'arcs', 'sections', 'narrativeThreads', 'reconciliation'])
    const extras = Object.fromEntries(Object.entries(snapshot).filter(([key]) => !managedKeys.has(key)))
    rows.push({ entityKind: 'meta', id: 'canonical', parentId: null, subtype: null, name: 'Catalogue PF2', sortOrder: 0, payload: { schemaVersion: Number(snapshot.schemaVersion ?? 2), meta: this.object(snapshot.meta), reconciliation: snapshot.reconciliation ?? null, extras } })
    const sections = Array.isArray(snapshot.sections) ? snapshot.sections : []
    sections.forEach((item, index) => push('section', item, index))
    const collections = Array.isArray(snapshot.collections) ? snapshot.collections : []
    collections.forEach((item, index) => {
      const row = this.isObject(item) ? item : {}
      push('collection', row, index, typeof row.parentId === 'string' ? row.parentId : null, typeof row.kind === 'string' ? row.kind : null)
    })
    const entries = Array.isArray(snapshot.entries) ? snapshot.entries : []
    entries.forEach((item, index) => {
      const row = this.isObject(item) ? item : {}
      push('entry', row, index, typeof row.collectionId === 'string' ? row.collectionId : null, typeof row.kind === 'string' ? row.kind : null)
    })
    const arcs = Array.isArray(snapshot.arcs) ? snapshot.arcs : []
    arcs.forEach((item, index) => push('arc', item, index))
    const threads = Array.isArray(snapshot.narrativeThreads) ? snapshot.narrativeThreads : []
    threads.forEach((item, index) => push('thread', item, index))
    const files = Array.isArray(snapshot.files) ? snapshot.files : []
    const assets = files.flatMap((item, index) => this.catalogueFileToAsset(item, index))

    await this.dataSource.transaction(async (manager) => {
      await manager.query('DELETE FROM pf2_catalogue_entity')
      await manager.query("DELETE FROM pf2_library_asset WHERE asset_type <> 'zip'")
      for (const row of rows) await manager.query(
        'INSERT INTO pf2_catalogue_entity (entity_kind, id, parent_id, subtype, name, sort_order, payload, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)',
        [row.entityKind, row.id, row.parentId, row.subtype, row.name, row.sortOrder, JSON.stringify(row.payload)]
      )
      for (const asset of assets) await this.upsertLibraryAsset(asset, manager)
    })
  }

  async getCatalogueEntity(id: string): Promise<Record<string, unknown> | null> {
    const rows = await this.dataSource.query("SELECT payload FROM pf2_catalogue_entity WHERE id = ? AND entity_kind IN ('entry','collection') ORDER BY CASE entity_kind WHEN 'entry' THEN 0 ELSE 1 END LIMIT 1", [id]) as Array<{ payload: string }>
    return rows[0] ? this.object(JSON.parse(rows[0].payload)) : null
  }

  async listCatalogueEntries(): Promise<Record<string, unknown>[]> {
    const rows = await this.dataSource.query("SELECT payload FROM pf2_catalogue_entity WHERE entity_kind = 'entry' ORDER BY sort_order, id") as Array<{ payload: string }>
    return rows.map((row) => this.object(JSON.parse(row.payload)))
  }

  /** Replaces only the narrative decomposition of one catalogue entry. */
  async replacePlayableComponents(scenarioId: string, playableComponents: PlayableComponent[]): Promise<Record<string, unknown>> {
    return this.dataSource.transaction(async (manager) => {
      const rows = await manager.query("SELECT payload FROM pf2_catalogue_entity WHERE entity_kind = 'entry' AND id = ?", [scenarioId]) as Array<{ payload: string }>
      if (!rows[0]) throw new Error(`Scénario introuvable : ${scenarioId}.`)
      const entry = this.object(JSON.parse(rows[0].payload))
      const next = { ...entry, playableComponents }
      await manager.query("UPDATE pf2_catalogue_entity SET payload = ?, updated_at = CURRENT_TIMESTAMP WHERE entity_kind = 'entry' AND id = ?", [JSON.stringify(next), scenarioId])
      return next
    })
  }

  /** Updates only specified playable parts of a campaign, while preserving all other catalogue metadata. */
  async replaceCampaignPlayableComponents(campaignId: string, scenarios: CampaignPlayableComponentsScenario[], campaignDescription?: string): Promise<Record<string, unknown>> {
    return this.dataSource.transaction(async (manager) => {
      const rows = await manager.query("SELECT payload FROM pf2_catalogue_entity WHERE entity_kind = 'entry' AND id = ?", [campaignId]) as Array<{ payload: string }>
      if (!rows[0]) throw new Error(`Campagne introuvable : ${campaignId}.`)
      const campaign = this.object(JSON.parse(rows[0].payload))
      if (campaign.kind !== 'campaign') throw new Error(`${campaignId} n’est pas une campagne.`)
      const replacements = new Map(scenarios.map((scenario) => [scenario.scenarioId, scenario]))
      const parts = Array.isArray(campaign.parts) ? campaign.parts : []
      const nextParts = parts.map((rawPart) => {
        const part = this.object(rawPart)
        const replacement = replacements.get(typeof part.id === 'string' ? part.id : '')
        return replacement ? { ...part, synopsis: replacement.description, playableComponents: replacement.playableComponents } : part
      })
      // An omitted description preserves existing data for old campaign JSON files.
      const next = { ...campaign, ...(campaignDescription === undefined ? {} : { synopsis: campaignDescription }), parts: nextParts }
      await manager.query("UPDATE pf2_catalogue_entity SET payload = ?, updated_at = CURRENT_TIMESTAMP WHERE entity_kind = 'entry' AND id = ?", [JSON.stringify(next), campaignId])
      return next
    })
  }

  async readGeographyConfig(): Promise<Record<string, unknown>> {
    return (await this.get('geography-config', 'canonical')) ?? { aliases: {}, parents: {} }
  }

  async saveGeographyConfig(value: Record<string, unknown>): Promise<void> {
    await this.upsert('geography-config', 'canonical', 'Géographie PF2', value)
  }

  async readAbsalomOverlay(): Promise<Record<string, unknown> | null> {
    return this.get('geography-config', 'absalom-overlay')
  }

  async saveAbsalomOverlay(value: Record<string, unknown>): Promise<void> {
    await this.upsert('geography-config', 'absalom-overlay', 'Calage du plan d’Absalom', value)
  }

  async readPointesableOverlay(): Promise<Record<string, unknown> | null> {
    return this.get('geography-config', 'pointesable-overlay')
  }

  async savePointesableOverlay(value: Record<string, unknown>): Promise<void> {
    await this.upsert('geography-config', 'pointesable-overlay', 'Calage du plan de Pointe-Sable', value)
  }

  async updatePublishedPlaceFavorite(id: string, important: boolean): Promise<void> {
    // A targeted update avoids replacing the whole places reference from a public request.
    const rows = await this.dataSource.query(
      "SELECT payload FROM pf2_record WHERE kind = 'lieu' AND id = ?", [id],
    ) as Array<{ payload: string }>
    if (!rows.length) throw new Error('Lieu introuvable.')
    const place = this.object(JSON.parse(rows[0].payload))
    if (place.map_visible !== true) throw new Error('Ce lieu n’est pas publié.')
    if (place.map_kind === 'quest') throw new Error('Un lieu de quête ne peut pas être converti en favori.')
    const lat = Number(place.map_latitude), lng = Number(place.map_longitude)
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      throw new Error('Ce lieu n’a pas de coordonnées valides.')
    }
    await this.dataSource.query(
      "UPDATE pf2_record SET payload = json_set(payload, '$.map_important', json(?)), updated_at = CURRENT_TIMESTAMP WHERE kind = 'lieu' AND id = ? AND json_extract(payload, '$.map_visible') = 1",
      [important ? 'true' : 'false', id],
    )
  }


  async manageQuestPlace(id: string, action: 'convert' | 'delete' | 'set-quests', questNames?: string[]): Promise<void> {
    const place = await this.getRecord('lieu', id)
    if (!place || place.map_kind !== 'quest') throw new Error('Lieu de quête introuvable.')
    if (action === 'set-quests') {
      if (!questNames?.length) throw new Error('Au moins une quête est obligatoire.')
      await this.saveRecord('lieu', { ...place, map_quest_name: questNames[0], map_quest_names: questNames })
      await this.clearMapQuestLinks(id)
    } else if (action === 'convert') {
      await this.saveRecord('lieu', { ...place, map_kind: 'normal', map_quest_name: '', map_quest_names: [], map_important: false })
      await this.clearMapQuestLinks(id)
    } else {
      await this.clearMapQuestLinks(id)
      await this.dataSource.query(
        "DELETE FROM pf2_record WHERE kind = 'lieu' AND id = ? AND json_extract(payload, '$.map_kind') = 'quest'", [id],
      )
    }
  }

  // Runs after the initial record seeds, not during table migrations: on a new
  // database the default places must be imported before the example quest is added.
  private async seedQuestMapExamples(): Promise<void> {
    await this.applyMigration('038-map-quest-sites-and-examples', async manager => {
      const records = await manager.query(
        "SELECT id, payload FROM pf2_record WHERE kind = 'lieu'",
      ) as Array<{ id: string; payload: string }>
      for (const row of records) {
        const place = this.object(JSON.parse(row.payload))
        const label = String(place.nom ?? '').toLocaleLowerCase('fr')
        if (place.map_visible !== true || place.map_kind === 'quest' || place.map_important !== true) continue
        if (!label.includes('ruines') || !label.includes('azlant')) continue
        await manager.query(
          "UPDATE pf2_record SET payload = ?, updated_at = CURRENT_TIMESTAMP WHERE kind = 'lieu' AND id = ?",
          [JSON.stringify({ ...place, map_kind: 'quest', map_quest_name: String(place.nom ?? ''), map_important: false }), row.id],
        )
      }

      // An existing published Grand Lodge remains an ordinary place. Only its
      // small, zoom-dependent label gains the shared favorite highlight.
      await manager.query(
        "UPDATE pf2_map_visibility_override SET important = 1, updated_at = CURRENT_TIMESTAMP WHERE label = 'Grand Lodge' AND visibility = 'visible'",
      )

      const id = 'quest-demande-pointesable'
      const exists = await manager.query(
        "SELECT 1 FROM pf2_record WHERE kind = 'lieu' AND id = ?", [id],
      ) as unknown[]
      if (!exists.length) {
        const item = {
          id, nom: 'La demande de Pointe-Sable', type: 'Lieu de quête', statut: 'Actif',
          map_kind: 'quest', map_quest_name: 'La demande de Pointe-Sable',
          map_visible: true, map_important: false,
          map_latitude: 44.09723, map_longitude: -27.16403,
          map_icon: 'pin', map_text: '',
        }
        await manager.query(
          "INSERT INTO pf2_record (kind, id, name, payload) VALUES ('lieu', ?, ?, ?)",
          [id, item.nom, JSON.stringify(item)],
        )
      }
    })
  }

  async listMapVisibilityOverrides(): Promise<Array<{ sourceKey: string; category: string; label: string; sourceFid: number | null; visibility: 'visible' | 'hidden'; publicLabel: string; publicText: string; mjText: string; important: boolean; updatedAt: string }>> {
    const rows = await this.dataSource.query('SELECT source_key, category, label, source_fid, visibility, public_label, public_text, mj_text, important, updated_at FROM pf2_map_visibility_override ORDER BY category, label COLLATE NOCASE') as Array<Record<string, unknown>>
    return rows.map(row => ({
      sourceKey: String(row.source_key),
      category: String(row.category),
      label: String(row.label),
      sourceFid: row.source_fid === null || row.source_fid === undefined ? null : Number(row.source_fid),
      visibility: row.visibility === 'hidden' ? 'hidden' : 'visible',
      publicLabel: typeof row.public_label === 'string' ? row.public_label : '',
      publicText: typeof row.public_text === 'string' ? row.public_text : '',
      mjText: typeof row.mj_text === 'string' ? row.mj_text : '',
      important: Number(row.important) === 1,
      updatedAt: typeof row.updated_at === 'string' ? row.updated_at : '',
    }))
  }

  async upsertMapVisibilityOverride(input: { sourceKey: string; category: string; label: string; sourceFid?: number | null; visibility: 'visible' | 'hidden'; publicLabel?: string; publicText?: string; mjText?: string; important?: boolean }): Promise<void> {
    await this.dataSource.query(
      `INSERT INTO pf2_map_visibility_override (source_key, category, label, source_fid, visibility, public_label, public_text, mj_text, important)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(source_key) DO UPDATE SET category = excluded.category, label = excluded.label, source_fid = excluded.source_fid, visibility = excluded.visibility, public_label = excluded.public_label, public_text = excluded.public_text, mj_text = excluded.mj_text, important = excluded.important, updated_at = CURRENT_TIMESTAMP`,
      [input.sourceKey, input.category, input.label, input.sourceFid ?? null, input.visibility, input.publicLabel ?? '', input.publicText ?? '', input.mjText ?? '', input.important ? 1 : 0],
    )
  }

  async deleteMapVisibilityOverride(sourceKey: string): Promise<void> {
    await this.dataSource.query('DELETE FROM pf2_map_visibility_override WHERE source_key = ?', [sourceKey])
  }

  async replaceScannedZipAssets(bundles: Array<{ id: string; filename: string; path: string; targetId: string | null; scope: string; associationStatus: string; associationScore: number | null; evidence: string[] }>, scannedAt: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await manager.query("UPDATE pf2_library_asset SET present = 0, updated_at = CURRENT_TIMESTAMP WHERE asset_type = 'zip'")
      for (const [index, bundle] of bundles.entries()) await this.upsertLibraryAsset({
        id: bundle.id, path: bundle.path, filename: bundle.filename, assetType: 'zip', targetId: bundle.targetId, targetKind: null,
        role: 'resource', language: null, variant: null, completeness: null, translationOf: null,
        associationStatus: bundle.associationStatus, associationScore: bundle.associationScore, evidence: bundle.evidence,
        metadata: { scope: bundle.scope }, present: true, lastSeenAt: scannedAt, sortOrder: index
      }, manager)
    })
  }

  async listLibraryAssets(): Promise<LibraryAsset[]> {
    const rows = await this.dataSource.query('SELECT id, path, filename, asset_type, target_id, target_kind, role, language, variant, completeness, translation_of, association_status, association_score, evidence, metadata, present, last_seen_at, sort_order FROM pf2_library_asset ORDER BY sort_order, path') as Array<Record<string, unknown>>
    return rows.map((row) => ({
      id: String(row.id), path: String(row.path), filename: String(row.filename), assetType: String(row.asset_type),
      targetId: typeof row.target_id === 'string' ? row.target_id : null, targetKind: typeof row.target_kind === 'string' ? row.target_kind : null,
      role: typeof row.role === 'string' ? row.role : null, language: typeof row.language === 'string' ? row.language : null,
      variant: typeof row.variant === 'string' ? row.variant : null, completeness: typeof row.completeness === 'string' ? row.completeness : null,
      translationOf: typeof row.translation_of === 'string' ? row.translation_of : null, associationStatus: String(row.association_status ?? 'unassociated'),
      associationScore: typeof row.association_score === 'number' ? row.association_score : row.association_score === null || row.association_score === undefined ? null : Number(row.association_score),
      evidence: this.stringArrayJson(row.evidence), metadata: this.objectJson(row.metadata), present: Number(row.present) !== 0,
      lastSeenAt: typeof row.last_seen_at === 'string' ? row.last_seen_at : null, sortOrder: Number(row.sort_order ?? 0)
    }))
  }

  async listSessions(tableId: JdrTableId = LEGACY_JDR_TABLE_ID): Promise<Pf2Session[]> {
    if (!isJdrTableId(tableId)) throw new Error('Table de JDR inconnue.')
    const rows = await this.dataSource.query('SELECT id, jdr_table_id, session_number, date, in_game_start_date, in_game_end_date, title, participants, long_summary_author, short_summary_author, session_xp, long_summary_xp, short_summary_xp, short_summary, discord_message_id, published, created_at, updated_at FROM pf2_session WHERE jdr_table_id = ? ORDER BY session_number ASC', [tableId]) as SessionRow[]
    return this.attachSessionContent(rows.map((row) => this.session(row)))
  }

  async getSession(id: string, tableId: JdrTableId = LEGACY_JDR_TABLE_ID): Promise<Pf2Session | null> {
    if (!isJdrTableId(tableId)) throw new Error('Table de JDR inconnue.')
    const rows = await this.dataSource.query('SELECT id, jdr_table_id, session_number, date, in_game_start_date, in_game_end_date, title, participants, long_summary_author, short_summary_author, session_xp, long_summary_xp, short_summary_xp, short_summary, discord_message_id, published, created_at, updated_at FROM pf2_session WHERE id = ? AND jdr_table_id = ?', [id, tableId]) as SessionRow[]
    if (!rows[0]) return null
    return (await this.attachSessionContent([this.session(rows[0])]))[0] ?? null
  }

  previewSessionUpdate(current: Pf2Session, input: Pf2SessionInput): Pf2Session {
    return { ...current, ...this.sessionInput(input, current) }
  }

  async createSession(input: Pf2SessionInput, tableId: JdrTableId = LEGACY_JDR_TABLE_ID): Promise<Pf2Session> {
    if (!isJdrTableId(tableId)) throw new Error('Table de JDR inconnue.')
    const id = input.id === undefined ? randomUUID() : this.requiredSessionId(input.id)
    const session = this.sessionInput(input)
    await this.assertSessionCharacters(tableId, session)
    const content = await this.sessionContentInput(input.content, [], tableId)
    await this.assertAvailableSessionNumber(session.sessionNumber, tableId)
    await this.dataSource.transaction(async (manager) => {
      await manager.query('INSERT INTO pf2_session (id, jdr_table_id, session_number, date, in_game_start_date, in_game_end_date, title, participants, long_summary_author, short_summary_author, session_xp, long_summary_xp, short_summary_xp, short_summary, published, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)', [id, tableId, session.sessionNumber, session.date, session.inGameStartDate, session.inGameEndDate, session.title, JSON.stringify(session.participants), session.longSummaryAuthor, session.shortSummaryAuthor, session.sessionXp, session.longSummaryXp, session.shortSummaryXp, session.shortSummary, session.published ? 1 : 0])
      await this.replaceSessionContent(id, content, manager)
    })
    const created = await this.getSession(id, tableId)
    if (!created) throw new Error('La séance créée est introuvable.')
    return created
  }

  async updateSession(id: string, input: Pf2SessionInput, tableId: JdrTableId = LEGACY_JDR_TABLE_ID): Promise<Pf2Session | null> {
    const current = await this.getSession(this.requiredSessionId(id), tableId)
    if (!current) return null
    const session = this.sessionInput(input, current)
    await this.assertSessionCharacters(tableId, session)
    const content = await this.sessionContentInput(input.content, current.content ?? [], tableId)
    await this.assertAvailableSessionNumber(session.sessionNumber, tableId, current.id)
    await this.dataSource.transaction(async (manager) => {
      await manager.query('UPDATE pf2_session SET session_number = ?, date = ?, in_game_start_date = ?, in_game_end_date = ?, title = ?, participants = ?, long_summary_author = ?, short_summary_author = ?, session_xp = ?, long_summary_xp = ?, short_summary_xp = ?, short_summary = ?, published = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [session.sessionNumber, session.date, session.inGameStartDate, session.inGameEndDate, session.title, JSON.stringify(session.participants), session.longSummaryAuthor, session.shortSummaryAuthor, session.sessionXp, session.longSummaryXp, session.shortSummaryXp, session.shortSummary, session.published ? 1 : 0, current.id])
      await this.replaceSessionContent(current.id, content, manager)
    })
    return this.getSession(current.id, tableId)
  }

  /** Atomic start/finish for the actorless table; no legacy reward outbox. */
  async ghostsPlanning(): Promise<{date:string;guildId:string;channelId:string}|null> {
    const rows = await this.dataSource.query('SELECT planned_date AS date,guild_id AS guildId,channel_id AS channelId FROM pf2_ghosts_planning WHERE id=1')
    return rows[0] ?? null
  }

  async setGhostsPlanning(date: string, guildId: string, channelId: string): Promise<void> {
    const today = new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris'}).format(new Date())
    const parsed = new Date(date+'T00:00:00Z')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0,10)!==date || date<today || !guildId || !channelId) throw new Error('Date ou contexte de planification invalide.')
    await this.dataSource.query('INSERT INTO pf2_ghosts_planning(id,planned_date,guild_id,channel_id) VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET planned_date=excluded.planned_date,guild_id=excluded.guild_id,channel_id=excluded.channel_id,updated_at=CURRENT_TIMESTAMP',[date,guildId,channelId])
  }

  async startGhostsSession(input: Pf2SessionInput, channelId: string, guildId: string): Promise<Pf2Session> {
    const tableId = 'season-of-ghosts'
    const id = this.requiredSessionId(input.id)
    if (!channelId || !guildId) throw new Error('Salon Discord absent.')
    await this.dataSource.transaction(async manager => {
      const active = await manager.query('SELECT 1 FROM pf2_session_discord_context c JOIN pf2_session s ON s.id=c.session_id WHERE s.jdr_table_id=? AND c.ended_at IS NULL', [tableId]) as unknown[]
      if (active.length) throw new Error('Une séance est déjà active pour cette table.')
      const rows = await manager.query('SELECT COALESCE(MAX(session_number),0)+1 AS next FROM pf2_session WHERE jdr_table_id=?', [tableId]) as Array<{next:number}>
      const session = this.sessionInput({ ...input, sessionNumber: rows[0].next, published:false, sessionXp:0, shortSummaryXp:0, longSummaryXp:0 })
      if (!session.participants.length) throw new Error('Aucun PJ présent.')
      await this.assertSessionCharacters(tableId, session, manager)
      await manager.query('INSERT INTO pf2_session (id,jdr_table_id,session_number,date,in_game_start_date,in_game_end_date,title,participants,session_xp,published) VALUES (?,?,?,?,?,?,?,?,0,0)', [id,tableId,session.sessionNumber,session.date,session.inGameStartDate,session.inGameEndDate,session.title,JSON.stringify(session.participants)])
      await manager.query('INSERT INTO pf2_session_discord_context(session_id,channel_id,guild_id) VALUES (?,?,?)',[id,channelId,guildId])
      await manager.query('DELETE FROM pf2_ghosts_planning WHERE id=1 AND planned_date=? AND guild_id=?',[session.date,guildId])
    })
    return (await this.getSession(id,tableId))!
  }

  async finishGhostsSession(channelId: string, guildId: string, xp: number, endDate?: string): Promise<Pf2Session> {
    const tableId = 'season-of-ghosts'
    if (!Number.isSafeInteger(xp) || xp < 0 || xp > 100000) throw new Error('XP invalide.')
    let id = ''
    await this.dataSource.transaction(async manager => {
      const rows = await manager.query('SELECT s.id,s.in_game_end_date FROM pf2_session s JOIN pf2_session_discord_context c ON c.session_id=s.id WHERE s.jdr_table_id=? AND c.channel_id=? AND c.guild_id=? AND c.ended_at IS NULL', [tableId,channelId,guildId]) as Array<{id:string;in_game_end_date:string}>
      if (rows.length !== 1) throw new Error('Aucune séance active unique dans ce salon.')
      id = rows[0].id
      const date = this.optionalDate(endDate, rows[0].in_game_end_date)
      await manager.query('UPDATE pf2_session SET session_xp=?,in_game_end_date=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND jdr_table_id=?',[xp,date,id,tableId])
      await manager.query('UPDATE pf2_session_discord_context SET ended_at=CURRENT_TIMESTAMP WHERE session_id=? AND ended_at IS NULL',[id])
    })
    return (await this.getSession(id,tableId))!
  }

  async sessionFinishReport(sessionId: string): Promise<{ xpTotal: number; content: string } | null> {
    const rows = await this.dataSource.query('SELECT r.xp_total, r.content FROM pf2_session_finish_report r JOIN pf2_session s ON s.id=r.session_id WHERE r.session_id=? AND s.jdr_table_id=? LIMIT 1', [sessionId,LEGACY_JDR_TABLE_ID]) as Array<{ xp_total: number; content: string }>
    return rows.length ? { xpTotal: Number(rows[0].xp_total), content: rows[0].content } : null
  }

  async saveSessionFinishReport(sessionId: string, xpTotal: number, content: string, reward?: { actors: string[]; coins: SessionCoins }): Promise<void> {
    if (!/^[a-f0-9-]{36}$/i.test(sessionId)) throw new Error('ID de séance invalide.')
    if (!Number.isSafeInteger(xpTotal) || xpTotal < 0 || xpTotal > 10_000_000) throw new Error('XP total invalide.')
    await this.dataSource.transaction(async manager => {
      const sessions = await manager.query('SELECT 1 FROM pf2_session WHERE id=? AND jdr_table_id=?',[sessionId,LEGACY_JDR_TABLE_ID])
      if (!sessions.length) throw new Error('Séance historique introuvable.')
      // Freeze the recipient list on the very first confirmed report; a retry
      // must not credit a new participant or resurrect a historically manual award.
      const previous = await manager.query('SELECT session_id FROM pf2_session_finish_report WHERE session_id=?',[sessionId]) as Array<{session_id:string}>
      await manager.query(`INSERT INTO pf2_session_finish_report (session_id,xp_total,content)
        VALUES (?,?,?) ON CONFLICT(session_id) DO UPDATE SET xp_total=excluded.xp_total,
        content=excluded.content,updated_at=CURRENT_TIMESTAMP`, [sessionId,xpTotal,content])
      if (reward && !previous.length) await enqueueSessionCoins(manager,sessionId,reward.actors,reward.coins)
    })
  }

  async rememberSessionDiscordChannel(sessionId: string, channelId: string, guildId: string, tableId: JdrTableId = LEGACY_JDR_TABLE_ID): Promise<void> {
    if (!channelId || !guildId) throw new Error('Salon Discord de séance absent.')
    if (!await this.getSession(sessionId, tableId)) throw new Error('Séance introuvable pour cette table.')
    await this.dataSource.query(`INSERT INTO pf2_session_discord_context(session_id, channel_id, guild_id)
      VALUES (?, ?, ?) ON CONFLICT(session_id) DO UPDATE SET channel_id=excluded.channel_id,
      guild_id=excluded.guild_id, started_at=CURRENT_TIMESTAMP, ended_at=NULL`, [sessionId, channelId, guildId])
  }

  async activeSessionForDiscordChannel(channelId: string, tableId: JdrTableId = LEGACY_JDR_TABLE_ID): Promise<Pf2Session | null> {
    if (!isJdrTableId(tableId)) throw new Error('Table de JDR inconnue.')
    if (!channelId) return null
    const rows = await this.dataSource.query(`SELECT c.session_id FROM pf2_session_discord_context c
      JOIN pf2_session s ON s.id=c.session_id
      WHERE c.channel_id=? AND s.jdr_table_id=? AND c.ended_at IS NULL ORDER BY c.started_at DESC LIMIT 2`, [channelId, tableId]) as Array<{ session_id: string }>
    // Never guess which session to close if more than one was started in this channel.
    if (rows.length !== 1) return null
    return this.getSession(rows[0].session_id, tableId)
  }

  async hasActiveSessionDiscordChannel(tableId: JdrTableId = LEGACY_JDR_TABLE_ID): Promise<boolean> {
    if (!isJdrTableId(tableId)) throw new Error('Table de JDR inconnue.')
    const rows = await this.dataSource.query(`SELECT 1 FROM pf2_session_discord_context c
      JOIN pf2_session s ON s.id=c.session_id WHERE c.ended_at IS NULL AND s.jdr_table_id=? LIMIT 1`, [tableId]) as unknown[]
    return rows.length > 0
  }

  async closeSessionDiscordChannel(sessionId: string, tableId: JdrTableId = LEGACY_JDR_TABLE_ID): Promise<void> {
    if (!isJdrTableId(tableId)) throw new Error('Table de JDR inconnue.')
    await this.dataSource.query(`UPDATE pf2_session_discord_context SET ended_at=CURRENT_TIMESTAMP
      WHERE session_id=? AND ended_at IS NULL AND session_id IN (SELECT id FROM pf2_session WHERE jdr_table_id=?)`, [sessionId, tableId])
  }

  async deleteSession(id: string, tableId: JdrTableId = LEGACY_JDR_TABLE_ID): Promise<void> {
    const sessionId = this.requiredSessionId(id)
    if (!await this.getSession(sessionId, tableId)) return
    await this.dataSource.transaction(async (manager) => {
      await manager.query('DELETE FROM pf2_session_content WHERE session_id = ?', [sessionId])
      await manager.query('DELETE FROM pf2_session WHERE id = ?', [sessionId])
    })
  }

  async savePortrait(bytes: Uint8Array, extension: 'webp' | 'gif', pnjId: string, mimeType: string): Promise<{ path: string; absolutePath: string }> {
    const filename = `${this.slug(pnjId)}.${extension}`
    const relativePath = `portraits/${filename}`
    const absolutePath = resolve(this.storageRoot, relativePath)
    await mkdir(dirname(absolutePath), { recursive: true })
    await writeFile(absolutePath, bytes)
    await this.dataSource.query(
      'INSERT INTO pf2_media (id, category, path, original_name, mime_type, size_bytes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET path = excluded.path, mime_type = excluded.mime_type, size_bytes = excluded.size_bytes, updated_at = CURRENT_TIMESTAMP',
      [`portrait:${this.slug(pnjId)}`, 'portrait', relativePath, filename, mimeType, bytes.byteLength]
    )
    return { path: relativePath, absolutePath }
  }

  async readPortrait(relativePath: string): Promise<{ bytes: Uint8Array; filename: string; mimeType: string }> {
    const filename = basename(relativePath)
    if (relativePath !== `portraits/${filename}` || !/\.(?:webp|gif)$/i.test(filename)) throw new Error('Chemin de portrait invalide.')
    const bytes = await readFile(this.portraitPath(filename))
    return { bytes, filename, mimeType: filename.endsWith('.gif') ? 'image/gif' : 'image/webp' }
  }

  portraitPath(filename: string): string {
    if (basename(filename) !== filename) throw new Error('Chemin refusé')
    return resolve(this.storageRoot, 'portraits', filename)
  }

  private async migrate(): Promise<void> {
    this.migrationBackupHandled = false
    this.migrationBackupRequired = await this.hasExistingApplicationSchema()

    const migrationTable = await this.dataSource.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'pf2_schema_migration'") as Array<{ name: string }>
    if (!migrationTable.length) {
      if (this.migrationBackupRequired) await this.ensureMigrationBackup('001-initial-pf2-storage')
      else this.migrationBackupHandled = true
      await this.dataSource.query('CREATE TABLE pf2_schema_migration (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)')
    }
    await this.applyMigration('001-initial-pf2-storage', async (manager) => {
      await manager.query('CREATE TABLE IF NOT EXISTS pf2_record (kind TEXT NOT NULL, id TEXT NOT NULL, name TEXT, payload TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (kind, id))')
      await manager.query('CREATE INDEX IF NOT EXISTS idx_pf2_record_kind_name ON pf2_record (kind, name)')
      await manager.query('CREATE TABLE IF NOT EXISTS pf2_media (id TEXT PRIMARY KEY, category TEXT NOT NULL, path TEXT NOT NULL UNIQUE, original_name TEXT, mime_type TEXT, size_bytes INTEGER, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)')
    })
    await this.applyMigration('002-pf2-sessions', async (manager) => {
      await this.createSessionTable(manager)
    })
    await this.applyMigration('003-normalize-pf2-sessions', async (manager) => {
      const columns = await manager.query('PRAGMA table_info(pf2_session)') as Array<{ name: string }>
      if (columns.some((column) => column.name === 'date') && columns.some((column) => column.name === 'title')) return
      const legacyRows = await manager.query('SELECT * FROM pf2_session') as Array<Record<string, unknown>>
      await manager.query('ALTER TABLE pf2_session RENAME TO pf2_session_legacy_002')
      await this.createSessionTable(manager)
      for (const row of legacyRows) {
        const metadata = this.legacyMetadata(row.metadata)
        const id = this.requiredSessionId(row.id)
        const date = this.legacyDate(row.occurred_on, metadata.date ?? metadata.occurredOn)
        const title = this.legacyTitle(metadata.title, id)
        const participants = this.participants(metadata.participants, [])
        const longSummaryAuthor = this.playerId(metadata.longSummaryAuthor ?? metadata.long_summary_author, null)
        const shortSummaryAuthor = this.playerId(metadata.shortSummaryAuthor ?? metadata.short_summary_author, null)
        const sessionXp = this.experience(metadata.sessionXp ?? metadata.session_xp, 'sessionXp', 0)
        const longSummaryXp = this.experience(metadata.longSummaryXp ?? metadata.long_summary_xp, 'longSummaryXp', 0)
        const shortSummaryXp = this.experience(metadata.shortSummaryXp ?? metadata.short_summary_xp, 'shortSummaryXp', 0)
        const longSummary = this.text(metadata.longSummary ?? metadata.long_summary, 'longSummary', '')
        const shortSummary = this.text(metadata.shortSummary ?? metadata.short_summary, 'shortSummary', '')
        await manager.query('INSERT INTO pf2_session (id, date, title, participants, long_summary_author, short_summary_author, session_xp, long_summary_xp, short_summary_xp, long_summary, short_summary, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP), COALESCE(?, CURRENT_TIMESTAMP))', [id, date, title, JSON.stringify(participants), longSummaryAuthor, shortSummaryAuthor, sessionXp, longSummaryXp, shortSummaryXp, longSummary, shortSummary, row.created_at, row.updated_at])
      }
    })
    await this.applyMigration('004-session-long-summary-link', async (manager) => {
      const columns = await manager.query('PRAGMA table_info(pf2_session)') as Array<{ name: string }>
      if (!columns.some((column) => column.name === 'long_summary_url')) {
        await manager.query("ALTER TABLE pf2_session ADD COLUMN long_summary_url TEXT NOT NULL DEFAULT ''")
      }
      // Preserve existing prose in its historical column. Only values that are
      // already links become the new explicit link field.
      await manager.query("UPDATE pf2_session SET long_summary_url = long_summary WHERE long_summary_url = '' AND (long_summary LIKE 'http://%' OR long_summary LIKE 'https://%')")
    })
    await this.applyMigration('005-session-number', async (manager) => {
      const columns = await manager.query('PRAGMA table_info(pf2_session)') as Array<{ name: string }>
      if (!columns.some((column) => column.name === 'session_number')) {
        await manager.query('ALTER TABLE pf2_session ADD COLUMN session_number INTEGER NOT NULL DEFAULT 0')
      }
      const unnumbered = await manager.query('SELECT id FROM pf2_session WHERE session_number = 0 ORDER BY date ASC, created_at ASC') as Array<{ id: string }>
      const current = await manager.query('SELECT MAX(session_number) AS maximum FROM pf2_session') as Array<{ maximum: number | null }>
      let next = Number(current[0]?.maximum ?? 0)
      for (const row of unnumbered) {
        next += 1
        await manager.query('UPDATE pf2_session SET session_number = ? WHERE id = ?', [next, row.id])
      }
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS idx_pf2_session_number ON pf2_session (session_number)')
    })
    await this.applyMigration('006-session-discord-message', async (manager) => {
      const columns = await manager.query('PRAGMA table_info(pf2_session)') as Array<{ name: string }>
      if (!columns.some((column) => column.name === 'discord_message_id')) {
        await manager.query('ALTER TABLE pf2_session ADD COLUMN discord_message_id TEXT')
      }
    })
    await this.applyMigration('007-scenario-packages-and-npcs', async (manager) => {
      await manager.query("CREATE TABLE IF NOT EXISTS pf2_scenario_package (scenario_id TEXT PRIMARY KEY, package_version INTEGER NOT NULL, status TEXT NOT NULL, filename TEXT NOT NULL, manifest TEXT NOT NULL, imported_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)")
      // pf2_record has the composite key (kind, id), therefore `id` alone
      // cannot be a SQLite foreign key. Existence is checked by the service.
      await manager.query("CREATE TABLE IF NOT EXISTS pf2_scenario_npc (scenario_id TEXT NOT NULL, npc_id TEXT NOT NULL, role TEXT, importance TEXT, source_page TEXT, notes TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (scenario_id, npc_id))")
      await manager.query('CREATE INDEX IF NOT EXISTS idx_pf2_scenario_npc_npc ON pf2_scenario_npc (npc_id)')
    })
    await this.applyMigration('008-catalogue-and-library-assets', async (manager) => {
      await manager.query("CREATE TABLE IF NOT EXISTS pf2_catalogue_entity (entity_kind TEXT NOT NULL, id TEXT NOT NULL, parent_id TEXT, subtype TEXT, name TEXT, sort_order INTEGER NOT NULL DEFAULT 0, payload TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (entity_kind, id))")
      await manager.query('CREATE INDEX IF NOT EXISTS idx_pf2_catalogue_entity_parent ON pf2_catalogue_entity (parent_id)')
      await manager.query('CREATE INDEX IF NOT EXISTS idx_pf2_catalogue_entity_kind_subtype ON pf2_catalogue_entity (entity_kind, subtype)')
      await manager.query("CREATE TABLE IF NOT EXISTS pf2_library_asset (id TEXT PRIMARY KEY, path TEXT NOT NULL UNIQUE, filename TEXT NOT NULL, asset_type TEXT NOT NULL, target_id TEXT, target_kind TEXT, role TEXT, language TEXT, variant TEXT, completeness TEXT, translation_of TEXT, association_status TEXT NOT NULL DEFAULT 'unassociated', association_score REAL, evidence TEXT NOT NULL DEFAULT '[]', metadata TEXT NOT NULL DEFAULT '{}', present INTEGER NOT NULL DEFAULT 1, last_seen_at TEXT, sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)")
      await manager.query('CREATE INDEX IF NOT EXISTS idx_pf2_library_asset_target ON pf2_library_asset (target_id, target_kind)')
      await manager.query('CREATE INDEX IF NOT EXISTS idx_pf2_library_asset_type ON pf2_library_asset (asset_type)')
    })
    await this.applyMigration('009-scenario-business-relations', async (manager) => {
      await manager.query("CREATE TABLE IF NOT EXISTS pf2_scenario_relation (scenario_id TEXT NOT NULL, target_kind TEXT NOT NULL CHECK (target_kind IN ('lieu','region','faction','evenement')), target_id TEXT NOT NULL, role TEXT, importance TEXT, source_page TEXT, notes TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (scenario_id, target_kind, target_id))")
      await manager.query('CREATE INDEX IF NOT EXISTS idx_pf2_scenario_relation_target ON pf2_scenario_relation (target_kind, target_id)')
    })
    await this.applyMigration('010-scenario-deployment-queue', async (manager) => {
      const columns = await manager.query('PRAGMA table_info(pf2_scenario_package)') as Array<{ name: string }>
      if (!columns.some((column) => column.name === 'deployed_version')) await manager.query('ALTER TABLE pf2_scenario_package ADD COLUMN deployed_version INTEGER')
      if (!columns.some((column) => column.name === 'deployed_at')) await manager.query('ALTER TABLE pf2_scenario_package ADD COLUMN deployed_at TEXT')
      await manager.query("CREATE TABLE IF NOT EXISTS pf2_scenario_deployment (id TEXT PRIMARY KEY, scenario_id TEXT NOT NULL, package_version INTEGER NOT NULL, status TEXT NOT NULL CHECK (status IN ('pending','claimed','success','failed')), world_id TEXT, claimed_by TEXT, claim_token TEXT, lease_expires_at TEXT, error TEXT, result TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, completed_at TEXT, UNIQUE (scenario_id, package_version))")
      await manager.query("CREATE INDEX IF NOT EXISTS idx_pf2_scenario_deployment_claim ON pf2_scenario_deployment (status, lease_expires_at, created_at)")
    })
    await this.applyMigration('011-scenario-record-scope', async (manager) => {
      const packageRows = await manager.query('SELECT scenario_id FROM pf2_scenario_package') as Array<{ scenario_id: string }>
      const scenarioIds = packageRows.map((row) => row.scenario_id).filter(Boolean).sort((left, right) => right.length - left.length)
      const rows = await manager.query("SELECT kind, id, payload FROM pf2_record WHERE kind IN ('pnj', 'lieu', 'region', 'faction', 'evenement')") as Array<{ kind: Pf2RecordKind; id: string; payload: string }>
      const ambiguous: string[] = []
      for (const row of rows) {
        let payload: Record<string, unknown>
        try { payload = this.object(JSON.parse(row.payload)) } catch { continue }
        if (payload.scope === 'scenario' && typeof payload.ownerScenarioId === 'string' && payload.ownerScenarioId.trim()) continue
        const ownerScenarioId = scenarioIds.find((scenarioId) => row.id.startsWith(`${scenarioId}--`))
        const next = ownerScenarioId ? { ...payload, scope: 'scenario', ownerScenarioId } : this.normalizedScope(row.kind, payload)
        if (!ownerScenarioId && row.id.includes('--')) ambiguous.push(`${row.kind}:${row.id}`)
        await manager.query('UPDATE pf2_record SET payload = ?, updated_at = CURRENT_TIMESTAMP WHERE kind = ? AND id = ?', [JSON.stringify(next), row.kind, row.id])
      }
      if (ambiguous.length) this.logger.warn(`Scope scénario non inféré pour ${ambiguous.length} ID(s) ambigu(s) : ${ambiguous.join(', ')}`)
    })
    await this.applyMigration('012-session-publication', async (manager) => {
      const columns = await manager.query('PRAGMA table_info(pf2_session)') as Array<{ name: string }>
      if (!columns.some((column) => column.name === 'published')) await manager.query('ALTER TABLE pf2_session ADD COLUMN published INTEGER NOT NULL DEFAULT 1')
      // Existing summaries predate drafts and are therefore considered published.
      await manager.query('UPDATE pf2_session SET published = 1 WHERE published IS NULL')
    })
    await this.applyMigration('012-scenario-dependencies', async (manager) => {
      await manager.query("CREATE TABLE IF NOT EXISTS pf2_scenario_dependency (scenario_id TEXT NOT NULL, depends_on_scenario_id TEXT NOT NULL, relation_type TEXT NOT NULL CHECK (relation_type IN ('required','recommended')), source TEXT, source_page TEXT, notes TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, CHECK (scenario_id <> depends_on_scenario_id), PRIMARY KEY (scenario_id, depends_on_scenario_id))")
      await manager.query('CREATE INDEX IF NOT EXISTS idx_pf2_scenario_dependency_target ON pf2_scenario_dependency (depends_on_scenario_id, relation_type)')
      await manager.query('CREATE INDEX IF NOT EXISTS idx_pf2_scenario_dependency_source ON pf2_scenario_dependency (scenario_id, relation_type)')
    })
    await this.applyMigration('013-scenario-deployment-operations', async (manager) => {
      const columns = await manager.query('PRAGMA table_info(pf2_scenario_deployment)') as Array<{ name: string }>
      if (!columns.some((column) => column.name === 'operation')) await manager.query("ALTER TABLE pf2_scenario_deployment ADD COLUMN operation TEXT NOT NULL DEFAULT 'deploy' CHECK (operation IN ('deploy','reset'))")
      if (!columns.some((column) => column.name === 'payload')) await manager.query('ALTER TABLE pf2_scenario_deployment ADD COLUMN payload TEXT')
      if (!columns.some((column) => column.name === 'batch_id')) await manager.query('ALTER TABLE pf2_scenario_deployment ADD COLUMN batch_id TEXT')
      if (!columns.some((column) => column.name === 'batch_sequence')) await manager.query('ALTER TABLE pf2_scenario_deployment ADD COLUMN batch_sequence INTEGER')
      await manager.query('CREATE INDEX IF NOT EXISTS idx_pf2_scenario_deployment_batch ON pf2_scenario_deployment (batch_id, batch_sequence, status)')
    })
    await this.applyMigration('014-session-mission-dates', async (manager) => {
      const columns = await manager.query('PRAGMA table_info(pf2_session)') as Array<{ name: string }>
      if (!columns.some((column) => column.name === 'end_date')) await manager.query("ALTER TABLE pf2_session ADD COLUMN end_date TEXT NOT NULL DEFAULT ''")
    })
    await this.applyMigration('015-session-in-game-dates', async (manager) => {
      const columns = await manager.query('PRAGMA table_info(pf2_session)') as Array<{ name: string }>
      if (!columns.some((column) => column.name === 'in_game_start_date')) await manager.query("ALTER TABLE pf2_session ADD COLUMN in_game_start_date TEXT NOT NULL DEFAULT ''")
      if (!columns.some((column) => column.name === 'in_game_end_date')) await manager.query("ALTER TABLE pf2_session ADD COLUMN in_game_end_date TEXT NOT NULL DEFAULT ''")
      if (columns.some((column) => column.name === 'end_date')) await manager.query("UPDATE pf2_session SET in_game_end_date = end_date WHERE in_game_end_date = '' AND end_date <> ''")
    })
    await this.applyMigration('016-remove-session-long-summary-url', async (manager) => {
      const columns = await manager.query('PRAGMA table_info(pf2_session)') as Array<{ name: string }>
      if (columns.some((column) => column.name === 'long_summary_url')) {
        await manager.query('ALTER TABLE pf2_session DROP COLUMN long_summary_url')
      }
    })
    await this.applyMigration('017-player-codex', async (manager) => {
      // These tables deliberately do not reference pf2_record(kind=faction):
      // player knowledge and MJ truth are separate domains.
      await manager.query("CREATE TABLE IF NOT EXISTS pf2_player_character_profile (npc_id TEXT PRIMARY KEY, wiki_page_title TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL, wiki_portrait_filename TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)")
      await manager.query("CREATE TABLE IF NOT EXISTS pf2_player_faction (id TEXT PRIMARY KEY, name TEXT NOT NULL, normalized_name TEXT NOT NULL UNIQUE, parent_faction_id TEXT, wiki_page_title TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)")
      await manager.query("CREATE TABLE IF NOT EXISTS pf2_player_character_faction (npc_id TEXT NOT NULL, player_faction_id TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (npc_id, player_faction_id))")
      await manager.query("CREATE TABLE IF NOT EXISTS pf2_character_presentation (id TEXT PRIMARY KEY, discord_message_id TEXT UNIQUE, discord_channel_id TEXT NOT NULL, source_npc_id TEXT, presented_name TEXT NOT NULL, show_name INTEGER NOT NULL DEFAULT 1, presented_image_url TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)")
      await manager.query('CREATE INDEX IF NOT EXISTS idx_pf2_player_profile_name ON pf2_player_character_profile (display_name)')
      await manager.query('CREATE INDEX IF NOT EXISTS idx_pf2_player_faction_parent ON pf2_player_faction (parent_faction_id)')
      await manager.query('CREATE INDEX IF NOT EXISTS idx_pf2_player_character_faction_faction ON pf2_player_character_faction (player_faction_id)')
    })
    await this.applyMigration('018-player-character-is-player', async (manager) => {
      const columns = await manager.query('PRAGMA table_info(pf2_player_character_profile)') as Array<{ name: string }>
      if (!columns.some((column) => column.name === 'is_player')) await manager.query('ALTER TABLE pf2_player_character_profile ADD COLUMN is_player INTEGER NOT NULL DEFAULT 0')
      await manager.query('CREATE INDEX IF NOT EXISTS idx_pf2_player_profile_is_player_name ON pf2_player_character_profile (is_player, display_name)')
    })
    await this.applyMigration('019-catalogue-playable-components', async (manager) => {
      const rows = await manager.query("SELECT id, payload FROM pf2_catalogue_entity WHERE entity_kind = 'entry'") as Array<{ id: string; payload: string }>
      for (const row of rows) {
        let entry: Record<string, unknown>
        try { entry = this.object(JSON.parse(row.payload)) } catch { continue }
        if (Array.isArray(entry.playableComponents)) continue
        await manager.query("UPDATE pf2_catalogue_entity SET payload = ?, updated_at = CURRENT_TIMESTAMP WHERE entity_kind = 'entry' AND id = ?", [JSON.stringify({ ...entry, playableComponents: [] }), row.id])
      }
    })
    await this.applyMigration('020-session-scenario-content', async (manager) => {
      await manager.query("CREATE TABLE IF NOT EXISTS pf2_session_content (session_id TEXT NOT NULL, scenario_id TEXT NOT NULL, component_id TEXT NOT NULL DEFAULT '', sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (session_id, scenario_id, component_id), FOREIGN KEY (session_id) REFERENCES pf2_session(id) ON DELETE CASCADE)")
      await manager.query('CREATE INDEX IF NOT EXISTS idx_pf2_session_content_scenario ON pf2_session_content (scenario_id, component_id, session_id)')
      await manager.query('CREATE INDEX IF NOT EXISTS idx_pf2_session_content_session ON pf2_session_content (session_id, sort_order)')
    })
    await this.applyMigration('021-journal-revelations', async (manager) => {
      await manager.query("CREATE TABLE IF NOT EXISTS pf2_journal_revelation (journal_number INTEGER PRIMARY KEY, status TEXT NOT NULL CHECK (status IN ('publishing','revealed')), revealed_at TEXT, revealed_by TEXT, discord_message_id TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)")
      await manager.query("CREATE INDEX IF NOT EXISTS idx_pf2_journal_revelation_status ON pf2_journal_revelation (status, journal_number)")
    })
    await this.applyMigration('022-journal-catalogue', async (manager) => {
      await manager.query("CREATE TABLE IF NOT EXISTS pf2_journal (number INTEGER PRIMARY KEY CHECK (number > 0), title TEXT NOT NULL, content TEXT NOT NULL DEFAULT '', dependencies TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)")
    })
    await this.applyMigration('023-player-codex-canonical-factions', async (manager) => {
      // Canonical faction records live in pf2_record(kind='faction').  Keep
      // the retired player-only tables untouched so no existing data is lost.
      await manager.query("CREATE TABLE IF NOT EXISTS pf2_player_character_mj_faction (npc_id TEXT NOT NULL, faction_id TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (npc_id, faction_id))")
      await manager.query('CREATE INDEX IF NOT EXISTS idx_pf2_player_character_mj_faction_faction ON pf2_player_character_mj_faction (faction_id)')
    })

    await this.applyMigration('024-wiki-discord-login', async (manager) => {
      await manager.query("CREATE TABLE IF NOT EXISTS pf2_wiki_account_link (discord_user_id TEXT PRIMARY KEY, wiki_username TEXT NOT NULL UNIQUE COLLATE NOCASE, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)")
      await manager.query("CREATE TABLE IF NOT EXISTS pf2_wiki_login_grant (grant_hash TEXT PRIMARY KEY, discord_user_id TEXT NOT NULL, wiki_username TEXT NOT NULL, expires_at_ms INTEGER NOT NULL, consumed_at TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)")
      await manager.query('CREATE INDEX IF NOT EXISTS idx_pf2_wiki_login_grant_expiry ON pf2_wiki_login_grant (expires_at_ms, consumed_at)')
    })

    await this.applyMigration('025-player-private-space', async (manager) => {
      await manager.query("CREATE TABLE IF NOT EXISTS pf2_player_character_owner (discord_user_id TEXT NOT NULL, npc_id TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (discord_user_id, npc_id))")
      await manager.query('CREATE INDEX IF NOT EXISTS idx_pf2_player_character_owner_npc ON pf2_player_character_owner (npc_id, discord_user_id)')
      await manager.query("CREATE TABLE IF NOT EXISTS pf2_player_character_contact (player_npc_id TEXT NOT NULL, contact_npc_id TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (player_npc_id, contact_npc_id))")
      await manager.query('CREATE INDEX IF NOT EXISTS idx_pf2_player_character_contact_contact ON pf2_player_character_contact (contact_npc_id, player_npc_id)')
      await manager.query("CREATE TABLE IF NOT EXISTS pf2_player_character_background (npc_id TEXT PRIMARY KEY, content TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)")
      await manager.query("CREATE TABLE IF NOT EXISTS pf2_player_character_notes (npc_id TEXT PRIMARY KEY, content TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)")

      const profiles = await manager.query("SELECT p.npc_id AS npcId, r.payload AS payload FROM pf2_player_character_profile p JOIN pf2_record r ON r.kind = 'pnj' AND r.id = p.npc_id WHERE p.is_player = 0") as Array<{ npcId: string; payload: string }>
      for (const row of profiles) {
        try {
          const record = JSON.parse(row.payload) as { tags?: unknown }
          const tags = Array.isArray(record.tags) ? record.tags : []
          if (tags.some(tag => typeof tag === 'string' && tag.trim().toLocaleLowerCase() === 'pj')) {
            await manager.query('UPDATE pf2_player_character_profile SET is_player = 1, updated_at = CURRENT_TIMESTAMP WHERE npc_id = ?', [row.npcId])
          }
        } catch {
          // Une fiche MJ mal formée ne doit pas bloquer le reste de la migration.
        }
      }
    })


    await this.applyMigration('026-player-codex-publication-and-short-description', async (manager) => {
      const columns = await manager.query('PRAGMA table_info(pf2_player_character_profile)') as Array<{ name: string }>
      if (!columns.some((column) => column.name === 'short_description')) await manager.query("ALTER TABLE pf2_player_character_profile ADD COLUMN short_description TEXT NOT NULL DEFAULT ''")
      if (!columns.some((column) => column.name === 'is_published')) await manager.query('ALTER TABLE pf2_player_character_profile ADD COLUMN is_published INTEGER NOT NULL DEFAULT 1')
      await manager.query('CREATE INDEX IF NOT EXISTS idx_pf2_player_profile_public_name ON pf2_player_character_profile (is_published, display_name)')
    })

    await this.applyMigration('027-resource-library', async (manager) => {
      await manager.query("CREATE TABLE IF NOT EXISTS pf2_resource (id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', summary TEXT NOT NULL DEFAULT '', origin TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)")
      await manager.query("CREATE INDEX IF NOT EXISTS idx_pf2_resource_title ON pf2_resource (title COLLATE NOCASE)")
      await manager.query("CREATE INDEX IF NOT EXISTS idx_pf2_resource_origin ON pf2_resource (origin COLLATE NOCASE)")
      await manager.query("CREATE TABLE IF NOT EXISTS pf2_resource_file (id TEXT PRIMARY KEY, resource_id TEXT NOT NULL, stored_name TEXT NOT NULL, original_name TEXT NOT NULL, label TEXT NOT NULL DEFAULT '', mime_type TEXT NOT NULL DEFAULT 'application/pdf', size_bytes INTEGER NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY (resource_id) REFERENCES pf2_resource(id) ON DELETE CASCADE)")
      await manager.query("CREATE INDEX IF NOT EXISTS idx_pf2_resource_file_resource ON pf2_resource_file (resource_id, sort_order)")
      await manager.query("CREATE TABLE IF NOT EXISTS pf2_resource_link (resource_id TEXT NOT NULL, target_kind TEXT NOT NULL CHECK (target_kind IN ('campaign','scenario','component')), target_id TEXT NOT NULL, component_id TEXT NOT NULL DEFAULT '', sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (resource_id, target_kind, target_id, component_id), FOREIGN KEY (resource_id) REFERENCES pf2_resource(id) ON DELETE CASCADE)")
      await manager.query("CREATE INDEX IF NOT EXISTS idx_pf2_resource_link_target ON pf2_resource_link (target_kind, target_id, component_id, sort_order)")
    })

    await this.applyMigration('028-resource-original-title', async (manager) => {
      const columns = await manager.query("PRAGMA table_info('pf2_resource')") as Array<{ name: string }>
      if (!columns.some((column) => column.name === 'nom_vo')) {
        await manager.query("ALTER TABLE pf2_resource ADD COLUMN nom_vo TEXT NOT NULL DEFAULT ''")
      }
    })

    await this.applyMigration('029-resource-favorite', async (manager) => {
      const columns = await manager.query("PRAGMA table_info('pf2_resource')") as Array<{ name: string }>
      if (!columns.some((column) => column.name === 'favorite')) {
        await manager.query('ALTER TABLE pf2_resource ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0')
      }
      await manager.query('CREATE INDEX IF NOT EXISTS idx_pf2_resource_favorite ON pf2_resource (favorite, title COLLATE NOCASE)')
    })

    await this.applyMigration('030-restore-player-faction-domain', async (manager) => {
      const factionColumns = await manager.query('PRAGMA table_info(pf2_player_faction)') as Array<{ name: string }>
      if (!factionColumns.some(column => column.name === 'description')) await manager.query("ALTER TABLE pf2_player_faction ADD COLUMN description TEXT NOT NULL DEFAULT ''")
      if (!factionColumns.some(column => column.name === 'source_mj_faction_id')) await manager.query('ALTER TABLE pf2_player_faction ADD COLUMN source_mj_faction_id TEXT')
      if (!factionColumns.some(column => column.name === 'published')) await manager.query('ALTER TABLE pf2_player_faction ADD COLUMN published INTEGER NOT NULL DEFAULT 0')
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS idx_pf2_player_faction_source_mj ON pf2_player_faction (source_mj_faction_id) WHERE source_mj_faction_id IS NOT NULL')
      await manager.query('CREATE INDEX IF NOT EXISTS idx_pf2_player_faction_published_name ON pf2_player_faction (published, name COLLATE NOCASE)')

      const publishedMj: Array<{ id: string; parentId: string | null }> = []
      const mjRows = await manager.query("SELECT id, payload FROM pf2_record WHERE kind = 'faction'") as Array<{ id: string; payload: string }>
      for (const row of mjRows) {
        let faction: Record<string, unknown>
        try { faction = this.object(JSON.parse(row.payload)) } catch { continue }
        if (faction.published !== true) continue
        const name = typeof faction.nom === 'string' ? faction.nom.trim() : ''
        if (!name) continue
        const parentId = typeof faction.parent_id === 'string' && faction.parent_id.trim() ? faction.parent_id.trim() : null
        publishedMj.push({ id: row.id, parentId })
        const normalized = name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase()
        const description = typeof faction.description_joueurs === 'string' && faction.description_joueurs.trim()
          ? faction.description_joueurs.trim()
          : typeof faction.description === 'string' ? faction.description.trim() : ''

        const linked = await manager.query('SELECT id FROM pf2_player_faction WHERE source_mj_faction_id = ? LIMIT 1', [row.id]) as Array<{ id: string }>
        if (linked[0]) {
          await manager.query(
            "UPDATE pf2_player_faction SET description = CASE WHEN description = '' THEN ? ELSE description END, published = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
            [description, linked[0].id],
          )
          continue
        }

        const deterministicId = `player-mj-${row.id}`
        const deterministic = await manager.query('SELECT id FROM pf2_player_faction WHERE id = ? LIMIT 1', [deterministicId]) as Array<{ id: string }>
        if (deterministic[0]) {
          await manager.query(
            "UPDATE pf2_player_faction SET description = CASE WHEN description = '' THEN ? ELSE description END, source_mj_faction_id = ?, published = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
            [description, row.id, deterministicId],
          )
          continue
        }

        const sameName = await manager.query('SELECT id FROM pf2_player_faction WHERE normalized_name = ? LIMIT 1', [normalized]) as Array<{ id: string }>
        if (sameName[0]) continue
        await manager.query(
          'INSERT INTO pf2_player_faction (id, name, normalized_name, parent_faction_id, wiki_page_title, description, source_mj_faction_id, published) VALUES (?, ?, ?, NULL, ?, ?, ?, 1)',
          [deterministicId, name, normalized, `Faction:${name}`, description, row.id],
        )
      }

      for (const faction of publishedMj) {
        if (!faction.parentId) continue
        const childRows = await manager.query('SELECT id, parent_faction_id FROM pf2_player_faction WHERE source_mj_faction_id = ? LIMIT 1', [faction.id]) as Array<{ id: string; parent_faction_id: string | null }>
        const parentRows = await manager.query('SELECT id FROM pf2_player_faction WHERE source_mj_faction_id = ? AND published = 1 LIMIT 1', [faction.parentId]) as Array<{ id: string }>
        if (childRows[0] && !childRows[0].parent_faction_id && parentRows[0]) {
          await manager.query('UPDATE pf2_player_faction SET parent_faction_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [parentRows[0].id, childRows[0].id])
        }
      }

      await manager.query(
        'INSERT OR IGNORE INTO pf2_player_character_faction (npc_id, player_faction_id) SELECT old.npc_id, player.id FROM pf2_player_character_mj_faction old JOIN pf2_player_faction player ON player.source_mj_faction_id = old.faction_id WHERE player.published = 1',
      )
    })

    await this.applyMigration('031-map-player-visibility', async (manager) => {
      await manager.query("CREATE TABLE IF NOT EXISTS pf2_map_visibility_override (source_key TEXT PRIMARY KEY, category TEXT NOT NULL, label TEXT NOT NULL, source_fid INTEGER, visibility TEXT NOT NULL CHECK (visibility IN ('visible','hidden')), public_label TEXT NOT NULL DEFAULT '', public_text TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)")
      await manager.query('CREATE INDEX IF NOT EXISTS idx_pf2_map_visibility_category_label ON pf2_map_visibility_override (category, label COLLATE NOCASE)')
      await manager.query('CREATE INDEX IF NOT EXISTS idx_pf2_map_visibility_fid ON pf2_map_visibility_override (source_fid) WHERE source_fid IS NOT NULL')
    })

    await this.applyMigration('032-map-mj-light-notes', async (manager) => {
      const columns = await manager.query("PRAGMA table_info('pf2_map_visibility_override')") as Array<{ name?: string }>
      if (!columns.some(column => column.name === 'mj_text')) {
        await manager.query("ALTER TABLE pf2_map_visibility_override ADD COLUMN mj_text TEXT NOT NULL DEFAULT ''")
      }
    })

    await this.applyMigration('033-player-identity-directory', async (manager) => {
      await manager.query("CREATE TABLE IF NOT EXISTS pf2_player_identity (discord_user_id TEXT PRIMARY KEY, player_name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)")
      await manager.query("CREATE TABLE IF NOT EXISTS pf2_foundry_wiki_pj_link (foundry_uuid TEXT PRIMARY KEY, npc_id TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)")
      for (const identity of PF2_PLAYER_IDENTITIES.filter(identity => identity.actor !== 'Valou')) {
        await manager.query(
          'INSERT OR IGNORE INTO pf2_player_identity (discord_user_id, player_name) VALUES (?, ?)',
          [identity.id, identity.name],
        )
      }
    })

    await this.applyMigration('034-map-important-overrides', async (manager) => {
      const columns = await manager.query("PRAGMA table_info('pf2_map_visibility_override')") as Array<{ name?: string }>
      if (!columns.some(column => column.name === 'important')) {
        await manager.query("ALTER TABLE pf2_map_visibility_override ADD COLUMN important INTEGER NOT NULL DEFAULT 0")
      }
    })

    await this.applyMigration('035-rewrite-azlant-journals', async (manager) => {
      const rewrites = [
        {
          number: 35,
          content: "La Chute anéantit Azlant et bouleversa Golarion. Lorsque l'astre destiné à frapper le monde arriva, Acavna, déesse azlantie de la Lune et de la défense, déplaça la Lune pour l'interposer. Le choc brisa le projectile en innombrables fragments, mais Acavna mourut dans l'effort. Amaznen, dieu azlanti de la magie et compagnon d'Acavna, se sacrifia ensuite pour drainer l'essentiel de la puissance magique encore contenue dans ces fragments. Ces sacrifices empêchèrent une destruction plus totale, sans pouvoir sauver Azlant : le continent fut ravagé et englouti, et le monde entra dans une longue ère de ruines et d'obscurité."
        },
        {
          number: 74,
          content: "Azlant fut l'une des plus grandes civilisations humaines de l'histoire de Golarion. Ses cités, son administration, ses travaux monumentaux et sa maîtrise de la magie atteignirent un niveau que peu de peuples pouvaient égaler à son époque. Les Azlantes n'avaient donc pas entièrement tort lorsqu'ils se considéraient comme exceptionnels ; leur puissance était réelle. Cette réussite nourrissait toutefois une société très hiérarchisée et une conviction croissante que leur civilisation représentait une forme supérieure d'ordre et de progrès. Cette certitude pouvait justifier le mépris, la domination ou l'esclavage de peuples jugés inférieurs. Toute leur puissance ne leur permit pourtant pas d'échapper à la Chute : une civilisation capable de prodiges extraordinaires disparut presque entièrement en une seule catastrophe."
        },
        {
          number: 75,
          content: "Azlant disparut comme puissance politique, mais son héritage continua à modeler le monde. Le cas le plus spectaculaire est celui d'Aroden, survivant azlanti devenu une figure centrale de l'histoire humaine. Il retrouva la Pierre des Étoiles, réussit son épreuve et devint un dieu ; son premier grand acte divin fut de faire émerger l'île de Kortos et d'y fonder Absalom. Ainsi, même des millénaires après la destruction d'Azlant, l'une des villes les plus importantes de Golarion porte directement l'empreinte d'un Azlanti. L'héritage d'Azlant ne tient donc pas seulement à des ruines ou à des objets anciens : il survit aussi dans des institutions, des mythes, des traditions et dans l'histoire même d'Absalom."
        },
      ] as const
      for (const rewrite of rewrites) {
        await manager.query('UPDATE pf2_journal SET content = ?, updated_at = CURRENT_TIMESTAMP WHERE number = ?', [rewrite.content, rewrite.number])
      }
    })

    await this.applyMigration('036-finalize-azlant-journals', async (manager) => {
      const rewrites = [
        {
          number: 35,
          content: "En **−5293 AR**, Golarion connut l’une des plus grandes catastrophes de son histoire : **la Chute**. Un immense corps céleste se précipita vers le monde. **Acavna**, déesse azlantie de la Lune et de la défense, intervint en déplaçant **l’une des deux lunes de Golarion** pour l’interposer. Elle brisa ainsi l’astre en de nombreux fragments, au prix de sa propre vie. **Amaznen**, dieu azlanti de la magie, se sacrifia ensuite pour neutraliser une grande partie de la puissance magique contenue dans ces débris.\n\nMalgré leurs sacrifices, Azlant fut dévasté et une grande partie du continent disparut sous les eaux. Le **Thassilon** fut lui aussi frappé de plein fouet. Les impacts remodelèrent des régions entières, bouleversèrent les mers et projetèrent d’immenses quantités de poussière dans l’atmosphère.\n\nLa catastrophe toucha bien au-delà des empires directement frappés. Les **elfes**, qui avaient pressenti le désastre, quittèrent en masse Golarion avant la Chute. Les **nains**, eux, vivaient encore profondément sous terre ; les bouleversements de cette époque contribuèrent à leur longue **Quête du Ciel** vers la surface. Partout ailleurs, des sociétés s’effondrèrent, des populations disparurent et le climat fut profondément perturbé.\n\nPour les historiens, la Chute marque la fin de **l’Âge des Légendes** et le début de **l’Âge des Ténèbres**. Des millénaires plus tard, les ruines d’Azlant et du Thassilon continuent encore d’influencer Golarion."
        },
        {
          number: 74,
          content: "Bien avant la plupart des royaumes actuels, **Azlant** connut une ascension fulgurante et devint l’une des plus puissantes civilisations humaines de l’histoire de Golarion. Parti de cités rivales sur un vaste continent de l’océan Arcadien, l’empire finit par unifier ses terres puis étendre son influence très loin au-delà de ses frontières.\n\nLes Azlantes atteignirent un niveau exceptionnel en magie, architecture, ingénierie et administration. Leur puissance militaire suivit la même progression. Ils ne se contentèrent pas de rivaliser avec les autres peuples : ils contribuèrent à renverser des puissances qui dominaient le monde depuis des âges.\n\nLe meilleur exemple est leur guerre contre l’antique **empire des hommes-serpents**, qui contrôlait autrefois une grande partie de Golarion. Les armées azlanties poussèrent leur offensive jusqu’au Garund et brisèrent l’essentiel de cette puissance. La héroïne **Savith** porta le coup décisif en décapitant **Ydersius**, dieu des hommes-serpents, au prix de sa propre vie. Leur civilisation ne disparut pas totalement, mais elle fut réduite à des vestiges dispersés et souterrains.\n\nCette succession de victoires transforma profondément le monde et renforça chez les Azlantes la conviction qu’ils représentaient le sommet de la civilisation humaine. Cette confiance reposait sur des réussites réelles, mais elle nourrit aussi une société très hiérarchisée, impérialiste et esclavagiste. **Azlant avait effectivement atteint une puissance exceptionnelle ; son erreur fut de finir par croire qu’une telle puissance le rendait naturellement supérieur et presque invulnérable.**"
        },
        {
          number: 75,
          content: "La Chute ne tua pas tous les Azlantes. Des survivants quittèrent les fragments de leur continent et se dispersèrent dans le monde. Avec les siècles, beaucoup de leurs descendants se mêlèrent à d’autres populations humaines et cessèrent d’exister comme peuple azlanti distinct. Certaines traditions affirment aussi que les **Azarketis** descendraient, au moins en partie, d’Azlantes transformés ou adaptés à la vie sous-marine après la catastrophe, mais leur histoire exacte reste difficile à retracer.\n\nLe continent lui-même ne disparut pas totalement. Sa plus grande partie fut engloutie, mais de nombreux sommets et fragments de terre restèrent émergés, formant un vaste ensemble d’îles couvertes de ruines. Certaines ont été recolonisées, d’autres restent sauvages ou dangereuses, et beaucoup abritent encore des vestiges de cités, de laboratoires et d’ouvrages azlantiens.\n\nParmi tous les survivants, **Aroden** devint le plus célèbre. Rescapé de la Chute, il traversa les millénaires jusqu’à devenir connu comme **le Dernier Azlanti**. Bien plus tard, il retrouva la **Pierrétoile**, survécut à son épreuve et accéda à la divinité.\n\nAinsi, Azlant ne survécut pas comme empire, mais à travers **des descendants dispersés, des peuples qui revendiquent peut-être une part de son héritage, les îles du continent brisé, ses ruines et Aroden lui-même**."
        },
      ] as const
      for (const rewrite of rewrites) {
        await manager.query('UPDATE pf2_journal SET content = ?, updated_at = CURRENT_TIMESTAMP WHERE number = ?', [rewrite.content, rewrite.number])
      }
    })

    await this.applyMigration('037-unbold-azlant-journal-74-ending', async (manager) => {
      await manager.query(
        'UPDATE pf2_journal SET content = REPLACE(content, ?, ?), updated_at = CURRENT_TIMESTAMP WHERE number = 74',
        [
          '**Azlant avait effectivement atteint une puissance exceptionnelle ; son erreur fut de finir par croire qu’une telle puissance le rendait naturellement supérieur et presque invulnérable.**',
          'Azlant avait effectivement atteint une puissance exceptionnelle ; son erreur fut de finir par croire qu’une telle puissance le rendait naturellement supérieur et presque invulnérable.'
        ],
      )
    })

    await this.applyMigration('039-discord-quest-catalogue-and-map-links', async manager => {
      await manager.query(`CREATE TABLE IF NOT EXISTS pf2_discord_quest (
        thread_id TEXT PRIMARY KEY, title TEXT NOT NULL, completed INTEGER NOT NULL DEFAULT 0,
        archived INTEGER NOT NULL DEFAULT 0, url TEXT NOT NULL, discord_created_at TEXT NOT NULL,
        synced_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`)
      await manager.query(`CREATE TABLE IF NOT EXISTS pf2_map_place_quest (
        place_id TEXT NOT NULL, thread_id TEXT NOT NULL, legacy_name TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY(place_id,thread_id),
        FOREIGN KEY(thread_id) REFERENCES pf2_discord_quest(thread_id))`)
      await manager.query('CREATE INDEX IF NOT EXISTS idx_map_place_quest_thread ON pf2_map_place_quest(thread_id)')
    })

    // Links are scoped to the PJ, not to the Discord account: one player may play multiple PJs.
    // Channel IDs were verified through Discord's guild-channel API; message reads were denied (403).
    await this.applyMigration('040-player-personal-discord-channels', async manager => {
      await manager.query("CREATE TABLE IF NOT EXISTS pf2_player_discord_channel (npc_id TEXT PRIMARY KEY, channel_id TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)")
      await manager.query('INSERT OR IGNORE INTO pf2_player_discord_channel (npc_id, channel_id) VALUES (?, ?)', ['npc_pj_pen_pen', '1535693434671865957'])
      await manager.query('INSERT OR IGNORE INTO pf2_player_discord_channel (npc_id, channel_id) VALUES (?, ?)', ['npc_pj_eos', '1535693500132360374'])
      await manager.query('INSERT OR IGNORE INTO pf2_player_discord_channel (npc_id, channel_id) VALUES (?, ?)', ['npc_pj_eryn', '1535693562555932762'])
      await manager.query('INSERT OR IGNORE INTO pf2_player_discord_channel (npc_id, channel_id) VALUES (?, ?)', ['npc_pj_pepin', '1535693665773686945'])
      await manager.query('INSERT OR IGNORE INTO pf2_player_discord_channel (npc_id, channel_id) VALUES (?, ?)', ['npc_pj_sashka', '1535693783541358682'])
      await manager.query('INSERT OR IGNORE INTO pf2_player_discord_channel (npc_id, channel_id) VALUES (?, ?)', ['npc_pj_tsuyu_nagori', '1535693890349301770'])
      await manager.query('INSERT OR IGNORE INTO pf2_player_discord_channel (npc_id, channel_id) VALUES (?, ?)', ['npc_pj_jilkra_adoric_larantis', '1535693952412426270'])
      await manager.query('INSERT OR IGNORE INTO pf2_player_discord_channel (npc_id, channel_id) VALUES (?, ?)', ['npc_pj_vaga', '1535694033446506586'])
      await manager.query('INSERT OR IGNORE INTO pf2_player_discord_channel (npc_id, channel_id) VALUES (?, ?)', ['npc_pj_yaz_lorok', '1535694174614192209'])
      await manager.query('INSERT OR IGNORE INTO pf2_player_discord_channel (npc_id, channel_id) VALUES (?, ?)', ['npc_pj_neyla_ketta', '1536656126454661140'])
      await manager.query('INSERT OR IGNORE INTO pf2_player_discord_channel (npc_id, channel_id) VALUES (?, ?)', ['npc_pj_zab', '1536656200765014097'])
      await manager.query('INSERT OR IGNORE INTO pf2_player_discord_channel (npc_id, channel_id) VALUES (?, ?)', ['npc_pj_ruhtra_sang_du_soleil', '1545437090752241784'])
    })

    await this.applyMigration('042-pj-editable-sheet', async (manager) => {
      const columns = await manager.query('PRAGMA table_info(pf2_player_character_profile)') as Array<{ name: string }>
      for (const field of ['ancestry', 'character_class', 'objective']) {
        if (!columns.some(column => column.name === field)) {
          await manager.query(`ALTER TABLE pf2_player_character_profile ADD COLUMN ${field} TEXT NOT NULL DEFAULT ''`)
        }
      }
    })
    await this.applyMigration('043-contact-portrait-known', async manager => {
      const columns = await manager.query('PRAGMA table_info(pf2_player_character_contact)') as Array<{name:string}>
      if (!columns.some(column => column.name === 'portrait_known')) {
        await manager.query('ALTER TABLE pf2_player_character_contact ADD COLUMN portrait_known INTEGER NOT NULL DEFAULT 1')
      }
    })
    await this.applyMigration('044-pj-personality', async manager => {
      const columns = await manager.query('PRAGMA table_info(pf2_player_character_profile)') as Array<{ name: string }>
      if (!columns.some(column => column.name === 'personality')) await manager.query("ALTER TABLE pf2_player_character_profile ADD COLUMN personality TEXT NOT NULL DEFAULT ''")
    })
    await this.applyMigration('041-player-chatgpt-links', async manager => {
      await manager.query("CREATE TABLE IF NOT EXISTS pf2_player_chatgpt_link (npc_id TEXT PRIMARY KEY, chatgpt_url TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)")
    })

    await this.applyMigration('045-discord-quest-pilot-ui-and-obsolete', async manager => {
      const columns = await manager.query('PRAGMA table_info(pf2_discord_quest)') as Array<{ name: string }>
      if (!columns.some(c => c.name === 'obsolete')) {
        await manager.query('ALTER TABLE pf2_discord_quest ADD COLUMN obsolete INTEGER NOT NULL DEFAULT 0')
      }
      await manager.query(`CREATE TABLE IF NOT EXISTS pf2_quest_ui (
        thread_id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('launcher','quest')),
        description TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`)
      await manager.query('CREATE INDEX IF NOT EXISTS idx_pf2_quest_ui_kind ON pf2_quest_ui (kind)')
    })

    // Existing bot-owned quests keep their emoji. Only new quests are pending.
    await this.applyMigration('046-discord-quest-reaction-icon', async manager => {
      const columns = await manager.query('PRAGMA table_info(pf2_quest_ui)') as Array<{ name: string }>
      if (!columns.some(col => col.name === 'icon')) {
        await manager.query("ALTER TABLE pf2_quest_ui ADD COLUMN icon TEXT NOT NULL DEFAULT ''")
      }
      if (!columns.some(col => col.name === 'icon_pending')) {
        await manager.query('ALTER TABLE pf2_quest_ui ADD COLUMN icon_pending INTEGER NOT NULL DEFAULT 0')
      }
      if (!columns.some(col => col.name === 'icon_claim_token')) {
        await manager.query("ALTER TABLE pf2_quest_ui ADD COLUMN icon_claim_token TEXT NOT NULL DEFAULT ''")
      }
    })

    await this.applyMigration('047-discord-character-foundry-chat', async manager => {
      const columns = await manager.query('PRAGMA table_info(pf2_character_presentation)') as Array<{ name: string }>
      if (!columns.some(column => column.name === 'discord_guild_id')) {
        await manager.query('ALTER TABLE pf2_character_presentation ADD COLUMN discord_guild_id TEXT')
      }
      const guildId = process.env['DISCORD_GUILD_ID']?.trim()
      if (guildId) {
        await manager.query('UPDATE pf2_character_presentation SET discord_guild_id = ? WHERE discord_guild_id IS NULL', [guildId])
      }
    })

    await this.applyMigration('048-foundry-chat-state-and-creation', async manager => {
      await manager.query('CREATE TABLE IF NOT EXISTS pf2_foundry_chat_state (id INTEGER PRIMARY KEY CHECK(id=1), active INTEGER NOT NULL DEFAULT 0)')
      await manager.query('INSERT OR IGNORE INTO pf2_foundry_chat_state (id, active) VALUES (1, 0)')
      const columns = await manager.query('PRAGMA table_info(pf2_character_presentation)') as Array<{ name: string }>
      if (!columns.some(column => column.name === 'foundry_create_token')) await manager.query('ALTER TABLE pf2_character_presentation ADD COLUMN foundry_create_token TEXT')
      const records = await manager.query('SELECT id FROM pf2_character_presentation WHERE foundry_create_token IS NULL') as Array<{ id: string }>
      for (const record of records) await manager.query('UPDATE pf2_character_presentation SET foundry_create_token=? WHERE id=?', [randomUUID(), record.id])
    })

    await this.applyMigration('049-session-preparations-and-discord-channel', async manager => {
      await manager.query(`CREATE TABLE IF NOT EXISTS pf2_session_discord_context (
        session_id TEXT PRIMARY KEY, channel_id TEXT NOT NULL, guild_id TEXT NOT NULL,
        started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, ended_at TEXT
      )`)
      await manager.query(`CREATE TABLE IF NOT EXISTS pf2_session_preparation (
        id TEXT PRIMARY KEY, title TEXT NOT NULL, campaign_id TEXT, scenario_id TEXT,
        session_id TEXT, body_json TEXT NOT NULL DEFAULT '{"stages":[]}',
        revision INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`)
      await manager.query('CREATE INDEX IF NOT EXISTS idx_pf2_preparation_session ON pf2_session_preparation(session_id)')
      await manager.query('CREATE INDEX IF NOT EXISTS idx_pf2_preparation_campaign ON pf2_session_preparation(campaign_id)')
    })

    await this.applyMigration('050-discord-quest-recap-tracking', async manager => {
      await manager.query('CREATE TABLE IF NOT EXISTS pf2_discord_quest_recap (thread_id TEXT NOT NULL, guild_id TEXT NOT NULL, session_date TEXT NOT NULL, part_index INTEGER NOT NULL CHECK(part_index >= 0), message_id TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(thread_id, part_index))')
      await manager.query('CREATE INDEX IF NOT EXISTS idx_pf2_quest_recap_date ON pf2_discord_quest_recap(session_date)')
    })

    // The first 050 release imported old /choix-quete messages automatically.
    // The MJ has explicitly chosen to delete those himself and start fresh.
    // Reset *only the recap tracking*, never Discord messages or quest votes.
    await this.applyMigration('051-discord-quest-recap-fresh-start', async manager => {
      await manager.query('DELETE FROM pf2_discord_quest_recap')
    })

    await this.applyMigration('052-discord-quest-persisted-votes', async manager => {
      await manager.query(`CREATE TABLE IF NOT EXISTS pf2_discord_quest_vote (
        thread_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        emoji TEXT NOT NULL CHECK(emoji IN ('👍','🔒')),
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY(thread_id,user_id,emoji)
      )`)
      await manager.query('CREATE INDEX IF NOT EXISTS idx_pf2_quest_vote_user ON pf2_discord_quest_vote(user_id,emoji)')
    })

    await this.applyMigration('053-discord-session-finish-report', async manager => {
      await manager.query(`CREATE TABLE IF NOT EXISTS pf2_session_finish_report (
        session_id TEXT PRIMARY KEY REFERENCES pf2_session(id) ON DELETE CASCADE,
        xp_total INTEGER NOT NULL CHECK(xp_total>=0),
        content TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`)
    })

    // Default 0 intentionally leaves all historical presentations untouched.
    // Only presentations processed after this migration enter the outbox.
    await this.applyMigration('054-foundry-character-chat-outbox', async manager => {
      const columns = await manager.query('PRAGMA table_info(pf2_character_presentation)') as Array<{ name: string }>
      if (!columns.some(column => column.name === 'foundry_chat_queued')) {
        await manager.query('ALTER TABLE pf2_character_presentation ADD COLUMN foundry_chat_queued INTEGER NOT NULL DEFAULT 0')
      }
      if (!columns.some(column => column.name === 'foundry_chat_message_id')) {
        await manager.query('ALTER TABLE pf2_character_presentation ADD COLUMN foundry_chat_message_id TEXT')
      }
      await manager.query('CREATE INDEX IF NOT EXISTS idx_pf2_character_foundry_delivery ON pf2_character_presentation(foundry_chat_queued, foundry_chat_message_id)')
    })

    await this.applyMigration('055-choice-libre', async manager => {
      await manager.query("CREATE TABLE IF NOT EXISTS pf2_choice_quest (thread_id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('unassigned','mission','blocked','personal','rp')), campaign_id TEXT NOT NULL DEFAULT '', module_key TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)")
      await manager.query("CREATE TABLE IF NOT EXISTS pf2_choice_module (module_key TEXT PRIMARY KEY, checklist TEXT NOT NULL DEFAULT '{}', progress TEXT NOT NULL DEFAULT 'todo' CHECK(progress IN ('todo','started','done')), updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)")
      await manager.query("CREATE TABLE IF NOT EXISTS pf2_choice_template (module_key TEXT PRIMARY KEY, body_json TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)")
      // Initial MJ mappings, without claiming any unverified module is ready.
      const links = [
        [
          "1566788767245930547",
          "mission",
          "resource:88e84168-4d85-41fa-975d-101fbab3004c",
          "[\"resource:88e84168-4d85-41fa-975d-101fbab3004c\",\"\"]",
          "Source Trilemma TRI-040 : adaptation à préparer."
        ],
        [
          "1570562168863326229",
          "mission",
          "open-road",
          "[\"pfs-season-1-1-08\",\"\"]",
          "Scénario suivant du Pacte."
        ],
        [
          "1565035121000583311",
          "mission",
          "seven-dooms-for-sandpoint",
          "[\"seven-dooms-for-sandpoint-adventure\",\"crocs-sifflets-et-volpepite\"]",
          "Foundry : base existante, ajustements à vérifier."
        ],
        [
          "1566789404641599571",
          "mission",
          "age-of-ashes",
          "[\"age-of-ashes-volume-1\",\"griffes-de-braise-sous-altaerein\"]",
          "Préparer la carte Foundry."
        ],
        [
          "1565048449102258286",
          "unassigned",
          "",
          "",
          "Retrouver le scénario de l’astrologue ; source non confirmée."
        ],
        [
          "1566892471617716301",
          "mission",
          "agents-of-edgewatch",
          "[\"agents-of-edgewatch-adventure-1\",\"palais-des-reves\"]",
          "Foundry, PNJ et adaptation à préparer."
        ],
        [
          "1565048431544766576",
          "unassigned",
          "",
          "",
          "Campagne maison : prochain module à créer."
        ],
        [
          "1565048047833190521",
          "mission",
          "extinction-curse",
          "[\"extinction-curse-volume-1\",\"ermitage-de-la-foudre-benie\"]",
          "Préparer la fiche et Foundry."
        ],
        [
          "1566893402883096592",
          "mission",
          "extinction-curse",
          "",
          "Choisir le prochain objectif du cirque."
        ],
        [
          "1565048387739451562",
          "mission",
          "seven-dooms-for-sandpoint",
          "[\"seven-dooms-for-sandpoint-adventure\",\"enquetes-et-preparatifs-a-pointesable\"]",
          "Finaliser les enquêtes secondaires."
        ],
        [
          "1565048269015490581",
          "blocked",
          "agents-of-edgewatch",
          "[\"agents-of-edgewatch-adventure-5\",\"gagner-la-confiance-de-miogimo\"]",
          "Débloqué bien plus tard dans la campagne."
        ],
        [
          "1565048251747409920",
          "blocked",
          "agents-of-edgewatch",
          "",
          "Pas de module autonome ; avancer dans la campagne."
        ],
        [
          "1565048468408504410",
          "mission",
          "seven-dooms-for-sandpoint",
          "[\"seven-dooms-for-sandpoint-adventure\",\"rituel-pour-nualia\"]",
          "Préparer Foundry et la séance."
        ],
        [
          "1565047873161142333",
          "mission",
          "crown-of-the-kobold-king",
          "[\"crown-of-the-kobold-king\",\"appels-de-nid-du-faucon\"]",
          "Vérifier cartes, Foundry et préparation."
        ],
        [
          "1565048289961705632",
          "rp",
          "",
          "",
          "Piste narrative, pas de module autonome."
        ],
        [
          "1565048492492062720",
          "personal",
          "",
          "",
          "Quête personnelle de Yaz."
        ],
        [
          "1570560596833861633",
          "personal",
          "",
          "",
          "Quête personnelle."
        ]
      ]
      for (const link of links) await manager.query('INSERT OR IGNORE INTO pf2_choice_quest (thread_id,kind,campaign_id,module_key,note) SELECT ?,?,?,?,? WHERE EXISTS (SELECT 1 FROM pf2_discord_quest WHERE thread_id=?)', [...link, link[0]])
    })

    await this.applyMigration('056-preparation-assets', async manager => {
      await manager.query(`CREATE TABLE IF NOT EXISTS pf2_preparation_asset (
        id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('personnage','illustration')),
        campaign_id TEXT NOT NULL, campaign_title TEXT NOT NULL, title TEXT NOT NULL,
        portrait_url TEXT NOT NULL DEFAULT '', ascendance TEXT NOT NULL DEFAULT '',
        revision INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`)
      const columns = await manager.query('PRAGMA table_info(pf2_character_presentation)') as Array<{name:string}>
      if (!columns.some(column => column.name === 'presentation_kind')) {
        await manager.query("ALTER TABLE pf2_character_presentation ADD COLUMN presentation_kind TEXT NOT NULL DEFAULT 'character'")
      }
    })
    await this.applyMigration('057-session-coin-awards', migrateSessionCoinAwards)
    await this.applyMigration('058-choice-module-remaining-tasks', async manager => {
      const columns = await manager.query('PRAGMA table_info(pf2_choice_module)') as Array<{name:string}>
      if (!columns.some(column => column.name === 'remaining_tasks')) {
        await manager.query("ALTER TABLE pf2_choice_module ADD COLUMN remaining_tasks TEXT NOT NULL DEFAULT ''")
      }
    })
    await this.applyMigration('059-choice-quest-dimensions', async manager => {
      await manager.query("ALTER TABLE pf2_choice_quest ADD COLUMN nature TEXT NOT NULL DEFAULT 'unassigned' CHECK(nature IN ('unassigned','mission','rp','dependent'))")
      await manager.query("ALTER TABLE pf2_choice_quest ADD COLUMN blocked INTEGER NOT NULL DEFAULT 0 CHECK(blocked IN (0,1))")
      await manager.query("ALTER TABLE pf2_choice_quest ADD COLUMN personal INTEGER NOT NULL DEFAULT 0 CHECK(personal IN (0,1))")
      await manager.query("ALTER TABLE pf2_choice_quest ADD COLUMN character_ids TEXT NOT NULL DEFAULT '[]'")
      await manager.query("ALTER TABLE pf2_choice_quest ADD COLUMN depends_on_thread_id TEXT NOT NULL DEFAULT ''")
      await manager.query("UPDATE pf2_choice_quest SET nature=CASE kind WHEN 'blocked' THEN 'mission' WHEN 'personal' THEN 'rp' ELSE kind END, blocked=CASE WHEN kind='blocked' THEN 1 ELSE 0 END, personal=CASE WHEN kind='personal' THEN 1 ELSE 0 END")
    })
    await this.applyMigration('059-foundry-embedded-item-edits', migrateFoundryItemEdits)
    await this.applyMigration('060-player-character-help', async manager => {
      await manager.query(`CREATE TABLE IF NOT EXISTS pf2_player_character_help (
        npc_id TEXT PRIMARY KEY,
        how_to_play TEXT NOT NULL DEFAULT '',
        next_level TEXT NOT NULL DEFAULT '',
        progression TEXT NOT NULL DEFAULT '',
        next_level_for INTEGER,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CHECK(next_level_for IS NULL OR (next_level_for BETWEEN 2 AND 20))
      )`)
      for (const npcId of ['npc_pj_sashka', 'npc_pj_pepin', 'npc_pj_zab', 'npc_pj_vaga', 'npc_pj_neyla_ketta']) {
        await manager.query('INSERT OR IGNORE INTO pf2_player_character_help(npc_id) VALUES (?)', [npcId])
      }
    })

    await this.applyMigration('061-player-help-unfinished-level', async manager => {
      // Character level and completed level-up choices are distinct concepts.
      await manager.query('ALTER TABLE pf2_player_character_help ADD COLUMN unfinished_level INTEGER CHECK(unfinished_level IS NULL OR (unfinished_level BETWEEN 2 AND 20))')
      // MJ explicitly confirmed on 25 Nov: Pépin is 4 but has not finalized his level 4.
      // Seed only once; later changes in the Wiki must remain authoritative.
      await manager.query("UPDATE pf2_player_character_help SET unfinished_level=4, next_level_for=COALESCE(next_level_for, 4), updated_at=CURRENT_TIMESTAMP WHERE npc_id='npc_pj_pepin' AND unfinished_level IS NULL")
    })
    await this.applyMigration('062-session-jdr-table', async manager => {
      await manager.query("ALTER TABLE pf2_session ADD COLUMN jdr_table_id TEXT NOT NULL DEFAULT 'pathfinder-society' CHECK (jdr_table_id IN ('pathfinder-society', 'season-of-ghosts'))")
      await manager.query('DROP INDEX IF EXISTS idx_pf2_session_number')
      await manager.query('CREATE UNIQUE INDEX idx_pf2_session_table_number ON pf2_session (jdr_table_id, session_number)')
    })
    await this.applyMigration('063-player-profile-jdr-table', async manager => {
      await manager.query("ALTER TABLE pf2_player_character_profile ADD COLUMN jdr_table_id TEXT NOT NULL DEFAULT 'pathfinder-society' CHECK (jdr_table_id IN ('pathfinder-society', 'season-of-ghosts'))")
      await manager.query('ALTER TABLE pf2_player_character_profile ADD COLUMN foundry_actor_uuid TEXT')
      await manager.query('CREATE UNIQUE INDEX idx_pf2_profile_foundry_actor ON pf2_player_character_profile(foundry_actor_uuid) WHERE foundry_actor_uuid IS NOT NULL')
      await manager.query('CREATE INDEX idx_pf2_profile_table_players ON pf2_player_character_profile(jdr_table_id, is_player)')
    })
    await this.applyMigration('064-preparation-table-and-planning', async manager => {
      await manager.query("ALTER TABLE pf2_session_preparation ADD COLUMN jdr_table_id TEXT NOT NULL DEFAULT 'pathfinder-society' CHECK (jdr_table_id IN ('pathfinder-society','season-of-ghosts'))")
      await manager.query('CREATE INDEX idx_pf2_preparation_table ON pf2_session_preparation(jdr_table_id,updated_at)')
      await manager.query("CREATE TABLE pf2_ghosts_planning (id INTEGER PRIMARY KEY CHECK(id=1), planned_date TEXT NOT NULL, guild_id TEXT NOT NULL, channel_id TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)")
    })
    await this.assertDatabaseIntegrity(this.dataSource, 'base SQLite après migrations')
  }

  private async createSessionTable(manager: EntityManager): Promise<void> {
    await manager.query("CREATE TABLE IF NOT EXISTS pf2_session (id TEXT PRIMARY KEY, date TEXT NOT NULL, in_game_start_date TEXT NOT NULL DEFAULT '', in_game_end_date TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, participants TEXT NOT NULL DEFAULT '[]', long_summary_author TEXT, short_summary_author TEXT, session_xp INTEGER NOT NULL DEFAULT 0, long_summary_xp INTEGER NOT NULL DEFAULT 0, short_summary_xp INTEGER NOT NULL DEFAULT 0, long_summary TEXT NOT NULL DEFAULT '', short_summary TEXT NOT NULL DEFAULT '', published INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)")
    await manager.query('CREATE INDEX IF NOT EXISTS idx_pf2_session_date ON pf2_session (date)')
  }

  private async applyMigration(id: string, apply: (manager: EntityManager) => Promise<void>): Promise<void> {
    const rows = await this.dataSource.query('SELECT id FROM pf2_schema_migration WHERE id = ?', [id]) as Array<{ id: string }>
    if (rows.length) return
    if (!this.migrationBackupHandled) await this.ensureMigrationBackup(id)
    await this.dataSource.transaction(async (manager) => {
      const applied = await manager.query('SELECT id FROM pf2_schema_migration WHERE id = ?', [id]) as Array<{ id: string }>
      if (applied.length) return
      await apply(manager)
      await manager.query('INSERT INTO pf2_schema_migration (id) VALUES (?)', [id])
    })
  }

  private async hasExistingApplicationSchema(): Promise<boolean> {
    const rows = await this.dataSource.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'pf2_schema_migration' LIMIT 1") as Array<{ name: string }>
    return rows.length > 0
  }

  private async ensureMigrationBackup(nextMigrationId: string): Promise<void> {
    if (this.migrationBackupHandled) return
    if (!this.migrationBackupRequired) {
      this.migrationBackupHandled = true
      return
    }

    const database = this.dataSource.options.database
    if (typeof database !== 'string' || database === ':memory:') {
      throw new Error(`Impossible de sauvegarder SQLite avant ${nextMigrationId} : chemin de base non persistant.`)
    }

    await this.assertDatabaseIntegrity(this.dataSource, 'base SQLite avant migrations')

    const backupDirectory = resolve(this.storageRoot, 'backups', 'database')
    await mkdir(backupDirectory, { recursive: true })
    const prefix = nextMigrationId.match(/^\d+/)?.[0] ?? this.slug(nextMigrationId)
    const timestamp = this.backupTimestamp(new Date())
    const backupPath = resolve(backupDirectory, `pf2-before-${prefix}-${timestamp}.sqlite`)

    await this.dataSource.query('VACUUM INTO ?', [backupPath])

    const verification = new DataSource({ type: 'sqlite', database: backupPath })
    try {
      await verification.initialize()
      await this.assertDatabaseIntegrity(verification, `backup SQLite ${backupPath}`)
    } finally {
      if (verification.isInitialized) await verification.destroy()
    }

    this.migrationBackupHandled = true
    this.logger.log(`Backup SQLite pré-migration créé et vérifié avant ${nextMigrationId} : ${backupPath}`)
  }

  private async assertDatabaseIntegrity(dataSource: DataSource, label: string): Promise<void> {
    const rows = await dataSource.query('PRAGMA integrity_check') as Array<Record<string, unknown>>
    const messages = rows.flatMap((row) => Object.values(row)).map((value) => String(value))
    if (messages.length !== 1 || messages[0].toLowerCase() !== 'ok') {
      throw new Error(`${label} invalide : ${messages.join('; ') || 'aucun résultat de PRAGMA integrity_check'}`)
    }
  }

  private backupTimestamp(date: Date): string {
    const iso = date.toISOString()
    return `${iso.slice(0, 10).replace(/-/g, '')}-${iso.slice(11, 19).replace(/:/g, '')}-${iso.slice(20, 23)}`
  }

  private async ensureStorageDirectories(): Promise<void> {
    await Promise.all(['portraits', 'illustrations', 'maps', 'documents', 'documents/scenario-packages', 'backups/database'].map((directory) => mkdir(resolve(this.storageRoot, directory), { recursive: true })))
  }

  private async seedCurrentData(): Promise<void> {
    for (const kind of Object.keys(referenceFiles) as ReferenceKind[]) {
      const recordKind = kind === 'factions' ? 'faction' : kind === 'lieux' ? 'lieu' : kind === 'regions' ? 'region' : kind === 'evenements' ? 'evenement' : 'pnj'
      if (await this.count(recordKind)) continue
      const payload = await this.readJson(referenceFiles[kind])
      const items = Array.isArray(payload) ? payload : this.object(payload).items
      if (Array.isArray(items)) for (const item of items) if (this.isObject(item)) await this.upsert(recordKind, this.identifier(item), this.name(item), item)
    }

    const previousCatalogueMarker = await this.get('catalogue', 'canonical')
    const referencesAlreadyReconciled = previousCatalogueMarker?.legacyReferencesReconciled === true
    if (!referencesAlreadyReconciled) {
      for (const kind of Object.keys(referenceFiles) as ReferenceKind[]) {
        const recordKind = kind === 'factions' ? 'faction' : kind === 'lieux' ? 'lieu' : kind === 'regions' ? 'region' : kind === 'evenements' ? 'evenement' : 'pnj'
        const payload = await this.readJson(referenceFiles[kind])
        const items = Array.isArray(payload) ? payload : this.object(payload).items
        if (!Array.isArray(items)) continue
        for (const item of items) {
          if (!this.isObject(item)) continue
          const id = this.identifier(item)
          if (!(await this.get(recordKind, id))) await this.upsert(recordKind, id, this.name(item), item)
        }
      }
    }

    if (!(await this.get('curation', 'user-curation'))) await this.saveCuration(this.object(await this.readJson('old/user-curation.json')))
    if (!(await this.get('geography-config', 'canonical'))) await this.saveGeographyConfig(this.object(await this.readJson('old/geography-overrides.json')))

    if (!(await this.catalogueEntityCount())) {
      const legacyCatalogue = this.object(await this.readJson('old/catalogue-pf2.json'))
      await this.replaceCatalogueSnapshot(legacyCatalogue)
    }
    const catalogue = await this.readCatalogueSnapshot()
    await this.upsert('catalogue', 'canonical', 'Catalogue PF2 migré vers SQLite', { migratedTo: 'pf2_catalogue_entity', assetsTable: 'pf2_library_asset', schemaVersion: catalogue.schemaVersion ?? 2, legacyReferencesReconciled: true })

    const entries = Array.isArray(catalogue.entries) ? catalogue.entries : []
    for (const entry of entries) {
      if (!this.isObject(entry)) continue
      const id = this.identifier(entry)
      if (!(await this.get('scenario', id))) await this.upsert('scenario', id, this.title(entry), entry)
    }
  }

  private async listAll(kind: Pf2RecordKind): Promise<Record<string, unknown>[]> {
    const rows = await this.dataSource.query('SELECT id, name, payload FROM pf2_record WHERE kind = ? ORDER BY name COLLATE NOCASE, id', [kind]) as RecordRow[]
    return rows.map((row) => this.object(JSON.parse(row.payload)))
  }

  private scopeOf(record: Record<string, unknown>): Pf2RecordScope {
    return record.scope === 'scenario' && typeof record.ownerScenarioId === 'string' && record.ownerScenarioId.trim() ? 'scenario' : 'global'
  }

  private normalizedScope(kind: Pf2RecordKind, record: Record<string, unknown>): Record<string, unknown> {
    if (!(['pnj', 'lieu', 'region', 'faction', 'evenement'] as Pf2RecordKind[]).includes(kind)) return record
    if (record.scope === 'scenario' && typeof record.ownerScenarioId === 'string' && record.ownerScenarioId.trim()) return { ...record, scope: 'scenario', ownerScenarioId: record.ownerScenarioId.trim() }
    const next: Record<string, unknown> = { ...record, scope: 'global' }
    delete next.ownerScenarioId
    return next
  }

  private ownerScenarioIdOf(record: Record<string, unknown>): string {
    return this.scopeOf(record) === 'scenario' ? String(record.ownerScenarioId).trim() : ''
  }

  private async excludedScenarioOwners(): Promise<Set<string>> {
    const curation = await this.readCuration()
    const catalogue = await this.readCatalogueSnapshot()
    const parents = new Map<string, string>()
    const addParent = (id: unknown, parentId: unknown) => {
      if (typeof id === 'string' && id && typeof parentId === 'string' && parentId && id !== parentId) parents.set(id, parentId)
    }
    const addParts = (ownerId: unknown, value: unknown) => {
      if (!Array.isArray(value)) return
      for (const raw of value) {
        const part = this.object(raw)
        addParent(part.id, ownerId)
        addParts(part.id, part.parts)
      }
    }
    for (const entry of Array.isArray(catalogue.entries) ? catalogue.entries : []) {
      const item = this.object(entry)
      addParent(item.id, item.collectionId)
      addParts(item.id, item.parts)
      addParent(item.id, item.legacyEntryId)
    }
    for (const collection of Array.isArray(catalogue.collections) ? catalogue.collections : []) {
      const item = this.object(collection)
      addParent(item.id, item.parentId)
      addParent(item.id, item.legacyEntryId)
    }
    for (const container of Array.isArray(catalogue.containers) ? catalogue.containers : []) addParent(this.object(container).id, this.object(container).parentId)
    for (const playable of Array.isArray(catalogue.playableUnits) ? catalogue.playableUnits : []) {
      const item = this.object(playable)
      addParent(item.id, item.parentId)
      addParent(item.id, item.legacyEntryId)
    }
    for (const component of Array.isArray(catalogue.components) ? catalogue.components : []) addParent(this.object(component).id, this.object(component).ownerId)

    const direct = (id: string): boolean | undefined => {
      const byId = this.object(curation.byId)
      const entries = this.object(curation.entries)
      const value = this.object(byId[id] ?? entries[id])
      if (value.progress === 'Écarté') return true
      if (typeof value.excluded === 'boolean') return value.excluded
      if (value.inclusion === 'excluded') return true
      if (value.inclusion === 'reinstated') return false
      if (this.strings(curation.includedCampaignIds).includes(id)) return false
      if (this.strings(curation.excludedCampaignIds).includes(id) || this.strings(curation.excludedScenarioIds).includes(id)) return true
      return undefined
    }
    const memo = new Map<string, boolean>()
    const excluded = (id: string, visiting = new Set<string>()): boolean => {
      if (memo.has(id)) return memo.get(id)!
      if (visiting.has(id)) return false
      const own = direct(id)
      if (own !== undefined) { memo.set(id, own); return own }
      const parent = parents.get(id)
      const result = parent ? excluded(parent, new Set([...visiting, id])) : false
      memo.set(id, result)
      return result
    }
    const ownerIds = new Set<string>()
    for (const kind of ['pnj', 'lieu', 'region', 'faction', 'evenement'] as Pf2RecordKind[]) for (const record of await this.listAll(kind)) if (this.scopeOf(record) === 'scenario') ownerIds.add(this.ownerScenarioIdOf(record))
    return new Set([...ownerIds].filter((id) => excluded(id)))
  }

  private async get(kind: Pf2RecordKind, id: string): Promise<Record<string, unknown> | null> {
    const rows = await this.dataSource.query('SELECT payload FROM pf2_record WHERE kind = ? AND id = ?', [kind, id]) as Array<{ payload: string }>
    return rows[0] ? this.object(JSON.parse(rows[0].payload)) : null
  }

  private async count(kind: Pf2RecordKind): Promise<number> {
    const rows = await this.dataSource.query('SELECT COUNT(*) AS count FROM pf2_record WHERE kind = ?', [kind]) as Array<{ count: number }>
    return Number(rows[0]?.count ?? 0)
  }

  private async upsert(kind: Pf2RecordKind, id: string, name: string, payload: Record<string, unknown>, manager: DataSource | EntityManager = this.dataSource): Promise<void> {
    const stored = this.normalizedScope(kind, payload)
    await manager.query('INSERT INTO pf2_record (kind, id, name, payload, created_at, updated_at) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(kind, id) DO UPDATE SET name = excluded.name, payload = excluded.payload, updated_at = CURRENT_TIMESTAMP', [kind, id, name, JSON.stringify(stored)])
  }

  private catalogueEntityName(item: Record<string, unknown>): string | null {
    const titles = this.object(item.titles)
    const candidates = [item.titleFr, item.titleOriginal, item.title, item.nom, titles.fr, titles.original, item.id]
    const value = candidates.find((candidate) => typeof candidate === 'string' && candidate.trim())
    return typeof value === 'string' ? value.trim() : null
  }

  private catalogueFileToAsset(value: unknown, sortOrder: number): LibraryAsset[] {
    if (!this.isObject(value)) return []
    const id = typeof value.id === 'string' && value.id.trim() ? value.id.trim() : `asset-${sortOrder + 1}`
    const path = typeof value.path === 'string' ? value.path.trim() : ''
    if (!path) return []
    const filename = typeof value.filename === 'string' && value.filename.trim() ? value.filename.trim() : path.split('/').at(-1) ?? path
    const association = this.object(value.association)
    const language = typeof value.languageHint === 'string' ? value.languageHint : null
    const variant = value.translationVariant === true ? 'translationUnofficial' : null
    const targetId = typeof association.itemId === 'string' ? association.itemId : typeof association.campaignId === 'string' ? association.campaignId : null
    const targetKind = typeof association.itemId === 'string' ? 'item' : typeof association.campaignId === 'string' ? 'container' : null
    return [{
      id, path, filename, assetType: path.toLowerCase().endsWith('.zip') ? 'zip' : 'pdf', targetId, targetKind,
      role: typeof value.roleHint === 'string' ? value.roleHint : null, language, variant, completeness: null, translationOf: typeof value.translationOf === 'string' ? value.translationOf : null,
      associationStatus: typeof association.status === 'string' ? association.status : 'unassociated', associationScore: null,
      evidence: Array.isArray(association.evidence) ? association.evidence.filter((item): item is string => typeof item === 'string') : [],
      metadata: value, present: true, lastSeenAt: null, sortOrder
    }]
  }

  private assetToCatalogueFile(asset: LibraryAsset): Record<string, unknown> {
    // `metadata` conserve le fichier catalogue original. Les colonnes dédiées
    // servent aux recherches/indexations sans réécrire silencieusement le JSON
    // lors d'un export : un aller-retour DB doit rester sans perte.
    return { ...asset.metadata, id: asset.id, path: asset.path, filename: asset.filename }
  }

  private async upsertLibraryAsset(asset: LibraryAsset, manager: DataSource | EntityManager = this.dataSource): Promise<void> {
    await manager.query(
      'INSERT INTO pf2_library_asset (id, path, filename, asset_type, target_id, target_kind, role, language, variant, completeness, translation_of, association_status, association_score, evidence, metadata, present, last_seen_at, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET path = excluded.path, filename = excluded.filename, asset_type = excluded.asset_type, target_id = excluded.target_id, target_kind = excluded.target_kind, role = excluded.role, language = excluded.language, variant = excluded.variant, completeness = excluded.completeness, translation_of = excluded.translation_of, association_status = excluded.association_status, association_score = excluded.association_score, evidence = excluded.evidence, metadata = excluded.metadata, present = excluded.present, last_seen_at = excluded.last_seen_at, sort_order = excluded.sort_order, updated_at = CURRENT_TIMESTAMP',
      [asset.id, asset.path, asset.filename, asset.assetType, asset.targetId, asset.targetKind, asset.role, asset.language, asset.variant, asset.completeness, asset.translationOf, asset.associationStatus, asset.associationScore, JSON.stringify(asset.evidence), JSON.stringify(asset.metadata), asset.present ? 1 : 0, asset.lastSeenAt, asset.sortOrder]
    )
  }

  private stringArrayJson(value: unknown): string[] {
    try { const parsed = typeof value === 'string' ? JSON.parse(value) : value; return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [] } catch { return [] }
  }

  private strings(value: unknown): string[] { return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && Boolean(item.trim())).map((item) => item.trim()) : [] }

  private objectJson(value: unknown): Record<string, unknown> {
    try { return this.object(typeof value === 'string' ? JSON.parse(value) : value) } catch { return {} }
  }

  private async attachSessionContent(sessions: Pf2Session[]): Promise<Pf2Session[]> {
    if (!sessions.length) return sessions
    const placeholders = sessions.map(() => '?').join(', ')
    const rows = await this.dataSource.query(`SELECT session_id, scenario_id, component_id, sort_order FROM pf2_session_content WHERE session_id IN (${placeholders}) ORDER BY session_id, sort_order, scenario_id, component_id`, sessions.map((session) => session.id)) as SessionContentRow[]
    const bySession = new Map<string, Pf2SessionContentLink[]>()
    for (const row of rows) {
      const links = bySession.get(row.session_id) ?? []
      links.push({ scenarioId: row.scenario_id, componentId: row.component_id || null, sortOrder: Number(row.sort_order ?? links.length) })
      bySession.set(row.session_id, links)
    }
    return sessions.map((session) => ({ ...session, content: bySession.get(session.id) ?? [] }))
  }

  private async sessionContentInput(value: unknown, fallback: Pf2SessionContentLink[], tableId: JdrTableId): Promise<Pf2SessionContentLink[]> {
    if (value === undefined) return fallback.map((link, index) => ({ scenarioId: link.scenarioId, componentId: link.componentId ?? null, sortOrder: index }))
    if (!Array.isArray(value)) throw new Error('content doit être une liste de scénarios/composants joués.')

    const links: Pf2SessionContentLink[] = []
    const seen = new Set<string>()
    for (const [index, raw] of value.entries()) {
      if (!this.isObject(raw)) throw new Error(`content[${index}] doit être un objet.`)
      const scenarioId = typeof raw.scenarioId === 'string' ? raw.scenarioId.trim() : ''
      if (!scenarioId) throw new Error(`content[${index}].scenarioId est obligatoire.`)
      const componentId = raw.componentId === null || raw.componentId === undefined || raw.componentId === '' ? null : typeof raw.componentId === 'string' ? raw.componentId.trim() : ''
      if (componentId === '') throw new Error(`content[${index}].componentId est invalide.`)
      const key = `${scenarioId}\u0000${componentId ?? ''}`
      if (seen.has(key)) throw new Error(`Lien de séance dupliqué : ${scenarioId}${componentId ? ` / ${componentId}` : ''}.`)
      seen.add(key)
      links.push({ scenarioId, componentId, sortOrder: index })
    }

    const scenarioIds = [...new Set(links.map((link) => link.scenarioId))]
    if (!scenarioIds.length) return links

    // Une séance peut référencer :
    // - une entrée de catalogue classique ;
    // - une partie jouable imbriquée dans une campagne
    //   (ex. extinction-curse-volume-1).
    //
    // Le wiki expose ces parties comme scénarios sélectionnables :
    // la validation SQLite doit donc résoudre exactement les mêmes IDs.
    const rows = await this.dataSource.query(
      "SELECT id, payload FROM pf2_catalogue_entity WHERE entity_kind = 'entry'",
    ) as Array<{ id: string; payload: string }>

    const entries = new Map<string, Record<string, unknown>>()
    const roots = new Map<string,string>()

    for (const row of rows) {
      const entry = this.objectJson(row.payload)

      // L'entrée principale reste prioritaire si jamais un ID était dupliqué.
      entries.set(row.id, entry)
      roots.set(row.id,row.id)

      const parts = Array.isArray(entry.parts) ? entry.parts : []
      for (const rawPart of parts) {
        if (!this.isObject(rawPart)) continue

        const partId = typeof rawPart.id === 'string'
          ? rawPart.id.trim()
          : ''

        if (!partId || entries.has(partId)) continue
        entries.set(partId, rawPart)
        roots.set(partId,row.id)
      }
    }

    for (const scenarioId of scenarioIds) {
      if (!entries.has(scenarioId)) {
        throw new Error(`Scénario de séance introuvable : ${scenarioId}.`)
      }
      if (tableForCampaign(roots.get(scenarioId)!) !== tableId) throw new Error(`Scénario hors de cette table : ${scenarioId}.`)
    }

    for (const link of links) {
      if (!link.componentId) continue

      const entry = entries.get(link.scenarioId) ?? {}
      const components = Array.isArray(entry.playableComponents)
        ? entry.playableComponents
        : []

      const exists = components.some(
        (raw) => this.isObject(raw) && raw.id === link.componentId,
      )

      if (!exists) {
        throw new Error(
          `Composant jouable introuvable pour ${link.scenarioId} : ${link.componentId}.`,
        )
      }
    }

    return links
  }

  private async replaceSessionContent(sessionId: string, links: Pf2SessionContentLink[], manager: DataSource | EntityManager = this.dataSource): Promise<void> {
    await manager.query('DELETE FROM pf2_session_content WHERE session_id = ?', [sessionId])
    for (const link of links) {
      await manager.query('INSERT INTO pf2_session_content (session_id, scenario_id, component_id, sort_order, created_at) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)', [sessionId, link.scenarioId, link.componentId ?? '', link.sortOrder])
    }
  }

  private async assertSessionCharacters(tableId: JdrTableId, session: Pick<Pf2Session, 'participants' | 'shortSummaryAuthor' | 'longSummaryAuthor'>, manager: DataSource | EntityManager = this.dataSource): Promise<void> {
    const ids = [...new Set([...session.participants, session.shortSummaryAuthor, session.longSummaryAuthor].filter((id): id is string => !!id))]
    for (const id of ids) {
      // The legacy table still accepts historical Actor UUIDs absent from the
      // codex/cache. Explicit profiles of the other table are never valid.
      const rows = await manager.query('SELECT jdr_table_id,is_player FROM pf2_player_character_profile WHERE npc_id=?', [id]) as Array<{jdr_table_id:string;is_player:number}>
      if (tableId === LEGACY_JDR_TABLE_ID) {
        if (rows.some(row=>row.jdr_table_id!==tableId)) throw new Error('Personnage joueur hors de cette table.')
      } else if (!rows.some(row=>row.jdr_table_id===tableId && row.is_player===1)) {
        throw new Error('Personnage joueur introuvable pour cette table.')
      }
    }
  }

  private async assertAvailableSessionNumber(sessionNumber: number, tableId: JdrTableId, exceptId?: string): Promise<void> {
    const rows = await this.dataSource.query('SELECT id FROM pf2_session WHERE session_number = ? AND jdr_table_id = ? AND id <> ?', [sessionNumber, tableId, exceptId ?? '']) as Array<{ id: string }>
    if (rows.length) throw new Error(`Le numéro de résumé ${sessionNumber} existe déjà.`)
  }

  async tablePlayerNames(tableId: JdrTableId): Promise<Map<string,string>> {
    if (!isJdrTableId(tableId)) throw new Error('Table de JDR inconnue.')
    const rows = await this.dataSource.query('SELECT npc_id,display_name FROM pf2_player_character_profile WHERE jdr_table_id=? AND is_player=1',[tableId]) as Array<{npc_id:string;display_name:string}>
    return new Map(rows.map(row=>[row.npc_id,row.display_name]))
  }

  async saveSessionDiscordMessageId(id: string, messageId: string, tableId: JdrTableId = LEGACY_JDR_TABLE_ID): Promise<void> {
    await this.dataSource.query('UPDATE pf2_session SET discord_message_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND jdr_table_id = ?', [messageId, this.requiredSessionId(id), tableId])
  }

  private async readJson(filename: string): Promise<unknown> {
    try {
      return JSON.parse(await readFile(resolve(this.seedRoot, filename), 'utf8')) as unknown
    } catch (error) {
      // Compatibilité de déploiement : pendant la première bascule, les seeds
      // peuvent encore être à la racine de data/. Le runtime n'en dépend plus
      // une fois SQLite initialisé, mais on évite qu'un simple overlay de code
      // rende le redémarrage impossible avant le déplacement vers data/old/.
      if (filename.startsWith('old/') && error instanceof Error && 'code' in error && (error as NodeJS.ErrnoException).code === 'ENOENT') {
        return JSON.parse(await readFile(resolve(this.seedRoot, filename.slice(4)), 'utf8')) as unknown
      }
      throw error
    }
  }

  private identifier(item: Record<string, unknown>): string {
    const id = typeof item.id === 'string' ? item.id.trim() : ''
    if (!id) throw new Error('Chaque entrée doit avoir un identifiant.')
    return id
  }

  private name(item: Record<string, unknown>): string { return typeof item.nom === 'string' ? item.nom.trim() : this.title(item) }
  private title(item: Record<string, unknown>): string { return typeof item.titleFr === 'string' ? item.titleFr : typeof item.titleOriginal === 'string' ? item.titleOriginal : typeof item.id === 'string' ? item.id : '' }
  private session(row: SessionRow): Pf2Session { return { id: row.id, jdrTableId: row.jdr_table_id, sessionNumber: row.session_number, date: row.date, inGameStartDate: row.in_game_start_date ?? '', inGameEndDate: row.in_game_end_date ?? '', title: row.title, participants: this.participants(JSON.parse(row.participants), []), longSummaryAuthor: row.long_summary_author, shortSummaryAuthor: row.short_summary_author, sessionXp: row.session_xp, longSummaryXp: row.long_summary_xp, shortSummaryXp: row.short_summary_xp, shortSummary: row.short_summary, discordMessageId: row.discord_message_id, published: Number(row.published) !== 0, createdAt: row.created_at, updatedAt: row.updated_at } }
  private sessionInput(input: Pf2SessionInput, current?: Pf2Session): Omit<Pf2Session, 'id' | 'discordMessageId' | 'createdAt' | 'updatedAt'> {
    return {
      sessionNumber: this.sessionNumber(input.sessionNumber, current?.sessionNumber),
      date: this.optionalDate(input.date, current?.date ?? ''),
      inGameStartDate: this.optionalDate(input.inGameStartDate, current?.inGameStartDate ?? ''),
      inGameEndDate: this.optionalDate(input.inGameEndDate ?? input.endDate, current?.inGameEndDate ?? ''),
      title: this.text(input.title, 'title', current?.title ?? ''),
      participants: this.participants(input.participants, current?.participants ?? []),
      longSummaryAuthor: this.playerId(input.longSummaryAuthor, current?.longSummaryAuthor ?? null),
      shortSummaryAuthor: this.playerId(input.shortSummaryAuthor, current?.shortSummaryAuthor ?? null),
      sessionXp: this.experience(input.sessionXp, 'sessionXp', current?.sessionXp ?? 0),
      longSummaryXp: this.experience(input.longSummaryXp, 'longSummaryXp', current?.longSummaryXp ?? 0),
      shortSummaryXp: this.experience(input.shortSummaryXp, 'shortSummaryXp', current?.shortSummaryXp ?? 0),
      shortSummary: this.text(input.shortSummary, 'shortSummary', current?.shortSummary ?? ''),
      published: input.published === undefined ? current?.published ?? false : input.published === true
    }
  }
  private sessionId(value: unknown): string | null { return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(value) ? value : null }
  private requiredSessionId(value: unknown): string { const id = this.sessionId(value); if (!id) throw new Error('Identifiant de séance invalide.'); return id }
  private optionalDate(value: unknown, fallback: string): string { const date = value === undefined ? fallback : value; if (typeof date !== 'string' || (date && !/^\d{4}-\d{2}-\d{2}$/.test(date))) throw new Error('date doit être vide ou au format YYYY-MM-DD.'); return date }
  private sessionNumber(value: unknown, fallback?: number): number { const number = value === undefined ? fallback : value; if (typeof number !== 'number' || !Number.isInteger(number) || number < 1) throw new Error('Le numéro de résumé est obligatoire et doit être un entier positif.'); return number }
  private legacyDate(...values: unknown[]): string { for (const value of values) if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value; return '1970-01-01' }
  private legacyTitle(value: unknown, id: string): string { return typeof value === 'string' && value.trim() ? value.trim() : `Séance migrée ${id}` }
  private text(value: unknown, label: string, fallback: string, required = false): string { const text = value === undefined ? fallback : value; if (typeof text !== 'string' || (required && !text.trim())) throw new Error(`${label} est obligatoire.`); return text.trim() }
  private participants(value: unknown, fallback: string[]): string[] { const items = value === undefined ? fallback : value; if (!Array.isArray(items) || items.some((item) => typeof item !== 'string' || !item.trim())) throw new Error('participants doit être une liste d’identifiants de PJ.') ; return [...new Set(items.map((item) => item.trim()))] }
  private numberList(value: string): number[] { try { const parsed = JSON.parse(value) as unknown; return Array.isArray(parsed) ? [...new Set(parsed.filter((item): item is number => typeof item === 'number' && Number.isInteger(item) && item > 0))] : [] } catch { return [] } }
  private playerId(value: unknown, fallback: string | null): string | null { const id = value === undefined ? fallback : value; if (id === null || id === '') return null; if (typeof id !== 'string' || !id.trim()) throw new Error('Identifiant de PJ invalide.'); return id.trim() }
  private experience(value: unknown, label: string, fallback: number): number { const xp = value === undefined ? fallback : value; if (typeof xp !== 'number' || !Number.isInteger(xp) || xp < 0) throw new Error(`${label} doit être un entier positif ou nul.`); return xp }
  private deployment(row: Record<string, unknown>): ScenarioDeployment {
    return {
      id: String(row.id), scenarioId: String(row.scenario_id), packageVersion: Number(row.package_version), status: String(row.status) as ScenarioDeploymentStatus,
      operation: String(row.operation ?? 'deploy') as ScenarioDeploymentOperation,
      payload: row.payload === null || row.payload === undefined ? null : this.objectJson(row.payload),
      batchId: typeof row.batch_id === 'string' ? row.batch_id : null,
      batchSequence: row.batch_sequence === null || row.batch_sequence === undefined ? null : Number(row.batch_sequence),
      worldId: typeof row.world_id === 'string' ? row.world_id : null, claimedBy: typeof row.claimed_by === 'string' ? row.claimed_by : null, claimToken: typeof row.claim_token === 'string' ? row.claim_token : null,
      leaseExpiresAt: typeof row.lease_expires_at === 'string' ? row.lease_expires_at : null, error: typeof row.error === 'string' ? row.error : null,
      result: row.result === null || row.result === undefined ? null : this.objectJson(row.result), createdAt: String(row.created_at), updatedAt: String(row.updated_at), completedAt: typeof row.completed_at === 'string' ? row.completed_at : null
    }
  }
  private deploymentError(result: Record<string, unknown>): string {
    if (typeof result.error === 'string' && result.error.trim()) return result.error.trim()
    if (Array.isArray(result.errors) && result.errors.length) return result.errors.map(String).join(' | ')
    return 'Le Toolkit Foundry a signalé un échec de déploiement.'
  }
  private legacyMetadata(value: unknown): Record<string, unknown> { if (typeof value !== 'string') return {}; try { return this.object(JSON.parse(value)) } catch { return {} } }
  private slug(value: string): string { return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pnj' }
  private object(value: unknown): Record<string, unknown> { return this.isObject(value) ? value : {} }
  private isObject(value: unknown): value is Record<string, unknown> { return Boolean(value) && typeof value === 'object' && !Array.isArray(value) }
}
