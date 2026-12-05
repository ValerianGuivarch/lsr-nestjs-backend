import { Pf2WikiSessionsController } from './Pf2WikiSessionsController'
import type { Pf2Session } from '../pf2-storage/Pf2PersistenceService'

const published: Pf2Session = {
  id: 'resume-1',
  sessionNumber: 1,
  date: '2026-07-28',
  inGameStartDate: '',
  inGameEndDate: '',
  title: 'Test',
  participants: ['Actor.hero'],
  longSummaryAuthor: null,
  shortSummaryAuthor: 'Actor.hero',
  sessionXp: 100,
  longSummaryXp: 0,
  shortSummaryXp: 30,
  shortSummary: 'Avant',
  discordMessageId: 'discord-1',
  published: true,
  content: [{ scenarioId: 'scenario-test', componentId: 'intro', sortOrder: 0 }],
  createdAt: '2026-07-28T20:00:00Z',
  updatedAt: '',
}

describe('Pf2WikiSessionsController', () => {
  it('loads Ghosts history with actorless names without touching legacy data or bonuses', async () => {
    const ghost = {...published,id:'ghost-1',jdrTableId:'season-of-ghosts',participants:['ghost-pj'],shortSummaryAuthor:'ghost-pj',shortSummaryXp:0}
    const db = {listSessions:jest.fn().mockResolvedValue([ghost]),readFoundryActorCache:jest.fn(),updateSession:jest.fn(),readCatalogueSnapshot:jest.fn().mockResolvedValue({entries:[]}),readCuration:jest.fn().mockResolvedValue({})}
    const codex = {listPlayers:jest.fn().mockResolvedValue([{npcId:'ghost-pj',displayName:'Fantôme'}])}
    const controller = new Pf2WikiSessionsController(db as never,{} as never,codex as never)
    const result = await controller.list('1','season-of-ghosts')
    expect(result.sessions).toEqual([expect.objectContaining({id:'ghost-1',participantNames:['Fantôme'],shortSummaryAuthorName:'Fantôme',shortSummaryLevelAtStart:null})])
    expect(result.calendar).toEqual({label:'Calendrier impérial du Tian Xia',startYear:7223})
    expect(result.actors).toEqual([{uuid:'ghost-pj',name:'Fantôme'}])
    expect(result.scenarios).toEqual([])
    expect(db.listSessions).toHaveBeenCalledTimes(1)
    expect(db.listSessions).toHaveBeenCalledWith('season-of-ghosts')
    expect(db.readFoundryActorCache).not.toHaveBeenCalled()
    expect(db.updateSession).not.toHaveBeenCalled()
    await expect(controller.list('1','unknown')).rejects.toThrow('Table de JDR inconnue')
  })

  it('excludes the Ghosts campaign from the historical scenario choices',async()=>{
    const catalogue={entries:[{id:'season-of-ghosts',kind:'campaign',parts:[{id:'season-of-ghosts-volume-1',kind:'volume_aventure'}]}]}
    const curation={byId:{'season-of-ghosts':{playStatus:'in_progress'}}}
    const db={listSessions:jest.fn().mockResolvedValue([]),readFoundryActorCache:jest.fn().mockResolvedValue([]),readCatalogueSnapshot:jest.fn().mockResolvedValue(catalogue),readCuration:jest.fn().mockResolvedValue(curation)}
    const codex={listPlayers:jest.fn().mockResolvedValue([]),listCharacters:jest.fn().mockResolvedValue([]),listFactions:jest.fn().mockResolvedValue([])}
    const controller=new Pf2WikiSessionsController(db as never,{} as never,codex as never)
    expect((await controller.list('1')).scenarios).toEqual([])
    expect((await controller.list('1','season-of-ghosts')).scenarios).toEqual([expect.objectContaining({id:'season-of-ghosts-volume-1',campaignId:'season-of-ghosts'})])
  })

  it('scopes Ghosts edits and publication and never sends legacy Discord messages', async () => {
    const ghost = {...published,id:'ghost-1',jdrTableId:'season-of-ghosts',published:false}
    const db = {getSession:jest.fn().mockImplementation(async(id,table)=>id==='ghost-1'&&table==='season-of-ghosts'?ghost:null),
      updateSession:jest.fn().mockImplementation(async(id,input,table)=>id==='ghost-1'&&table==='season-of-ghosts'?{...ghost,...input}:null),
      deleteSession:jest.fn(),saveSessionDiscordMessageId:jest.fn()}
    const discord = {setResumePublication:jest.fn(),synchronizeResumeShortSummary:jest.fn().mockResolvedValue({status:'created',messageId:'ghost-message'})}
    const controller = new Pf2WikiSessionsController(db as never,discord as never,{} as never)
    await expect(controller.update('ghost-1',{shortSummary:'Résumé',content:[],shortSummaryXp:999},'season-of-ghosts')).resolves.toMatchObject({resume:{shortSummary:'Résumé'},discord:{status:'skipped'}})
    expect(db.updateSession).toHaveBeenCalledWith('ghost-1',{shortSummary:'Résumé',content:[]},'season-of-ghosts')
    await expect(controller.setPublication('ghost-1',{published:true},'season-of-ghosts')).resolves.toMatchObject({resume:{published:true}})
    await expect(controller.update('resume-1',{title:'Wrong'},'season-of-ghosts')).rejects.toThrow('Séance introuvable')
    await expect(controller.remove('resume-1','season-of-ghosts')).rejects.toThrow('Séance introuvable')
    await controller.remove('ghost-1','season-of-ghosts')
    expect(db.deleteSession).toHaveBeenCalledWith('ghost-1','season-of-ghosts')
    expect(discord.setResumePublication).not.toHaveBeenCalled()
    expect(discord.synchronizeResumeShortSummary).toHaveBeenCalledTimes(1)
    expect(discord.synchronizeResumeShortSummary).toHaveBeenCalledWith(expect.objectContaining({id:'ghost-1',jdrTableId:'season-of-ghosts'}))
    expect(db.saveSessionDiscordMessageId).toHaveBeenCalledWith('ghost-1','ghost-message','season-of-ghosts')
  })

  it('protects the admin XP-aid endpoint with the server wiki key', async () => {
    const previous = process.env['PF2_WIKI_LOGIN_INTERNAL_KEY']
    process.env['PF2_WIKI_LOGIN_INTERNAL_KEY'] = 'private-server-test-key'
    const persistence = {
      listSessions: jest.fn().mockResolvedValue([published]),
      readFoundryActorCache: jest.fn().mockResolvedValue([{ uuid: 'Actor.hero', name: 'Héros (Joueur)' }]),
    }
    const controller = new Pf2WikiSessionsController(persistence as never, {} as never, {} as never)
    try {
      await expect(controller.xpAid('resume-1', '')).rejects.toThrow('Accès MJ réservé')
      await expect(controller.xpAid('resume-1', 'bad-key')).rejects.toThrow('Accès MJ réservé')
      expect(persistence.listSessions).not.toHaveBeenCalled()
      await expect(controller.xpAid('resume-1', 'private-server-test-key')).resolves.toEqual(
        expect.objectContaining({
          participantCount: 1, targetGroupXp: 120, targetXpPerPlayer: 120,
          treasure: expect.objectContaining({
            currencyBudgetGp: 4, totalBudgetGp: 17.5,
          }),
        }),
      )
      await expect(controller.xpAid('does-not-exist', 'private-server-test-key')).rejects.toThrow('Séance introuvable')
    } finally {
      if (previous === undefined) delete process.env['PF2_WIKI_LOGIN_INTERNAL_KEY']
      else process.env['PF2_WIKI_LOGIN_INTERNAL_KEY'] = previous
    }
  })

  it('exposes only Journal MJ scenarios and flattens campaign episodes with their playable components', async () => {
    const draft = { ...published, id: 'draft', sessionNumber: 2, published: false }
    const persistence = {
      listSessions: jest.fn().mockResolvedValue([published, draft]),
      readFoundryActorCache: jest
        .fn()
        .mockResolvedValue([{ uuid: 'Actor.hero', name: 'Héros (Joueur)' }]),
      readCatalogueSnapshot: jest.fn().mockResolvedValue({
        collections: [{ id: 'saison-test', titleFr: 'Saison test' }],
        entries: [
          {
            id: 'scenario-test',
            titleFr: 'Scénario test',
            kind: 'adventure',
            collectionId: 'saison-test',
            playableComponents: [{ id: 'intro', title: 'Introduction', order: 1 }],
          },
          {
            id: 'scenario-cache',
            titleFr: 'Scénario hors Journal',
            kind: 'adventure',
            collectionId: 'saison-test',
            playableComponents: [{ id: 'cache', title: 'Caché', order: 1 }],
          },
          {
            id: 'campagne-test',
            titleFr: 'Campagne test',
            kind: 'campaign',
            collectionId: null,
            playableComponents: [],
            parts: [
              {
                id: 'campagne-test-volume-1',
                titleFr: 'Tome 1',
                kind: 'volume_aventure',
                playableComponents: [
                  { id: 'ouverture', title: 'Ouverture', order: 1 },
                  { id: 'finale', title: 'Finale', order: 2 },
                ],
              },
              {
                id: 'campagne-test-guide',
                titleFr: 'Guide des joueurs',
                kind: 'guide_joueurs',
                playableComponents: [],
              },
            ],
          },
        ],
      }),
      readCuration: jest.fn().mockResolvedValue({
        byId: {
          'scenario-test': { preparationStatus: 'selected', playStatus: 'to_play' },
          'scenario-cache': { preparationStatus: 'selected', playStatus: 'none' },
          'campagne-test': { preparationStatus: 'selected', playStatus: 'in_progress' },
        },
      }),
    }
    const controller = new Pf2WikiSessionsController(persistence as never, {} as never, {
      listCharacters: jest.fn().mockResolvedValue([{ wikiPageTitle: 'Personnage:Sheila Heidmarch', displayName: 'Sheila Heidmarch' }]),
      listFactions: jest.fn().mockResolvedValue([{ wikiPageTitle: 'Faction:Veilleurs de la Côte Perdue', name: 'Veilleurs de la Côte Perdue' }]),
    } as never)

    const result = await controller.list()
    expect(result.sessions).toEqual([
      expect.objectContaining({
        id: 'resume-1',
        participantNames: ['Héros (Joueur)'],
        shortSummaryAuthorName: 'Héros (Joueur)',
        shortSummaryLevelAtStart: 1,
        longSummaryLevelAtStart: null,
      }),
    ])
    expect(result.wikiLinks).toEqual({
      characters: [{ title: 'Personnage:Sheila Heidmarch', label: 'Sheila Heidmarch' }],
      factions: [{ title: 'Faction:Veilleurs de la Côte Perdue', label: 'Veilleurs de la Côte Perdue' }],
    })
    expect(result.scenarios).toEqual([
      {
        id: 'campagne-test-volume-1',
        title: 'Tome 1',
        kind: 'volume_aventure',
        campaignId: 'campagne-test',
        campaignTitle: 'Campagne test',
        playableComponents: [
          { id: 'ouverture', title: 'Ouverture', order: 1 },
          { id: 'finale', title: 'Finale', order: 2 },
        ],
      },
      {
        id: 'scenario-test',
        title: 'Scénario test',
        kind: 'adventure',
        campaignId: 'saison-test',
        campaignTitle: 'Saison test',
        playableComponents: [{ id: 'intro', title: 'Introduction', order: 1 }],
      },
    ])
    expect(result.scenarios.map((scenario) => scenario.id)).not.toContain('scenario-cache')
    expect(result.scenarios.map((scenario) => scenario.id)).not.toContain('campagne-test')
    expect(result.scenarios.map((scenario) => scenario.id)).not.toContain('campagne-test-guide')
  })

  it('persists wiki title/date/session XP and recalculates both summary XP server-side', async () => {
    let stored: Pf2Session = {
      ...published,
      published: false,
      longSummaryAuthor: 'Actor.hero',
      longSummaryXp: 999,
    }
    const persistence = {
      getSession: jest.fn().mockImplementation(async () => ({ ...stored })),
      listSessions: jest.fn().mockImplementation(async () => [{ ...stored }]),
      previewSessionUpdate: jest.fn().mockImplementation((current: Pf2Session, input: Record<string, unknown>) => ({ ...current, ...input })),
      updateSession: jest.fn().mockImplementation(async (_id: string, input: Record<string, unknown>) => {
        stored = { ...stored, ...input, updatedAt: 'changed' } as Pf2Session
        return { ...stored }
      }),
      saveSessionDiscordMessageId: jest.fn(),
    }
    const controller = new Pf2WikiSessionsController(persistence as never, { resumeMessageLength: jest.fn().mockResolvedValue(500) } as never, {} as never)

    const result = await controller.update('resume-1', {
      title: 'Titre modifié',
      date: '2026-09-15',
      sessionXp: 321,
      shortSummaryXp: 999999,
      longSummaryXp: 999999,
    })

    expect(result.resume).toMatchObject({
      title: 'Titre modifié',
      date: '2026-09-15',
      sessionXp: 321,
      shortSummaryXp: 30,
      longSummaryXp: 30,
    })
    expect(persistence.updateSession).not.toHaveBeenCalledWith(
      'resume-1',
      expect.objectContaining({ shortSummaryXp: 999999 }),
    )
    expect(persistence.updateSession).not.toHaveBeenCalledWith(
      'resume-1',
      expect.objectContaining({ longSummaryXp: 999999 }),
    )
  })

  it('accepts session-to-scenario component updates from the wiki editor', async () => {
    let stored: Pf2Session = {
      ...published,
      published: false,
      shortSummaryXp: 30,
      content: [{ scenarioId: 'scenario-test', componentId: 'intro', sortOrder: 0 }],
    }
    const persistence = {
      getSession: jest.fn().mockImplementation(async () => ({ ...stored })),
      listSessions: jest.fn().mockImplementation(async () => [{ ...stored }]),
      previewSessionUpdate: jest.fn().mockImplementation((current: Pf2Session, input: Record<string, unknown>) => ({ ...current, ...input })),
      updateSession: jest.fn().mockImplementation(async (_id: string, input: Record<string, unknown>) => {
        stored = { ...stored, ...input } as Pf2Session
        return { ...stored }
      }),
      saveSessionDiscordMessageId: jest.fn(),
    }
    const controller = new Pf2WikiSessionsController(persistence as never, { resumeMessageLength: jest.fn().mockResolvedValue(500) } as never, {} as never)

    await expect(
      controller.update('resume-1', {
        content: [{ scenarioId: 'scenario-test', componentId: 'finale' }],
      }),
    ).resolves.toEqual(expect.objectContaining({ resume: expect.objectContaining({ id: 'resume-1' }) }))

    expect(persistence.updateSession).toHaveBeenCalledWith('resume-1', {
      content: [{ scenarioId: 'scenario-test', componentId: 'finale' }],
    })
  })

  it('rejects an edit only when the final Discord message exceeds the real 2000-character limit', async () => {
    const updateSession = jest.fn()
    const persistence = {
      getSession: jest.fn().mockResolvedValue({ ...published }),
      listSessions: jest.fn().mockResolvedValue([{ ...published }]),
      previewSessionUpdate: jest.fn().mockImplementation((current: Pf2Session, input: Record<string, unknown>) => ({ ...current, ...input })),
      updateSession,
    }
    const discord = { resumeMessageLength: jest.fn().mockResolvedValue(2001) }
    const controller = new Pf2WikiSessionsController(persistence as never, discord as never, {} as never)

    await expect(controller.update('resume-1', { shortSummary: 'Un résumé' })).rejects.toThrow('2001/2000')
    expect(updateSession).not.toHaveBeenCalled()
  })

  it('previews the exact Discord message length without saving', async () => {
    const persistence = {
      getSession: jest.fn().mockResolvedValue({ ...published }),
      listSessions: jest.fn().mockResolvedValue([{ ...published }]),
      previewSessionUpdate: jest.fn().mockImplementation((current: Pf2Session, input: Record<string, unknown>) => ({ ...current, ...input })),
    }
    const discord = { resumeMessageLength: jest.fn().mockResolvedValue(1876) }
    const controller = new Pf2WikiSessionsController(persistence as never, discord as never, {} as never)

    await expect(controller.previewDiscord('resume-1', { shortSummary: 'Un résumé' })).resolves.toEqual({
      length: 1876, limit: 2000, remaining: 124, fits: true,
    })
  })

  it('delegates publication to the shared Discord publication path', async () => {
    const discord = {
      setResumePublication: jest.fn().mockResolvedValue({
        resume: { ...published, published: true },
        discord: { status: 'updated', messageId: 'discord-1' },
      }),
    }
    const controller = new Pf2WikiSessionsController({} as never, discord as never, {} as never)

    await expect(controller.setPublication('resume-1', { published: '1' })).resolves.toEqual(
      expect.objectContaining({ resume: expect.objectContaining({ published: true }) }),
    )
    expect(discord.setResumePublication).toHaveBeenCalledWith('resume-1', true)
  })

})
