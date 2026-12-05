import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Pf2MjService } from './Pf2MjService'

describe('Pf2MjService', () => {
  const pnj = { id: 'janira-gavix', nom: 'Janira Gavix', description: '', factions: [], tags: [], portrait: 'assets/l7r/portraits/pnj/janira-gavix.webp' }

  function serviceFor(foundryOverrides: Record<string, jest.Mock> = {}, pnjValue: Record<string, unknown> = pnj, persistenceOverrides: Record<string, jest.Mock> = {}) {
    const persistence = {
      readReference: jest.fn().mockResolvedValue([pnjValue]),
      savePortrait: jest.fn().mockResolvedValue({ path: 'portraits/janira-gavix.webp' }),
      readPortrait: jest.fn().mockResolvedValue({ bytes: Buffer.from('portrait'), filename: 'janira-gavix.webp', mimeType: 'image/webp' }),
      replaceReference: jest.fn(),
      readCuration: jest.fn().mockResolvedValue({}),
      getRecord: jest.fn().mockResolvedValue(null),
      saveRecord: jest.fn(),
      saveCuration: jest.fn(),
      readCatalogueSnapshot: jest.fn().mockResolvedValue({ schemaVersion: 2, files: [], entries: [], collections: [] }),
      getCatalogueEntity: jest.fn().mockResolvedValue(null),
      replacePlayableComponents: jest.fn(),
      replaceCampaignPlayableComponents: jest.fn(),
      listCatalogueEntries: jest.fn().mockResolvedValue([]),
      listLibraryAssets: jest.fn().mockResolvedValue([]),
      replaceCatalogueSnapshot: jest.fn(),
      replaceScannedZipAssets: jest.fn(),
      readGeographyConfig: jest.fn().mockResolvedValue({ aliases: {}, parents: {} }),
      listMapVisibilityOverrides: jest.fn().mockResolvedValue([]),
      upsertMapVisibilityOverride: jest.fn().mockResolvedValue(undefined),
      deleteMapVisibilityOverride: jest.fn().mockResolvedValue(undefined),
      ...persistenceOverrides
    }
    const foundry = {
      uploadPortrait: jest.fn().mockResolvedValue('assets/l7r/portraits/janira-gavix.webp'),
      syncActorPortrait: jest.fn().mockResolvedValue(undefined),
      getNpcSummary: jest.fn().mockResolvedValue({ uuid: 'Actor.janira', name: 'Janira Gavix', type: 'npc', level: 5, hp: 75, img: null }),
      createNpcPlaceholder: jest.fn().mockResolvedValue({ uuid: 'Actor.janira', name: 'Janira Gavix' }),
      ...foundryOverrides
    }
    return { service: new Pf2MjService(persistence as never, foundry as never), persistence, foundry }
  }

  describe('Aide-mémoire de règles', () => {
    it('returns an empty dataset before any manual entry', async () => {
      const { service, persistence } = serviceFor({}, pnj, { getRecord: jest.fn().mockResolvedValue(null) })
      await expect(service.rulesAide()).resolves.toMatchObject({ id: 'pf2-rules', entries: [], chatgptUrl: '' })
      expect(persistence.getRecord).toHaveBeenCalledWith('rules-aide', 'pf2-rules')
    })

    it('persists the configured ChatGPT link and an operational rule', async () => {
      const saved = jest.fn()
      const { service } = serviceFor({}, pnj, { saveRecord: saved })
      const content = { chatgptUrl: '  https://chatgpt.com/c/test  ', entries: [{
        id: 'detecter-un-piege', title: 'Détecter un piège', category: 'Pièges et dangers',
        summary: 'Résumé vérifié', details: 'Détails vérifiés', sourceUrl: 'https://2e.aonprd.com/',
        origin: 'official'
      }] }
      const result = await service.saveRulesAide(content)
      expect(result.chatgptUrl).toBe('https://chatgpt.com/c/test')
      expect(saved).toHaveBeenCalledWith('rules-aide', expect.objectContaining({ id: 'pf2-rules', entries: [expect.objectContaining(content.entries[0])] }))
    })

    it('increments feedback without changing the content and preserves it on a trivial correction', async () => {
      const entry = { id: 'test', title: 'Test', category: 'Combat', summary: 'Une règle très utile pour gérer des situations.', details: 'Les conséquences sont expliquées dans plusieurs paragraphes.', examples: 'Exemple de jeu.', foundry: '', sourceUrl: '', origin: 'official', votesUp: 2, votesDown: 1 }
      let stored: Record<string, unknown> = { id: 'pf2-rules', chatgptUrl: '', entries: [entry] }
      const saveRecord = jest.fn(async (_kind: string, value: Record<string, unknown>) => { stored = value })
      const { service } = serviceFor({}, pnj, { getRecord: jest.fn(async () => stored), saveRecord })
      await service.voteRulesAide('test', 'down')
      expect((stored.entries as Array<Record<string, unknown>>)[0].votesDown).toBe(2)
      const modified = { ...entry, details: entry.details + ' ', votesUp: 0, votesDown: 0 }
      await service.saveRulesAide({ chatgptUrl: '', entries: [modified] })
      expect((stored.entries as Array<Record<string, unknown>>)[0]).toMatchObject({ votesUp: 2, votesDown: 2 })
      await expect(service.voteRulesAide('missing', 'up')).rejects.toThrow('introuvable')
      await expect(service.voteRulesAide('test', 'invalid')).rejects.toThrow('invalide')
    })

    it('resets feedback on substantive explanation edits but not metadata changes', async () => {
      const entry = { id: 'test', title: 'Test', category: 'Combat', summary: 'Jet contre la difficulté.', details: 'Comparer le jet avec le DD indiqué.', examples: '', foundry: '', sourceUrl: '', origin: 'official', votesUp: 3, votesDown: 4 }
      let stored: Record<string, unknown> = { id: 'pf2-rules', chatgptUrl: '', entries: [entry] }
      const { service } = serviceFor({}, pnj, {
        getRecord: jest.fn(async () => stored),
        saveRecord: jest.fn(async (_kind: string, value: Record<string, unknown>) => { stored = value })
      })
      await service.saveRulesAide({ chatgptUrl: '', entries: [{ ...entry, category: 'Règles de combat' }] })
      expect((stored.entries as Array<Record<string, unknown>>)[0]).toMatchObject({ votesUp: 3, votesDown: 4 })
      await service.saveRulesAide({ chatgptUrl: '', entries: [{ ...entry, category: 'Règles de combat', details: 'Une étape entièrement nouvelle. Le MJ compare d’abord le jet de compétence au DD fixé, puis annonce la conséquence et les modifications suivant les degrés de réussite.' }] })
      expect((stored.entries as Array<Record<string, unknown>>)[0]).toMatchObject({ votesUp: 0, votesDown: 0 })
    })

    it('rejects untrusted links, duplicated identifiers and unsupported origins', async () => {
      const saved = jest.fn()
      const { service } = serviceFor({}, pnj, { saveRecord: saved })
      const entry = { id: 'combat', title: 'Combat', category: 'Combat', summary: 'À vérifier', details: '', sourceUrl: '', origin: 'open' }
      await expect(service.saveRulesAide({ chatgptUrl: 'https://example.com', entries: [] })).rejects.toThrow('ChatGPT')
      await expect(service.saveRulesAide({ chatgptUrl: '', entries: [entry, entry] })).rejects.toThrow('invalide')
      await expect(service.saveRulesAide({ chatgptUrl: '', entries: [{ ...entry, origin: 'unknown' }] })).rejects.toThrow('invalide')
      expect(saved).not.toHaveBeenCalled()
    })
  })

  it('upserts a scoped homebrew arc without replacing other catalogue arcs or entries', async () => {
    const rose = { id: 'rose-street-revenge' }
    const otherArc = { id: 'open-road', entryIds: ['pfs'] }
    const before = { entries: [rose, { id: 'pfs' }], files: [], sections: [], arcs: [otherArc], collections: [] }
    const { service, persistence } = serviceFor({}, pnj, { readCatalogueSnapshot: jest.fn().mockResolvedValue(before) })
    const arc = { id: 'cartel-du-sel', titleFr: 'Le Cartel du Sel', kind: 'homebrew', entryIds: [rose.id, 'cartel-du-sel-enquete'] }
    const selection = { scope: 'catalogue-selection', entries: [{ id: 'cartel-du-sel-enquete' }], arcUpserts: [arc] }
    await expect(service.importData('catalogue', selection, true)).resolves.toMatchObject({ dryRun: true, summary: { arcs: { added: 1, removed: 0 } } })
    expect(persistence.replaceCatalogueSnapshot).not.toHaveBeenCalled()
    await service.importData('catalogue', selection)
    expect(persistence.replaceCatalogueSnapshot).toHaveBeenCalledWith(expect.objectContaining({ entries: [rose, { id: 'pfs' }, { id: 'cartel-du-sel-enquete' }], arcs: [otherArc, arc] }))
    await expect(service.importData('catalogue', { ...selection, arcUpserts: [{ ...arc, entryIds: ['missing'] }] })).rejects.toThrow('Arc invalide')
  })

  describe('Calage Absalom et favoris partagés', () => {
    it('enregistre les 4 coins indépendants et les restitue à tous les modes', async () => {
      let stored: Record<string, unknown> | null = null
      const persistence = {
        readAbsalomOverlay: jest.fn(async () => stored),
        saveAbsalomOverlay: jest.fn(async (next: Record<string, unknown>) => { stored = next }),
      }
      const { service } = serviceFor({}, pnj, persistence)
      const original = await service.absalomOverlay()
      expect(original.corners).toHaveLength(4)
      expect(original.hideLabels).toBe(true)
      const corners = [[-0.31, 30.94], [-0.18, 30.94], [-0.181, 30.77], [-0.301, 30.78]]
      await expect(service.saveAbsalomOverlay({ corners, hideLabels: false })).resolves.toEqual({ corners, hideLabels: false })
      expect(await service.absalomOverlay()).toEqual({ corners, hideLabels: false })
      expect(persistence.saveAbsalomOverlay).toHaveBeenCalledTimes(1)
    })

    it('calibre Pointe-Sable sans modifier le calage d’Absalom', async () => {
      const readPointesableOverlay = jest.fn().mockResolvedValue(null)
      const savePointesableOverlay = jest.fn().mockResolvedValue(undefined)
      const saveAbsalomOverlay = jest.fn()
      const { service } = serviceFor({}, pnj, { readPointesableOverlay, savePointesableOverlay, saveAbsalomOverlay })
      const original = await service.pointesableOverlay()
      expect(original.corners).toHaveLength(4)
      expect(original.corners[0]).toEqual([-27.1835, 44.115])
      const corners = [[-27.185, 44.115], [-27.144, 44.115], [-27.144, 44.079], [-27.185, 44.079]]
      await expect(service.savePointesableOverlay({ corners, hideLabels: false })).resolves.toEqual({ corners, hideLabels: false })
      expect(savePointesableOverlay).toHaveBeenCalledWith({ corners, hideLabels: false })
      expect(saveAbsalomOverlay).not.toHaveBeenCalled()
    })

    it('refuse les coins invalides et les plans éloignés de Pointe-Sable', async () => {
      const save = jest.fn()
      const { service } = serviceFor({}, pnj, { savePointesableOverlay: save })
      await expect(service.savePointesableOverlay({ corners: [[1, 2]] })).rejects.toThrow()
      await expect(service.savePointesableOverlay({
        corners: [[-25, 44.12], [-24.96, 44.12], [-24.96, 44.08], [-25, 44.08]],
      })).rejects.toThrow()
      expect(save).not.toHaveBeenCalled()
    })

    it('refuse une géométrie invalide sans l’enregistrer', async () => {
      const save = jest.fn()
      const { service } = serviceFor({}, pnj, { saveAbsalomOverlay: save })
      await expect(service.saveAbsalomOverlay({ corners: [[2, 3]] })).rejects.toThrow()
      await expect(service.saveAbsalomOverlay({ corners: [[2, 3], [1, 3], [1, 2], [2, 2]] })).rejects.toThrow()
      await expect(service.saveAbsalomOverlay({ corners: [[NaN, 3], [1, 3], [1, 2], [2, 2]] })).rejects.toThrow()
      expect(save).not.toHaveBeenCalled()
    })

    it('permet au PJ de noter un lieu publié sans créer ni renommer le lieu', async () => {
      const favori = jest.fn().mockResolvedValue(undefined)
      const { service } = serviceFor({}, pnj, {
        updatePublishedPlaceFavorite: favori,
      })
      await expect(service.setPublicMapFavorite({ kind: 'place', id: 'ruines-azlant', important: true })).resolves.toEqual({ important: true })
      await expect(service.setPublicMapFavorite({ kind: 'place', id: 'ruines-azlant', important: false })).resolves.toEqual({ important: false })
      expect(favori).toHaveBeenCalledTimes(2)
      expect(favori).toHaveBeenCalledWith('ruines-azlant', true)
    })

    it('refuse au PJ de favoriser un point source non publié et ne révèle aucun lieu secret', async () => {
      const upsert = jest.fn()
      const { service } = serviceFor({}, pnj, { upsertMapVisibilityOverride: upsert })
      await expect(service.setPublicMapFavorite({ kind: 'source', fid: 142031239, important: true })).rejects.toThrow('visible')
      await expect(service.setPublicMapFavorite({ kind: 'label', category: 'districts', label: 'Secret', important: true })).rejects.toThrow('publié')
      await expect(service.setPublicMapFavorite({ kind: 'source', fid: 142031239, publicText: 'Révéler', important: 'true' })).rejects.toThrow()
      expect(upsert).not.toHaveBeenCalled()
    })

    it('favorise une ville visible automatiquement sans toucher aux secrets MJ', async () => {
      const upsert = jest.fn()
      const { service } = serviceFor({}, pnj, { upsertMapVisibilityOverride: upsert })
      await expect(service.setPublicMapFavorite({ kind: 'source', fid: 1727741121, important: true })).resolves.toEqual({ important: true })
      expect(upsert).toHaveBeenCalledWith(expect.objectContaining({
        sourceFid: 1727741121, visibility: 'visible', important: true,
      }))
    })
  })

  describe('Lieux de quête et favoris normaux', () => {
    it('crée un site de quête indépendant, avec ses propres coordonnées et son nom de quête', async () => {
      const saveRecord = jest.fn().mockResolvedValue(undefined)
      const { service } = serviceFor({}, pnj, { saveRecord })
      const result = await service.createQuestSite({
        name: 'La demande de Pointe-Sable', questName: 'Une faveur à Pointesable',
        latitude: 44.09723, longitude: -27.16403,
      })
      expect(result.id).toMatch(/^quest-/)
      expect(saveRecord).toHaveBeenCalledWith('lieu', expect.objectContaining({
        id: result.id, nom: 'La demande de Pointe-Sable', map_kind: 'quest',
        map_quest_name: 'Une faveur à Pointesable', map_visible: true,
        map_latitude: 44.09723, map_longitude: -27.16403,
        map_important: false,
      }))
      await expect(service.createQuestSite({ name: 'X', questName: '', latitude: 2, longitude: 1 })).rejects.toThrow()
      await expect(service.createQuestSite({ name: 'X', questName: 'X', latitude: 99, longitude: 1 })).rejects.toThrow()
    })

    it('convertit ou supprime uniquement une quête (sans toucher aux lieux normaux)', async () => {
      const manageQuestPlace = jest.fn().mockResolvedValue(undefined)
      const { service } = serviceFor({}, pnj, { manageQuestPlace })
      await expect(service.manageQuestSite('quest-exemple', { action: 'convert' })).resolves.toEqual({
        id: 'quest-exemple', action: 'convert',
      })
      await expect(service.manageQuestSite('quest-exemple', { action: 'delete' })).resolves.toEqual({
        id: 'quest-exemple', action: 'delete',
      })
      expect(manageQuestPlace).toHaveBeenCalledTimes(2)
      await expect(service.manageQuestSite('quest-exemple', { action: 'rename' })).rejects.toThrow()
    })

    it('conserve les anciennes quêtes et expose plusieurs noms sans dévoiler les notes MJ', async () => {
      const records = [
        { id: 'ruines', nom: 'Ruines azlantes', map_visible: true, map_kind: 'quest',
          map_quest_name: 'Découverte des ruines',
          map_latitude: 35.147, map_longitude: 0.51982, map_mj_text: 'secret MJ' },
        { id: 'pointesable', nom: 'Pointe-Sable', map_visible: true, map_kind: 'quest',
          map_quest_name: 'Ancien libellé',
          map_quest_names: ['La demande de Pointe-Sable', 'Veiller sur Pointesable'],
          map_latitude: 44.09723, map_longitude: -27.16403 },
      ]
      const { service } = serviceFor({}, pnj, { readReference: jest.fn().mockResolvedValue(records) })
      const places = await service.publicMapPlaces()
      expect(places).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: 'ruines', questNames: ['Découverte des ruines'] }),
        expect.objectContaining({ id: 'pointesable',
          questNames: ['La demande de Pointe-Sable', 'Veiller sur Pointesable'] }),
      ]))
      expect(JSON.stringify(places)).not.toContain('secret MJ')
    })

    it('met à jour les quêtes d’un seul site avec dédoublonnage et validation', async () => {
      const manageQuestPlace = jest.fn().mockResolvedValue(undefined)
      const { service } = serviceFor({}, pnj, { manageQuestPlace })
      await expect(service.manageQuestSite('ruines', {
        action: 'set-quests', questNames: [' Explorer les ruines ', 'Explorer les ruines', 'Le parchemin perdu'],
      })).resolves.toEqual({ id: 'ruines', action: 'set-quests' })
      expect(manageQuestPlace).toHaveBeenCalledWith('ruines', 'set-quests', [
        'Explorer les ruines', 'Le parchemin perdu',
      ])
      await expect(service.manageQuestSite('ruines', { action: 'set-quests', questNames: [] })).rejects.toThrow()
      await expect(service.manageQuestSite('ruines', { action: 'set-quests', questNames: ['x'.repeat(181)] })).rejects.toThrow()
      expect(manageQuestPlace).toHaveBeenCalledTimes(1)
    })

    it('accepte plusieurs quêtes dès la création d’un lieu', async () => {
      const saveRecord = jest.fn().mockResolvedValue(undefined)
      const { service } = serviceFor({}, pnj, { saveRecord })
      const result = await service.createQuestSite({
        name: 'Ancienne forteresse',
        questNames: ['La porte oubliée', 'La pierre céleste'],
        latitude: 30.9, longitude: -0.2,
      })
      expect(result.questNames).toEqual(['La porte oubliée', 'La pierre céleste'])
      expect(saveRecord).toHaveBeenCalledWith('lieu', expect.objectContaining({
        map_quest_name: 'La porte oubliée',
        map_quest_names: ['La porte oubliée', 'La pierre céleste'],
      }))
    })

    it('n’expose aucune note MJ et distingue le marqueur de quête du favori', async () => {
      const lieux = [
        { id: 'ruines', nom: 'Ruines azlantes', map_visible: true,
          map_kind: 'quest', map_quest_name: 'Explorer les ruines', map_important: false,
          map_latitude: 35.147, map_longitude: 0.51982, map_mj_text: 'secret MJ' },
        { id: 'loge', nom: 'Grande Loge', map_visible: true, map_important: true,
          map_latitude: 30.87872, map_longitude: -0.267296 },
      ]
      const { service } = serviceFor({}, pnj, { readReference: jest.fn().mockResolvedValue(lieux) })
      const places = await service.publicMapPlaces()
      expect(places).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: 'ruines', quest: true, questName: 'Explorer les ruines', important: false }),
        expect.objectContaining({ id: 'loge', quest: false, important: true }),
      ]))
      expect(JSON.stringify(places)).not.toContain('secret MJ')
    })
  })

  describe('Discord quest synchronization and community map places', () => {
    const syncedQuests = [
      { id: '1555323732329766982', title: 'Le Cartel du Sel', completed: false, archived: false,
        url: 'https://discord.com/channels/guild/1555323732329766982', createdAt: '', syncedAt: '' },
      { id: '1553122329624715294', title: "Le tueur d'esclaves", completed: true, archived: false,
        url: 'https://discord.com/channels/guild/1553122329624715294', createdAt: '', syncedAt: '' },
    ]

    it('keeps linked quest status by Discord thread ID and protects unresolved legacy labels', async () => {
      const lieux = [
        { id: 'old', nom: 'Ancien lieu', map_visible: true, map_kind: 'quest',
          map_quest_names: ["Le tueur d'esclaves"], map_latitude: 31, map_longitude: -0.1 },
        { id: 'linked', nom: 'Lieu clôturé', map_visible: true, map_kind: 'quest',
          map_quest_names: [], map_latitude: 31, map_longitude: -0.2 },
      ]
      const links = [
        { placeId: 'old', questId: syncedQuests[1].id, title: syncedQuests[1].title,
          legacyName: null, completed: true, archived: false, url: syncedQuests[1].url },
        { placeId: 'linked', questId: syncedQuests[1].id, title: syncedQuests[1].title,
          legacyName: null, completed: true, archived: false, url: syncedQuests[1].url },
      ]
      const { service } = serviceFor({}, pnj, {
        readReference: jest.fn().mockResolvedValue(lieux),
        listMapQuestLinks: jest.fn().mockResolvedValue(links),
      })
      const places = await service.publicMapPlaces()
      expect(places.find(x => x.id === 'old')).toMatchObject({
        questCompleted: false, questUnresolved: ["Le tueur d'esclaves"],
      })
      expect(places.find(x => x.id === 'linked')).toMatchObject({
        questCompleted: true, questUnresolved: [], questLinks: [expect.objectContaining({
          id: syncedQuests[1].id, completed: true,
        })],
      })
    })

    it('exposes the synchronized catalog without altering Discord', async () => {
      const { service } = serviceFor({}, pnj, { listDiscordQuests: jest.fn().mockResolvedValue(syncedQuests) })
      await expect(service.discordQuestCatalogue()).resolves.toEqual(syncedQuests)
    })

    it('lets PJs create and manage a community quest place linked to a known thread', async () => {
      const saveRecord = jest.fn().mockResolvedValue(undefined)
      const setMapQuestLinks = jest.fn().mockResolvedValue(undefined)
      const updateCommunityMapPlace = jest.fn().mockResolvedValue(undefined)
      const { service } = serviceFor({}, pnj, {
        saveRecord, setMapQuestLinks, updateCommunityMapPlace,
        listDiscordQuests: jest.fn().mockResolvedValue(syncedQuests),
      })
      const created = await service.createCommunityPlace({
        name: 'Les quais', description: 'Rendez-vous', kind: 'quest', latitude: 30.85,
        longitude: -0.2, questIds: [syncedQuests[0].id],
      })
      expect(saveRecord).toHaveBeenCalledWith('lieu', expect.objectContaining({
        id: created.id, map_origin: 'pj', map_kind: 'quest', map_visible: true,
      }))
      expect(setMapQuestLinks).toHaveBeenCalledWith(created.id, [syncedQuests[0].id])
      await service.updateCommunityPlace(created.id, {
        name: 'Les quais nord', description: 'Nouvelle note', kind: 'quest',
        latitude: 30.85, longitude: -0.2, questIds: [syncedQuests[1].id],
      })
      expect(updateCommunityMapPlace).toHaveBeenCalledWith(created.id,
        expect.objectContaining({ nom: 'Les quais nord', map_kind: 'quest' }))
      await service.deleteCommunityPlace(created.id)
      expect(updateCommunityMapPlace).toHaveBeenCalledWith(created.id, null)
    })

    it('refuses unknown Discord quest IDs and invalid coordinates', async () => {
      const saveRecord = jest.fn()
      const { service } = serviceFor({}, pnj, {
        saveRecord, listDiscordQuests: jest.fn().mockResolvedValue(syncedQuests),
      })
      await expect(service.createCommunityPlace({
        name: 'Secret', kind: 'quest', latitude: 30, longitude: 1,
        description: '', questIds: ['1551111111111111111'],
      })).rejects.toThrow('existe plus')
      await expect(service.createCommunityPlace({
        name: 'Échec', kind: 'custom', latitude: 200, longitude: 0,
        description: '', questIds: [],
      })).rejects.toThrow('Coordonnées')
      expect(saveRecord).not.toHaveBeenCalled()
    })
  })

  describe('portraits Foundry', () => {
    it('stores a portrait locally without requiring Foundry when no Actor is linked', async () => {
      const { service, foundry } = serviceFor()
      jest.spyOn(service, 'savePnjPortrait').mockResolvedValue('assets/l7r/portraits/pnj/janira-gavix.webp')
      const verifyLocal = jest.spyOn(service as any, 'assertFoundryPortraitExists').mockResolvedValue(undefined)
      await expect(service.saveAndSyncPnjPortrait(Buffer.from('image'), 'image/webp', 'janira-gavix')).resolves.toMatchObject({ portrait: 'assets/l7r/portraits/pnj/janira-gavix.webp', local: 'success', foundry: 'not-linked' })
      expect(verifyLocal).toHaveBeenCalledWith('assets/l7r/portraits/pnj/janira-gavix.webp')
      expect(foundry.uploadPortrait).not.toHaveBeenCalled()
    })

    it('keeps local storage successful when Foundry is offline', async () => {
      const { service, foundry } = serviceFor({ syncActorPortrait: jest.fn().mockRejectedValue(new Error('Relay offline')) }, { ...pnj, foundryActorUuid: 'Actor.janira' })
      jest.spyOn(service, 'savePnjPortrait').mockResolvedValue('assets/l7r/portraits/pnj/janira-gavix.webp')
      jest.spyOn(service as any, 'assertFoundryPortraitExists').mockResolvedValue(undefined)
      await expect(service.saveAndSyncPnjPortrait(Buffer.from('image'), 'image/webp', 'janira-gavix')).resolves.toMatchObject({ local: 'success', foundry: 'unavailable', foundryMessage: 'Relay offline' })
      expect(foundry.syncActorPortrait).toHaveBeenCalledWith('Actor.janira', 'assets/l7r/portraits/pnj/janira-gavix.webp')
    })

    it('syncs the existing Actor UUID and never depends on the PNJ name', async () => {
      const { service, foundry } = serviceFor({}, { ...pnj, nom: 'Janira renommée', foundryActorUuid: 'Actor.janira' })
      jest.spyOn(service as any, 'assertFoundryPortraitExists').mockResolvedValue(undefined)
      await expect(service.resyncPnjPortrait('janira-gavix')).resolves.toMatchObject({ local: 'success', foundry: 'synchronized' })
      expect(foundry.syncActorPortrait).toHaveBeenCalledWith('Actor.janira', 'assets/l7r/portraits/pnj/janira-gavix.webp')
    })

    it('refuses creating a duplicate placeholder when an Actor is already linked', async () => {
      const { service, foundry } = serviceFor({}, { ...pnj, foundryActorUuid: 'Actor.janira' })
      await expect(service.createFoundryPlaceholder('janira-gavix')).rejects.toThrow('possède déjà un Actor')
      expect(foundry.createNpcPlaceholder).not.toHaveBeenCalled()
    })

    it('dissociates only the UUID and preserves the Foundry Actor', async () => {
      const { service, persistence, foundry } = serviceFor({}, { ...pnj, foundryActorUuid: 'Actor.janira' })
      await expect(service.detachFoundryActor('janira-gavix')).resolves.toMatchObject({ id: 'janira-gavix', foundryActorUuid: null })
      expect(persistence.replaceReference).toHaveBeenCalled()
      expect(foundry).not.toHaveProperty('deleteActor')
    })
  })

  describe('lieux publics de la carte', () => {
    it('expose uniquement les lieux visibles avec des coordonnées valides et aucun champ MJ', async () => {
      const lieux = [
        { id: 'absalom', nom: 'Absalom', map_important: true, map_visible: true, map_latitude: 12.5, map_longitude: -42.25, map_text: 'La cité au centre du monde.', map_icon: 'city', notes: 'secret MJ' },
        { id: 'secret', nom: 'Lieu secret', map_visible: false, map_latitude: 1, map_longitude: 2, notes: 'ne doit pas sortir' },
        { id: 'broken', nom: 'Coordonnées invalides', map_visible: true, map_latitude: 999, map_longitude: 2 },
        { id: 'missing', nom: 'Sans coordonnées', map_visible: true, map_latitude: null, map_longitude: null },
      ]
      const { service } = serviceFor({}, pnj, { readReference: jest.fn().mockResolvedValue(lieux) })

      await expect(service.publicMapPlaces()).resolves.toEqual([expect.objectContaining({
        id: 'absalom',
        name: 'Absalom',
        latitude: 12.5,
        longitude: -42.25,
        text: 'La cité au centre du monde.',
        icon: 'city',
        important: true,
        quest: false,
        questName: '',
        questNames: [],
        origin: 'mj',
        questLinks: [],
      })])
    })
  })

  describe('carte MJ light', () => {
    it('expose les mêmes lieux locaux visibles avec une note MJ séparée', async () => {
      const lieux = [
        { id: 'loge', nom: 'Loge', map_visible: true, map_latitude: 30.1, map_longitude: -0.2, map_text: 'Description PJ', map_mj_text: 'Secret utile au MJ', map_icon: 'lodge' },
        { id: 'secret', nom: 'Secret', map_visible: false, map_latitude: 30.2, map_longitude: -0.3, map_mj_text: 'Ne doit pas apparaître' },
      ]
      const { service } = serviceFor({}, pnj, { readReference: jest.fn().mockResolvedValue(lieux) })
      await expect(service.mjLightMapPlaces()).resolves.toEqual([expect.objectContaining({
        id: 'loge',
        name: 'Loge',
        important: false,
        text: 'Description PJ',
        mjText: 'Secret utile au MJ',
      })])
    })

    it('peut cacher un lieu local tout en enregistrant les deux descriptions', async () => {
      const lieux = [{ id: 'loge', nom: 'Loge', map_visible: true, map_latitude: 30.1, map_longitude: -0.2, map_text: 'Ancien texte' }]
      const readReference = jest.fn().mockResolvedValue(lieux)
      const replaceReference = jest.fn().mockResolvedValue(undefined)
      const { service } = serviceFor({}, pnj, { readReference, replaceReference })

      await expect(service.updateMapPlace('loge', {
        visible: false,
        publicText: 'Texte PJ',
        mjText: 'Détail MJ',
      })).resolves.toEqual({
        id: 'loge',
        visible: false,
        publicText: 'Texte PJ',
        mjText: 'Détail MJ',
      })
      expect(replaceReference).toHaveBeenCalledWith('lieux', [expect.objectContaining({
        id: 'loge',
        map_visible: false,
        map_text: 'Texte PJ',
        map_mj_text: 'Détail MJ',
      })])
    })
  })

  describe('visibilité de la carte joueurs', () => {
    it('publie automatiquement les villes et masque les POI détaillés', async () => {
      const { service } = serviceFor()
      const points = await service.publicMapSourcePoints()
      expect(points).toEqual(expect.arrayContaining([
        expect.objectContaining({ label: 'Absalom', name: 'Absalom', fid: 1727741121 }),
      ]))
      expect(points).not.toEqual(expect.arrayContaining([
        expect.objectContaining({ label: 'Spire of Nex' }),
      ]))
    })

    it('applique les overrides visibles et masqués sans exposer le texte PathfinderWiki', async () => {
      const overrides = [
        {
          sourceKey: 'https://pathfinderwiki.com/wiki/Spire_of_Nex',
          category: 'locations',
          label: 'Spire of Nex',
          sourceFid: 142031239,
          visibility: 'visible',
          publicLabel: 'Tour de Nex',
          publicText: 'Une immense tour visible depuis les environs.',
          updatedAt: '2026-10-09',
        },
        {
          sourceKey: 'https://pathfinderwiki.com/wiki/Absalom',
          category: 'locations',
          label: 'Absalom',
          sourceFid: 1727741121,
          visibility: 'hidden',
          publicLabel: '',
          publicText: '',
          updatedAt: '2026-10-09',
        },
      ]
      const { service } = serviceFor({}, pnj, { listMapVisibilityOverrides: jest.fn().mockResolvedValue(overrides) })
      const points = await service.publicMapSourcePoints()
      expect(points).toEqual(expect.arrayContaining([
        expect.objectContaining({
          label: 'Spire of Nex',
          name: 'Tour de Nex',
          text: 'Une immense tour visible depuis les environs.',
          fid: 142031239,
        }),
      ]))
      expect(points).not.toEqual(expect.arrayContaining([expect.objectContaining({ label: 'Absalom' })]))
      expect(JSON.stringify(points)).not.toContain('pathfinderwiki.com')
    })

    it('garde la note MJ hors des endpoints PJ mais la fournit à MJ light', async () => {
      const overrides = [{
        sourceKey: 'https://pathfinderwiki.com/wiki/Spire_of_Nex',
        category: 'locations',
        label: 'Spire of Nex',
        sourceFid: 142031239,
        visibility: 'visible',
        publicLabel: 'Tour de Nex',
        publicText: 'Visible par les joueurs.',
        mjText: 'Détail réservé au MJ.',
        updatedAt: '2026-10-09',
      }]
      const { service } = serviceFor({}, pnj, { listMapVisibilityOverrides: jest.fn().mockResolvedValue(overrides) })

      const publicPoints = await service.publicMapSourcePoints()
      const lightPoints = await service.mjLightMapSourcePoints()
      const publicVisibility = await service.mapVisibilitySnapshot()
      const lightVisibility = await service.mjLightMapVisibilitySnapshot()

      expect(JSON.stringify(publicPoints)).not.toContain('Détail réservé au MJ.')
      expect(JSON.stringify(publicVisibility)).not.toContain('Détail réservé au MJ.')
      expect(lightPoints).toEqual(expect.arrayContaining([expect.objectContaining({ label: 'Spire of Nex', mjText: 'Détail réservé au MJ.' })]))
      expect(lightVisibility.overrides).toEqual(expect.arrayContaining([expect.objectContaining({ mjText: 'Détail réservé au MJ.' })]))
    })

    it('partage un favori source sans dupliquer la fiche et sans divulguer les notes MJ', async () => {
      const overrides = [{
        sourceKey: 'https://pathfinderwiki.com/wiki/Grand_Lodge',
        category: 'locations',
        label: 'Grand Lodge',
        sourceFid: 755074687,
        visibility: 'visible',
        important: true,
        publicLabel: 'Grande Loge',
        publicText: 'Quartier général des Éclaireurs.',
        mjText: 'Secret réservé au MJ.',
      }]
      const { service } = serviceFor({}, pnj, {
        listMapVisibilityOverrides: jest.fn().mockResolvedValue(overrides),
      })
      const player = await service.publicMapSourcePoints()
      const mj = await service.mjLightMapSourcePoints()
      const favorites = await service.publicMapImportantPlaces()
      expect(player).toEqual(expect.arrayContaining([expect.objectContaining({
        label: 'Grand Lodge', name: 'Grande Loge', important: true, curated: true,
      })]))
      expect(mj).toEqual(expect.arrayContaining([expect.objectContaining({
        label: 'Grand Lodge', important: true, curated: true,
      })]))
      expect(favorites).toEqual(expect.arrayContaining([expect.objectContaining({
        name: 'Grande Loge', longitude: -0.267296, latitude: 30.87872,
        important: true, text: 'Quartier général des Éclaireurs.',
      })]))
      expect(JSON.stringify(favorites)).not.toContain('Secret réservé au MJ.')
      expect(JSON.stringify(favorites)).not.toContain('pathfinderwiki.com')
    })

    it('place un favori de quartier sur son centre géographique réel', async () => {
      const overrides = [{
        sourceKey: 'search:districts:Azlanti Keep', category: 'districts',
        label: 'Azlanti Keep', sourceFid: null, visibility: 'visible',
        important: true, publicLabel: 'Forteresse azlantie', publicText: '', mjText: 'secret',
      }]
      const { service } = serviceFor({}, pnj, {
        listMapVisibilityOverrides: jest.fn().mockResolvedValue(overrides),
      })
      const favorites = await service.publicMapImportantPlaces()
      expect(favorites).toEqual([expect.objectContaining({
        name: 'Forteresse azlantie', important: true,
        longitude: expect.any(Number), latitude: expect.any(Number),
      })])
      expect(favorites[0].longitude).toBeCloseTo(-0.242936925, 4)
      expect(favorites[0].latitude).toBeCloseTo(30.919, 2)
      expect(JSON.stringify(favorites)).not.toContain('secret')
    })

    it('étoile un lieu existant en forçant sa publication sans créer de lieu distinct', async () => {
      const overrides: any[] = []
      const upsertMapVisibilityOverride = jest.fn(async (item: any) => {
        overrides.splice(0, overrides.length, { ...item })
      })
      const { service } = serviceFor({}, pnj, {
        listMapVisibilityOverrides: jest.fn(async () => overrides),
        upsertMapVisibilityOverride,
      })
      await expect(service.updateMapVisibility({
        fid: 755074687, visibility: 'automatic', important: true,
        publicLabel: 'Grande Loge',
      })).resolves.toMatchObject({ visibility: 'visible', important: true })
      expect(upsertMapVisibilityOverride).toHaveBeenCalledWith(expect.objectContaining({
        sourceFid: 755074687, important: true, visibility: 'visible',
      }))
      expect((await service.publicMapImportantPlaces()).map(p => p.name)).toContain('Grande Loge')
      await service.updateMapVisibility({ fid: 755074687, visibility: 'visible', important: false })
      expect(await service.publicMapImportantPlaces()).toEqual([])
    })

    it('ne renvoie dans la recherche PJ que les catégories et lieux autorisés', async () => {
      const { service } = serviceFor()
      const search = await service.publicMapSearch()
      const locations = search.find(category => category.category === 'locations')
      const waters = search.find(category => category.category === 'waters')
      const districts = search.find(category => category.category === 'districts')

      expect(locations?.entries).toEqual(expect.arrayContaining([
        expect.objectContaining({ label: 'Absalom' }),
      ]))
      expect(locations?.entries).not.toEqual(expect.arrayContaining([
        expect.objectContaining({ label: 'Spire of Nex' }),
      ]))
      expect(waters?.entries).toEqual(expect.arrayContaining([
        expect.objectContaining({ label: 'Barkskin Lake' }),
      ]))
      expect(districts).toBeUndefined()
    })

    it('masque seulement les quartiers d’Absalom dans la recherche PJ, sans masquer les autres villes', async () => {
      const overrides = ['Ascendant Court', 'Old Korvosa'].map(label => ({
        sourceKey: `search:districts:${label}`,
        category: 'districts', label, sourceFid: null,
        visibility: 'visible', publicLabel: '', publicText: '', mjText: '', important: false,
      }))
      const { service } = serviceFor({}, pnj, {
        listMapVisibilityOverrides: jest.fn().mockResolvedValue(overrides),
      })
      const search = await service.publicMapSearch()
      const districts = search.find(group => group.category === 'districts')
      expect(districts?.entries).toEqual(expect.arrayContaining([
        expect.objectContaining({ label: 'Old Korvosa' }),
      ]))
      expect(districts?.entries).not.toEqual(expect.arrayContaining([
        expect.objectContaining({ label: 'Ascendant Court' }),
      ]))
      expect(search.find(group => group.category === 'locations')?.entries).toEqual(expect.arrayContaining([
        expect.objectContaining({ label: 'Absalom' }),
      ]))
    })

    it('enregistre un choix manuel puis permet de revenir au mode automatique', async () => {
      const overrides: any[] = []
      const listMapVisibilityOverrides = jest.fn(async () => overrides)
      const upsertMapVisibilityOverride = jest.fn(async (item: any) => {
        overrides.splice(0, overrides.length, { ...item, updatedAt: 'now' })
      })
      const deleteMapVisibilityOverride = jest.fn(async (sourceKey: string) => {
        const index = overrides.findIndex(item => item.sourceKey === sourceKey)
        if (index >= 0) overrides.splice(index, 1)
      })
      const { service } = serviceFor({}, pnj, { listMapVisibilityOverrides, upsertMapVisibilityOverride, deleteMapVisibilityOverride })

      await expect(service.updateMapVisibility({
        fid: 142031239,
        visibility: 'visible',
        publicLabel: 'Tour de Nex',
        publicText: 'Repère connu.',
      })).resolves.toEqual(expect.objectContaining({ visibility: 'visible', effectiveVisible: true, publicLabel: 'Tour de Nex' }))
      expect(upsertMapVisibilityOverride).toHaveBeenCalledWith(expect.objectContaining({
        sourceKey: 'https://pathfinderwiki.com/wiki/Spire_of_Nex',
        sourceFid: 142031239,
        visibility: 'visible',
      }))

      await expect(service.updateMapVisibility({ fid: 142031239, visibility: 'automatic' })).resolves.toEqual(expect.objectContaining({
        visibility: 'automatic',
        effectiveVisible: false,
      }))
      expect(deleteMapVisibilityOverride).toHaveBeenCalledWith('https://pathfinderwiki.com/wiki/Spire_of_Nex')
    })
  })

  describe('curation V3', () => {
    it('writes new overrides only in byId and keeps legacy maps intact', async () => {
      const legacy = { entries: { 'old-entry': { playability: 'Prêt' } }, levelsByCampaign: { 'age-of-ashes': '1–20' } }
      const { service, persistence } = serviceFor({}, pnj, { readCuration: jest.fn().mockResolvedValue(structuredClone(legacy)) })

      const result = await service.updateCuration({ id: 'age-of-ashes-volume-1', field: 'levels', value: '1–4' })

      expect(result).toMatchObject({
        schemaVersion: 4,
        byId: { 'age-of-ashes-volume-1': { levelsOverride: '1–4' } },
        entries: legacy.entries,
        levelsByCampaign: legacy.levelsByCampaign
      })
      expect(persistence.saveCuration).toHaveBeenCalledWith(result)
    })

    it('stores a campaign ChatGPT link in curation and rejects unrelated URLs', async () => {
      const { service, persistence } = serviceFor({}, pnj, { readCuration: jest.fn().mockResolvedValue({ schemaVersion: 4, byId: {} }) })

      const result = await service.updateCuration({ id: 'strength-of-thousands', field: 'chatgptUrl', value: '  https://chatgpt.com/c/example  ' })
      expect(result).toMatchObject({ byId: { 'strength-of-thousands': { chatgptUrl: 'https://chatgpt.com/c/example' } } })
      expect(persistence.saveCuration).toHaveBeenCalledWith(result)

      await expect(service.updateCuration({ id: 'strength-of-thousands', field: 'chatgptUrl', value: 'https://example.com/thread' })).rejects.toThrow('Le lien doit pointer vers ChatGPT')
    })

    it('migrates legacy progress into separate status axes', async () => {
      const legacy = { schemaVersion: 3, byId: {
        selected: { progress: 'Sélectionné' }, queued: { progress: 'À jouer' },
        running: { progress: 'En cours' }, finished: { progress: 'Joué' }, excluded: { progress: 'Écarté' }
      } }
      const { service, persistence } = serviceFor({}, pnj, { readCuration: jest.fn().mockResolvedValue(structuredClone(legacy)) })
      const result = await service.readCuration()
      expect(result).toMatchObject({ schemaVersion: 4, byId: {
        selected: { preparationStatus: 'selected', playStatus: 'none' },
        queued: { preparationStatus: 'selected', playStatus: 'to_play' },
        running: { preparationStatus: 'untreated', playStatus: 'in_progress' },
        finished: { preparationStatus: 'untreated', playStatus: 'played' },
        excluded: { excluded: true }
      } })
      for (const entry of Object.values(result.byId as Record<string, Record<string, unknown>>)) expect(entry.progress).toBeUndefined()
      expect(persistence.saveCuration).toHaveBeenCalledWith(result)
    })
  })

  describe('composants jouables', () => {
    const component = {
      id: 'scene-ouverture', title: 'Ouverture', description: 'La mission commence.', order: 1,
      estimatedSessions: { min: 1, max: 2 },
      continuity: { mode: 'soft_lock', returnToHubPossible: true, recommendedSameParty: true, notes: 'Prévoir une transition.' }
    }

    it('replaces only validated narrative components for the selected scenario', async () => {
      const { service, persistence } = serviceFor({}, pnj, { getCatalogueEntity: jest.fn().mockResolvedValue({ id: 'scenario-1', titleFr: 'Test' }), replacePlayableComponents: jest.fn().mockResolvedValue({}) })
      await expect(service.replacePlayableComponents('scenario-1', { playableComponents: [component] })).resolves.toEqual({ scenarioId: 'scenario-1', playableComponents: [component] })
      expect(persistence.replacePlayableComponents).toHaveBeenCalledWith('scenario-1', [component])
    })

    it('rejects incomplete components before any SQLite update', async () => {
      const { service, persistence } = serviceFor({}, pnj, { replacePlayableComponents: jest.fn() })
      await expect(service.replacePlayableComponents('scenario-1', { playableComponents: [{ ...component, continuity: { ...component.continuity, mode: 'unknown' } }] })).rejects.toThrow('Mode de continuité invalide')
      expect(persistence.replacePlayableComponents).not.toHaveBeenCalled()
    })

    it('imports the same focused format with scenarioId', async () => {
      const { service, persistence } = serviceFor({}, pnj, { replacePlayableComponents: jest.fn().mockResolvedValue({}) })
      await expect(service.importPlayableComponents({ scenarioId: 'scenario-1', playableComponents: [component] })).resolves.toMatchObject({ scenarioId: 'scenario-1' })
      expect(persistence.replacePlayableComponents).toHaveBeenCalledWith('scenario-1', [component])
    })

    it('aggregates campaign components without copying them onto the campaign', async () => {
      const { service } = serviceFor({}, pnj, { listCatalogueEntries: jest.fn().mockResolvedValue([
        { id: 'campaign-1', kind: 'campaign', playableComponents: [] },
        { id: 'scenario-1', kind: 'adventure', collectionId: 'campaign-1', titleFr: 'Premier scénario', playableComponents: [component] },
        { id: 'scenario-2', kind: 'adventure', collectionId: 'campaign-1', titleFr: 'Deuxième scénario', playableComponents: [] }
      ]) })
      await expect(service.campaignPlayableComponents('campaign-1')).resolves.toMatchObject({ totalScenarios: 2, documentedScenarios: 1, totalComponents: 1, scenarios: expect.arrayContaining([expect.objectContaining({ scenarioId: 'scenario-1', playableComponents: [component] })]) })
    })

    it('aggregates playable campaign parts stored inside the campaign entry', async () => {
      const { service } = serviceFor({}, pnj, { listCatalogueEntries: jest.fn().mockResolvedValue([
        { id: 'campaign-1', kind: 'campaign', playableComponents: [], parts: [
          { id: 'volume-1', kind: 'volume_aventure', titleOriginal: 'Volume One', playableComponents: [component] },
          { id: 'guide', kind: 'guide_joueurs', titleOriginal: 'Player Guide', playableComponents: [] }
        ] }
      ]) })
      await expect(service.campaignPlayableComponents('campaign-1')).resolves.toMatchObject({
        totalScenarios: 1,
        documentedScenarios: 1,
        totalComponents: 1,
        scenarios: [{ scenarioId: 'volume-1', title: 'Volume One', playableComponents: [component] }]
      })
    })

    it('imports a campaign once with a distinct description for every child scenario', async () => {
      const campaign = { id: 'campaign-1', kind: 'campaign', synopsis: 'Synopsis de campagne.', parts: [{ id: 'scenario-1' }, { id: 'scenario-2' }] }
      const { service, persistence } = serviceFor({}, pnj, { getCatalogueEntity: jest.fn().mockResolvedValue(campaign), replaceCampaignPlayableComponents: jest.fn().mockResolvedValue({}) })
      await expect(service.importCampaignPlayableComponents({ campaignId: 'campaign-1', description: 'Une campagne mise à jour.', scenarios: [
        { scenarioId: 'scenario-1', description: 'Le premier épisode.', playableComponents: [component] },
        { scenarioId: 'scenario-2', description: 'Le second épisode.', playableComponents: [] }
      ] })).resolves.toMatchObject({ campaignId: 'campaign-1', description: 'Une campagne mise à jour.', scenarios: [
        { scenarioId: 'scenario-1', description: 'Le premier épisode.' },
        { scenarioId: 'scenario-2', description: 'Le second épisode.' }
      ] })
      expect(persistence.replaceCampaignPlayableComponents).toHaveBeenCalledWith('campaign-1', [
        expect.objectContaining({ scenarioId: 'scenario-1', description: 'Le premier épisode.' }),
        expect.objectContaining({ scenarioId: 'scenario-2', description: 'Le second épisode.' })
      ], 'Une campagne mise à jour.')
    })

    it('rejects a campaign import referring to a child outside that campaign', async () => {
      const { service, persistence } = serviceFor({}, pnj, { getCatalogueEntity: jest.fn().mockResolvedValue({ id: 'campaign-1', kind: 'campaign', parts: [{ id: 'scenario-1' }] }) })
      await expect(service.importCampaignPlayableComponents({ campaignId: 'campaign-1', scenarios: [{ scenarioId: 'other', description: 'Non.', playableComponents: [] }] })).rejects.toThrow('Sous-scénario inconnu')
      expect(persistence.replaceCampaignPlayableComponents).not.toHaveBeenCalled()
    })
  })

  describe('library scan V3', () => {
    it('projects component PDF resources onto their parent campaign without duplicating associations', async () => {
      const assets = [
        { id: 'agents-guide', filename: 'Guide.pdf', assetType: 'pdf', targetId: 'agents-of-edgewatch-guide', targetKind: 'item', role: 'resource', language: 'FR', variant: null, completeness: 'complete', translationOf: null, associationStatus: 'confirmed', associationScore: null, evidence: [], metadata: {}, present: true, lastSeenAt: null, sortOrder: 1 },
        { id: 'agents-volume-1', filename: 'Volume 1.pdf', assetType: 'pdf', targetId: 'agents-of-edgewatch-volume-fr-1', targetKind: 'item', role: 'core', language: 'FR', variant: null, completeness: 'complete', translationOf: null, associationStatus: 'confirmed', associationScore: null, evidence: [], metadata: {}, present: true, lastSeenAt: null, sortOrder: 2 },
        { id: 'agents-map', filename: 'Tome 2 (map).pdf', assetType: 'pdf', targetId: 'agents-of-edgewatch-map-volume-2', targetKind: 'item', role: 'resource', language: 'EN', variant: null, completeness: 'complete', translationOf: null, associationStatus: 'confirmed', associationScore: null, evidence: [], metadata: {}, present: true, lastSeenAt: null, sortOrder: 3 },
        { id: 'other', filename: 'Other.pdf', assetType: 'pdf', targetId: 'other-campaign-volume-1', targetKind: 'item', role: 'core', language: 'EN', variant: null, completeness: 'complete', translationOf: null, associationStatus: 'confirmed', associationScore: null, evidence: [], metadata: {}, present: true, lastSeenAt: null, sortOrder: 4 }
      ]
      const catalogue = {
        schemaVersion: 2, files: [], collections: [], entries: [{
          id: 'agents-of-edgewatch', titleFr: 'Agents d’Absalom', titleOriginal: 'Agents of Edgewatch', parts: [
            { id: 'agents-of-edgewatch-guide', titleFr: 'Guide des joueurs' },
            { id: 'agents-of-edgewatch-volume-fr-1', titleFr: 'Volume français 1 sur 2' },
            { id: 'agents-of-edgewatch-map-volume-2', titleFr: 'Cartes — Tome 2' }
          ]
        }]
      }
      const { service } = serviceFor({}, pnj, {
        readCatalogueSnapshot: jest.fn().mockResolvedValue(catalogue),
        listLibraryAssets: jest.fn().mockResolvedValue(assets)
      })

      await expect(service.libraryAssetsForScenario('agents-of-edgewatch')).resolves.toEqual(expect.arrayContaining([
        expect.objectContaining({ id: 'agents-guide', resourceScope: 'component', resourceTargetLabel: 'Guide des joueurs' }),
        expect.objectContaining({ id: 'agents-volume-1', resourceScope: 'component', resourceTargetLabel: 'Volume français 1 sur 2' }),
        expect.objectContaining({ id: 'agents-map', resourceScope: 'component', resourceTargetLabel: 'Cartes — Tome 2' })
      ]))
      const result = await service.libraryAssetsForScenario('agents-of-edgewatch')
      expect(result.map((asset) => asset.id)).not.toContain('other')
      expect(result.map((asset) => asset.targetId)).toEqual([
        'agents-of-edgewatch-guide',
        'agents-of-edgewatch-volume-fr-1',
        'agents-of-edgewatch-map-volume-2'
      ])
    })

    it('projects one physical compilation PDF onto every playable part that explicitly references its fileId', async () => {
      const volume = {
        id: 'pdf-volume-1',
        filename: 'Volume 1.pdf',
        path: 'Campaign/Volume 1.pdf',
        assetType: 'pdf',
        targetId: 'campaign-volume-1',
        targetKind: 'item',
        role: 'core',
        language: 'FR',
        variant: null,
        completeness: 'complete',
        translationOf: null,
        associationStatus: 'confirmed',
        associationScore: null,
        evidence: [],
        metadata: {},
        present: true,
        lastSeenAt: null,
        sortOrder: 1
      }

      const catalogue = {
        schemaVersion: 2,
        files: [{
          id: 'pdf-volume-1',
          path: 'Campaign/Volume 1.pdf'
        }],
        collections: [],
        entries: [{
          id: 'campaign',
          titleFr: 'Campagne',
          parts: [
            {
              id: 'campaign-volume-1',
              kind: 'compilation_campagne',
              titleFr: 'Volume 1',
              documents: [{ fileId: 'pdf-volume-1' }]
            },
            {
              id: 'campaign-adventure-1',
              kind: 'volume_aventure',
              titleFr: 'Aventure 1',
              documents: [{ fileId: 'pdf-volume-1' }]
            },
            {
              id: 'campaign-adventure-2',
              kind: 'volume_aventure',
              titleFr: 'Aventure 2',
              documents: [{ fileId: 'pdf-volume-1' }]
            }
          ]
        }]
      }

      const { service } = serviceFor({}, pnj, {
        readCatalogueSnapshot:
          jest.fn().mockResolvedValue(catalogue),
        listLibraryAssets:
          jest.fn().mockResolvedValue([volume])
      })

      await expect(
        service.libraryAssetsForScenario(
          'campaign-adventure-1'
        )
      ).resolves.toEqual([
        expect.objectContaining({
          id: 'pdf-volume-1',
          resourceTargetId: 'campaign-adventure-1',
          resourceScope: 'direct'
        })
      ])

      await expect(
        service.libraryAssetsForScenario(
          'campaign-adventure-2'
        )
      ).resolves.toEqual([
        expect.objectContaining({
          id: 'pdf-volume-1',
          resourceTargetId: 'campaign-adventure-2',
          resourceScope: 'direct'
        })
      ])
    })

    it('also follows V3 container, playable and component ownership chains', async () => {
      const { service } = serviceFor({}, pnj, {
        readCatalogueSnapshot: jest.fn().mockResolvedValue({
          schemaVersion: 3,
          containers: [{ id: 'campaign', parentId: null, titles: { fr: 'Campagne' } }],
          playableUnits: [{ id: 'chapter', parentId: 'campaign', titles: { fr: 'Chapitre' } }],
          components: [{ id: 'chapter-volume', ownerId: 'chapter', titles: { fr: 'Volume 1' } }]
        }),
        listLibraryAssets: jest.fn().mockResolvedValue([
          { id: 'chapter-pdf', filename: 'Chapitre.pdf', assetType: 'pdf', targetId: 'chapter', targetKind: 'playable', role: 'core', language: 'EN', variant: null, completeness: null, translationOf: null, associationStatus: 'confirmed', associationScore: null, evidence: [], metadata: {}, present: true, lastSeenAt: null, sortOrder: 1 },
          { id: 'volume-info', filename: 'Volume (info).pdf', assetType: 'pdf', targetId: 'chapter-volume', targetKind: 'component', role: 'information', language: 'FR', variant: null, completeness: null, translationOf: null, associationStatus: 'confirmed', associationScore: null, evidence: [], metadata: {}, present: true, lastSeenAt: null, sortOrder: 2 }
        ])
      })

      await expect(service.libraryAssetsForScenario('campaign')).resolves.toEqual(expect.arrayContaining([
        expect.objectContaining({ id: 'chapter-pdf', resourceScope: 'component', resourceTargetLabel: 'Chapitre' }),
        expect.objectContaining({ id: 'volume-info', resourceScope: 'component', resourceTargetLabel: 'Volume 1' })
      ]))
    })

    it('ignores macOS AppleDouble files and reconciles renamed Unicode paths', async () => {
      const root = await mkdtemp(join(tmpdir(), 'pf2-mj-scan-reconcile-'))
      const library = join(root, 'library')
      const dataRoot = join(root, 'data')
      const previousLibrary = process.env['PF2_LIBRARY_ROOT']
      const previousData = process.env['PF2_DATA_ROOT']

      try {
        await mkdir(join(library, 'Campagnes'), { recursive: true })
        await mkdir(dataRoot, { recursive: true })
        const diskName = 'Campagne - Blood Lords - Tome 2\uf0226 (en).pdf'
        const oldPath = 'Campagnes/Campagne - Blood Lords - Tome 2:6 (en).pdf'
        await writeFile(join(library, 'Campagnes', diskName), 'pdf')
        await writeFile(join(library, 'Campagnes', `._${diskName}`), 'appledouble')
        const catalogue = { schemaVersion: 2, files: [{ id: 'old', path: oldPath }], collections: [], entries: [] }

        process.env['PF2_LIBRARY_ROOT'] = library
        process.env['PF2_DATA_ROOT'] = dataRoot
        const { service } = serviceFor({}, pnj, { readCatalogueSnapshot: jest.fn().mockResolvedValue(catalogue) })
        const report = await service.scanLibrary() as {
          totalOnDisk: number
          summary: { added: number; removed: number; relocated: number; ignoredMetadata: number }
          pdfAliases: Record<string, string>
          newPdfs: string[]
          removed: string[]
        }

        expect(report.totalOnDisk).toBe(1)
        expect(report.summary).toMatchObject({ added: 0, removed: 0, relocated: 1, ignoredMetadata: 1 })
        expect(report.newPdfs).toEqual([])
        expect(report.removed).toEqual([])
        expect(report.pdfAliases[oldPath]).toBe(`Campagnes/${diskName}`)
      } finally {
        if (previousLibrary === undefined) delete process.env['PF2_LIBRARY_ROOT']; else process.env['PF2_LIBRARY_ROOT'] = previousLibrary
        if (previousData === undefined) delete process.env['PF2_DATA_ROOT']; else process.env['PF2_DATA_ROOT'] = previousData
        await rm(root, { recursive: true, force: true })
      }
    })

    it('persists a safe V3 reconciliation and makes the next scan clean', async () => {
      const root = await mkdtemp(join(tmpdir(), 'pf2-mj-scan-apply-'))
      const library = join(root, 'library')
      const dataRoot = join(root, 'data')
      const previousLibrary = process.env['PF2_LIBRARY_ROOT']
      const previousData = process.env['PF2_DATA_ROOT']

      try {
        await mkdir(join(library, 'Campagnes'), { recursive: true })
        await mkdir(dataRoot, { recursive: true })
        const path = 'Campagnes/PFS - S01-01 - The Absalom Initiation (en).pdf'
        await writeFile(join(library, path), 'pdf')
        let catalogue: Record<string, unknown> = {
          schemaVersion: 3,
          containers: [],
          components: [],
          playableUnits: [{ id: 'pfs-season-1-1-01', playableType: 'pfsScenario', parentId: null, number: '1-01', titles: { fr: null, original: 'The Absalom Initiation', aliases: [] } }],
          documents: [],
          reconciliation: { pending: [], relocationsApplied: [], notes: [] }
        }

        process.env['PF2_LIBRARY_ROOT'] = library
        process.env['PF2_DATA_ROOT'] = dataRoot
        const { service, persistence } = serviceFor({}, pnj, {
          readCatalogueSnapshot: jest.fn().mockImplementation(async () => structuredClone(catalogue)),
          replaceCatalogueSnapshot: jest.fn().mockImplementation(async (next) => { catalogue = structuredClone(next) })
        })
        const applied = await service.scanLibrary(true) as { summary: { added: number; removed: number }; sync: { inventoried: number; review: number } }
        expect(applied.summary).toMatchObject({ added: 0, removed: 0 })
        expect(applied.sync).toMatchObject({ inventoried: 1, review: 0 })
        expect(persistence.replaceCatalogueSnapshot).toHaveBeenCalled()
        expect((catalogue.documents as Array<{ path: string; targetId: string; association: { status: string } }>)).toEqual([expect.objectContaining({ path, targetId: 'pfs-season-1-1-01', association: expect.objectContaining({ status: 'confirmed' }) })])
      } finally {
        if (previousLibrary === undefined) delete process.env['PF2_LIBRARY_ROOT']; else process.env['PF2_LIBRARY_ROOT'] = previousLibrary
        if (previousData === undefined) delete process.env['PF2_DATA_ROOT']; else process.env['PF2_DATA_ROOT'] = previousData
        await rm(root, { recursive: true, force: true })
      }
    })

    it('associates a translated Extinction Curse PDF to its volume, not the parent campaign', async () => {
      const root = await mkdtemp(join(tmpdir(), 'pf2-mj-translation-volume-'))
      const library = join(root, 'library')
      const previousLibrary = process.env['PF2_LIBRARY_ROOT']
      try {
        const directory = 'Campagnes/Campagnes longues/Extinction Curse/Episodes/01 - The Show Must Go On/Documents'
        const original = `${directory}/Campagne - Extinction Curse - Tome 1\uf0226 - The Show Must Go On (en).pdf`
        const translation = `${directory}/Campagne - Extinction Curse - Tome 1_6 - The Show Must Go On (en) - trad.pdf`
        await mkdir(join(library, directory), { recursive: true })
        await writeFile(join(library, original), 'original pdf placeholder')
        await writeFile(join(library, translation), 'translation pdf placeholder')
        let catalogue: Record<string, unknown> = {
          schemaVersion: 2,
          files: [{
            id: 'original-volume-1', path: original,
            association: { status: 'associé', campaignId: 'extinction-curse', itemId: 'extinction-curse-volume-1', confidence: 'confirmée' }
          }],
          collections: [],
          entries: [{
            id: 'extinction-curse', kind: 'campaign', titleOriginal: 'Extinction Curse',
            parts: [{ id: 'extinction-curse-volume-1', kind: 'volume_aventure', titleOriginal: 'The Show Must Go On', number: 1 }]
          }]
        }
        process.env['PF2_LIBRARY_ROOT'] = library
        const { service } = serviceFor({}, pnj, {
          readCatalogueSnapshot: jest.fn().mockImplementation(async () => structuredClone(catalogue)),
          replaceCatalogueSnapshot: jest.fn().mockImplementation(async (next: Record<string, unknown>) => { catalogue = structuredClone(next) })
        })
        const result = await service.scanLibrary(true) as { sync: { inventoried: number } }
        expect(result.sync.inventoried).toBe(1)
        const added = (catalogue.files as Array<Record<string, unknown>>).find(file => file.path === translation)
        expect(added).toEqual(expect.objectContaining({
          translationVariant: true,
          translationOf: 'original-volume-1',
          association: expect.objectContaining({
            itemId: 'extinction-curse-volume-1',
            campaignId: 'extinction-curse',
            confidence: 'confirmé'
          })
        }))
        // Re-running a scan must not duplicate or reassign the translation.
        const second = await service.scanLibrary(true) as { sync: { inventoried: number } }
        expect(second.sync.inventoried).toBe(0)
        expect((catalogue.files as Array<Record<string, unknown>>).filter(file => file.path === translation)).toHaveLength(1)
      } finally {
        if (previousLibrary === undefined) delete process.env['PF2_LIBRARY_ROOT']
        else process.env['PF2_LIBRARY_ROOT'] = previousLibrary
        await rm(root, { recursive: true, force: true })
      }
    })

    it('inherits the original target for a V3 translation even when both PDFs are discovered together', async () => {
      const root = await mkdtemp(join(tmpdir(), 'pf2-mj-v3-translation-'))
      const library = join(root, 'library')
      const previousLibrary = process.env['PF2_LIBRARY_ROOT']
      try {
        const directory = 'Campagnes/Extinction Curse'
        const original = `${directory}/The Show Must Go On (en).pdf`
        const translation = `${directory}/The Show Must Go On (en) - trad.pdf`
        await mkdir(join(library, directory), { recursive: true })
        await writeFile(join(library, original), 'original')
        await writeFile(join(library, translation), 'translation')
        let catalogue: Record<string, unknown> = {
          schemaVersion: 3,
          containers: [{ id: 'extinction-curse', containerType: 'campaign', titles: { fr: 'Sentence d’Extinction', original: 'Extinction Curse' } }],
          playableUnits: [{ id: 'extinction-curse-volume-1', parentId: 'extinction-curse', titles: { fr: 'Le spectacle doit continuer', original: 'The Show Must Go On' } }],
          components: [],
          documents: [],
          reconciliation: { pending: [], relocationsApplied: [] }
        }
        process.env['PF2_LIBRARY_ROOT'] = library
        const { service } = serviceFor({}, pnj, {
          readCatalogueSnapshot: jest.fn().mockImplementation(async () => structuredClone(catalogue)),
          replaceCatalogueSnapshot: jest.fn().mockImplementation(async (next: Record<string, unknown>) => { catalogue = structuredClone(next) })
        })
        const scan = await service.scanLibrary(true) as { sync: { inventoried: number } }
        expect(scan.sync.inventoried).toBe(2)
        const docs = catalogue.documents as Array<Record<string, unknown>>
        const source = docs.find(item => item.path === original)
        const translated = docs.find(item => item.path === translation)
        expect(source?.targetId).toBe('extinction-curse-volume-1')
        expect(translated).toEqual(expect.objectContaining({
          targetId: 'extinction-curse-volume-1',
          translationOf: source?.id,
          variant: 'translationUnofficial'
        }))
      } finally {
        if (previousLibrary === undefined) delete process.env['PF2_LIBRARY_ROOT']
        else process.env['PF2_LIBRARY_ROOT'] = previousLibrary
        await rm(root, { recursive: true, force: true })
      }
    })

    it('detects a newly added translation and its unique original PDF', async () => {
      const root = await mkdtemp(join(tmpdir(), 'pf2-mj-scan-translation-'))
      const library = join(root, 'library')
      const previousLibrary = process.env['PF2_LIBRARY_ROOT']
      try {
        await mkdir(join(library, 'PFS'), { recursive: true })
        const original = 'PFS/PFS - S01-01 - The Absalom Initiation (en).pdf'
        const translation = 'PFS/PFS - S01-01 - The Absalom Initiation (en) - trad.pdf'
        await writeFile(join(library, original), 'pdf')
        await writeFile(join(library, translation), 'pdf')
        process.env['PF2_LIBRARY_ROOT'] = library
        const catalogue = { schemaVersion: 2, files: [], collections: [], entries: [{ id: 'pfs-s01-01', kind: 'pfs-scenario', titleOriginal: 'The Absalom Initiation', aliases: [], number: '1-01', collectionId: null, parts: [] }] }
        const { service } = serviceFor({}, pnj, { readCatalogueSnapshot: jest.fn().mockResolvedValue(catalogue) })
        const report = await service.scanLibrary() as { summary: { translations: number; translationsCertain: number }; translations: Array<{ path: string; originalPath: string | null; association: string }> }
        expect(report.summary).toMatchObject({ translations: 1, translationsCertain: 1 })
        expect(report.translations).toEqual([{ path: translation, originalPath: original, association: 'certaine' }])
      } finally {
        if (previousLibrary === undefined) delete process.env['PF2_LIBRARY_ROOT']; else process.env['PF2_LIBRARY_ROOT'] = previousLibrary
        await rm(root, { recursive: true, force: true })
      }
    })

    it('detects info PDFs, resource ZIPs and campaign inheritance targets', async () => {
      const root = await mkdtemp(join(tmpdir(), 'pf2-mj-scan-'))
      const library = join(root, 'library')
      const dataRoot = join(root, 'data')
      const previousLibrary = process.env['PF2_LIBRARY_ROOT']
      const previousData = process.env['PF2_DATA_ROOT']

      try {
        await mkdir(join(library, 'Campagnes'), { recursive: true })
        await mkdir(join(library, 'PFS'), { recursive: true })
        await mkdir(dataRoot, { recursive: true })
        await writeFile(join(library, 'Campagnes', "Campagne - L'Âge des Cendres (ressources).zip"), 'zip')
        await writeFile(join(library, 'PFS', 'PFS 1-01 (ressources).zip'), 'zip')
        await writeFile(join(library, 'PFS', 'PFS 1-01 (info).pdf'), 'pdf')
        const catalogue = {
          schemaVersion: 2, files: [], collections: [], entries: [
            { id: 'age-of-ashes', kind: 'campaign', titleFr: 'L’Âge des Cendres', titleOriginal: 'Age of Ashes', aliases: [], collectionId: null, parts: [{ id: 'age-of-ashes-volume-1', kind: 'volume_aventure', titleFr: 'La Colline du chevalier infernal', sequence: 1 }] },
            { id: 'pfs-season-1-1-01', kind: 'pfs-scenario', titleFr: null, titleOriginal: 'The Absalom Initiation', aliases: [], number: '1-01', collectionId: 'pfs-season-1', parts: [] }
          ]
        }

        process.env['PF2_LIBRARY_ROOT'] = library
        process.env['PF2_DATA_ROOT'] = dataRoot
        const { service } = serviceFor({}, pnj, { readCatalogueSnapshot: jest.fn().mockResolvedValue(catalogue) })
        const report = await service.scanLibrary() as {
          summary: { information: number; zips: number }
          addedInformationPdfs: string[]
          resourceInventory: { bundles: Array<{ targetId: string | null; scope: string; associationStatus: string }> }
        }

        expect(report.summary).toMatchObject({ information: 1, zips: 2 })
        expect(report.addedInformationPdfs).toEqual(['PFS/PFS 1-01 (info).pdf'])
        expect(report.resourceInventory.bundles).toEqual(expect.arrayContaining([
          expect.objectContaining({ targetId: 'age-of-ashes', scope: 'descendants', associationStatus: 'confirmed' }),
          expect.objectContaining({ targetId: 'pfs-season-1-1-01', scope: 'exact', associationStatus: 'confirmed' })
        ]))
      } finally {
        if (previousLibrary === undefined) delete process.env['PF2_LIBRARY_ROOT']; else process.env['PF2_LIBRARY_ROOT'] = previousLibrary
        if (previousData === undefined) delete process.env['PF2_DATA_ROOT']; else process.env['PF2_DATA_ROOT'] = previousData
        await rm(root, { recursive: true, force: true })
      }
    })
  })
})
