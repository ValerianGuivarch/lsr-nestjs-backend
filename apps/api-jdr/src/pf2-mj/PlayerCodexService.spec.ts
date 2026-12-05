import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DataSource } from 'typeorm'
import { Pf2PersistenceService } from '../pf2-storage/Pf2PersistenceService'
import { PlayerCodexService } from './PlayerCodexService'
import { Pf2WikiSessionsController } from '../pf2-sessions/Pf2WikiSessionsController'

describe('PlayerCodexService', () => {
  let root = ''; let source: DataSource | undefined
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'player-codex-'))
    const seed = join(root, 'seed', 'old'); await mkdir(seed, { recursive: true })
    await Promise.all(['pf2_personnages.json', 'pf2_factions.json', 'pf2_lieux.json', 'pf2_regions.json', 'pf2_evenements.json', 'user-curation.json', 'geography-overrides.json', 'catalogue-pf2.json'].map(name => writeFile(join(seed, name), name === 'catalogue-pf2.json' ? '{"entries":[],"collections":[]}' : '[]')))
    process.env['PF2_DATA_ROOT'] = join(root, 'seed'); process.env['STORAGE_PATH'] = join(root, 'storage')
    source = new DataSource({ type: 'sqlite', database: join(root, 'pf2.sqlite') }); await source.initialize()
  })
  afterEach(async () => { if (source?.isInitialized) await source.destroy(); await rm(root, { recursive: true, force: true }) })
  async function open(): Promise<{ persistence: Pf2PersistenceService; codex: PlayerCodexService }> {
    const persistence = new Pf2PersistenceService(source!); await persistence.onModuleInit()
    await persistence.saveRecord('pnj', { id: 'janira', nom: 'Janira Gavix', factions: ['Secret MJ'] })
    return { persistence, codex: new PlayerCodexService(source!, persistence) }
  }
  it('keeps Ghosts characters out of legacy contacts and factions',async()=>{
    const {codex,persistence}=await open()
    await persistence.saveRecord('pnj',{id:'ghost-contact-test',nom:'Ghost'})
    await codex.createCharacter({npcId:'ghost-contact-test',displayName:'Ghost',wikiPageTitle:'Personnage:Ghost',isPlayer:true,jdrTableId:'season-of-ghosts'})
    expect(await codex.contactPlayers('janira')).toEqual([])
    await expect(codex.setPlayerContact('ghost-contact-test','janira',true)).rejects.toThrow()
    await expect(codex.addCharacterFaction('ghost-contact-test','whatever')).rejects.toThrow('désactivées')
  })

  it('creates a Ghosts PJ and its ownership in the MJ directory without Foundry',async()=>{
    const {codex,persistence}=await open()
    const owner='399621722158137346'
    await source!.query('INSERT INTO pf2_wiki_account_link(discord_user_id,wiki_username) VALUES (?,?)',[owner,'TestOwner'])
    await expect(codex.createGhostsPlayer({displayName:'Invalid',discordUserId:'unknown'})).rejects.toThrow('non associé')
    const created=await codex.createGhostsPlayer({displayName:'Hero',discordUserId:owner}) as {npcId:string}
    expect(await persistence.getRecord('pnj',created.npcId)).toMatchObject({nom:'Hero'})
    expect(await codex.listPlayers()).toEqual([])
    expect(await codex.ghostsAdminDirectory()).toMatchObject({characters:[{npcId:created.npcId,displayName:'Hero',owners:[{discordUserId:owner}],progression:{level:1,totalXp:0}}]})
    await expect(codex.createGhostsPlayer({displayName:'Hero',discordUserId:owner})).rejects.toThrow('existe déjà')
    expect((await codex.myCharacters('TestOwner')).characters).toHaveLength(1)
  })

  it('shows actorless PJ progression in the same private Wiki account without mixing tables', async () => {
    const { persistence, codex } = await open()
    const owner = '399621722158137346'
    await source!.query('INSERT INTO pf2_wiki_account_link(discord_user_id,wiki_username) VALUES (?,?)', [owner, 'BothTables'])
    for (const id of ['society-hero', 'ghost-hero', 'other-ghost']) await persistence.saveRecord('pnj', { id, nom: id })
    await codex.createCharacter({ npcId: 'society-hero', displayName: 'Society', wikiPageTitle: 'Personnage:Society', isPlayer: true, foundryActorUuid: 'Actor.Hero123' })
    await codex.createCharacter({ npcId: 'ghost-hero', displayName: 'Ghost', wikiPageTitle: 'Personnage:Ghost', isPlayer: true, jdrTableId: 'season-of-ghosts', published: false })
    await codex.createCharacter({ npcId: 'other-ghost', displayName: 'Other', wikiPageTitle: 'Personnage:Other', isPlayer: true, jdrTableId: 'season-of-ghosts', published: false })
    await codex.assignPlayerOwner(owner, 'society-hero')
    await expect(codex.assignPlayerOwner(owner, 'ghost-hero')).rejects.toThrow('cette table')
    await codex.assignPlayerOwner(owner, 'ghost-hero','season-of-ghosts')
    expect(await codex.removePlayerOwner(owner,'ghost-hero')).toBe(false)
    await persistence.createSession({ sessionNumber: 1, participants: ['Actor.Hero123'], sessionXp: 350 })
    await persistence.createSession({ sessionNumber: 1, participants: ['ghost-hero'], sessionXp: 900 }, 'season-of-ghosts')
    await persistence.createSession({ sessionNumber: 2, participants: ['ghost-hero', 'ghost-hero'], sessionXp: 1450 }, 'season-of-ghosts')
    await expect(persistence.createSession({ sessionNumber: 3, participants: ['society-hero'] }, 'season-of-ghosts')).rejects.toThrow('introuvable')
    await expect(persistence.createSession({ sessionNumber: 3, participants: ['Actor.Hero123'] }, 'season-of-ghosts')).rejects.toThrow('introuvable')
    await expect(persistence.createSession({sessionNumber:3,participants:['ghost-hero']})).rejects.toThrow('hors de cette table')
    const legacy = (await persistence.listSessions())[0]
    await expect(persistence.updateSession(legacy.id,{shortSummaryAuthor:'ghost-hero'})).rejects.toThrow('hors de cette table')
    expect(await persistence.getSession(legacy.id)).toMatchObject({sessionXp:350,shortSummaryAuthor:null})

    await expect(codex.listPlayers()).resolves.toEqual([expect.objectContaining({ npcId: 'society-hero' })])
    await expect(codex.listPlayers('season-of-ghosts')).resolves.toHaveLength(2)
    const result = await codex.myCharacters('BothTables')
    expect(result.characters).toHaveLength(2)
    expect(result.characters).toEqual(expect.arrayContaining([
      expect.objectContaining({ npcId: 'society-hero', jdrTableId: 'pathfinder-society', progression: { totalXp:350, level:2, xpIntoLevel:50, xpForNextLevel:600 } }),
      expect.objectContaining({ npcId: 'ghost-hero', jdrTableId: 'season-of-ghosts', progression: { totalXp:2350, level:3, xpIntoLevel:350, xpForNextLevel:1000 } }),
    ]))
    expect(await codex.myCharacters('Unknown')).toEqual({wikiUsername:'Unknown',characters:[]})
    expect(await codex.listPlayerAssignments()).toEqual([expect.objectContaining({npcId:'society-hero'})])
  })

  it('opens and closes actorless sessions atomically with XP and no coin awards', async () => {
    const { persistence, codex } = await open()
    await persistence.saveRecord('pnj', {id:'ghost',nom:'Ghost'})
    await codex.createCharacter({npcId:'ghost',displayName:'Ghost',wikiPageTitle:'Personnage:Ghost',isPlayer:true,jdrTableId:'season-of-ghosts'})
    const legacy = await persistence.createSession({sessionNumber:1,participants:['Actor.Legacy']})
    await persistence.rememberSessionDiscordChannel(legacy.id,'a','society')
    const ghost = await persistence.startGhostsSession({id:'ghost-session',title:'Ghosts',participants:['ghost']},'b','ghosts')
    expect(ghost.sessionNumber).toBe(1)
    await expect(persistence.startGhostsSession({id:'duplicate',participants:['ghost']},'c','ghosts')).rejects.toThrow('déjà active')
    await expect(persistence.finishGhostsSession('b','society',1000)).rejects.toThrow('Aucune séance')
    await expect(persistence.finishGhostsSession('b','ghosts',1000)).resolves.toMatchObject({sessionXp:1000})
    await expect(persistence.finishGhostsSession('b','ghosts',1000)).rejects.toThrow('Aucune séance')
    expect(await persistence.hasActiveSessionDiscordChannel()).toBe(true)
    expect(await persistence.hasActiveSessionDiscordChannel('season-of-ghosts')).toBe(false)
    expect(await source!.query('SELECT * FROM pf2_session_coin_award')).toEqual([])
    expect(await persistence.getSession(legacy.id)).toMatchObject({sessionXp:0})
  })

  it('connects onboarding, session closure, Wiki publication and independent progression on one SQLite database',async()=>{
    const {persistence,codex}=await open()
    const owner='123456789012345678'
    await persistence.addWikiAccountLink(owner,'SharedPlayer')
    await persistence.saveRecord('pnj',{id:'society-pj',nom:'Society'})
    await codex.createCharacter({npcId:'society-pj',displayName:'Society',wikiPageTitle:'Personnage:Society',isPlayer:true,foundryActorUuid:'Actor.Society'})
    await codex.assignPlayerOwner(owner,'society-pj')
    const created=await codex.createGhostsPlayer({displayName:'Ghost',discordUserId:owner}) as {npcId:string}
    const legacy=await persistence.createSession({sessionNumber:1,participants:['Actor.Society'],sessionXp:350})
    await persistence.rememberSessionDiscordChannel(legacy.id,'legacy-channel','legacy-guild')
    const ghost=await persistence.startGhostsSession({id:'ghost-integration',title:'Ghosts',participants:[created.npcId],inGameStartDate:'7223-06-01'},'ghost-channel','ghost-guild')
    await persistence.finishGhostsSession('ghost-channel','ghost-guild',1050,'7223-06-02')
    const discord={synchronizeResumeShortSummary:jest.fn().mockResolvedValue({status:'created',messageId:'mock-ghost-summary'}),setResumePublication:jest.fn()}
    const wiki=new Pf2WikiSessionsController(persistence,discord as never,codex)
    await wiki.update(ghost.id,{shortSummary:'Résumé de test'},'season-of-ghosts')
    expect((await wiki.list(undefined,'season-of-ghosts')).sessions).toEqual([])
    await wiki.setPublication(ghost.id,{published:true},'season-of-ghosts')
    expect((await wiki.list(undefined,'season-of-ghosts')).sessions).toEqual([expect.objectContaining({id:ghost.id,sessionNumber:1,sessionXp:1050,discordMessageId:'mock-ghost-summary',inGameEndDate:'7223-06-02'})])
    expect(discord.setResumePublication).not.toHaveBeenCalled()
    expect(discord.synchronizeResumeShortSummary).toHaveBeenCalledTimes(1)
    expect(await persistence.getSession(legacy.id)).toEqual(legacy)
    expect(await persistence.hasActiveSessionDiscordChannel()).toBe(true)
    expect(await source!.query('SELECT * FROM pf2_session_coin_award')).toEqual([])
    expect((await codex.myCharacters('SharedPlayer')).characters).toEqual(expect.arrayContaining([
      expect.objectContaining({npcId:'society-pj',progression:expect.objectContaining({totalXp:350,level:2})}),
      expect.objectContaining({npcId:created.npcId,progression:expect.objectContaining({totalXp:1050,level:2,xpIntoLevel:50})}),
    ]))
  })

  it('stores guided character sections and enforces wiki/Discord permissions and level switching', async () => {
    const { persistence, codex } = await open()
    const ids = ['npc_pj_pepin', 'npc_pj_sashka', 'npc_pj_zab', 'npc_pj_vaga', 'npc_pj_neyla_ketta']
    for (const id of ids) {
      await persistence.saveRecord('pnj', { id, nom: id })
      await codex.createCharacter({ npcId: id, displayName: ({
        npc_pj_pepin: 'Pépin', npc_pj_sashka: 'Sashka', npc_pj_zab: 'Zab',
        npc_pj_vaga: 'Vaga', npc_pj_neyla_ketta: 'Neyla Ketta',
      } as Record<string, string>)[id], wikiPageTitle: 'Personnage:' + id, isPlayer: true })
    }
    await source!.query("INSERT INTO pf2_player_character_owner(discord_user_id,npc_id) VALUES (?,?)",
      ['399621722158137346', 'npc_pj_pepin'])
    await source!.query("INSERT INTO pf2_wiki_account_link(discord_user_id,wiki_username) VALUES (?,?)",
      ['399621722158137346', 'EricWiki'])

    expect((await codex.discordCharacterHelps('492387405760823297')).map(i => i.npcId)).toHaveLength(5)
    expect((await codex.discordCharacterHelps('399621722158137346')).map(i => i.npcId))
      .toEqual(['npc_pj_pepin'])
    expect(await codex.discordCharacterHelps('688860103629340690')).toEqual([])
    await expect(codex.discordCharacterHelp('399621722158137346', 'npc_pj_zab'))
      .rejects.toThrow('ne peux pas')
    await expect(codex.wikiCharacterHelp('OtherWiki', 'npc_pj_pepin')).rejects.toThrow('inaccessible')
    await expect(codex.wikiCharacterHelp('EricWiki', 'npc_pj_zab')).rejects.toThrow('inaccessible')
    await expect(codex.updateWikiCharacterHelp('EricWiki', 'npc_pj_pepin', 'howToPlay', 'pirouette'))
      .rejects.toThrow('MJ')
    await expect(codex.updateWikiCharacterHelp('MJ', 'npc_pj_pepin', 'howToPlay', 'x'.repeat(16001), true))
      .rejects.toThrow('16000')
    await codex.updateWikiCharacterHelp('MJ', 'npc_pj_pepin', 'howToPlay', 'x'.repeat(6000), true)
    await codex.updateWikiCharacterHelp('MJ', 'npc_pj_pepin', 'nextLevel', 'Niveau 4. '.repeat(600), true)
    expect((await codex.wikiCharacterHelp('MJ', 'npc_pj_pepin', true)).howToPlay).toHaveLength(6000)
    await expect(codex.updateWikiCharacterHelp('MJ', 'npc_pj_pepin', 'nextLevelFor', 25, true))
      .rejects.toThrow('2 et 20')
    await codex.updateWikiCharacterHelp('MJ', 'npc_pj_pepin', 'howToPlay', 'Social et exploration', true)
    await codex.updateWikiCharacterHelp('MJ', 'npc_pj_pepin', 'nextLevel', 'Choisir un don', true)
    await codex.updateWikiCharacterHelp('MJ', 'npc_pj_pepin', 'nextLevelFor', 4, true)
    await codex.updateWikiCharacterHelp('MJ', 'npc_pj_pepin', 'progression', 'Piste sociale, sans choix forcé', true)
    expect(await codex.wikiCharacterHelp('EricWiki', 'npc_pj_pepin')).toMatchObject({
      howToPlay: 'Social et exploration', nextLevel: 'Choisir un don',
      nextLevelFor: 4, unfinishedLevel: 4,
      progression: 'Piste sociale, sans choix forcé', canEdit: false,
    })
    // Seeded from the MJ's explicit correction, not inferred from Foundry's level.
    expect((await source!.query("SELECT unfinished_level FROM pf2_player_character_help WHERE npc_id='npc_pj_pepin'"))[0].unfinished_level).toBe(4)
    await expect(codex.updateWikiCharacterHelp('EricWiki', 'npc_pj_pepin', 'unfinishedLevel', null))
      .rejects.toThrow('MJ')
    await persistence.saveFoundryActorCache([{ name: 'Pépin (Eric)', uuid: 'Actor.ABC123' },
      { name: 'Neyla (Sameh)', uuid: 'Actor.DEF456' }])
    await persistence.saveFoundryPlayerLevels([
      { uuid: 'Actor.ABC123', foundryLevel: 3, theoreticalLevel: 4 },
      { uuid: 'Actor.DEF456', foundryLevel: 3, theoreticalLevel: 3 },
    ])
    expect(await codex.discordCharacterHelp('399621722158137346', 'npc_pj_pepin'))
      .toMatchObject({ currentLevel: 3, theoreticalLevel: 4, pendingLevelUp: true })
    expect(await codex.playerHelpLevels('npc_pj_neyla_ketta'))
      .toMatchObject({ currentLevel: 3, theoreticalLevel: 3, pendingLevelUp: false })
    await persistence.saveFoundryPlayerLevels([{ uuid: 'Actor.ABC123', foundryLevel: 4, theoreticalLevel: 4 }])
    expect(await codex.discordCharacterHelp('399621722158137346', 'npc_pj_pepin'))
      .toMatchObject({ currentLevel: 4, theoreticalLevel: 4, pendingLevelUp: true, levelToComplete: 4 })
    await codex.updateWikiCharacterHelp('MJ', 'npc_pj_pepin', 'unfinishedLevel', null, true)
    expect(await codex.discordCharacterHelp('399621722158137346', 'npc_pj_pepin'))
      .toMatchObject({ currentLevel: 4, theoreticalLevel: 4, pendingLevelUp: false, levelToComplete: null })
    // If an old manual marker remains after a real level change, it must not
    // send the previous level's guide.
    await codex.updateWikiCharacterHelp('MJ', 'npc_pj_pepin', 'unfinishedLevel', 4, true)
    await persistence.saveFoundryPlayerLevels([{ uuid: 'Actor.ABC123', foundryLevel: 5, theoreticalLevel: 5 }])
    expect(await codex.discordCharacterHelp('399621722158137346', 'npc_pj_pepin'))
      .toMatchObject({ currentLevel: 5, theoreticalLevel: 5, pendingLevelUp: false })
    expect((await source!.query('SELECT COUNT(*) AS total FROM pf2_player_character_help'))[0].total).toBe(5)
  })

  it('keeps player factions independent from MJ truth while allowing an explicit association', async () => {
    const { persistence, codex } = await open()
    await persistence.saveRecord('faction', { id: 'faction_aspis', nom: 'Consortium de l’Aspis', description: 'Secret MJ.', published: false })
    const player = await codex.createPlayerFaction({ name: 'Marchands suspects', description: 'Version connue des joueurs.', published: true }) as { id: string }
    await codex.associateFaction(player.id, 'faction_aspis')
    await codex.createCharacter({ npcId: 'janira', displayName: 'Janira', wikiPageTitle: 'Personnage:Janira' })
    await codex.addCharacterFaction('janira', player.id)
    await codex.addCharacterFaction('janira', player.id)

    const character = await codex.character('janira') as { factions: unknown[] }
    expect(character.factions).toEqual([expect.objectContaining({
      id: player.id,
      name: 'Marchands suspects',
      description: 'Version connue des joueurs.',
      sourceMjFactionId: 'faction_aspis',
      published: true,
    })])

    await codex.updatePlayerFaction(player.id, { name: 'Le Comptoir' })
    await expect(codex.playerFaction(player.id)).resolves.toEqual(expect.objectContaining({ name: 'Le Comptoir', sourceMjFactionId: 'faction_aspis' }))
    await expect(persistence.getRecord('faction', 'faction_aspis')).resolves.toEqual(expect.objectContaining({ nom: 'Consortium de l’Aspis' }))
  })

  it('adds the parent player factions automatically when a character selects a sub-faction', async () => {
    const { codex } = await open()
    const parent = await codex.createPlayerFaction({ name: 'Société connue', published: true }) as { id: string }
    const child = await codex.createPlayerFaction({ name: 'Émissaires connus', parentFactionId: parent.id, published: true }) as { id: string }
    await codex.createCharacter({ npcId: 'janira', displayName: 'Janira', wikiPageTitle: 'Personnage:Janira' })
    await codex.addCharacterFaction('janira', child.id)
    const character = await codex.character('janira') as { factions: unknown[] }
    expect(character.factions).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: parent.id }),
      expect.objectContaining({ id: child.id, parentFactionId: parent.id }),
    ]))
  })

  it('preserves MJ hierarchy when publishing a faction into the player domain', async () => {
    const { persistence, codex } = await open()
    await persistence.saveRecord('faction', { id: 'eclaireurs', nom: 'Société des Éclaireurs', description: 'MJ parent.', description_joueurs: 'Parent connu.' })
    await persistence.saveRecord('faction', { id: 'emissaires', nom: 'Alliance des Émissaires', description: 'MJ enfant.', description_joueurs: 'Enfant connu.', parent_id: 'eclaireurs' })

    const parent = await codex.ensurePlayerFactionForMj('eclaireurs') as { id: string }
    await codex.markPlayerFactionPublished(parent.id)
    await codex.markMjFactionPublished('eclaireurs')
    const child = await codex.ensurePlayerFactionForMj('emissaires') as { id: string; parentFactionId: string | null }

    expect(child.parentFactionId).toBe(parent.id)
    await expect(codex.playerFaction(child.id)).resolves.toEqual(expect.objectContaining({
      description: 'Enfant connu.',
      parentFactionId: parent.id,
      sourceMjFactionId: 'emissaires',
    }))
  })
  it('uses stable candidate IDs and keeps an improvised presentation separate until a profile is requested', async () => {
    const { persistence, codex } = await open()
    await expect(codex.characterCandidates('jani')).resolves.toEqual([{ id: 'janira', name: 'Janira Gavix', portrait: null }])
    const presentation = await codex.createPresentation({ name: 'Orc cicatrisé', portraitUrl: 'https://cdn.discord.test/orc.webp', channelId: 'channel-1', showName: false })
    expect(presentation.showName).toBe(false)
    await codex.savePresentationMessage(presentation.id, 'message-1', 'https://cdn.discord.test/published.webp')
    await expect(codex.presentation(presentation.id)).resolves.toMatchObject({ sourceNpcId: null, portraitUrl: 'https://cdn.discord.test/published.webp' })
    const profile = await codex.ensurePresentationCharacter(presentation.id, 'L’orc cicatrisé', 'Personnage:L’orc cicatrisé') as { npcId: string }
    await expect(persistence.getRecord('pnj', profile.npcId)).resolves.toMatchObject({ nom: 'Orc cicatrisé' })
    await expect(codex.character(profile.npcId)).resolves.toMatchObject({ displayName: 'L’orc cicatrisé' })
  })
  it('retries a queued character chat publication, survives failed attempts, and records the Foundry message id', async () => {
    const { persistence } = await open()
    const relay = {
      ensureCharacterChat: jest.fn()
        .mockRejectedValueOnce(new Error('Foundry offline'))
        .mockResolvedValue('foundry-chat-123'),
    }
    const codex = new PlayerCodexService(source!, persistence, undefined, relay as never)
    const presentation = await codex.createPresentation({
      name: 'Un éclaireur', portraitUrl: 'https://cdn.discord.test/scout.webp',
      channelId: 'discord-channel', guildId: 'discord-guild',
    })
    const before = await source!.query('SELECT foundry_chat_queued FROM pf2_character_presentation WHERE id=?', [presentation.id])
    expect(before[0].foundry_chat_queued).toBe(0)
    await expect(codex.savePresentationMessage(presentation.id, 'discord-message', 'https://cdn.discord.test/scout.webp'))
      .resolves.toBe(false)
    const failed = await source!.query('SELECT foundry_chat_queued,foundry_chat_message_id FROM pf2_character_presentation WHERE id=?', [presentation.id])
    expect(failed[0]).toMatchObject({ foundry_chat_queued: 1, foundry_chat_message_id: null })
    await codex.retryPendingFoundryPresentations()
    const recovered = await source!.query('SELECT foundry_chat_message_id FROM pf2_character_presentation WHERE id=?', [presentation.id])
    expect(recovered[0].foundry_chat_message_id).toBe('foundry-chat-123')
    expect(relay.ensureCharacterChat).toHaveBeenCalledTimes(2)
    await codex.retryPendingFoundryPresentations()
    expect(relay.ensureCharacterChat).toHaveBeenCalledTimes(2)
    await expect(codex.deliverFoundryPresentation(presentation.id)).resolves.toBe(true)
    expect(relay.ensureCharacterChat).toHaveBeenCalledTimes(2)
  })

  it('stores the player-facing short description separately from the wiki body', async () => {
    const { codex } = await open()
    await codex.createCharacter({ npcId: 'janira', displayName: 'Janira', wikiPageTitle: 'Personnage:Janira', shortDescription: 'Guide expérimentée de la Société.' })
    await expect(codex.character('janira')).resolves.toEqual(expect.objectContaining({ shortDescription: 'Guide expérimentée de la Société.', published: true }))
    await codex.updateCharacter('janira', { shortDescription: 'Guide de terrain.' })
    await expect(codex.character('janira')).resolves.toEqual(expect.objectContaining({ shortDescription: 'Guide de terrain.' }))
  })

  it('keeps an unpublished profile out of the public list while retaining its wiki-facing metadata', async () => {
    const { codex } = await open()
    await codex.createCharacter({ npcId: 'janira', displayName: 'Janira', wikiPageTitle: 'Personnage:Janira', shortDescription: 'Contact privé.', published: false })
    await expect(codex.listCharacters()).resolves.toEqual([])
    await expect(codex.listAllCharacters()).resolves.toEqual([expect.objectContaining({ displayName: 'Janira', shortDescription: 'Contact privé.', published: false })])
  })

  it('marks a normal player-codex character as PJ without introducing another entity type', async () => {
    const { codex } = await open()
    await codex.createCharacter({ npcId: 'janira', displayName: 'Janira', wikiPageTitle: 'Personnage:Janira', isPlayer: true })
    await expect(codex.listPlayers()).resolves.toEqual([expect.objectContaining({ npcId: 'janira', isPlayer: true })])
    await codex.updateCharacter('janira', { isPlayer: false })
    await expect(codex.listPlayers()).resolves.toEqual([])
  })
  it('infers PJ status from the canonical pj tag when publishing a character', async () => {
    const { persistence, codex } = await open()
    await persistence.saveRecord('pnj', { id: 'hero', nom: 'Héros', tags: ['pj'] })
    await codex.createCharacter({ npcId: 'hero', displayName: 'Héros', wikiPageTitle: 'Personnage:Héros' })
    await expect(codex.character('hero')).resolves.toEqual(expect.objectContaining({ isPlayer: true }))
  })

  it('associates a published PJ with a wiki-linked Discord user', async () => {
    const { persistence, codex } = await open()
    await persistence.saveRecord('pnj', { id: 'hero', nom: 'Héros', tags: ['pj'] })
    await codex.createCharacter({ npcId: 'hero', displayName: 'Héros', wikiPageTitle: 'Personnage:Héros' })
    await expect(codex.assignPlayerOwner('123456789012345678', 'hero')).rejects.toThrow('associe')
    await persistence.saveWikiAccountLink('123456789012345678', 'Valou')
    await expect(codex.assignPlayerOwner('123456789012345678', 'hero')).resolves.toMatchObject({
      wikiUsername: 'Valou',
      character: { npcId: 'hero', isPlayer: true },
    })
    await expect(codex.myCharacters('Valou')).resolves.toMatchObject({
      characters: [expect.objectContaining({ npcId: 'hero', displayName: 'Héros' })],
    })
  })

  it('keeps private contacts out of the public character catalogue while exposing them to their PJ owner', async () => {
    const { persistence, codex } = await open()
    await persistence.saveRecord('pnj', { id: 'hero', nom: 'Héros', tags: ['pj'] })
    await persistence.saveRecord('pnj', { id: 'secret-contact', nom: 'Contact secret', description: 'Connu uniquement du héros.', role: 'Informateur', portrait: 'assets/l7r/portraits/pnj/secret.webp' })
    await codex.createCharacter({ npcId: 'hero', displayName: 'Héros', wikiPageTitle: 'Personnage:Héros' })
    await persistence.saveWikiAccountLink('123456789012345678', 'Valou')
    await codex.assignPlayerOwner('123456789012345678', 'hero')
    await codex.setPlayerContact('hero', 'secret-contact', true)

    await expect(codex.listCharacters()).resolves.not.toEqual(expect.arrayContaining([expect.objectContaining({ npcId: 'secret-contact' })]))
    const mine = await codex.myCharacters('Valou') as { characters: Array<{ contacts: unknown[] }> }
    expect(mine.characters[0].contacts).toEqual([
      expect.objectContaining({ npcId: 'secret-contact', displayName: 'Contact secret', published: false, shortDescription: '' }),
    ])
  })

  it('lets only the owner update a PJ background', async () => {
    const { persistence, codex } = await open()
    await persistence.saveRecord('pnj', { id: 'hero', nom: 'Héros', tags: ['pj'] })
    await codex.createCharacter({ npcId: 'hero', displayName: 'Héros', wikiPageTitle: 'Personnage:Héros' })
    await persistence.saveWikiAccountLink('123456789012345678', 'Valou')
    await codex.assignPlayerOwner('123456789012345678', 'hero')

    await expect(codex.updateMyBackground('AutreCompte', 'hero', 'Secret')).rejects.toThrow('appartient')
    await expect(codex.updateMyBackground('Valou', 'hero', 'Mon histoire')).resolves.toEqual({ npcId: 'hero', background: 'Mon histoire' })
    await expect(codex.myCharacters('Valou')).resolves.toMatchObject({
      characters: [expect.objectContaining({ background: 'Mon histoire' })],
    })
  })

  it('removes only character links and preserves both player and MJ factions', async () => {
    const { persistence, codex } = await open()
    await persistence.saveRecord('faction', { id: 'parent', nom: 'Parent MJ', description: '' })
    const player = await codex.createPlayerFaction({ name: 'Parent joueur', published: true }) as { id: string }
    await codex.associateFaction(player.id, 'parent')
    await codex.createCharacter({ npcId: 'janira', displayName: 'Janira', wikiPageTitle: 'Personnage:Janira' })
    await codex.addCharacterFaction('janira', player.id)
    await codex.deleteCharacter('janira')

    await expect(codex.character('janira')).rejects.toThrow('introuvable')
    await expect(codex.playerFaction(player.id)).resolves.toEqual(expect.objectContaining({ name: 'Parent joueur' }))
    await expect(persistence.getRecord('pnj', 'janira')).resolves.toMatchObject({ nom: 'Janira Gavix' })
    await expect(persistence.getRecord('faction', 'parent')).resolves.toMatchObject({ nom: 'Parent MJ' })
  })
  it('deletes an MJ-only PNJ but refuses when a Wiki character profile exists', async () => {
    const { persistence, codex } = await open()
    await codex.deleteMjPnj('janira')
    await expect(persistence.getRecord('pnj', 'janira')).resolves.toBeNull()

    await persistence.saveRecord('pnj', { id: 'janira', nom: 'Janira Gavix' })
    await codex.createCharacter({ npcId: 'janira', displayName: 'Janira', wikiPageTitle: 'Personnage:Janira' })
    await expect(codex.deleteMjPnj('janira')).rejects.toThrow('Supprime-la d’abord depuis le Wiki')
    await expect(persistence.getRecord('pnj', 'janira')).resolves.toMatchObject({ nom: 'Janira Gavix' })
  })
})
