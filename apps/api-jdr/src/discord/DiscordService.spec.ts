import { ChannelType, Collection } from 'discord.js'
import { DiscordCommandsService } from './DiscordCommandsService'
import { DiscordService } from './DiscordService'
import type { Pf2Session } from '../pf2-storage/Pf2PersistenceService'

const resume = (overrides: Partial<Pf2Session> = {}): Pf2Session => ({
  id: 'resume-1', sessionNumber: 1, date: '2026-09-01', inGameStartDate: '', inGameEndDate: '', title: 'Le départ', participants: [], longSummaryAuthor: null, shortSummaryAuthor: 'Actor.valerian', sessionXp: 200, longSummaryXp: 0, shortSummaryXp: 50, shortSummary: 'Les héros quittent Absalom.', discordMessageId: null, published: true, createdAt: '', updatedAt: '', ...overrides
})

describe('DiscordService summary synchronization', () => {
  const original = { token: process.env.DISCORD_BOT_TOKEN, client: process.env.DISCORD_CLIENT_ID, guild: process.env.DISCORD_GUILD_ID, channel: process.env.DISCORD_SUMMARIES_CHANNEL_NAME }

  beforeEach(() => {
    process.env.DISCORD_BOT_TOKEN = 'token'
    process.env.DISCORD_CLIENT_ID = 'client'
    process.env.DISCORD_GUILD_ID = 'guild'
    process.env.DISCORD_SUMMARIES_CHANNEL_NAME = 'résumés-courts'
  })

  afterEach(() => {
    process.env.DISCORD_BOT_TOKEN = original.token
    process.env.DISCORD_CLIENT_ID = original.client
    process.env.DISCORD_GUILD_ID = original.guild
    process.env.DISCORD_SUMMARIES_CHANNEL_NAME = original.channel
  })

  function serviceWith(channel: Record<string, unknown>): DiscordService {
    const service = new DiscordService(
      new DiscordCommandsService({ listSessions: jest.fn(), readFoundryActorCache: jest.fn().mockResolvedValue([]), saveFoundryActorCache: jest.fn() } as never, { listActors: jest.fn() } as never),
      { listActors: jest.fn().mockResolvedValue([]) } as never,
      { listSessions: jest.fn().mockResolvedValue([]) } as never,
    )
    const guild = {
      channels: { fetch: jest.fn().mockResolvedValue(undefined), cache: { find: (predicate: (value: unknown) => boolean) => predicate(channel) ? channel : undefined } },
      members: { fetch: jest.fn().mockResolvedValue(new Collection([['member', { user: { id: 'user-1', username: 'valerian0276' } }]])) }
    }
    ;(service as unknown as { client: unknown }).client = { user: { id: 'bot-1' }, guilds: { fetch: jest.fn().mockResolvedValue(guild) } }
    return service
  }

  it('saves Foundry level snapshots without changing Actors or posting to Discord', async () => {
    const readOnly = jest.fn().mockResolvedValue([
      { uuid: 'Actor.neyla', name: 'Neyla', foundryLevel: 4, level: 5, xp: 0, xpc: 5000 },
      { uuid: 'Actor.eryn', name: 'Eryn', foundryLevel: 6, level: 6, xp: 0, xpc: 14000 },
    ])
    const persistence = { saveFoundryPlayerLevels: jest.fn().mockResolvedValue(undefined) }
    const foundry = { listPlayerLevelsReadOnly: readOnly, listPlayers: jest.fn() }
    const service = new DiscordService({} as never, foundry as never, persistence as never)
    await (service as unknown as { refreshPlayerLevelCache: () => Promise<void> }).refreshPlayerLevelCache()
    expect(readOnly).toHaveBeenCalledTimes(1)
    expect(foundry.listPlayers).not.toHaveBeenCalled()
    expect(persistence.saveFoundryPlayerLevels).toHaveBeenCalledWith([
      { uuid: 'Actor.neyla', foundryLevel: 4, theoreticalLevel: 5 },
      { uuid: 'Actor.eryn', foundryLevel: 6, theoreticalLevel: 6 },
    ])
  })

  it('creates one message and one thread for a new short summary', async () => {
    const thread = { send: jest.fn().mockResolvedValue(undefined) }
    const created = { id: 'message-1', startThread: jest.fn().mockResolvedValue(thread) }
    const channel = { name: 'résumés-courts', isTextBased: () => true, messages: { fetch: jest.fn().mockImplementation((value: unknown) => typeof value === 'string' ? Promise.reject(new Error('Unknown Message')) : Promise.resolve(new Collection())) }, send: jest.fn().mockResolvedValue(created) }
    const result = await serviceWith(channel).synchronizeResumeShortSummary(resume())
    expect(result).toEqual({ status: 'created', messageId: 'message-1' })
    expect(channel.send).toHaveBeenCalledTimes(1)
    expect(created.startThread).toHaveBeenCalledTimes(1)
    expect(thread.send).toHaveBeenCalledWith("N'hésitez pas à commenter ici !")
  })

  it('edits an existing Discord message without creating another thread', async () => {
    const existing = { id: 'message-1', author: { id: 'bot-1' }, content: '-# pf2-resume:resume-1', edit: jest.fn().mockResolvedValue(undefined), startThread: jest.fn() }
    const channel = { name: 'résumés-courts', isTextBased: () => true, messages: { fetch: jest.fn().mockResolvedValue(existing) }, send: jest.fn() }
    const result = await serviceWith(channel).synchronizeResumeShortSummary(resume({ discordMessageId: 'message-1', shortSummary: 'Texte corrigé.' }))
    expect(result).toEqual({ status: 'updated', messageId: 'message-1' })
    expect(existing.edit).toHaveBeenCalledTimes(1)
    expect(channel.send).not.toHaveBeenCalled()
    expect(existing.startThread).not.toHaveBeenCalled()
  })

  it('recreates a deleted message and its thread after Discord confirms it is absent', async () => {
    const thread = { send: jest.fn().mockResolvedValue(undefined) }
    const created = { id: 'message-2', startThread: jest.fn().mockResolvedValue(thread) }
    const channel = { name: 'résumés-courts', isTextBased: () => true, messages: { fetch: jest.fn().mockImplementation((value: unknown) => typeof value === 'string' ? Promise.reject(new Error('Unknown Message')) : Promise.resolve(new Collection())) }, send: jest.fn().mockResolvedValue(created) }
    const result = await serviceWith(channel).synchronizeResumeShortSummary(resume({ discordMessageId: 'deleted-message' }))
    expect(result).toEqual({ status: 'created', messageId: 'message-2' })
    expect(created.startThread).toHaveBeenCalledTimes(1)
  })

  it('does nothing for an empty short summary', async () => {
    const service = new DiscordService(
      new DiscordCommandsService({ listSessions: jest.fn(), readFoundryActorCache: jest.fn().mockResolvedValue([]), saveFoundryActorCache: jest.fn() } as never, { listActors: jest.fn() } as never),
      { listActors: jest.fn().mockResolvedValue([]) } as never,
      { listSessions: jest.fn().mockResolvedValue([]) } as never,
    )
    await expect(service.synchronizeResumeShortSummary(resume({ shortSummary: '' }))).resolves.toEqual({ status: 'skipped', reason: 'Résumé court vide.' })
  })

  it('publishes a draft through the same shared publication path used by the wiki and Discord button', async () => {
    let stored = resume({ published: false, discordMessageId: null, shortSummaryXp: 30 })
    const persistence = {
      getSession: jest.fn().mockImplementation(async () => ({ ...stored })),
      listSessions: jest.fn().mockImplementation(async () => [{ ...stored }]),
      updateSession: jest.fn().mockImplementation(async (_id: string, input: Partial<Pf2Session>) => {
        stored = { ...stored, ...input }
        return { ...stored }
      }),
      saveSessionDiscordMessageId: jest.fn().mockImplementation(async (_id: string, messageId: string) => {
        stored = { ...stored, discordMessageId: messageId }
      }),
    }
    const service = new DiscordService(
      {} as never,
      {} as never,
      persistence as never,
    )
    jest.spyOn(service, 'synchronizeResumeShortSummary').mockResolvedValue({ status: 'created', messageId: 'published-message' })

    const result = await service.setResumePublication('resume-1', true)

    expect(result.resume.published).toBe(true)
    expect(result.discord).toEqual({ status: 'created', messageId: 'published-message' })
    expect(persistence.saveSessionDiscordMessageId).toHaveBeenCalledWith('resume-1', 'published-message')
  })

  it('rolls publication back when Discord refuses the summary', async () => {
    let stored = resume({ published: false, discordMessageId: null, shortSummaryXp: 30 })
    const persistence = {
      getSession: jest.fn().mockImplementation(async () => ({ ...stored })),
      listSessions: jest.fn().mockImplementation(async () => [{ ...stored }]),
      updateSession: jest.fn().mockImplementation(async (_id: string, input: Partial<Pf2Session>) => {
        stored = { ...stored, ...input }
        return { ...stored }
      }),
      saveSessionDiscordMessageId: jest.fn(),
    }
    const service = new DiscordService({} as never, {} as never, persistence as never)
    jest.spyOn(service, 'synchronizeResumeShortSummary').mockResolvedValue({ status: 'failed', reason: 'Trop long.' })

    await expect(service.setResumePublication('resume-1', true)).rejects.toThrow('Trop long.')
    expect(stored.published).toBe(false)
  })

})


describe('Discord forum quest catalogue synchronization', () => {
  const forumId = '1536259632455094412'
  const guildId = '1535837285461004328'
  const completedTagId = 'tag-terminated'
  const threads = new Collection<string, any>([
    ['1555323732329766982', {
      id: '1555323732329766982', parentId: forumId,
      name: 'Le Cartel du Sel', appliedTags: [],
      archived: false, locked: false, createdTimestamp: Date.now(),
    }],
    ['1553122329624715294', {
      id: '1553122329624715294', parentId: forumId,
      name: 'Le tueur de la rue Rose', appliedTags: [],
      archived: true, locked: true, createdTimestamp: Date.now(),
    }],
  ])

  const setup = (availableTags: Array<{id:string;name:string}> = []) => {
    const persist = { saveDiscordQuestSnapshots: jest.fn().mockResolvedValue(undefined) }
    const forum = {
      id: forumId, type: ChannelType.GuildForum, guildId,
      availableTags,
      threads: {
        fetchActive: jest.fn().mockResolvedValue({ threads: new Collection([['1555323732329766982', threads.first()!]]) }),
        fetchArchived: jest.fn().mockResolvedValue({
          threads: new Collection([['1553122329624715294', threads.last()!]]), hasMore: false,
        }),
      },
    }
    const service = new DiscordService({} as never, {} as never, persist as never)
    ;(service as unknown as {client: unknown}).client = {
      isReady: () => true,
      channels: { fetch: jest.fn().mockResolvedValue(forum) },
    }
    return { service, persist, forum }
  }

  it('reads active and archived threads independently from /choix-quete', async () => {
    const { service, persist } = setup()
    await service.refreshQuestCatalogue()
    expect(persist.saveDiscordQuestSnapshots).toHaveBeenCalledWith(expect.arrayContaining([
      expect.objectContaining({ id: '1555323732329766982', completed: false }),
      expect.objectContaining({ id: '1553122329624715294', completed: true }),
    ]))
  })

  it('treats a locked and archived quest as completed without any forum tags, and skips launcher', async () => {
    const { service, persist, forum } = setup([])
    const launcherId = '1559999999999999999'
    forum.threads.fetchActive.mockResolvedValueOnce({
      threads: new Collection([
        ['1555323732329766982', threads.first()!],
        [launcherId, { id: launcherId, parentId: forumId, name: '📌 Créer une quête', archived: false, locked: false, createdTimestamp: Date.now() }],
      ]),
    })
    ;(service as any).persistence.questLauncherId = jest.fn().mockResolvedValue(launcherId)
    await service.refreshQuestCatalogue()
    const saved = persist.saveDiscordQuestSnapshots.mock.calls[0][0] as Array<{id:string;completed:boolean;obsolete:boolean}>
    expect(saved.find(t => t.id === launcherId)).toBeUndefined()
    expect(saved.find(t => t.id === threads.last()!.id)?.completed).toBe(true)
    expect(saved.every(t => t.obsolete === false)).toBe(true)
  })

  it('does not consider an automatically archived but unlocked quest completed', async () => {
    const { service, persist, forum } = setup()
    const archivedUnlocked = { ...threads.last()!, locked: false, archived: true }
    forum.threads.fetchArchived.mockResolvedValueOnce({ threads: new Collection([[archivedUnlocked.id, archivedUnlocked]]), hasMore: false })
    await service.refreshQuestCatalogue()
    const saved = persist.saveDiscordQuestSnapshots.mock.calls[0][0] as Array<{id:string;completed:boolean}>
    expect(saved.find(t => t.id === archivedUnlocked.id)?.completed).toBe(false)
  })

  it('reconciles all managed quest cards, including after independent map changes', async () => {
    const { service, persist } = setup()
    const panel = { refreshThreadPanel: jest.fn().mockResolvedValue(undefined) }
    ;(service as any).questPilot = panel
    ;(service as any).persistence.listDiscordQuests = jest.fn().mockResolvedValue([
      {id:'1555323732329766982', title:'Ancien titre', completed:false},
      {id:'1553122329624715294', title:'Le tueur de la rue Rose', completed:true},
    ])
    ;(service as any).persistence.questUi = jest.fn().mockResolvedValue({ kind:'quest' })
    await service.refreshQuestCatalogue()
    expect(panel.refreshThreadPanel).toHaveBeenCalledTimes(2)
    expect(panel.refreshThreadPanel.mock.calls[0][0].id).toBe('1555323732329766982')
    expect(persist.saveDiscordQuestSnapshots).toHaveBeenCalled()
  })

  it('refreshes bot-owned quest cards immediately when notified of map changes', async () => {
    const { service } = setup()
    const panel = { refreshThreadPanel: jest.fn().mockResolvedValue(undefined) }
    ;(service as any).questPilot = panel
    const thread = { id: '1555323732329766982', parentId: forumId, isThread: () => true, appliedTags: [] }
    const forum = { id: forumId, type: ChannelType.GuildForum, availableTags: [] }
    ;(service as any).client.channels.fetch.mockImplementation(async (id: string) =>
      id === forumId ? forum : id === thread.id ? thread : null)
    ;(service as any).client.isReady = () => true
    ;(service as any).persistence.questUi = jest.fn().mockResolvedValue({ kind: 'quest' })
    await (service as any).refreshQuestCards([thread.id])
    expect(panel.refreshThreadPanel).toHaveBeenCalledWith(thread)
  })

  it('works without configured tags and reflects reopening a closed quest', async () => {
    const { service, persist, forum } = setup([])
    await expect(service.refreshQuestCatalogue()).resolves.toBeUndefined()
    const updated = { ...threads.last()!, locked: false, archived: false }
    forum.threads.fetchArchived.mockResolvedValueOnce({
      threads: new Collection([[updated.id, updated]]), hasMore: false,
    })
    await service.refreshQuestCatalogue()
    const second = persist.saveDiscordQuestSnapshots.mock.calls[1][0] as Array<{id:string;completed:boolean}>
    expect(second.find(q => q.id === updated.id)?.completed).toBe(false)
  })

})


describe('Discord table routing', () => {
  const keys = ['DISCORD_GUILD_ID','DISCORD_SEASON_OF_GHOSTS_GUILD_ID'] as const
  const old = keys.map(key => process.env[key])
  beforeEach(() => { process.env.DISCORD_GUILD_ID='society'; process.env.DISCORD_SEASON_OF_GHOSTS_GUILD_ID='ghosts' })
  afterEach(() => keys.forEach((key,i) => { if(old[i]===undefined) delete process.env[key]; else process.env[key]=old[i] }))
  it('routes each guild separately and blocks legacy components and unknown guilds', async () => {
    const commands = {handle:jest.fn(),handleGhosts:jest.fn(),handleButton:jest.fn()}
    const service = new DiscordService(commands as never, {} as never, {} as never)
    const interaction = (guildId:string,chat:boolean) => ({
      guildId, isAutocomplete:()=>false,isChatInputCommand:()=>chat,isStringSelectMenu:()=>false,
      isUserSelectMenu:()=>false,isModalSubmit:()=>false,isButton:()=>!chat,isRepliable:()=>true,reply:jest.fn(),
    })
    const society=interaction('society',true), ghosts=interaction('ghosts',true), unknown=interaction('other',true), button=interaction('ghosts',false)
    for(const item of [society,ghosts,unknown,button]) await service.routeInteraction(item as never)
    expect(commands.handle).toHaveBeenCalledTimes(1)
    expect(commands.handle).toHaveBeenCalledWith(society)
    expect(commands.handleGhosts).toHaveBeenCalledTimes(1)
    expect(commands.handleGhosts).toHaveBeenCalledWith(ghosts)
    expect(commands.handleButton).not.toHaveBeenCalled()
    expect(unknown.reply).toHaveBeenCalled()
    expect(button.reply).toHaveBeenCalled()
  })
})


describe('Ghosts summary routing', () => {
  const keys=['DISCORD_BOT_TOKEN','DISCORD_CLIENT_ID','DISCORD_GUILD_ID','DISCORD_SEASON_OF_GHOSTS_GUILD_ID','DISCORD_SEASON_OF_GHOSTS_SUMMARIES_CHANNEL_ID'] as const
  const old=keys.map(k=>process.env[k])
  beforeEach(()=>{['token','client','society','ghosts','ghost-channel'].forEach((v,i)=>process.env[keys[i]]=v)})
  afterEach(()=>keys.forEach((k,i)=>{if(old[i]===undefined)delete process.env[k];else process.env[k]=old[i]}))
  function setup(guildId:string) {
    const thread={send:jest.fn()}
    const created={id:'ghost-message',startThread:jest.fn().mockResolvedValue(thread)}
    const channel={type:ChannelType.GuildText,guildId,messages:{fetch:jest.fn().mockResolvedValue(new Collection())},send:jest.fn().mockResolvedValue(created)}
    const client={user:{id:'bot'},channels:{fetch:jest.fn().mockResolvedValue(channel)},guilds:{fetch:jest.fn()}}
    const commands={actorNames:jest.fn()}
    const db={tablePlayerNames:jest.fn().mockResolvedValue(new Map([['ghost-pj','Fantôme']]))}
    const service=new DiscordService(commands as never,{} as never,db as never)
    ;(service as unknown as {client:unknown}).client=client
    return {service,channel,client,commands,db}
  }
  it('publishes in configured Ghosts channel with actorless names and no mentions',async()=>{
    const {service,channel,client,commands}=setup('ghosts')
    const result=await service.synchronizeResumeShortSummary(resume({jdrTableId:'season-of-ghosts',participants:['ghost-pj'],shortSummaryAuthor:'ghost-pj',discordMessageId:null,inGameStartDate:'7223-06-01',inGameEndDate:'7223-06-02'}))
    expect(result).toEqual({status:'created',messageId:'ghost-message'})
    expect(client.channels.fetch).toHaveBeenCalledWith('ghost-channel')
    expect(client.guilds.fetch).not.toHaveBeenCalled()
    expect(commands.actorNames).not.toHaveBeenCalled()
    expect(channel.send).toHaveBeenCalledWith(expect.objectContaining({content:expect.stringContaining('PJ : Fantôme'),allowedMentions:{parse:[]}}))
    expect(channel.send).toHaveBeenCalledWith(expect.objectContaining({content:expect.stringContaining('Calendrier impérial du Tian Xia) : 7223-06-01 → 7223-06-02')}))
  })
  it('never falls back to the Society channel when configuration is absent or mismatched',async()=>{
    const {service,channel,client}=setup('society')
    const ghost=resume({jdrTableId:'season-of-ghosts'})
    expect((await service.synchronizeResumeShortSummary(ghost)).status).toBe('failed')
    delete process.env.DISCORD_SEASON_OF_GHOSTS_SUMMARIES_CHANNEL_ID
    expect((await service.synchronizeResumeShortSummary(ghost)).status).toBe('failed')
    expect(channel.send).not.toHaveBeenCalled()
    expect(client.guilds.fetch).not.toHaveBeenCalled()
  })
})
