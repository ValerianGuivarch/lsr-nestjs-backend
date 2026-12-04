import { mkdtemp, mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DataSource } from 'typeorm'
import { Pf2PersistenceService } from './Pf2PersistenceService'

describe('Pf2PersistenceService', () => {
  let root: string
  let database: string
  let dataSource: DataSource | undefined
  const originalDataRoot = process.env['PF2_DATA_ROOT']
  const originalStorageRoot = process.env['STORAGE_PATH']

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'pf2-persistence-'))
    const dataRoot = join(root, 'seed')
    await mkdir(join(dataRoot, 'old'), { recursive: true })
    await Promise.all([
      ...['pf2_personnages.json', 'pf2_factions.json', 'pf2_lieux.json', 'pf2_regions.json', 'pf2_evenements.json'].map((filename) => writeFile(join(dataRoot, 'old', filename), '[]')),
      writeFile(join(dataRoot, 'old', 'user-curation.json'), '{}'),
      writeFile(join(dataRoot, 'old', 'geography-overrides.json'), '{"aliases":{},"parents":{}}'),
      writeFile(join(dataRoot, 'old', 'catalogue-pf2.json'), '{"schemaVersion":2,"meta":{},"files":[],"entries":[],"collections":[],"arcs":[],"sections":[],"narrativeThreads":[]}')
    ])
    database = join(root, 'data', 'pf2.sqlite')
    process.env['PF2_DATA_ROOT'] = dataRoot
    process.env['STORAGE_PATH'] = join(root, 'storage')
  })

  afterEach(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy()
    process.env['PF2_DATA_ROOT'] = originalDataRoot
    process.env['STORAGE_PATH'] = originalStorageRoot
    await rm(root, { recursive: true, force: true })
  })

  async function open(): Promise<Pf2PersistenceService> {
    dataSource = new DataSource({ type: 'sqlite', database })
    await dataSource.initialize()
    const service = new Pf2PersistenceService(dataSource)
    await service.onModuleInit()
    return service
  }

  function currentDataSource(): DataSource {
    if (!dataSource) throw new Error('La source SQLite est fermée.')
    return dataSource
  }

  async function migrationBackups(): Promise<string[]> {
    return (await readdir(join(root, 'storage', 'backups', 'database'))).filter((filename) => filename.endsWith('.sqlite')).sort()
  }

  it('adds a shared Wiki identity without replacing or stealing existing accounts',async()=>{
    const service=await open()
    const first='123456789012345678',second='222222222222222222'
    await service.saveWikiAccountLink(first,'Existing')
    await expect(service.addWikiAccountLink(first,'existing')).resolves.toMatchObject({wikiUsername:'Existing'})
    await expect(service.addWikiAccountLink(first,'Other')).rejects.toThrow('refusée')
    await expect(service.addWikiAccountLink(second,'Existing')).rejects.toThrow()
    await expect(service.addWikiAccountLink(second,'NewPlayer')).resolves.toMatchObject({wikiUsername:'NewPlayer'})
    expect(await service.wikiAccountLink(first)).toMatchObject({wikiUsername:'Existing'})
  })

  it('clears imported legacy recap tracking once, then retains new published recap IDs', async () => {
    const service = await open()
    const old = { threadId: 'session-old', guildId: 'guild', sessionDate: '2099-10-12', partIndex: 0, messageId: 'old-message' }
    await service.saveQuestRecapPart(old)
    expect(await service.questRecapParts(old.threadId)).toEqual([old])

    // Simulates a database that ran migration 050 with automatic legacy adoption,
    // before applying the new 051 opt-out requested by the MJ.
    await currentDataSource().query("DELETE FROM pf2_schema_migration WHERE id = '051-discord-quest-recap-fresh-start'")
    await service.onModuleInit()
    expect(await service.questRecapParts(old.threadId)).toEqual([])
    expect(await service.upcomingQuestRecapSessions('2099-01-01')).toEqual([])

    const fresh = { threadId: 'session-new', guildId: 'guild', sessionDate: '2099-10-12', partIndex: 0, messageId: 'new-message' }
    await service.saveQuestRecapPart(fresh)
    await service.onModuleInit()
    expect(await service.questRecapParts(fresh.threadId)).toEqual([fresh])
    expect(await service.upcomingQuestRecapSessions('2099-01-01')).toEqual([
      { threadId: fresh.threadId, guildId: fresh.guildId, sessionDate: fresh.sessionDate },
    ])
    expect(await service.upcomingQuestRecapSessions('2099-10-12')).toEqual([
      { threadId: fresh.threadId, guildId: fresh.guildId, sessionDate: fresh.sessionDate },
    ])
    expect(await service.upcomingQuestRecapSessions('2099-10-13')).toEqual([])
  })

  it('migrates Choix libre without modifying the Discord quest journal and preserves local links', async () => {
    const store = await open()
    const db = currentDataSource()
    await db.query("INSERT INTO pf2_discord_quest (thread_id,title,completed,archived,obsolete,url,discord_created_at,synced_at) VALUES ('1565035121000583311','La fosse',0,0,0,'https://discord.com/test',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)")
    await db.query("DELETE FROM pf2_schema_migration WHERE id='055-choice-libre'")
    await store.onModuleInit()
    const rows = await db.query('SELECT kind,campaign_id,module_key FROM pf2_choice_quest')
    expect(rows).toEqual([{kind:'mission',campaign_id:'seven-dooms-for-sandpoint',module_key:'["seven-dooms-for-sandpoint-adventure","crocs-sifflets-et-volpepite"]'}])
    await db.query("UPDATE pf2_choice_quest SET kind='blocked' WHERE thread_id='1565035121000583311'")
    await store.onModuleInit()
    expect((await db.query('SELECT kind FROM pf2_choice_quest'))[0].kind).toBe('blocked')
    expect((await store.listDiscordQuests())[0].title).toBe('La fosse')
  })

  it('migrates legacy quest types into independent fields, preserving associations and notes', async () => {
    const service=await open()
    const db=currentDataSource()
    // Reconstruct pre-059 schema in this isolated test database.
    for (const column of ['depends_on_thread_id','character_ids','personal','blocked','nature']) await db.query('ALTER TABLE pf2_choice_quest DROP COLUMN '+column)
    await db.query("DELETE FROM pf2_schema_migration WHERE id='059-choice-quest-dimensions'")
    for (const kind of ['mission','blocked','personal','rp','unassigned']) await db.query('INSERT INTO pf2_choice_quest(thread_id,kind,campaign_id,module_key,note) VALUES (?,?,?,?,?)',[kind,kind,'campaign','module','note'])
    await service.onModuleInit()
    const rows=await db.query('SELECT thread_id,nature,blocked,personal,character_ids,depends_on_thread_id,campaign_id,module_key,note FROM pf2_choice_quest ORDER BY thread_id')
    expect(rows.map(({thread_id,nature,blocked,personal}:any)=>[thread_id,nature,blocked,personal])).toEqual([
      ['blocked','mission',1,0],['mission','mission',0,0],['personal','rp',0,1],['rp','rp',0,0],['unassigned','unassigned',0,0],
    ])
    expect(rows.every((r:any)=>r.character_ids==='[]'&&r.depends_on_thread_id===''&&r.campaign_id==='campaign'&&r.module_key==='module'&&r.note==='note')).toBe(true)
    await db.query("UPDATE pf2_choice_quest SET nature='rp',blocked=1 WHERE thread_id='mission'")
    await service.onModuleInit()
    expect((await db.query("SELECT nature,blocked FROM pf2_choice_quest WHERE thread_id='mission'"))[0]).toEqual({nature:'rp',blocked:1})
  })

  it('persists quest 👍/🔒 in SQLite, reconciles missing gateway events and survives database reopen', async () => {
    let store = await open()
    expect(await currentDataSource().query(
      "SELECT id FROM pf2_schema_migration WHERE id='052-discord-quest-persisted-votes'",
    )).toHaveLength(1)
    expect(await store.listDiscordQuestVotes()).toEqual([])
    expect(await store.setDiscordQuestVote('quest-a', 'julien', '🔒', true)).toBe(true)
    expect(await store.setDiscordQuestVote('quest-a', 'julien', '🔒', true)).toBe(false)
    expect(await store.setDiscordQuestVote('quest-a', 'eric', '👍', true)).toBe(true)
    expect(await store.listDiscordQuestVotes()).toEqual(expect.arrayContaining([
      { threadId: 'quest-a', userId: 'julien', emoji: '🔒' },
      { threadId: 'quest-a', userId: 'eric', emoji: '👍' },
    ]))
    await currentDataSource().destroy()
    dataSource = undefined
    store = await open()
    expect(await store.listDiscordQuestVotes()).toHaveLength(2)
    expect(await store.reconcileDiscordQuestVotes([
      { threadId: 'quest-a', userId: 'eric', emoji: '👍' },
      { threadId: 'quest-b', userId: 'julien', emoji: '👍' },
    ])).toEqual({ added: 1, removed: 1, unchanged: 1 })
    expect(await store.listDiscordQuestVotes()).toEqual([
      { threadId: 'quest-a', userId: 'eric', emoji: '👍' },
      { threadId: 'quest-b', userId: 'julien', emoji: '👍' },
    ])
    expect(await store.reconcileDiscordQuestVotes([
      { threadId: 'quest-a', userId: 'eric', emoji: '👍' },
      { threadId: 'quest-b', userId: 'julien', emoji: '👍' },
    ])).toEqual({ added: 0, removed: 0, unchanged: 2 })
    expect(await store.setDiscordQuestVote('quest-b', 'julien', '👍', false)).toBe(true)
    expect(await store.setDiscordQuestVote('quest-b', 'julien', '👍', false)).toBe(false)
    expect(await store.listDiscordQuestVotes()).toHaveLength(1)
  })

  it('preserves the latest Foundry actor cache across SQLite reopen', async () => {
    const first = await open()
    await first.saveFoundryActorCache([
      { uuid: 'Actor.yaz', name: 'Yaz Lorok (Gus)' },
      { uuid: 'Actor.pepin', name: 'Pépin (Eric)' }
    ])

    await currentDataSource().destroy()
    dataSource = undefined

    const reopened = await open()
    await expect(reopened.readFoundryActorCache()).resolves.toEqual([
      { uuid: 'Actor.yaz', name: 'Yaz Lorok (Gus)' },
      { uuid: 'Actor.pepin', name: 'Pépin (Eric)' }
    ])
  })

  it('atomically freezes session coin recipients on first report, without backfilling earlier reports', async () => {
    const service=await open()
    const first=await service.createSession({sessionNumber:1,participants:['Actor.hero']})
    const second=await service.createSession({sessionNumber:2,participants:['Actor.hero']})
    const coins={gp:10,sp:2,cp:0}
    await service.saveSessionFinishReport(first.id,100,'Ancien bilan')
    await service.saveSessionFinishReport(first.id,100,'Ancien bilan',{actors:['Actor.hero'],coins})
    await service.saveSessionFinishReport(second.id,100,'Nouveau bilan',{actors:['Actor.hero'],coins})
    await service.saveSessionFinishReport(second.id,100,'Nouveau bilan',{actors:['Actor.other'],coins})
    const rows=await currentDataSource().query('SELECT session_id, actor_uuid, gp, sp, cp, status FROM pf2_session_coin_award')
    expect(rows).toEqual([{session_id:second.id,actor_uuid:'Actor.hero',gp:10,sp:2,cp:0,status:'pending'}])
  })

  it('isolates session numbers and CRUD by JDR table', async () => {
    const service = await open()
    const legacy = await service.createSession({ sessionNumber: 1, title: 'Legacy' })
    const ghosts = await service.createSession({ sessionNumber: 1, title: 'Ghosts' }, 'season-of-ghosts')
    expect(legacy.jdrTableId).toBe('pathfinder-society')
    expect(ghosts.jdrTableId).toBe('season-of-ghosts')
    expect((await service.listSessions()).map(s => s.id)).toEqual([legacy.id])
    expect((await service.listSessions('season-of-ghosts')).map(s => s.id)).toEqual([ghosts.id])
    expect(await service.getSession(ghosts.id)).toBeNull()
    expect(await service.updateSession(ghosts.id, { title: 'Wrong table' })).toBeNull()
    await service.deleteSession(ghosts.id)
    expect(await service.getSession(ghosts.id, 'season-of-ghosts')).toMatchObject({ title: 'Ghosts' })
    await expect(service.createSession({ sessionNumber: 1 }, 'season-of-ghosts')).rejects.toThrow('existe déjà')
    await service.updateSession(ghosts.id, { sessionXp: 100 }, 'season-of-ghosts')
    expect(await service.getSession(ghosts.id, 'season-of-ghosts')).toMatchObject({ sessionXp: 100 })
    await service.deleteSession(ghosts.id, 'season-of-ghosts')
    expect(await service.getSession(ghosts.id, 'season-of-ghosts')).toBeNull()
  })

  it('keeps active Discord sessions independent between tables', async () => {
    const service = await open()
    const legacy = await service.createSession({ sessionNumber: 1 })
    const ghosts = await service.createSession({ sessionNumber: 1 }, 'season-of-ghosts')
    await expect(service.rememberSessionDiscordChannel(ghosts.id, 'channel-b', 'guild-b')).rejects.toThrow('introuvable')
    await service.rememberSessionDiscordChannel(ghosts.id, 'channel-b', 'guild-b', 'season-of-ghosts')
    expect(await service.hasActiveSessionDiscordChannel()).toBe(false)
    expect(await service.activeSessionForDiscordChannel('channel-b')).toBeNull()
    await service.rememberSessionDiscordChannel(legacy.id, 'channel-a', 'guild-a')
    expect(await service.hasActiveSessionDiscordChannel()).toBe(true)
    expect(await service.activeSessionForDiscordChannel('channel-a')).toMatchObject({ id: legacy.id })
    expect(await service.activeSessionForDiscordChannel('channel-b', 'season-of-ghosts')).toMatchObject({ id: ghosts.id })
    await service.closeSessionDiscordChannel(ghosts.id)
    expect(await service.hasActiveSessionDiscordChannel('season-of-ghosts')).toBe(true)
    await service.closeSessionDiscordChannel(ghosts.id, 'season-of-ghosts')
    expect(await service.hasActiveSessionDiscordChannel('season-of-ghosts')).toBe(false)
    expect(await service.hasActiveSessionDiscordChannel()).toBe(true)
  })

  it('migrates existing sessions without changing their identity or numbers', async () => {
    const service = await open()
    const existing = await service.createSession({ sessionNumber: 17, participants: ['Actor.hero'], sessionXp: 400 })
    const db = currentDataSource()
    // Reconstruct the exact pre-062 session schema on this isolated test database.
    await db.query('DROP INDEX idx_pf2_session_table_number')
    await db.query('ALTER TABLE pf2_session DROP COLUMN jdr_table_id')
    await db.query('CREATE UNIQUE INDEX idx_pf2_session_number ON pf2_session (session_number)')
    await db.query("DELETE FROM pf2_schema_migration WHERE id='062-session-jdr-table'")
    await db.destroy()
    const reopened = await open()
    expect(await reopened.getSession(existing.id)).toMatchObject({
      id: existing.id, jdrTableId: 'pathfinder-society', sessionNumber: 17, participants: ['Actor.hero'], sessionXp: 400,
    })
    expect(await reopened.listSessions('season-of-ghosts')).toEqual([])
    await expect(reopened.createSession({ sessionNumber: 17 }, 'season-of-ghosts')).resolves.toMatchObject({ jdrTableId: 'season-of-ghosts' })
    expect(await migrationBackups()).toEqual(expect.arrayContaining([expect.stringContaining('pf2-before-062-')]))
    await currentDataSource().destroy()
    const again = await open()
    expect((await again.listSessions()).map(s => s.id)).toEqual([existing.id])
    expect(await again.listSessions('season-of-ghosts')).toHaveLength(1)
  })

  it('creates, updates, migrates and preserves complete sessions', async () => {
    const first = await open()
    const created = await first.createSession({
      id: 'seance-001',
      sessionNumber: 1,
      date: '2026-08-28',
      title: 'Premier test',
      participants: ['Actor.yaz', 'Actor.pepin'],
      longSummaryAuthor: 'Actor.pepin',
      shortSummaryAuthor: 'Actor.yaz',
      sessionXp: 400,
      longSummaryXp: 60,
      shortSummaryXp: 30,
      shortSummary: 'Résumé court'
    })
    expect(created).toMatchObject({ id: 'seance-001', sessionNumber: 1, date: '2026-08-28', title: 'Premier test', participants: ['Actor.yaz', 'Actor.pepin'], longSummaryAuthor: 'Actor.pepin', shortSummaryAuthor: 'Actor.yaz', sessionXp: 400, longSummaryXp: 60, shortSummaryXp: 30, shortSummary: 'Résumé court' })
    await expect(first.getSession('seance-001')).resolves.toEqual(expect.objectContaining({ title: 'Premier test' }))

    await expect(first.updateSession('seance-001', { title: 'Premier test corrigé', sessionXp: 450, shortSummary: 'Résumé court corrigé' })).resolves.toEqual(expect.objectContaining({ title: 'Premier test corrigé', sessionXp: 450, shortSummary: 'Résumé court corrigé' }))
    await expect(first.createSession({ title: 'Sans numéro' })).rejects.toThrow('numéro de résumé est obligatoire')
    await expect(first.createSession({ sessionNumber: 2 })).resolves.toEqual(expect.objectContaining({ sessionNumber: 2, title: '', date: '' }))
    await expect(first.createSession({ sessionNumber: 1 })).rejects.toThrow('existe déjà')
    expect((await first.listSessions()).map((session) => session.sessionNumber)).toEqual([1, 2])

    await first.onModuleInit()
    const identities = await first.listPlayerIdentities()
    expect(identities).toHaveLength(12)
    expect(identities).toContainEqual({ discordUserId: '399621722158137346', playerName: 'Éric' })
    expect(identities.some(identity => identity.playerName === 'Valérian')).toBe(false)
    expect(await currentDataSource().query('SELECT id FROM pf2_schema_migration ORDER BY id')).toEqual(expect.arrayContaining([
      { id: '001-initial-pf2-storage' },
      { id: '002-pf2-sessions' },
      { id: '003-normalize-pf2-sessions' },
      { id: '004-session-long-summary-link' },
      { id: '005-session-number' },
      { id: '006-session-discord-message' },
      { id: '007-scenario-packages-and-npcs' },
      { id: '008-catalogue-and-library-assets' },
      { id: '009-scenario-business-relations' },
      { id: '010-scenario-deployment-queue' },
      { id: '011-scenario-record-scope' },
      { id: '012-scenario-dependencies' },
      { id: '012-session-publication' },
      { id: '013-scenario-deployment-operations' }
      , { id: '014-session-mission-dates' }
      , { id: '015-session-in-game-dates' }
      , { id: '016-remove-session-long-summary-url' }
      , { id: '017-player-codex' }
      , { id: '018-player-character-is-player' }
      , { id: '019-catalogue-playable-components' }
      , { id: '020-session-scenario-content' }
      , { id: '021-journal-revelations' }
      , { id: '022-journal-catalogue' }
      , { id: '023-player-codex-canonical-factions' }
      , { id: '024-wiki-discord-login' }
      , { id: '025-player-private-space' }
      , { id: '026-player-codex-publication-and-short-description' }
      , { id: '027-resource-library' }
      , { id: '028-resource-original-title' }
      , { id: '029-resource-favorite' }
      , { id: '030-restore-player-faction-domain' }
      , { id: '031-map-player-visibility' }
      , { id: '032-map-mj-light-notes' }
      , { id: '033-player-identity-directory' }
      , { id: '034-map-important-overrides' }
      , { id: '035-rewrite-azlant-journals' }
      , { id: '036-finalize-azlant-journals' }
      , { id: '037-unbold-azlant-journal-74-ending' }
      , { id: '050-discord-quest-recap-tracking' }
      , { id: '051-discord-quest-recap-fresh-start' }
    ]))

    await currentDataSource().destroy()
    dataSource = undefined

    const reopened = await open()
    expect(await reopened.listSessions()).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'seance-001', sessionNumber: 1, date: '2026-08-28', title: 'Premier test corrigé', sessionXp: 450, shortSummary: 'Résumé court corrigé' }), expect.objectContaining({ sessionNumber: 2, title: '', date: '' })]))
    expect(await currentDataSource().query('SELECT id FROM pf2_schema_migration ORDER BY id')).toEqual(expect.arrayContaining([
      { id: '001-initial-pf2-storage' },
      { id: '002-pf2-sessions' },
      { id: '003-normalize-pf2-sessions' },
      { id: '004-session-long-summary-link' },
      { id: '005-session-number' },
      { id: '006-session-discord-message' },
      { id: '007-scenario-packages-and-npcs' },
      { id: '008-catalogue-and-library-assets' },
      { id: '009-scenario-business-relations' },
      { id: '010-scenario-deployment-queue' },
      { id: '011-scenario-record-scope' },
      { id: '012-scenario-dependencies' },
      { id: '012-session-publication' },
      { id: '013-scenario-deployment-operations' }
      , { id: '014-session-mission-dates' }
      , { id: '015-session-in-game-dates' }
      , { id: '016-remove-session-long-summary-url' }
      , { id: '017-player-codex' }
      , { id: '018-player-character-is-player' }
      , { id: '019-catalogue-playable-components' }
      , { id: '020-session-scenario-content' }
      , { id: '021-journal-revelations' }
      , { id: '022-journal-catalogue' }
      , { id: '023-player-codex-canonical-factions' }
      , { id: '024-wiki-discord-login' }
      , { id: '025-player-private-space' }
      , { id: '026-player-codex-publication-and-short-description' }
      , { id: '027-resource-library' }
      , { id: '028-resource-original-title' }
      , { id: '029-resource-favorite' }
      , { id: '030-restore-player-faction-domain' }
      , { id: '031-map-player-visibility' }
      , { id: '032-map-mj-light-notes' }
      , { id: '033-player-identity-directory' }
      , { id: '034-map-important-overrides' }
      , { id: '035-rewrite-azlant-journals' }
      , { id: '036-finalize-azlant-journals' }
      , { id: '037-unbold-azlant-journal-74-ending' }
      , { id: '050-discord-quest-recap-tracking' }
      , { id: '051-discord-quest-recap-fresh-start' }
    ]))
  })

  it('backfills existing published PJ profiles from the canonical pj tag', async () => {
    const service = await open()
    await service.saveRecord('pnj', { id: 'hero', nom: 'Héros', tags: ['pj'] })
    await currentDataSource().query(
      "INSERT INTO pf2_player_character_profile (npc_id, wiki_page_title, display_name, is_player) VALUES (?, ?, ?, 0)",
      ['hero', 'Personnage:Héros', 'Héros'],
    )
    await currentDataSource().query("DELETE FROM pf2_schema_migration WHERE id = '025-player-private-space'")
    await currentDataSource().destroy()
    dataSource = undefined

    await open()
    await expect(currentDataSource().query('SELECT is_player AS isPlayer FROM pf2_player_character_profile WHERE npc_id = ?', ['hero'])).resolves.toEqual([{ isPlayer: 1 }])
  })

  it('stores Discord to MediaWiki associations and consumes login grants once', async () => {
    const service = await open()
    await expect(service.saveWikiAccountLink('123456789012345678', 'Valou')).resolves.toMatchObject({
      discordUserId: '123456789012345678',
      wikiUsername: 'Valou',
    })
    await expect(service.wikiAccountLink('123456789012345678')).resolves.toMatchObject({ wikiUsername: 'Valou' })

    const grant = await service.createWikiLoginGrant('123456789012345678', 180)
    expect(grant).toMatch(/^[A-Za-z0-9_-]{40,}$/)
    await expect(service.consumeWikiLoginGrant(grant)).resolves.toEqual({
      discordUserId: '123456789012345678',
      wikiUsername: 'Valou',
    })
    await expect(service.consumeWikiLoginGrant(grant)).resolves.toBeNull()

    await expect(service.deleteWikiAccountLink('123456789012345678')).resolves.toBe(true)
    await expect(service.wikiAccountLink('123456789012345678')).resolves.toBeNull()
  })

  it('restricts new session content links to the campaign table including nested volumes',async()=>{
    const service=await open()
    await service.replaceCatalogueSnapshot({schemaVersion:2,meta:{},files:[],collections:[],arcs:[],sections:[],narrativeThreads:[],entries:[
      {id:'season-of-ghosts',kind:'campaign',parts:[{id:'season-of-ghosts-volume-1',kind:'volume_aventure',playableComponents:[{id:'chapter',title:'Chapter',description:'',order:1,continuity:{mode:'free',returnToHubPossible:true,recommendedSameParty:false,notes:''}}]}]},
      {id:'society-adventure',kind:'adventure',titleFr:'Éclaireurs'}
    ]})
    const link={scenarioId:'season-of-ghosts-volume-1',componentId:'chapter'}
    const ghost=await service.createSession({sessionNumber:1,content:[link]},'season-of-ghosts')
    expect(ghost.content).toEqual([{...link,sortOrder:0}])
    const legacy=await service.createSession({sessionNumber:1,content:[{scenarioId:'society-adventure'}]})
    await expect(service.updateSession(legacy.id,{content:[link]})).rejects.toThrow('hors de cette table')
    await expect(service.updateSession(ghost.id,{content:[{scenarioId:'society-adventure'}]},'season-of-ghosts')).rejects.toThrow('hors de cette table')
    await expect(service.saveSessionFinishReport(ghost.id,100,'test')).rejects.toThrow('historique introuvable')
    expect(await service.sessionFinishReport(ghost.id)).toBeNull()
    expect((await service.getSession(ghost.id,'season-of-ghosts'))?.content).toEqual([{...link,sortOrder:0}])
  })

  it('links sessions to catalogue scenarios and optional playable components', async () => {
    const service = await open()
    await service.replaceCatalogueSnapshot({
      schemaVersion: 2,
      meta: {},
      files: [],
      collections: [],
      arcs: [],
      sections: [],
      narrativeThreads: [],
      entries: [{
        id: 'scenario-test',
        kind: 'adventure',
        titleFr: 'Scénario test',
        playableComponents: [
          { id: 'ouverture', title: 'Ouverture', description: 'Début', order: 1, continuity: { mode: 'free', returnToHubPossible: true, recommendedSameParty: false, notes: '' } },
          { id: 'final', title: 'Final', description: 'Fin', order: 2, continuity: { mode: 'hard_lock', returnToHubPossible: false, recommendedSameParty: true, notes: '' } }
        ]
      }]
    })

    const created = await service.createSession({
      id: 'session-content',
      sessionNumber: 1,
      content: [
        { scenarioId: 'scenario-test', componentId: 'ouverture' },
        { scenarioId: 'scenario-test', componentId: 'final' }
      ]
    })
    expect(created.content).toEqual([
      { scenarioId: 'scenario-test', componentId: 'ouverture', sortOrder: 0 },
      { scenarioId: 'scenario-test', componentId: 'final', sortOrder: 1 }
    ])
    expect(await currentDataSource().query('SELECT session_id, scenario_id, component_id, sort_order FROM pf2_session_content WHERE session_id = ? ORDER BY sort_order', ['session-content'])).toEqual([
      { session_id: 'session-content', scenario_id: 'scenario-test', component_id: 'ouverture', sort_order: 0 },
      { session_id: 'session-content', scenario_id: 'scenario-test', component_id: 'final', sort_order: 1 }
    ])

    await service.updateSession('session-content', { title: 'Conserve les liens' })
    expect((await service.getSession('session-content'))?.content).toHaveLength(2)

    await service.updateSession('session-content', { content: [{ scenarioId: 'scenario-test', componentId: null }] })
    expect((await service.getSession('session-content'))?.content).toEqual([{ scenarioId: 'scenario-test', componentId: null, sortOrder: 0 }])

    await expect(service.updateSession('session-content', { content: [{ scenarioId: 'scenario-test', componentId: 'inconnu' }] })).rejects.toThrow('Composant jouable introuvable')
    await expect(service.updateSession('session-content', { content: [{ scenarioId: 'scenario-inconnu' }] })).rejects.toThrow('Scénario de séance introuvable')
    expect((await service.getSession('session-content'))?.content).toEqual([{ scenarioId: 'scenario-test', componentId: null, sortOrder: 0 }])

    await service.deleteSession('session-content')
    expect(await currentDataSource().query('SELECT * FROM pf2_session_content WHERE session_id = ?', ['session-content'])).toEqual([])
  })

  it('links a session to a playable part nested inside a campaign', async () => {
    const service = await open()

    await service.replaceCatalogueSnapshot({
      schemaVersion: 2,
      meta: {},
      files: [],
      collections: [],
      arcs: [],
      sections: [],
      narrativeThreads: [],
      entries: [{
        id: 'campaign-test',
        kind: 'campaign',
        titleFr: 'Campagne test',
        playableComponents: [],
        parts: [{
          id: 'campaign-volume-1',
          kind: 'volume_aventure',
          titleOriginal: 'Volume 1',
          playableComponents: [{
            id: 'chapitre-1',
            title: 'Chapitre 1',
            description: 'Premier chapitre',
            order: 1,
            continuity: {
              mode: 'free',
              returnToHubPossible: true,
              recommendedSameParty: false,
              notes: '',
            },
          }],
        }],
      }],
    })

    const created = await service.createSession({
      id: 'session-campaign-part',
      sessionNumber: 1,
      content: [{
        scenarioId: 'campaign-volume-1',
        componentId: 'chapitre-1',
      }],
    })

    expect(created.content).toEqual([{
      scenarioId: 'campaign-volume-1',
      componentId: 'chapitre-1',
      sortOrder: 0,
    }])

    await expect(
      service.updateSession('session-campaign-part', {
        content: [{
          scenarioId: 'campaign-volume-1',
          componentId: 'inconnu',
        }],
      }),
    ).rejects.toThrow(
      'Composant jouable introuvable pour campaign-volume-1',
    )

    await expect(
      service.updateSession('session-campaign-part', {
        content: [{
          scenarioId: 'campaign-volume-inconnu',
          componentId: null,
        }],
      }),
    ).rejects.toThrow('Scénario de séance introuvable')
  })

  it('creates and verifies one SQLite backup before applying a pending migration', async () => {
    const service = await open()
    await service.saveRecord('pnj', { id: 'backup-witness', name: 'Témoin de sauvegarde' })
    await currentDataSource().query("DELETE FROM pf2_schema_migration WHERE id = '019-catalogue-playable-components'")

    expect(await migrationBackups()).toEqual([])
    await service.onModuleInit()

    const backups = await migrationBackups()
    expect(backups).toHaveLength(1)
    expect(backups[0]).toMatch(/^pf2-before-019-\d{8}-\d{6}-\d{3}\.sqlite$/)

    const backupDataSource = new DataSource({ type: 'sqlite', database: join(root, 'storage', 'backups', 'database', backups[0]) })
    await backupDataSource.initialize()
    try {
      expect(await backupDataSource.query('PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }])
      expect(await backupDataSource.query("SELECT id FROM pf2_schema_migration WHERE id = '019-catalogue-playable-components'")).toEqual([])
      const witness = await backupDataSource.query("SELECT payload FROM pf2_record WHERE kind = 'pnj' AND id = 'backup-witness'") as Array<{ payload: string }>
      expect(JSON.parse(witness[0].payload)).toEqual(expect.objectContaining({ id: 'backup-witness', name: 'Témoin de sauvegarde' }))
    } finally {
      await backupDataSource.destroy()
    }

    expect(await currentDataSource().query("SELECT id FROM pf2_schema_migration WHERE id = '019-catalogue-playable-components'")).toEqual([{ id: '019-catalogue-playable-components' }])
    expect(await currentDataSource().query('PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }])

    await service.onModuleInit()
    expect(await migrationBackups()).toEqual(backups)
  })

  it('does not apply a pending migration when its pre-migration backup cannot be created', async () => {
    const service = await open()
    await currentDataSource().query("DELETE FROM pf2_schema_migration WHERE id = '019-catalogue-playable-components'")
    await rm(join(root, 'storage', 'backups'), { recursive: true, force: true })
    await writeFile(join(root, 'storage', 'backups'), 'blocked')

    await expect(service.onModuleInit()).rejects.toThrow()
    expect(await currentDataSource().query("SELECT id FROM pf2_schema_migration WHERE id = '019-catalogue-playable-components'")).toEqual([])
  })

  it('stores the catalogue and geography in SQLite and preserves edits across reopen', async () => {
    const first = await open()
    await first.replaceCatalogueSnapshot({
      schemaVersion: 2,
      meta: { title: 'Test' },
      sections: [{ id: 'campaigns', title: 'Campagnes', order: 1, description: '' }],
      collections: [{ id: 'pfs-s1', sectionId: 'campaigns', parentId: null, kind: 'pfs-season', titleFr: 'Saison 1', order: 1 }],
      entries: [{ id: 'pfs-s01-01', sectionId: 'campaigns', collectionId: 'pfs-s1', kind: 'pfs-scenario', titleFr: 'Initiation', titleOriginal: 'Initiation', aliases: [], regions: [], arcIds: [], documents: [], parts: [], openTable: { rating: 3 }, story: {}, characterHooks: [] }],
      files: [{ id: 'pdf-1', path: 'Campagnes/test.pdf', filename: 'test.pdf', languageHint: 'en', association: { status: 'associé', itemId: 'pfs-s01-01', confidence: 'confirmé' } }],
      arcs: [], narrativeThreads: []
    })
    await first.saveGeographyConfig({ aliases: { Absalom: 'Absalom' }, parents: {} })

    const snapshot = await first.readCatalogueSnapshot()
    expect((snapshot.entries as Array<Record<string, unknown>>).map((entry) => entry.id)).toEqual(['pfs-s01-01'])
    expect((snapshot.files as Array<Record<string, unknown>>)[0]).toEqual(expect.objectContaining({ id: 'pdf-1', path: 'Campagnes/test.pdf' }))

    await currentDataSource().destroy()
    dataSource = undefined
    const reopened = await open()
    await expect(reopened.readGeographyConfig()).resolves.toEqual({ aliases: { Absalom: 'Absalom' }, parents: {} })
    expect(((await reopened.readCatalogueSnapshot()).entries as Array<Record<string, unknown>>)[0]).toEqual(expect.objectContaining({ id: 'pfs-s01-01' }))
  })

  it('adds an empty playableComponents array once and replaces only that field', async () => {
    const service = await open()
    await service.replaceCatalogueSnapshot({
      schemaVersion: 2, meta: {}, files: [], collections: [], arcs: [], sections: [], narrativeThreads: [], entries: [{
        id: 'scenario-components', sectionId: 'campaigns', collectionId: null, kind: 'adventure', titleFr: 'Scénario', titleOriginal: null,
        aliases: ['Conservé'], regions: [], arcIds: [], documents: [], parts: [], notes: 'Ne pas modifier', openTable: {}, story: {}, characterHooks: []
      }]
    })
    await currentDataSource().query("DELETE FROM pf2_schema_migration WHERE id = '019-catalogue-playable-components'")
    await currentDataSource().query("UPDATE pf2_catalogue_entity SET payload = json_remove(payload, '$.playableComponents') WHERE id = 'scenario-components'")
    await service.onModuleInit()
    expect(await service.getCatalogueEntity('scenario-components')).toEqual(expect.objectContaining({ aliases: ['Conservé'], notes: 'Ne pas modifier', playableComponents: [] }))

    await service.replacePlayableComponents('scenario-components', [{
      id: 'opening', title: 'Ouverture', description: 'La mission commence.', order: 1,
      continuity: { mode: 'free', returnToHubPossible: true, recommendedSameParty: false, notes: '' }
    }])
    expect(await service.getCatalogueEntity('scenario-components')).toEqual(expect.objectContaining({ aliases: ['Conservé'], notes: 'Ne pas modifier', playableComponents: [expect.objectContaining({ id: 'opening' })] }))
  })

  it('keeps explicit scenario-to-PNJ relations across a reopen', async () => {
    const first = await open()
    await first.saveRecord('pnj', { id: 'captain-vara', nom: 'Capitaine Vara', description: '' })
    await first.replaceScenarioNpcLinks('pfs-s01-01', [{ scenarioId: 'pfs-s01-01', npcId: 'captain-vara', role: 'alliée', importance: 'Récurrente', sourcePage: '8', notes: null }])
    await currentDataSource().destroy()
    dataSource = undefined
    const reopened = await open()
    await expect(reopened.listScenarioNpcLinks('pfs-s01-01')).resolves.toEqual([expect.objectContaining({ npcId: 'captain-vara', role: 'alliée' })])
    await expect(reopened.listNpcScenarioLinks('captain-vara')).resolves.toEqual([expect.objectContaining({ scenarioId: 'pfs-s01-01' })])
  })

  it('hides only scenario-owned records when their scenario is excluded and restores them on reactivation', async () => {
    const service = await open()
    await service.replaceCatalogueSnapshot({
      schemaVersion: 2, meta: {}, files: [], collections: [], arcs: [], sections: [], narrativeThreads: [], entries: [
        { id: 'campaign-a', sectionId: 'campaigns', collectionId: null, kind: 'campaign', titleFr: 'Campagne A', titleOriginal: null, aliases: [], regions: [], arcIds: [], documents: [], parts: [], openTable: {}, story: {}, characterHooks: [] },
        { id: 'scenario-a', sectionId: 'campaigns', collectionId: 'campaign-a', kind: 'adventure', titleFr: 'Scénario A', titleOriginal: null, aliases: [], regions: [], arcIds: [], documents: [], parts: [], openTable: {}, story: {}, characterHooks: [] },
        { id: 'scenario-b', sectionId: 'campaigns', collectionId: null, kind: 'adventure', titleFr: 'Scénario B', titleOriginal: null, aliases: [], regions: [], arcIds: [], documents: [], parts: [], openTable: {}, story: {}, characterHooks: [] }
      ]
    })
    await service.saveRecord('pnj', { id: 'scenario-a--captain', nom: 'Capitaine spécifique', scope: 'scenario', ownerScenarioId: 'scenario-a' })
    await service.saveRecord('lieu', { id: 'scenario-a--lair', nom: 'Repaire spécifique', scope: 'scenario', ownerScenarioId: 'scenario-a' })
    await service.saveRecord('pnj', { id: 'global-ally', nom: 'Allié global', scope: 'global' })
    await service.saveRecord('pnj', { id: 'global-shared', nom: 'Partagé avec scénario B', scope: 'global' })
    await service.saveCuration({ byId: { 'campaign-a': { excluded: true } } })

    expect((await service.listRecords('pnj')).map((record) => record.id)).toEqual(['global-ally', 'global-shared'])
    expect((await service.listRecords('lieu')).map((record) => record.id)).not.toContain('scenario-a--lair')
    expect((await service.listRecords('pnj', { includeExcluded: true })).map((record) => record.id)).toEqual(['global-ally', 'scenario-a--captain', 'global-shared'])

    await service.saveCuration({ byId: { 'campaign-a': { excluded: true }, 'scenario-a': { inclusion: 'reinstated' } } })
    expect((await service.listRecords('pnj')).map((record) => record.id)).toEqual(['global-ally', 'scenario-a--captain', 'global-shared'])
    expect((await service.listRecords('lieu')).map((record) => record.id)).toContain('scenario-a--lair')
  })

  it('replaces scenario business relations and rejects an unknown target', async () => {
    const service = await open()
    await service.saveRecord('lieu', { id: 'lieu-quantium', nom: 'Quantium' })
    await service.saveRecord('region', { id: 'region-nex', nom: 'Nex' })
    await service.replaceScenarioRelations('pfs-s01-01', [
      { scenarioId: 'pfs-s01-01', targetKind: 'lieu', targetId: 'lieu-quantium', role: 'Lieu principal', importance: 'Majeure', sourcePage: '12', notes: null },
      { scenarioId: 'pfs-s01-01', targetKind: 'region', targetId: 'region-nex', role: null, importance: null, sourcePage: null, notes: null }
    ])
    await expect(service.listScenarioRelations('pfs-s01-01')).resolves.toHaveLength(2)
    await service.replaceScenarioRelations('pfs-s01-01', [{ scenarioId: 'pfs-s01-01', targetKind: 'lieu', targetId: 'lieu-quantium', role: null, importance: null, sourcePage: null, notes: 'Mis à jour' }])
    await expect(service.listScenarioRelations('pfs-s01-01')).resolves.toEqual([expect.objectContaining({ targetId: 'lieu-quantium', notes: 'Mis à jour' })])
    await expect(service.replaceScenarioRelations('pfs-s01-01', [{ scenarioId: 'pfs-s01-01', targetKind: 'faction', targetId: 'inconnue', role: null, importance: null, sourcePage: null, notes: null }])).rejects.toThrow('faction inconnu')
  })

  it('stores directed scenario dependencies and exposes reverse dependents', async () => {
    const service = await open()
    await service.replaceScenarioDependencies('scenario-b', [
      { scenarioId: 'scenario-b', dependsOnScenarioId: 'scenario-a', relationType: 'required', source: 'Ordre de campagne', sourcePage: null, notes: 'B suit A' },
      { scenarioId: 'scenario-b', dependsOnScenarioId: 'scenario-c', relationType: 'recommended', source: 'Référence narrative', sourcePage: '18', notes: null }
    ])
    await expect(service.listScenarioDependencies('scenario-b')).resolves.toEqual([
      expect.objectContaining({ dependsOnScenarioId: 'scenario-a', relationType: 'required' }),
      expect.objectContaining({ dependsOnScenarioId: 'scenario-c', relationType: 'recommended', sourcePage: '18' })
    ])
    await expect(service.listScenarioDependents('scenario-a')).resolves.toEqual([
      expect.objectContaining({ scenarioId: 'scenario-b', relationType: 'required' })
    ])
    await expect(service.replaceScenarioDependencies('scenario-b', [
      { scenarioId: 'scenario-b', dependsOnScenarioId: 'scenario-b', relationType: 'required', source: null, sourcePage: null, notes: null }
    ])).rejects.toThrow('lui-même')
  })

  it('keeps omitted relation families and clears an explicitly empty family atomically', async () => {
    const service = await open()
    await service.saveRecord('lieu', { id: 'lieu-quantium', nom: 'Quantium' })
    await service.replaceScenarioRelations('pfs-s01-01', [{ scenarioId: 'pfs-s01-01', targetKind: 'lieu', targetId: 'lieu-quantium', role: null, importance: null, sourcePage: null, notes: null }])
    const packageInput = { scenarioId: 'pfs-s01-01', packageVersion: 1, status: 'integrated' as const, filename: 'test.zip', manifest: {} }
    await service.importScenarioPackageAtomically({ records: [], npcLinks: [], relations: [], replaceRelationKinds: [], package: packageInput })
    await expect(service.listScenarioRelations('pfs-s01-01')).resolves.toHaveLength(1)
    await service.importScenarioPackageAtomically({ records: [], npcLinks: [], relations: [], replaceRelationKinds: ['lieu', 'region'], package: packageInput })
    await expect(service.listScenarioRelations('pfs-s01-01')).resolves.toEqual([])
  })

  it('claims one scenario deployment atomically and records only a successful deployed version', async () => {
    const service = await open()
    const packageInput = { scenarioId: 'pfs-s01-09', packageVersion: 3, status: 'integrated' as const, filename: 'pfs-s01-09.zip', manifest: {} }
    await service.importScenarioPackageAtomically({ records: [], npcLinks: [], relations: [], replaceRelationKinds: [], package: packageInput })
    const queued = await service.enqueueScenarioDeployment('pfs-s01-09', 3)
    expect(queued.status).toBe('pending')
    await expect(service.getLatestScenarioDeployment('pfs-s01-09')).resolves.toEqual(expect.objectContaining({ id: queued.id, status: 'pending' }))
    const [first, second] = await Promise.all([service.claimScenarioDeployment('world-a', 'gm-a'), service.claimScenarioDeployment('world-b', 'gm-b')])
    const claimed = first ?? second
    expect(claimed).toEqual(expect.objectContaining({ id: queued.id, status: 'claimed', scenarioId: 'pfs-s01-09', packageVersion: 3 }))
    expect(first && second).toBeNull()
    await service.finishScenarioDeployment(queued.id, claimed!.claimToken!, { deploymentId: queued.id, scenarioId: 'pfs-s01-09', packageVersion: 3, success: true, actors: {}, scenes: {}, journals: {}, errors: [] })
    await expect(service.getScenarioPackage('pfs-s01-09')).resolves.toEqual(expect.objectContaining({ status: 'deployed', deployedVersion: 3 }))
    const repeat = await service.enqueueScenarioDeployment('pfs-s01-09', 3)
    expect(repeat).toEqual(expect.objectContaining({ id: queued.id, status: 'success' }))
  })

  it('queues reset operations and clears only scenario-owned application data', async () => {
    const service = await open()
    await service.saveRecord('pnj', { id: 'global-contact', nom: 'Contact global' })
    await service.saveRecord('pnj', { id: 'scenario-a--local', nom: 'Local', scope: 'scenario', ownerScenarioId: 'scenario-a' })
    await service.replaceScenarioNpcLinks('scenario-a', [
      { scenarioId: 'scenario-a', npcId: 'global-contact', role: null, importance: null, sourcePage: null, notes: null },
      { scenarioId: 'scenario-a', npcId: 'scenario-a--local', role: null, importance: null, sourcePage: null, notes: null }
    ])
    await service.saveCuration({ schemaVersion: 4, byId: { 'scenario-a': { preparationStatus: 'selected', playStatus: 'played', excluded: false } } })
    await service.importScenarioPackageAtomically({ records: [], npcLinks: await service.listScenarioNpcLinks('scenario-a'), relations: [], replaceRelationKinds: [], package: { scenarioId: 'scenario-a', packageVersion: 2, status: 'integrated', filename: 'a.zip', manifest: {} } })
    const reset = await service.enqueueScenarioDeployment('scenario-a', 0, { operation: 'reset', payload: { cleanupApp: true }, batchId: 'batch-reset', batchSequence: 1 })
    expect(reset).toEqual(expect.objectContaining({ operation: 'reset', batchId: 'batch-reset', packageVersion: 0 }))
    const claimed = await service.claimScenarioDeployment('world-a', 'gm-a')
    expect(claimed).toEqual(expect.objectContaining({ operation: 'reset', payload: { cleanupApp: true } }))
    await service.finishScenarioDeployment(reset.id, claimed!.claimToken!, { deploymentId: reset.id, scenarioId: 'scenario-a', packageVersion: 0, success: true, errors: [] })
    await service.resetScenarioApplicationState('scenario-a')
    await expect(service.getScenarioPackage('scenario-a')).resolves.toBeNull()
    await expect(service.getRecord('pnj', 'scenario-a--local')).resolves.toBeNull()
    await expect(service.getRecord('pnj', 'global-contact')).resolves.toEqual(expect.objectContaining({ id: 'global-contact' }))
    await expect(service.listScenarioNpcLinks('scenario-a')).resolves.toEqual([expect.objectContaining({ npcId: 'global-contact' })])
    await expect(service.readCuration()).resolves.toEqual(expect.objectContaining({ byId: { 'scenario-a': expect.objectContaining({ playStatus: 'played', excluded: false }) } }))
  })

  it('reclaims an expired lease and keeps the prior package state after a failure', async () => {
    const service = await open()
    const packageInput = { scenarioId: 'pfs-s01-10', packageVersion: 2, status: 'integrated' as const, filename: 'pfs-s01-10.zip', manifest: {} }
    await service.importScenarioPackageAtomically({ records: [], npcLinks: [], relations: [], replaceRelationKinds: [], package: packageInput })
    const queued = await service.enqueueScenarioDeployment('pfs-s01-10', 2)
    const abandoned = await service.claimScenarioDeployment('world-a', 'gm-a', -1)
    const reclaimed = await service.claimScenarioDeployment('world-b', 'gm-b')
    expect(reclaimed).toEqual(expect.objectContaining({ id: queued.id, status: 'claimed', claimedBy: 'gm-b' }))
    expect(reclaimed!.claimToken).not.toBe(abandoned!.claimToken)
    await service.finishScenarioDeployment(queued.id, reclaimed!.claimToken!, { deploymentId: queued.id, scenarioId: 'pfs-s01-10', packageVersion: 2, success: false, actors: {}, scenes: {}, journals: {}, errors: ['Foundry hors ligne'] })
    await expect(service.getScenarioPackage('pfs-s01-10')).resolves.toEqual(expect.objectContaining({ status: 'integrated', deployedVersion: null }))
    await expect(service.getScenarioDeployment(queued.id)).resolves.toEqual(expect.objectContaining({ status: 'failed', error: 'Foundry hors ligne' }))
  })

  it('upgrades the previously generated generic session schema without losing its row', async () => {
    dataSource = new DataSource({ type: 'sqlite', database })
    await dataSource.initialize()
    await dataSource.query('CREATE TABLE pf2_schema_migration (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)')
    await dataSource.query('CREATE TABLE pf2_record (kind TEXT NOT NULL, id TEXT NOT NULL, name TEXT, payload TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (kind, id))')
    await dataSource.query('CREATE TABLE pf2_media (id TEXT PRIMARY KEY, category TEXT NOT NULL, path TEXT NOT NULL UNIQUE, original_name TEXT, mime_type TEXT, size_bytes INTEGER, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)')
    await dataSource.query('CREATE TABLE pf2_session (id TEXT PRIMARY KEY, occurred_on TEXT, metadata TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)')
    await dataSource.query("INSERT INTO pf2_schema_migration (id) VALUES ('001-initial-pf2-storage'), ('002-pf2-sessions')")
    await dataSource.query('INSERT INTO pf2_session (id, occurred_on, metadata) VALUES (?, ?, ?)', ['seance-legacy', '2026-08-27', JSON.stringify({ title: 'Séance existante', participants: ['Actor.yaz'], sessionXp: 300, longSummary: 'https://wiki.example.test/seances/legacy' })])

    const service = new Pf2PersistenceService(dataSource)
    await service.onModuleInit()

    await expect(service.getSession('seance-legacy')).resolves.toEqual(expect.objectContaining({ id: 'seance-legacy', sessionNumber: 1, date: '2026-08-27', title: 'Séance existante', participants: ['Actor.yaz'], sessionXp: 300 }))
    expect(await currentDataSource().query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'pf2_session_legacy_002'")).toEqual([{ name: 'pf2_session_legacy_002' }])
  })
})
