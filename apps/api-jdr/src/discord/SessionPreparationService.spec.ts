import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DataSource } from 'typeorm'
import { Pf2PersistenceService } from '../pf2-storage/Pf2PersistenceService'
import { PlayerCodexService } from '../pf2-mj/PlayerCodexService'
import { FoundryRelayService } from '../foundry/FoundryRelayService'
import { SessionPreparationService } from './SessionPreparationService'
import { DiscordService } from './DiscordService'
import { DiscordCommandsService } from './DiscordCommandsService'

describe('SessionPreparationService', () => {
  let root = ''
  let source: DataSource
  let persistence: Pf2PersistenceService
  let service: SessionPreparationService
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'pf2-prep-'))
    const seed = join(root, 'seed', 'old')
    await mkdir(seed, { recursive: true })
    await Promise.all(['pf2_personnages.json', 'pf2_factions.json', 'pf2_lieux.json', 'pf2_regions.json', 'pf2_evenements.json', 'user-curation.json', 'geography-overrides.json', 'catalogue-pf2.json'].map(name => writeFile(join(seed, name), name === 'catalogue-pf2.json' ? '{"entries":[],"collections":[]}' : '[]')))
    process.env['PF2_DATA_ROOT'] = join(root, 'seed'); process.env['STORAGE_PATH'] = join(root, 'storage')
    source = new DataSource({ type: 'sqlite', database: join(root, 'pf2.sqlite') }); await source.initialize()
    persistence = new Pf2PersistenceService(source); await persistence.onModuleInit()
    const codex = new PlayerCodexService(source, persistence)
    service = new SessionPreparationService(source, codex, { requestClient: () => null } as unknown as DiscordService, {} as DiscordCommandsService, {publishPreparationCounters:jest.fn(async()=> 'message-foundry')} as unknown as FoundryRelayService)
  })
  afterEach(async () => { if (source.isInitialized) await source.destroy(); await rm(root, { recursive: true, force: true }) })

  it('isolates preparation CRUD, sessions, and legacy broadcasts between tables',async()=>{
    const legacy=await persistence.createSession({sessionNumber:1})
    const ghost=await persistence.createSession({sessionNumber:1},'season-of-ghosts')
    const body={summary:'MJ',stages:[]}
    const prep=await service.create({title:'Fantômes',campaignId:'season-of-ghosts',sessionId:ghost.id,body},'season-of-ghosts') as {id:string;revision:number}
    expect(await service.list()).toEqual([])
    expect(await service.list('season-of-ghosts')).toHaveLength(1)
    expect(await service.sessions()).toEqual([expect.objectContaining({id:legacy.id})])
    await expect(service.get(prep.id)).rejects.toThrow('introuvable')
    await expect(service.remove(prep.id)).rejects.toThrow('introuvable')
    await expect(service.publishCounters(prep.id,prep.revision)).rejects.toThrow('introuvable')
    await expect(service.share(prep.id,'block')).rejects.toThrow('introuvable')
    await expect(service.create({title:'Wrong',campaignId:'season-of-ghosts',sessionId:legacy.id,body},'season-of-ghosts')).rejects.toThrow('introuvable')
    const updated=await service.update(prep.id,{...prep,title:'Révisée',campaignId:'season-of-ghosts',sessionId:ghost.id,body},'season-of-ghosts')
    expect(updated).toMatchObject({title:'Révisée',revision:2})
    await service.remove(prep.id,'season-of-ghosts')
    expect(await service.list('season-of-ghosts')).toEqual([])
  })

  it('keeps shared Ghosts images usable without enabling cross-table preparation or broadcasts',async()=>{
    const asset=await service.saveAsset(null,{kind:'illustration',campaignId:'season-of-ghosts',campaignTitle:'La Saison des Fantômes',title:'Carte',portraitUrl:'https://example.test/map.png'})
    const body={summary:'MJ',stages:[{id:'stage',title:'Etape',blocks:[{id:'image',kind:'illustration',title:'Carte',assetId:asset.id}]}]}
    const input={title:'Fantômes',campaignId:'season-of-ghosts',scenarioId:'season-of-ghosts-volume-1',body}
    const prep=await service.create(input,'season-of-ghosts')
    expect(prep).toMatchObject({body:{stages:[{blocks:[{assetId:asset.id}]}]}})
    await expect(service.create(input)).rejects.toThrow('appartient')
    await expect(service.create({...input,scenarioId:'other'},'season-of-ghosts')).rejects.toThrow('campagne dédiée')
    const withBroadcast={...input,body:{summary:'',stages:[{id:'stage',title:'Etape',blocks:[{id:'counter',kind:'compteur',title:'Compteur',counter:{min:0,max:10,initial:0,value:0,broadcast:true}}]}]}}
    await expect(service.create(withBroadcast,'season-of-ghosts')).rejects.toThrow('sans diffusion')
  })
  it('stores the next confirmed date independently and replaces it on rescheduling',async()=>{
    expect(await persistence.ghostsPlanning()).toBeNull()
    await persistence.setGhostsPlanning('2099-01-01','ghosts','channel')
    expect(await persistence.ghostsPlanning()).toEqual({date:'2099-01-01',guildId:'ghosts',channelId:'channel'})
    await persistence.setGhostsPlanning('2099-01-02','ghosts','channel')
    expect(await persistence.ghostsPlanning()).toMatchObject({date:'2099-01-02'})
    await expect(persistence.setGhostsPlanning('2099-02-30','ghosts','channel')).rejects.toThrow()
    expect(await persistence.listSessions()).toEqual([])
  })

  it('persists bounded counters and publishes only selected public snapshots, never GM notes', async () => {
    const created = await service.create({title:'Test',body:{summary:'',stages:[{id:'s',title:'Suivi',blocks:[
      {id:'a',kind:'texte',title:'Test 1',text:'@compteur/v1 {"min":0,"max":10,"initial":5,"value":5,"broadcast":false}'},
      {id:'b',kind:'compteur',title:'Test 2',text:'Secret MJ',counter:{min:0,max:10,initial:5,value:6,broadcast:true}},
    ]}]}}) as {id:string;revision:number;body:import('./PreparationBody').PrepBody}
    expect(created.body.stages[0].blocks[0].kind).toBe('compteur')
    const relay=(service as unknown as {foundry:FoundryRelayService}).foundry
    await expect(service.publishCounters(created.id,created.revision)).resolves.toEqual({foundryId:'message-foundry'})
    expect(relay.publishPreparationCounters).toHaveBeenCalledWith([{title:'Test 2',min:0,max:10,value:6}])
    await expect(service.publishCounters(created.id,0)).rejects.toThrow()
    created.body.stages[0].blocks[0].counter!.value=11
    await expect(service.update(created.id,created)).rejects.toThrow()
  })

  it('creates, edits, lists and removes a preparation without creating permanent PNJs', async () => {
    const created = await service.create({ title: 'La citadelle', body: { summary: 'Des gobelins disparus', stages: [
      { id: 'stage-1', title: 'A10 — Alak', time: '21h10', notes: 'Entrée', done: false, blocks: [
        { id: 'npc-1', kind: 'personnage', name: 'Garde de Brèchemur', portraitUrl: 'https://example.org/guard.png', text: '', done: false },
      ] },
    ] } }) as { id: string; revision: number; body: { stages: unknown[] } }
    expect(created.revision).toBe(1)
    expect(created.body.stages).toHaveLength(1)
    expect(await persistence.listRecords('pnj')).toEqual([])
    const updated = await service.update(created.id, { ...(created as object), title: 'Citadelle Altaerein' }) as { title: string; revision: number }
    expect(updated.title).toBe('Citadelle Altaerein')
    expect(updated.revision).toBe(2)
    await expect(service.update(created.id, { ...created, title: 'Version obsolète' })).rejects.toThrow()
    expect(await service.list()).toHaveLength(1)
    await service.remove(created.id)
    expect(await service.list()).toHaveLength(0)
  })

  it('reuses a campaign illustration across preparations, resolves the updated image, and never publishes GM notes or a character action', async () => {
    const asset = await service.saveAsset(null, {kind:'illustration',campaignId:'malevolence',campaignTitle:'Malveillance',title:'Crypte',portraitUrl:'https://example.org/before.png'})
    const session = await persistence.createSession({ sessionNumber: 8, inGameStartDate: '4720-01-08' })
    await persistence.rememberSessionDiscordChannel(session.id, 'session-thread', 'campaign-guild')
    const body = {summary:'',stages:[{id:'s',title:'Extérieur',blocks:[{id:'i',kind:'illustration',assetId:asset.id,text:'Secret MJ'}]}]}
    const first = await service.create({title:'Avant',sessionId:session.id,body}) as {id:string}
    const second = await service.create({title:'Après',sessionId:session.id,body}) as {id:string}
    const updated = await service.saveAsset(asset.id,{...asset,title:'Crypte cosmique',portraitUrl:'https://example.org/after.png'})
    expect(updated.revision).toBe(2)
    await expect(service.saveAsset(asset.id,asset)).rejects.toThrow('modifiée ailleurs')
    const send = jest.fn(async (_payload: unknown) => ({id:'image-message',url:'https://discord.com/channels/g/c/m',attachments:{first:()=>({url:'https://cdn.discordapp.com/after.png'})}}))
    ;(service as unknown as { discord: unknown }).discord = {requestClient:()=>({isReady:()=>true,channels:{fetch:async()=>({send})}})}
    await service.share(first.id,'i')
    expect(send).toHaveBeenCalledWith(expect.objectContaining({content:'Crypte cosmique',files:['https://example.org/after.png'],components:[]}))
    expect(JSON.stringify(send.mock.calls)).not.toContain('Secret MJ')
    const codex = new PlayerCodexService(source,persistence)
    const all = await codex.foundryPresentations()
    expect(all.presentations).toEqual([expect.objectContaining({kind:'illustration',name:'Crypte cosmique',token:null})])
    expect((await codex.foundryPresentations(false)).presentations).toEqual([])
    expect((await service.get(second.id)).body).toMatchObject({stages:[{blocks:[{assetId:asset.id}]}]})
    expect(await persistence.listRecords('pnj')).toEqual([])
    await expect(codex.presentation((all.presentations[0] as {id:string}).id)).rejects.toThrow('introuvable')
  })

  it('keeps multiple upcoming preparations independent, even in the same campaign', async () => {
    const first = await service.create({ title: 'Séance A', campaignId: 'age-of-ashes', body: { summary: 'A', stages: [] } }) as { id: string; revision: number; body: { summary: string } }
    const second = await service.create({ title: 'Séance B', campaignId: 'age-of-ashes', body: { summary: 'B', stages: [] } }) as { id: string; revision: number; body: { summary: string } }
    expect(first.id).not.toBe(second.id)
    expect(await service.list()).toHaveLength(2)
    await service.update(first.id, { ...first, title: 'Séance A révisée', campaignId: 'age-of-ashes', body: { stages: [], summary: 'Nouvelle A' } })
    expect((await service.get(second.id)).body).toEqual(expect.objectContaining({ summary: 'B' }))
    expect((await service.get(first.id)).body).toEqual(expect.objectContaining({ summary: 'Nouvelle A' }))
  })

  it('memorizes the command channel with the created session and closes it at session end', async () => {
    const session = await persistence.createSession({ sessionNumber: 1, inGameStartDate: '4720-01-01' })
    await persistence.rememberSessionDiscordChannel(session.id, 'channel-xyz', 'guild-123')
    const prep = await service.create({ title: 'Séance 1', sessionId: session.id, body: { stages: [], summary: '' } }) as { sessionId: string }
    expect(prep.sessionId).toBe(session.id)
    const sessions = await service.sessions() as Array<{ channelId: string; ended: boolean }>
    expect(sessions[0].channelId).toBe('channel-xyz')
    expect(sessions[0].ended).toBe(false)
    await persistence.closeSessionDiscordChannel(session.id)
    expect((await service.sessions() as Array<{ ended: boolean }>)[0].ended).toBe(true)
  })

  it('publishes the Discord presentation in the remembered session channel and queues Foundry', async () => {
    const session = await persistence.createSession({ sessionNumber: 2, inGameStartDate: '4720-01-03' })
    await persistence.rememberSessionDiscordChannel(session.id, 'session-thread', 'campaign-guild')
    const prep = await service.create({ title: 'Partage', sessionId: session.id, body: { summary: '', stages: [{ id: 'stage', title: 'Scène', blocks: [
      { id: 'guard', kind: 'personnage', name: 'Garde temporaire', portraitUrl: 'https://example.org/garde.png', showName: false },
    ] }] } }) as { id: string }
    const send = jest.fn(async (_payload: { content: string }) => ({ id: 'discord-message-42', url: 'https://discord.com/channels/campaign-guild/session-thread/discord-message-42', attachments: { first: () => ({ url: 'https://cdn.discordapp.com/garde.png' }) } }))
    ;(service as unknown as { discord: unknown }).discord = { requestClient: () => ({ isReady: () => true, channels: { fetch: async () => ({ send }), cache: new Map() } }) }
    const result = await service.share(prep.id, 'guard')
    expect(result).toEqual(expect.objectContaining({ discord: 'sent', foundry: 'queued', channelId: 'session-thread' }))
    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0][0]).toEqual(expect.objectContaining({ content: '\u200b' }))
    const presentations = await new PlayerCodexService(source, persistence).foundryPresentations()
    expect(presentations.presentations).toEqual(expect.arrayContaining([expect.objectContaining({ showName: false, portraitUrl: 'https://cdn.discordapp.com/garde.png' })]))
    expect(await persistence.listRecords('pnj')).toEqual([])
  })

  it('shares an uploaded temporary portrait from Foundry assets, then exposes its Discord CDN image to Foundry', async () => {
    const assetsRoot = join(root, 'assets', 'l7r')
    const fileName = 'prep-temporary-portrait.webp'
    const fileOnDisk = join(assetsRoot, 'portraits', 'pnj', fileName)
    await mkdir(join(assetsRoot, 'portraits', 'pnj'), { recursive: true })
    await writeFile(fileOnDisk, 'test image bytes')
    const previousRoot = process.env['FOUNDRY_ASSETS_ROOT']
    process.env['FOUNDRY_ASSETS_ROOT'] = assetsRoot
    try {
      const session = await persistence.createSession({ sessionNumber: 3, inGameStartDate: '4720-01-04' })
      await persistence.rememberSessionDiscordChannel(session.id, 'session-channel', 'campaign-guild')
      const prep = await service.create({ title: 'Portrait', sessionId: session.id, body: {
        summary: '', stages: [{ id: 'stage', title: 'Figurant', blocks: [{ id: 'guard', kind: 'personnage', name: 'Garde', portraitUrl: `assets/l7r/portraits/pnj/${fileName}` }] }],
      } }) as { id: string }
      const send = jest.fn(async (_payload: { files?: string[] }) => ({ id: 'message-portrait', url: 'https://discord.com/channels/guild/channel/message-portrait', attachments: { first: () => ({ url: 'https://cdn.discordapp.com/portrait.webp' }) } }))
      ;(service as unknown as { discord: unknown }).discord = { requestClient: () => ({ isReady: () => true, channels: { fetch: async () => ({ send }) } }) }
      await expect(service.share(prep.id, 'guard')).resolves.toEqual(expect.objectContaining({ discord: 'sent', foundry: 'queued' }))
      expect(send).toHaveBeenCalledWith(expect.objectContaining({ files: [fileOnDisk] }))
      const presentations = await new PlayerCodexService(source, persistence).foundryPresentations()
      expect(presentations.presentations).toEqual(expect.arrayContaining([expect.objectContaining({ portraitUrl: 'https://cdn.discordapp.com/portrait.webp' })]))
      expect(await persistence.listRecords('pnj')).toEqual([])
    } finally {
      if (previousRoot === undefined) delete process.env['FOUNDRY_ASSETS_ROOT']
      else process.env['FOUNDRY_ASSETS_ROOT'] = previousRoot
    }
  })

  it('promotes a temporary character into one global MJ PNJ, preserves its ancestry, notes and portrait, and links the preparation atomically', async () => {
    const prep = await service.create({ title: 'PNJ à suivre', body: { summary: '', stages: [{ id: 'st', title: 'Enquête', blocks: [
      { id: 'igrigi', kind: 'personnage', name: 'Igrigi Lokar', ascendance: 'Humain (choix MJ)', portraitUrl: 'assets/l7r/portraits/pnj/igrigi.webp', text: 'Ancien archiviste de la loge. Secret MJ : a vendu un traité à Bijan.' },
    ] }] } }) as { id: string; revision: number; body: { stages: Array<{ blocks: Array<{ ascendance?: string }> }> } }
    expect(prep.body.stages[0].blocks[0].ascendance).toBe('Humain (choix MJ)')
    expect(await persistence.listRecords('pnj')).toHaveLength(0)

    const promoted = await service.promoteCharacter(prep.id, 'igrigi', { revision: prep.revision }) as {
      npcId: string; created: boolean; preparation: { revision: number; body: { stages: Array<{ blocks: Array<{ npcId?: string; name?: string }> }> } }
    }
    expect(promoted.created).toBe(true)
    expect(promoted.preparation.revision).toBe(prep.revision + 1)
    expect(promoted.preparation.body.stages[0].blocks[0].npcId).toBe(promoted.npcId)
    const records = await persistence.listRecords('pnj')
    expect(records).toHaveLength(1)
    expect(records[0]).toEqual(expect.objectContaining({
      id: promoted.npcId, nom: 'Igrigi Lokar', ascendance: 'Humain (choix MJ)',
      portrait: 'assets/l7r/portraits/pnj/igrigi.webp', scope: 'global',
      notes: 'Ancien archiviste de la loge. Secret MJ : a vendu un traité à Bijan.',
      description: '',
    }))

    const retried = await service.promoteCharacter(prep.id, 'igrigi', { revision: prep.revision }) as { npcId: string; created: boolean }
    expect(retried).toEqual(expect.objectContaining({ npcId: promoted.npcId, created: false }))
    expect(await persistence.listRecords('pnj')).toHaveLength(1)
  })

  it('refuses stale promotion and external portraits without leaving orphan PNJs', async () => {
    const prep = await service.create({ title: 'Bloc', body: { summary: '', stages: [{ id: 's', title: 'Scène', blocks: [
      { id: 'temp', kind: 'personnage', name: 'Un inconnu', portraitUrl: 'https://example.com/test.webp', ascendance: 'Elfe' },
    ] }] } }) as { id: string; revision: number }
    await expect(service.promoteCharacter(prep.id, 'temp', { revision: prep.revision })).rejects.toThrow(/portrait/i)
    expect(await persistence.listRecords('pnj')).toHaveLength(0)
    const changed = await service.get(prep.id) as { revision: number; title: string; body: { summary: string; stages: Array<{ blocks: Array<{ portraitUrl: string }> }> } }
    changed.body.stages[0].blocks[0].portraitUrl = ''
    await service.update(prep.id, changed as unknown as Record<string, unknown>)
    await expect(service.promoteCharacter(prep.id, 'temp', { revision: prep.revision })).rejects.toThrow(/recharge/i)
    expect(await persistence.listRecords('pnj')).toHaveLength(0)
    const valid = await service.promoteCharacter(prep.id, 'temp', { revision: changed.revision + 1 }) as { created: boolean }
    expect(valid.created).toBe(true)
    expect(await persistence.listRecords('pnj')).toHaveLength(1)
  })

  it('refuses an invalid or duplicated stage and rejects share without an active session channel', async () => {
    await expect(service.create({ title: 'X', body: { stages: [{ id: '1', title: 'A', blocks: [] }, { id: '1', title: 'B', blocks: [] }] } })).rejects.toThrow()
    const prep = await service.create({ title: 'Sans canal', body: { summary: '', stages: [{ id: 's', title: 'A', blocks: [{ id: 'b', kind: 'personnage', name: 'Figurant' }] }] } }) as { id: string }
    await expect(service.share(prep.id, 'b')).rejects.toThrow(/séance Discord active/)
  })
})
