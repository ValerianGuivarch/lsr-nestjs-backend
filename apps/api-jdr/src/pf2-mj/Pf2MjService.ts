import { Injectable } from '@nestjs/common'
import { lookup } from 'node:dns/promises'
import { createReadStream, existsSync } from 'node:fs'
import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { basename, relative, resolve, sep } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { LibraryAsset, Pf2PersistenceService, type CampaignPlayableComponentsScenario, type PlayableComponent, type PlayableComponentContinuityMode } from '../pf2-storage/Pf2PersistenceService'
import { FoundryNpcSummary, FoundryRelayService } from '../foundry/FoundryRelayService'

const referenceFiles = {
  pnj: 'pf2_personnages.json',
  factions: 'pf2_factions.json',
  lieux: 'pf2_lieux.json',
  regions: 'pf2_regions.json',
  evenements: 'pf2_evenements.json'
} as const

export type ReferenceKind = keyof typeof referenceFiles
export type ResumeActorReference = { uuid: string; name: string }

export type PlayableComponentsImport = { scenarioId: string; playableComponents: PlayableComponent[] }

type MapSourcePoint = { sourceKey: string; fid: number; kind: 'city' | 'location'; label: string; type: string; icon: string; minZoom: number; coordinates: Array<[number, number]>; sourceUrl?: string }
type MapVisibilityOverride = { sourceKey: string; category: string; label: string; sourceFid: number | null; visibility: 'visible' | 'hidden'; publicLabel: string; publicText: string; mjText: string; important: boolean; updatedAt: string }
const MAP_AUTO_VISIBLE_CATEGORIES = ['continents', 'deserts', 'forests', 'hills', 'ice', 'land', 'mountains', 'nations', 'provinces', 'regions', 'rivers', 'roads', 'subregions', 'swamps', 'waters'] as const

export type CampaignPlayableComponentsImport = { campaignId: string; description?: string; scenarios: CampaignPlayableComponentsScenario[] }

export type ResourceBundleRecord = {
  id: string
  filename: string
  path: string
  targetId: string | null
  scope: 'exact' | 'descendants'
  presence: 'present'
  associationStatus: 'confirmed' | 'review' | 'unassociated'
  associationScore: number | null
  evidence: string[]
}

export type ResourceBundleInventory = {
  schemaVersion: 1
  inventoryKnown: true
  scannedAt: string
  totalOnDisk: number
  bundles: ResourceBundleRecord[]
}

export type ScenarioLibraryAsset = LibraryAsset & {
  /** The asset remains attached to this catalogue record; it is not copied to its parent. */
  resourceTargetId: string
  resourceScope: 'direct' | 'component'
  resourceTargetLabel: string | null
  libraryCategory: string | null
}

type ScanTarget = {
  id: string
  kind: 'container' | 'playable' | 'component'
  isCampaign: boolean
  parentId: string | null
  labels: string[]
  numbers: string[]
}

type ScanCatalogue = {
  schemaVersion?: unknown
  documents?: Array<{
    id?: unknown
    filename?: unknown
    path?: unknown
    targetId?: unknown
    targetKind?: unknown
    role?: unknown
    libraryCategory?: unknown
    isInformationFallback?: unknown
    association?: { status?: unknown; confidence?: unknown; evidence?: unknown }
  }>
  containers?: Array<{
    id?: unknown
    containerType?: unknown
    parentId?: unknown
    titles?: { fr?: unknown; original?: unknown; aliases?: unknown }
    season?: unknown
  }>
  playableUnits?: Array<{
    id?: unknown
    playableType?: unknown
    parentId?: unknown
    titles?: { fr?: unknown; original?: unknown; aliases?: unknown }
    number?: unknown
  }>
  components?: Array<{
    id?: unknown
    componentType?: unknown
    ownerId?: unknown
    titles?: { fr?: unknown; original?: unknown; aliases?: unknown }
    number?: unknown
  }>
  reconciliation?: { pending?: unknown; relocationsApplied?: unknown; notes?: unknown }
  files?: Array<{ id?: unknown; path?: unknown; filename?: unknown; sha256?: unknown; bytes?: unknown; metadata?: unknown }>
  entries?: Array<{
    id?: unknown
    kind?: unknown
    titleFr?: unknown
    titleOriginal?: unknown
    aliases?: unknown
    number?: unknown
    collectionId?: unknown
    parts?: Array<{
      id?: unknown
      kind?: unknown
      titleFr?: unknown
      titleOriginal?: unknown
      number?: unknown
      sequence?: unknown
      documents?: Array<{ fileId?: unknown }>
    }>
    documents?: Array<{ fileId?: unknown }>
  }>
  collections?: Array<{
    id?: unknown
    kind?: unknown
    titleFr?: unknown
    titleOriginal?: unknown
    parentId?: unknown
    season?: unknown
  }>
}

const MAX_PORTRAIT_BYTES = 10 * 1024 * 1024
const PORTRAIT_INPUT_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])

@Injectable()
export class Pf2MjService {
  // The repository sits in ~/IdeaProjects/lsr-nestjs-backend locally, so this resolves to ~/PF2/MJ.
  private readonly libraryRoot = resolve(process.env['PF2_LIBRARY_ROOT'] ?? '../../PF2/MJ')
  private readonly foundryAssetsRoot = resolve(process.env['FOUNDRY_ASSETS_ROOT'] ?? '../../FoundryVTT/Data/assets/l7r')
  private readonly foundryPortraitRoot = resolve(this.foundryAssetsRoot, 'portraits', 'pnj')
  private readonly foundryPortraitPrefix = 'assets/l7r/portraits/pnj'
  private readonly mapSourceCataloguePath = process.env['GOLARION_MAP_SOURCE_CATALOGUE_PATH']
    ? resolve(process.env['GOLARION_MAP_SOURCE_CATALOGUE_PATH'])
    : [
        resolve(process.cwd(), 'apps/web-golarion-map/resources/map-source-points.json'),
        resolve(process.cwd(), '../../apps/web-golarion-map/resources/map-source-points.json'),
      ].find(path => existsSync(path)) ?? resolve(process.cwd(), 'apps/web-golarion-map/resources/map-source-points.json')
  private readonly mapSearchIndexPath = process.env['GOLARION_MAP_SEARCH_INDEX_PATH']
    ? resolve(process.env['GOLARION_MAP_SEARCH_INDEX_PATH'])
    : [
        resolve(process.cwd(), 'apps/web-golarion-map/resources/map-search-index.json'),
        resolve(process.cwd(), '../../apps/web-golarion-map/resources/map-search-index.json'),
      ].find(path => existsSync(path)) ?? resolve(process.cwd(), 'apps/web-golarion-map/resources/map-search-index.json')
  private mapSourceCatalogueCache: MapSourcePoint[] | null = null
  private mapSearchIndexCache: Array<{ category: string; entries: Array<Record<string, unknown>> }> | null = null
  constructor(private readonly persistence: Pf2PersistenceService, private readonly foundry: FoundryRelayService) {}

  /** Serialize modifications to prevent simultaneous votes and edits from overwriting each other. */
  private rulesWriteQueue: Promise<void> = Promise.resolve()

  private async exclusiveRulesWrite<T>(fn: () => Promise<T>): Promise<T> {
    const previous = this.rulesWriteQueue
    let release!: () => void
    this.rulesWriteQueue = new Promise<void>((resolve) => { release = resolve })
    await previous
    try { return await fn() }
    finally { release() }
  }

  /** Aide-mémoire indépendant du catalogue et des campagnes. */
  async rulesAide(): Promise<Record<string, unknown>> {
    return (await this.persistence.getRecord('rules-aide', 'pf2-rules')) ?? {
      id: 'pf2-rules', nom: 'Aide-mémoire des règles', chatgptUrl: '', entries: []
    }
  }

  async saveRulesAide(input: unknown): Promise<Record<string, unknown>> {
    return this.exclusiveRulesWrite(async () => {
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Données des règles invalides.')
      const body = input as Record<string, unknown>
      const url = typeof body.chatgptUrl === 'string' ? body.chatgptUrl.trim() : ''
      if (url && !/^https:\/\/(?:chatgpt\.com|chat\.openai\.com)\//i.test(url)) throw new Error('Le lien doit pointer vers ChatGPT.')
      if (!Array.isArray(body.entries) || body.entries.length > 300) throw new Error('Liste de fiches invalide (300 maximum).')
      const previous = await this.rulesAide()
      const previousById = new Map((Array.isArray(previous.entries) ? previous.entries : []).map((raw: unknown) => {
        const value = raw as Record<string, unknown>
        return [String(value.id), value] as const
      }))
      const ids = new Set<string>()
      const entries = body.entries.map((raw: unknown) => {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Fiche invalide.')
        const v = raw as Record<string, unknown>
        const id = typeof v.id === 'string' ? v.id.trim() : ''
        const title = typeof v.title === 'string' ? v.title.trim() : ''
        const category = typeof v.category === 'string' ? v.category.trim() : ''
        const summary = typeof v.summary === 'string' ? v.summary.trim() : ''
        const details = typeof v.details === 'string' ? v.details.trim() : ''
        const examples = typeof v.examples === 'string' ? v.examples.trim() : ''
        const foundry = typeof v.foundry === 'string' ? v.foundry.trim() : ''
        const sourceUrl = typeof v.sourceUrl === 'string' ? v.sourceUrl.trim() : ''
        const origin = v.origin
        if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(id) || ids.has(id) || !title || title.length > 140 || !category || category.length > 80 || summary.length > 2000 || details.length > 16000 || examples.length > 12000 || foundry.length > 12000 || (origin !== 'official' && origin !== 'house' && origin !== 'open') || (sourceUrl && !/^https:\/\//i.test(sourceUrl))) throw new Error('Contenu de fiche invalide.')
        ids.add(id)
        const old = previousById.get(id)
        // Reset only for a substantive explanatory rewrite; typo/whitespace/metadata updates preserve feedback.
        const substantiveChange = old && (['summary', 'details', 'examples', 'foundry'] as const).some((key) => {
          const before = typeof old[key] === 'string' ? String(old[key]) : ''
          const after = ({ summary, details, examples, foundry } as Record<string, string>)[key]
          const normalized = (text: string) => text.replace(/\s+/g, ' ').trim()
          const a = normalized(before), b = normalized(after)
          if (a === b) return false
          const words = (text: string) => text.split(/\s+/).filter(Boolean)
          const wa = words(a), wb = words(b)
          // Changes to a single short word or punctuation are not a real rewrite.
          if (Math.abs(wa.length - wb.length) >= 3) return true
          let differences = Math.abs(wa.length - wb.length)
          for (let index = 0; index < Math.min(wa.length, wb.length); index++) if (wa[index] !== wb[index]) differences++
          return differences >= 3 || (Math.max(a.length, b.length) >= 30 && Math.abs(a.length - b.length) >= 30)
        })
        const count = (v: unknown) => Number.isSafeInteger(v) && (v as number) >= 0 ? v as number : 0
        return {
          id, title, category, summary, details, examples, foundry, sourceUrl, origin,
          votesUp: !old || substantiveChange ? 0 : count(old.votesUp),
          votesDown: !old || substantiveChange ? 0 : count(old.votesDown)
        }
      })
      const record = { id: 'pf2-rules', nom: 'Aide-mémoire des règles', chatgptUrl: url, entries }
      await this.persistence.saveRecord('rules-aide', record)
      return record
    })
  }

  async voteRulesAide(id: string, vote: unknown): Promise<Record<string, unknown>> {
    return this.exclusiveRulesWrite(async () => {
      if (!['up', 'down'].includes(String(vote))) throw new Error('Vote invalide.')
      const record = await this.rulesAide()
      const entries = Array.isArray(record.entries) ? record.entries.map((raw) => ({ ...(raw as Record<string, unknown>) })) : []
      const entry = entries.find((item) => item.id === id)
      if (!entry) throw new Error('Fiche introuvable.')
      const key = vote === 'up' ? 'votesUp' : 'votesDown'
      const prior = Number.isSafeInteger(entry[key]) && Number(entry[key]) >= 0 ? Number(entry[key]) : 0
      entry[key] = prior + 1
      const next = { ...record, entries }
      await this.persistence.saveRecord('rules-aide', next)
      return next
    })
  }


  isReferenceKind(value: string): value is ReferenceKind {
    return value in referenceFiles
  }

  async readReference(kind: ReferenceKind, includeExcluded = false): Promise<Record<string, unknown>[]> {
    const items = await this.persistence.readReference(kind, { includeExcluded })
    // Les anciennes données pouvaient contenir `image: https://…` ou
    // `portrait: https://…`. Elles ne doivent plus jamais sortir vers le
    // navigateur : un portrait PF2 est désormais obligatoirement un asset
    // Foundry local. Le script de migration peut ensuite matérialiser les
    // sources distantes dans ce dossier sans exposition CORS.
    return kind === 'pnj' ? items.map((item) => this.normalizePnjRecord(item)) : items
  }

  async catalogue(): Promise<Record<string, unknown>> {
    return this.persistence.readCatalogueSnapshot()
  }

  async playableComponentsForScenario(scenarioId: string): Promise<PlayableComponent[]> {
    const entry = await this.persistence.getCatalogueEntity(scenarioId)
    if (!entry) throw new Error(`Scénario introuvable : ${scenarioId}.`)
    return this.validatePlayableComponents(entry.playableComponents ?? [])
  }

  async replacePlayableComponents(scenarioId: string, body: unknown): Promise<{ scenarioId: string; playableComponents: PlayableComponent[] }> {
    const payload = this.asObject(body)
    const playableComponents = this.validatePlayableComponents(payload.playableComponents)
    await this.persistence.replacePlayableComponents(scenarioId, playableComponents)
    return { scenarioId, playableComponents }
  }

  async importPlayableComponents(body: unknown): Promise<{ scenarioId: string; playableComponents: PlayableComponent[] }> {
    const payload = this.asObject(body)
    const scenarioId = this.requiredString(payload.scenarioId, 'scenarioId')
    return this.replacePlayableComponents(scenarioId, payload)
  }

  async campaignPlayableComponents(campaignId: string): Promise<Record<string, unknown>> {
    const entries = await this.persistence.listCatalogueEntries()
    const campaign = entries.find((entry) => entry.id === campaignId && entry.kind === 'campaign')
    if (!campaign) throw new Error(`Campagne introuvable : ${campaignId}.`)
    const scenarios = entries
      .filter((entry) => entry.collectionId === campaignId && entry.kind !== 'campaign')
      .map((entry) => ({
        scenarioId: String(entry.id),
        title: typeof entry.titleFr === 'string' && entry.titleFr.trim() ? entry.titleFr : typeof entry.titleOriginal === 'string' ? entry.titleOriginal : String(entry.id),
        playableComponents: this.validatePlayableComponents(entry.playableComponents ?? [])
      }))
    const scenarioIds = new Set(scenarios.map((scenario) => scenario.scenarioId))
    const playablePartKinds = new Set(['volume_aventure', 'aventure_autonome', 'one_shot', 'aventure_communautaire'])
    for (const rawPart of Array.isArray(campaign.parts) ? campaign.parts : []) {
      const part = this.asObject(rawPart)
      const scenarioId = typeof part.id === 'string' ? part.id.trim() : ''
      if (!scenarioId || scenarioIds.has(scenarioId) || !playablePartKinds.has(String(part.kind ?? ''))) continue
      scenarios.push({
        scenarioId,
        title: typeof part.titleFr === 'string' && part.titleFr.trim() ? part.titleFr : typeof part.titleOriginal === 'string' ? part.titleOriginal : scenarioId,
        playableComponents: this.validatePlayableComponents(part.playableComponents ?? [])
      })
      scenarioIds.add(scenarioId)
    }
    const ownComponents = this.validatePlayableComponents(campaign.playableComponents ?? [])
    return {
      campaignId,
      totalScenarios: scenarios.length,
      documentedScenarios: scenarios.filter((scenario) => scenario.playableComponents.length > 0).length,
      totalComponents: ownComponents.length + scenarios.reduce((total, scenario) => total + scenario.playableComponents.length, 0),
      playableComponents: ownComponents,
      scenarios
    }
  }

  async importCampaignPlayableComponents(body: unknown): Promise<CampaignPlayableComponentsImport> {
    const payload = this.asObject(body)
    const campaignId = this.requiredString(payload.campaignId, 'campaignId')
    const campaign = await this.persistence.getCatalogueEntity(campaignId)
    if (!campaign || campaign.kind !== 'campaign') throw new Error(`Campagne introuvable : ${campaignId}.`)
    if (!Array.isArray(payload.scenarios)) throw new Error('scenarios doit être un tableau.')
    const description = payload.description === undefined ? undefined : this.requiredString(payload.description, 'description')
    const knownPartIds = new Set((Array.isArray(campaign.parts) ? campaign.parts : []).map((part) => this.asObject(part).id).filter((id): id is string => typeof id === 'string' && Boolean(id)))
    const seen = new Set<string>()
    const scenarios = payload.scenarios.map((raw, index): CampaignPlayableComponentsScenario => {
      const item = this.asObject(raw)
      const scenarioId = this.requiredString(item.scenarioId, `scenarios[${index}].scenarioId`)
      if (!knownPartIds.has(scenarioId)) throw new Error(`Sous-scénario inconnu pour cette campagne : ${scenarioId}.`)
      if (seen.has(scenarioId)) throw new Error(`Sous-scénario dupliqué : ${scenarioId}.`)
      seen.add(scenarioId)
      return {
        scenarioId,
        description: this.requiredString(item.description, `scenarios[${index}].description`),
        playableComponents: this.validatePlayableComponents(item.playableComponents)
      }
    })
    await this.persistence.replaceCampaignPlayableComponents(campaignId, scenarios, description)
    return { campaignId, ...(description === undefined ? {} : { description }), scenarios }
  }

  async geography(includeExcluded = false): Promise<Record<string, unknown>> {
    const [lieux, regions, config] = await Promise.all([
      this.persistence.readReference('lieux', { includeExcluded }),
      this.persistence.readReference('regions', { includeExcluded }),
      this.persistence.readGeographyConfig()
    ])
    return { schemaVersion: 1, lieux, regions, aliases: this.asObject(config.aliases), parents: this.asObject(config.parents) }
  }

  // Shared, georeferenced overlay calibration: the public API only reads these corners.
  // Edits are exposed in the MJ map UI, not the PJ map.
  private readonly defaultAbsalomCorners: Array<[number, number]> = [
    [-0.301, 30.935], [-0.185, 30.935], [-0.185, 30.782], [-0.301, 30.782],
  ]

  async absalomOverlay(): Promise<{ corners: Array<[number, number]>; hideLabels: boolean }> {
    const data = await this.persistence.readAbsalomOverlay()
    const corners = data?.corners
    if (!Array.isArray(corners) || corners.length !== 4) {
      return { corners: this.defaultAbsalomCorners, hideLabels: true }
    }
    return { corners: corners as Array<[number, number]>, hideLabels: data?.hideLabels !== false }
  }

  async saveAbsalomOverlay(input: unknown): Promise<{ corners: Array<[number, number]>; hideLabels: boolean }> {
    const data = this.asObject(input)
    if (!Array.isArray(data.corners) || data.corners.length !== 4) throw new Error('Quatre coins sont requis.')
    const corners = data.corners.map((pair: unknown): [number, number] => {
      if (!Array.isArray(pair) || pair.length !== 2 || pair.some(v => typeof v !== 'number' || !Number.isFinite(v))) {
        throw new Error('Coordonnées invalides.')
      }
      const [lng, lat] = pair as number[]
      if (lng < -180 || lng > 180 || lat < -85 || lat > 85) throw new Error('Coordonnées hors de la carte.')
      return [lng, lat]
    })
    const [nw, ne, se, sw] = corners
    if (!(nw[0] < ne[0] && sw[0] < se[0] && nw[1] > sw[1] && ne[1] > se[1])) throw new Error('Les coins doivent former un plan nord-ouest à sud-est.')
    if (ne[0] - nw[0] > 3 || nw[1] - sw[1] > 3 || ne[0] - nw[0] < 0.0001 || nw[1] - sw[1] < 0.0001) throw new Error('Dimensions du plan invalides.')
    const result = { corners, hideLabels: data.hideLabels !== false }
    await this.persistence.saveAbsalomOverlay(result)
    return result
  }

  // Separate from Absalom: each town has its own persisted four-corner calibration.
  private readonly defaultPointesableCorners: Array<[number, number]> = [
    [-27.1835, 44.115], [-27.1445, 44.115], [-27.1445, 44.079], [-27.1835, 44.079],
  ]

  async pointesableOverlay(): Promise<{ corners: Array<[number, number]>; hideLabels: boolean }> {
    const data = await this.persistence.readPointesableOverlay()
    const corners = data?.corners
    if (!Array.isArray(corners) || corners.length !== 4) {
      return { corners: this.defaultPointesableCorners, hideLabels: true }
    }
    return { corners: corners as Array<[number, number]>, hideLabels: data?.hideLabels !== false }
  }

  async savePointesableOverlay(input: unknown): Promise<{ corners: Array<[number, number]>; hideLabels: boolean }> {
    const data = this.asObject(input)
    if (!Array.isArray(data.corners) || data.corners.length !== 4) throw new Error('Quatre coins sont requis.')
    const corners = data.corners.map((pair: unknown): [number, number] => {
      if (!Array.isArray(pair) || pair.length !== 2 || pair.some(v => typeof v !== 'number' || !Number.isFinite(v))) {
        throw new Error('Coordonnées invalides.')
      }
      const [lng, lat] = pair as number[]
      if (lng < -180 || lng > 180 || lat < -85 || lat > 85) throw new Error('Coordonnées hors de la carte.')
      return [lng, lat]
    })
    const [nw, ne, se, sw] = corners
    if (!(nw[0] < ne[0] && sw[0] < se[0] && nw[1] > sw[1] && ne[1] > se[1])) {
      throw new Error('Les coins doivent former un plan nord-ouest à sud-est.')
    }
    if (ne[0] - nw[0] > 0.5 || nw[1] - sw[1] > 0.5 || ne[0] - nw[0] < 0.0001 || nw[1] - sw[1] < 0.0001) {
      throw new Error('Dimensions du plan de Pointe-Sable invalides.')
    }
    const centerLng = corners.reduce((n, pair) => n + pair[0], 0) / 4
    const centerLat = corners.reduce((n, pair) => n + pair[1], 0) / 4
    if (Math.abs(centerLng + 27.164) > 0.7 || Math.abs(centerLat - 44.097) > 0.5) {
      throw new Error('Le calage doit rester à proximité de Pointe-Sable.')
    }
    const result = { corners, hideLabels: data.hideLabels !== false }
    await this.persistence.savePointesableOverlay(result)
    return result
  }

  // PJ may star/unstar only an already published item; cannot create, reveal,
  // rename, or edit locations. Shared favorites remain in the canonical data.
  async setPublicMapFavorite(body: unknown): Promise<{ important: boolean }> {
    const input = this.asObject(body)
    if (typeof input.important !== 'boolean') throw new Error('Valeur favori invalide.')
    const important = input.important
    if (input.kind === 'place') {
      const id = typeof input.id === 'string' ? input.id.trim() : ''
      if (!id || id.length > 180) throw new Error('Lieu invalide.')
      await this.persistence.updatePublishedPlaceFavorite(id, important)
      return { important }
    }
    const overrides = await this.persistence.listMapVisibilityOverrides()
    if (input.kind === 'source') {
      const fid = input.fid
      if (typeof fid !== 'number' || !Number.isInteger(fid)) throw new Error('Identifiant source invalide.')
      const points = await this.publicMapSourcePoints()
      const found = points.find(point => point.fid === fid)
      if (!found) throw new Error('Ce lieu n’est pas visible par les joueurs.')
      const canonical = (await this.mapSourcePoints()).find(point => point.fid === fid)
      if (!canonical) throw new Error('Lieu cartographique introuvable.')
      const previous = overrides.find(item => item.sourceKey === canonical.sourceKey)
      await this.persistence.upsertMapVisibilityOverride({
        sourceKey: canonical.sourceKey, sourceFid: fid, category: 'locations', label: canonical.label,
        visibility: 'visible', important,
        publicLabel: previous?.publicLabel ?? '', publicText: previous?.publicText ?? '',
        mjText: previous?.mjText ?? '',
      })
      return { important }
    }
    if (input.kind === 'label') {
      const category = typeof input.category === 'string' ? input.category : ''
      const label = typeof input.label === 'string' ? input.label : ''
      if (!category || category.length > 50 || !label || label.length > 200) throw new Error('Libellé invalide.')
      const previous = overrides.find(item => item.category === category && item.label === label && item.visibility === 'visible')
      if (!previous || category === 'locations') throw new Error('Ce libellé n’est pas publié.')
      await this.persistence.upsertMapVisibilityOverride({ ...previous, important })
      return { important }
    }
    throw new Error('Type de lieu invalide.')
  }

  private questNames(input: unknown, fallback?: unknown): string[] {
    const raw: unknown[] = Array.isArray(input) ? input
      : typeof fallback === 'string' && fallback.trim() ? [fallback] : []
    if (raw.length > 30 || raw.some(item => typeof item !== 'string' || item.trim().length > 180)) {
      throw new Error('Liste de quêtes invalide (30 quêtes maximum, 180 caractères par nom).')
    }
    return [...new Set(raw.map(item => String(item).trim()).filter(Boolean))]
  }

  async createQuestSite(body: unknown): Promise<{ id: string; name: string; questName: string; questNames: string[] }> {
    const input = this.asObject(body)
    const name = typeof input.name === 'string' ? input.name.trim() : ''
    const questNames = this.questNames(input.questNames, input.questName)
    const questIds = Array.isArray(input.questIds) && input.questIds.every(v => typeof v === 'string')
      ? input.questIds as string[] : []
    if (!name || name.length > 140 || (!questNames.length && !questIds.length)) {
      throw new Error('Nom de lieu et au moins une quête obligatoires.')
    }
    if (questIds.length > 30 || new Set(questIds).size !== questIds.length) {
      throw new Error('30 associations Discord maximum, sans doublon.')
    }
    await this.assertSelectedDiscordQuests(questIds)
    const latitude = input.latitude, longitude = input.longitude
    if (typeof latitude !== 'number' || !Number.isFinite(latitude) || latitude < -90 || latitude > 90
      || typeof longitude !== 'number' || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      throw new Error('Coordonnées invalides.')
    }
    const id = 'quest-' + randomUUID()
    await this.persistence.saveRecord('lieu', {
      id, nom: name, type: 'Lieu de quête', statut: 'Actif',
      map_kind: 'quest', map_quest_name: questNames[0] ?? '', map_quest_names: questNames,
      map_visible: true, map_important: false,
      map_latitude: latitude, map_longitude: longitude,
      map_icon: 'pin', map_text: '',
    })
    if (questIds.length) await this.persistence.setMapQuestLinks(id, questIds)
    return { id, name, questName: questNames[0] ?? '', questNames }
  }

  async manageQuestSite(id: string, body: unknown): Promise<{ id: string; action: string }> {
    if (!id || id.length > 180) throw new Error('Identifiant invalide.')
    const input = this.asObject(body)
    if (input.action !== 'convert' && input.action !== 'delete' && input.action !== 'set-quests') throw new Error('Action inconnue.')
    const questNames = input.action === 'set-quests' ? this.questNames(input.questNames) : undefined
    if (input.action === 'set-quests' && !questNames?.length) throw new Error('Un lieu de quête doit avoir au moins une quête.')
    await this.persistence.manageQuestPlace(id, input.action, questNames)
    return { id, action: input.action }
  }

  async discordQuestCatalogue() {
    return this.persistence.listDiscordQuests()
  }

  async setQuestSiteLinks(id: string, body: unknown): Promise<{ id: string; questIds: string[] }> {
    const input = this.asObject(body)
    if (!Array.isArray(input.questIds) || input.questIds.some(value => typeof value !== 'string')) {
      throw new Error('Sélectionne des quêtes du forum Discord.')
    }
    const questIds = input.questIds as string[]
    await this.persistence.setMapQuestLinks(id, questIds)
    return { id, questIds }
  }

  async createCommunityPlace(body: unknown): Promise<{ id: string }> {
    const input = this.communityPlaceFields(body)
    await this.assertSelectedDiscordQuests(input.questIds)
    const id = 'community-' + randomUUID()
    await this.persistence.saveRecord('lieu', {
      id, nom: input.name, type: input.kind === 'quest' ? 'Lieu de quête' : 'Lieu personnalisé',
      statut: 'Actif', map_origin: 'pj', map_kind: input.kind, map_visible: true,
      map_important: false, map_latitude: input.latitude, map_longitude: input.longitude,
      map_text: input.description, map_mj_text: '', map_icon: 'pin',
      map_quest_name: '', map_quest_names: [],
    })
    if (input.kind === 'quest') await this.persistence.setMapQuestLinks(id, input.questIds)
    return { id }
  }

  async updateCommunityPlace(id: string, body: unknown): Promise<{ id: string }> {
    const input = this.communityPlaceFields(body)
    await this.assertSelectedDiscordQuests(input.questIds)
    await this.persistence.updateCommunityMapPlace(id, {
      nom: input.name, type: input.kind === 'quest' ? 'Lieu de quête' : 'Lieu personnalisé',
      map_kind: input.kind, map_latitude: input.latitude,
      map_longitude: input.longitude, map_text: input.description,
    })
    if (input.kind === 'quest') await this.persistence.setMapQuestLinks(id, input.questIds)
    else await this.persistence.clearMapQuestLinks(id)
    return { id }
  }

  async deleteCommunityPlace(id: string): Promise<{ id: string }> {
    await this.persistence.updateCommunityMapPlace(id, null)
    return { id }
  }

  private async assertSelectedDiscordQuests(ids: string[]): Promise<void> {
    if (!ids.length) return
    const quests = await this.persistence.listDiscordQuests()
    const known = new Set(quests.map(quest => quest.id))
    if (ids.some(id => !known.has(id))) throw new Error('Une quête Discord sélectionnée n’existe plus.')
  }

  private communityPlaceFields(body: unknown): {
    name: string; kind: 'quest' | 'custom'; description: string;
    latitude: number; longitude: number; questIds: string[];
  } {
    const input = this.asObject(body)
    const name = typeof input.name === 'string' ? input.name.trim() : ''
    const description = typeof input.description === 'string' ? input.description.trim() : ''
    if (!name || name.length > 140 || description.length > 4000) throw new Error('Nom/description invalide.')
    if (input.kind !== 'quest' && input.kind !== 'custom') throw new Error('Type de lieu invalide.')
    const latitude = input.latitude, longitude = input.longitude
    if (typeof latitude !== 'number' || !Number.isFinite(latitude) || latitude < -90 || latitude > 90
      || typeof longitude !== 'number' || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      throw new Error('Coordonnées invalides.')
    }
    const questIds = input.questIds
    if (!Array.isArray(questIds) || questIds.some(id => typeof id !== 'string') || questIds.length > 30
      || new Set(questIds).size !== questIds.length) throw new Error('Sélection de quêtes invalide.')
    if (input.kind === 'quest' && !questIds.length) throw new Error('Sélectionne au moins une quête Discord.')
    return { name, kind: input.kind, description, latitude, longitude, questIds }
  }

  async publicMapPlaces(): Promise<Array<{ id: string; name: string; latitude: number; longitude: number; text: string; icon: string; important: boolean; quest: boolean; questName: string; questNames: string[]; questLinks: Array<{ id: string; title: string; completed: boolean; url: string }>; questUnresolved: string[]; questCompleted: boolean; origin: string; custom: boolean }>> {
    const [lieux, associations] = await Promise.all([
      this.persistence.readReference('lieux'),
      this.persistence.listMapQuestLinks?.() ?? Promise.resolve([]),
    ])
    const linksByPlace = new Map<string, typeof associations>()
    for (const link of associations) linksByPlace.set(link.placeId, [...(linksByPlace.get(link.placeId) ?? []), link])
    const coordinate = (value: unknown): number => typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : Number.NaN
    return lieux.flatMap((record) => {
      if (record.map_visible !== true) return []
      const latitude = coordinate(record.map_latitude)
      const longitude = coordinate(record.map_longitude)
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return []
      const id = typeof record.id === 'string' ? record.id.trim() : ''
      const name = typeof record.nom === 'string' ? record.nom.trim() : ''
      if (!id || !name) return []
      const allLinked = linksByPlace.get(id) ?? []
      const linked = allLinked.filter(link => !link.obsolete)
      const manualNames = record.map_kind === 'quest' ? this.questNames(record.map_quest_names, record.map_quest_name) : []
      const matchedLegacy = new Set(allLinked.map(link => link.legacyName).filter(Boolean))
      const unresolved = manualNames.filter(label => !matchedLegacy.has(label))
      if (record.map_kind === 'quest' && allLinked.length && !linked.length && !unresolved.length) return []
      const questLinks = linked.map(link => ({ id: link.questId, title: link.title, completed: link.completed, url: link.url }))
      return [{
        id,
        name,
        latitude,
        longitude,
        text: typeof record.map_text === 'string' ? record.map_text.trim() : '',
        icon: typeof record.map_icon === 'string' && record.map_icon.trim() ? record.map_icon.trim() : 'pin',
        important: record.map_important === true && record.map_kind !== 'quest',
        quest: record.map_kind === 'quest',
        questName: record.map_kind === 'quest' && typeof record.map_quest_name === 'string' ? record.map_quest_name.trim() : '',
        questNames: manualNames,
        questLinks,
        questUnresolved: unresolved,
        questCompleted: record.map_kind === 'quest' && questLinks.length > 0
          && unresolved.length === 0 && questLinks.every(link => link.completed),
        origin: record.map_origin === 'pj' ? 'pj' : 'mj',
        custom: record.map_kind === 'custom',
      }]
    }).sort((left, right) => left.name.localeCompare(right.name, 'fr'))
  }

  async mjLightMapPlaces(): Promise<Array<{ id: string; name: string; latitude: number; longitude: number; text: string; mjText: string; icon: string; important: boolean; quest: boolean; questName: string; questNames: string[] }>> {
    const [lieux, associations] = await Promise.all([
      this.persistence.readReference('lieux'),
      this.persistence.listMapQuestLinks?.() ?? Promise.resolve([]),
    ])
    const linksByPlace = new Map<string, typeof associations>()
    for (const link of associations) linksByPlace.set(link.placeId, [...(linksByPlace.get(link.placeId) ?? []), link])
    const coordinate = (value: unknown): number => typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : Number.NaN
    return lieux.flatMap((record) => {
      if (record.map_visible !== true) return []
      const latitude = coordinate(record.map_latitude)
      const longitude = coordinate(record.map_longitude)
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return []
      const id = typeof record.id === 'string' ? record.id.trim() : ''
      const name = typeof record.nom === 'string' ? record.nom.trim() : ''
      if (!id || !name) return []
      const allLinked = linksByPlace.get(id) ?? []
      const linked = allLinked.filter(link => !link.obsolete)
      const manualNames = record.map_kind === 'quest' ? this.questNames(record.map_quest_names, record.map_quest_name) : []
      const matchedLegacy = new Set(allLinked.map(link => link.legacyName).filter(Boolean))
      const unresolved = manualNames.filter(label => !matchedLegacy.has(label))
      if (record.map_kind === 'quest' && allLinked.length && !linked.length && !unresolved.length) return []
      const questLinks = linked.map(link => ({ id: link.questId, title: link.title, completed: link.completed, url: link.url }))
      return [{
        id,
        name,
        latitude,
        longitude,
        text: typeof record.map_text === 'string' ? record.map_text.trim() : '',
        mjText: typeof record.map_mj_text === 'string' ? record.map_mj_text.trim() : '',
        icon: typeof record.map_icon === 'string' && record.map_icon.trim() ? record.map_icon.trim() : 'pin',
        important: record.map_important === true && record.map_kind !== 'quest',
        quest: record.map_kind === 'quest',
        questName: record.map_kind === 'quest' && typeof record.map_quest_name === 'string' ? record.map_quest_name.trim() : '',
        questNames: manualNames,
        questLinks,
        questUnresolved: unresolved,
        questCompleted: record.map_kind === 'quest' && questLinks.length > 0
          && unresolved.length === 0 && questLinks.every(link => link.completed),
        origin: record.map_origin === 'pj' ? 'pj' : 'mj',
        custom: record.map_kind === 'custom',
      }]
    }).sort((left, right) => left.name.localeCompare(right.name, 'fr'))
  }

  async updateMapPlace(id: string, body: unknown): Promise<Record<string, unknown>> {
    const input = this.asObject(body)
    const lieux = await this.persistence.readReference('lieux', { includeExcluded: true })
    const index = lieux.findIndex(record => record.id === id)
    if (index < 0) throw new Error(`Lieu introuvable : ${id}.`)
    const current = lieux[index]
    const next = {
      ...current,
      ...(typeof input.visible === 'boolean' ? { map_visible: input.visible } : {}),
      ...(typeof input.publicText === 'string' ? { map_text: input.publicText.trim() } : {}),
      ...(typeof input.mjText === 'string' ? { map_mj_text: input.mjText.trim() } : {}),
    }
    if (typeof next.map_text === 'string' && next.map_text.length > 4000) throw new Error('La description PJ est trop longue (4 000 caractères maximum).')
    if (typeof next.map_mj_text === 'string' && next.map_mj_text.length > 6000) throw new Error('La note MJ est trop longue (6 000 caractères maximum).')
    lieux[index] = next
    await this.persistence.replaceReference('lieux', lieux)
    return {
      id,
      visible: next.map_visible === true,
      publicText: typeof next.map_text === 'string' ? next.map_text : '',
      mjText: typeof next.map_mj_text === 'string' ? next.map_mj_text : '',
    }
  }

  async publicMapSourcePoints(): Promise<Array<{ fid: number; label: string; name: string; text: string; icon: string; minZoom: number; coordinates: Array<[number, number]> }>> {
    const [points, overrides] = await Promise.all([this.mapSourcePoints(), this.persistence.listMapVisibilityOverrides()])
    const byKey = new Map(overrides.map(item => [item.sourceKey, item]))
    return points.flatMap(point => {
      const override = byKey.get(point.sourceKey)
      const visible = override ? override.visibility === 'visible' : point.kind === 'city'
      if (!visible) return []
      return [{
        fid: point.fid,
        label: point.label,
        name: override?.publicLabel.trim() || point.label,
        text: override?.publicText.trim() || '',
        icon: point.icon,
        important: override?.important === true,
        curated: override?.visibility === 'visible',
        minZoom: point.minZoom,
        coordinates: point.coordinates,
      }]
    })
  }

  async mjLightMapSourcePoints(): Promise<Array<{ sourceKey: string; fid: number; label: string; name: string; publicLabel: string; text: string; mjText: string; icon: string; minZoom: number; coordinates: Array<[number, number]> }>> {
    const [points, overrides] = await Promise.all([this.mapSourcePoints(), this.persistence.listMapVisibilityOverrides()])
    const byKey = new Map(overrides.map(item => [item.sourceKey, item]))
    return points.flatMap(point => {
      const override = byKey.get(point.sourceKey)
      const visible = override ? override.visibility === 'visible' : point.kind === 'city'
      if (!visible) return []
      return [{
        sourceKey: point.sourceKey,
        fid: point.fid,
        label: point.label,
        name: override?.publicLabel.trim() || point.label,
        publicLabel: override?.publicLabel ?? '',
        text: override?.publicText.trim() || '',
        mjText: override?.mjText.trim() || '',
        icon: point.icon,
        important: override?.important === true,
        curated: override?.visibility === 'visible',
        minZoom: point.minZoom,
        coordinates: point.coordinates,
      }]
    })
  }

  async publicMapImportantPlaces(): Promise<Array<{ id: string; name: string; latitude: number; longitude: number; text: string; icon: string; important: true; fid?: number; category?: string; label?: string }>> {
    const [points, search, overrides] = await Promise.all([
      this.mapSourcePoints(), this.mapSearchIndex(), this.persistence.listMapVisibilityOverrides(),
    ])
    const bySourceKey = new Map(points.map(point => [point.sourceKey, point]))
    const byCategoryLabel = new Map(search.flatMap(group =>
      group.entries.map(entry => [group.category + '\u0000' + String(entry.label ?? ''), entry] as const)))
    const result: Array<{ id: string; name: string; latitude: number; longitude: number; text: string; icon: string; important: true; fid?: number; category?: string; label?: string }> = []
    for (const override of overrides) {
      if (!override.important || override.visibility !== 'visible') continue
      const point = bySourceKey.get(override.sourceKey)
      let coordinates: [number, number][] = point?.coordinates ?? []
      if (!point) {
        const entry = byCategoryLabel.get(override.category + '\u0000' + override.label)
        const timed = Array.isArray(entry?.timed) ? entry.timed[0] : null
        const bbox = timed && Array.isArray(timed.bbox) ? timed.bbox.map(Number) : []
        if (bbox.length === 2 && bbox.every(Number.isFinite)) coordinates = [[bbox[0], bbox[1]]]
        else if (bbox.length === 4 && bbox.every(Number.isFinite)) {
          coordinates = [[(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2]]
        }
      }
      for (const [longitude, latitude] of coordinates) {
        if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) continue
        result.push({
          id: 'source:' + createHash('sha256').update(override.sourceKey).digest('hex').slice(0, 16),
          name: override.publicLabel.trim() || override.label,
          longitude, latitude, text: override.publicText.trim(),
          icon: point?.icon ?? 'pin', important: true,
          ...(point ? { fid: point.fid } : { category: override.category, label: override.label }),
        })
      }
    }
    return result
  }

  async publicMapSearch(): Promise<Array<{ category: string; entries: Array<Record<string, unknown>> }>> {
    const [search, points, overrides] = await Promise.all([
      this.mapSearchIndex(),
      this.mapSourcePoints(),
      this.persistence.listMapVisibilityOverrides(),
    ])
    const bySourceKey = new Map(overrides.map(item => [item.sourceKey, item]))
    const byCategoryLabel = new Map(overrides.map(item => [`${item.category}\u0000${item.label}`, item]))
    const visibleLocationLabels = new Set(points.flatMap(point => {
      const override = bySourceKey.get(point.sourceKey)
      const visible = override ? override.visibility === 'visible' : point.kind === 'city'
      return visible ? [point.label] : []
    }))
    const autoVisible = new Set<string>(MAP_AUTO_VISIBLE_CATEGORIES)

    return search.flatMap(category => {
      const entries = category.entries.flatMap(entry => {
        const label = typeof entry.label === 'string' ? entry.label : ''
        if (!label) return []
        // The illustrated Absalom map already labels its districts.
        // Exclude only district records geographically located in that city
        // from the player search; keep districts of every other settlement.
        if (category.category === 'districts') {
          const timed = Array.isArray(entry.timed) ? this.asObject(entry.timed[0]) : {}
          const box = Array.isArray(timed.bbox) ? timed.bbox.map(Number) : []
          if ((box.length === 2 || box.length === 4) && box.every(Number.isFinite)) {
            const longitude = box.length === 4 ? (box[0] + box[2]) / 2 : box[0]
            const latitude = box.length === 4 ? (box[1] + box[3]) / 2 : box[1]
            if (longitude > -0.32 && longitude < -0.16 && latitude > 30.78 && latitude < 30.95) return []
          }
        }
        const override = byCategoryLabel.get(`${category.category}\u0000${label}`)
        const visible = override
          ? override.visibility === 'visible'
          : category.category === 'locations'
            ? visibleLocationLabels.has(label)
            : autoVisible.has(category.category)
        if (!visible) return []
        const publicLabel = override?.publicLabel.trim()
        return [{ ...entry, label: publicLabel || label }]
      })
      return entries.length ? [{ category: category.category, entries }] : []
    })
  }

  async mapVisibilitySnapshot(): Promise<{ autoVisibleCategories: readonly string[]; locationDefault: 'cities'; overrides: Array<Omit<MapVisibilityOverride, 'mjText'>> }> {
    const overrides = (await this.persistence.listMapVisibilityOverrides()).map(({ mjText: _mjText, ...item }) => item)
    return { autoVisibleCategories: MAP_AUTO_VISIBLE_CATEGORIES, locationDefault: 'cities', overrides }
  }

  async mjLightMapVisibilitySnapshot(): Promise<{ autoVisibleCategories: readonly string[]; locationDefault: 'cities'; overrides: MapVisibilityOverride[] }> {
    return { autoVisibleCategories: MAP_AUTO_VISIBLE_CATEGORIES, locationDefault: 'cities', overrides: await this.persistence.listMapVisibilityOverrides() }
  }

  async mapSourceCuration(fid: number, sourceLabel = ''): Promise<Record<string, unknown>> {
    const points = await this.mapSourcePoints()
    const label = sourceLabel.trim()
    const point = points.find(item => item.fid === fid) ?? (label ? points.find(item => item.label === label) : undefined)
    if (!point) throw new Error(`Point cartographique introuvable pour fid=${fid}${label ? ` (${label})` : ''}.`)
    const override = (await this.persistence.listMapVisibilityOverrides()).find(item => item.sourceKey === point.sourceKey) ?? null
    const automaticVisible = point.kind === 'city'
    return {
      sourceKey: point.sourceKey,
      fid: point.fid,
      category: 'locations',
      kind: point.kind,
      label: point.label,
      type: point.type,
      sourceUrl: point.sourceUrl ?? null,
      automaticVisibility: automaticVisible ? 'visible' : 'hidden',
      visibility: override?.visibility ?? 'automatic',
      effectiveVisible: override ? override.visibility === 'visible' : automaticVisible,
      publicLabel: override?.publicLabel ?? '',
      publicText: override?.publicText ?? '',
      mjText: override?.mjText ?? '',
      important: override?.important === true,
    }
  }

  async updateMapVisibility(body: unknown): Promise<Record<string, unknown>> {
    const input = this.asObject(body)
    const rawFid = typeof input.fid === 'number' ? input.fid : typeof input.fid === 'string' && input.fid.trim() ? Number(input.fid) : Number.NaN
    let sourceKey = typeof input.sourceKey === 'string' ? input.sourceKey.trim() : ''
    let category = typeof input.category === 'string' ? input.category.trim() : ''
    let label = typeof input.label === 'string' ? input.label.trim() : ''
    let sourceFid: number | null = Number.isInteger(rawFid) ? rawFid : null
    let point: MapSourcePoint | undefined
    if (sourceFid !== null) {
      const points = await this.mapSourcePoints()
      point = points.find(item => item.fid === sourceFid) ?? (label ? points.find(item => item.label === label) : undefined)
      if (!point) throw new Error(`Point cartographique introuvable pour fid=${sourceFid}${label ? ` (${label})` : ''}.`)
      sourceKey = point.sourceKey
      category = 'locations'
      label = point.label
    }
    if (!category || !label) throw new Error('category et label sont obligatoires pour une donnée cartographique sans fid.')
    if (!sourceKey) sourceKey = `search:${category}:${label}`
    const requestedImportance = typeof input.important === 'boolean' ? input.important : undefined
    const visibility = requestedImportance === true ? 'visible' : input.visibility
    if (visibility === 'automatic') {
      await this.persistence.deleteMapVisibilityOverride(sourceKey)
      return point ? this.mapSourceCuration(point.fid, point.label) : { sourceKey, category, label, visibility: 'automatic' }
    }
    if (visibility !== 'visible' && visibility !== 'hidden') throw new Error('visibility doit valoir automatic, visible ou hidden.')
    const previous = (await this.persistence.listMapVisibilityOverrides()).find(item => item.sourceKey === sourceKey)
    const publicLabel = typeof input.publicLabel === 'string' ? input.publicLabel.trim() : previous?.publicLabel ?? ''
    const publicText = typeof input.publicText === 'string' ? input.publicText.trim() : previous?.publicText ?? ''
    const mjText = typeof input.mjText === 'string' ? input.mjText.trim() : previous?.mjText ?? ''
    const important = requestedImportance ?? previous?.important ?? false
    if (publicLabel.length > 200) throw new Error('Le nom public est trop long (200 caractères maximum).')
    if (publicText.length > 4000) throw new Error('La description PJ est trop longue (4 000 caractères maximum).')
    if (mjText.length > 6000) throw new Error('La note MJ est trop longue (6 000 caractères maximum).')
    await this.persistence.upsertMapVisibilityOverride({ sourceKey, category, label, sourceFid, visibility, publicLabel, publicText, mjText, important })
    return point ? this.mapSourceCuration(point.fid, point.label) : { sourceKey, category, label, visibility, publicLabel, publicText, mjText, important }
  }

  private async mapSearchIndex(): Promise<Array<{ category: string; entries: Array<Record<string, unknown>> }>> {
    if (this.mapSearchIndexCache) return this.mapSearchIndexCache
    const parsed = JSON.parse(await readFile(this.mapSearchIndexPath, 'utf8')) as unknown
    if (!Array.isArray(parsed)) throw new Error(`Index de recherche cartographique illisible : ${this.mapSearchIndexPath}`)
    const categories = parsed.flatMap(rawCategory => {
      const category = this.asObject(rawCategory)
      const name = typeof category.category === 'string' ? category.category : ''
      const entries = Array.isArray(category.entries) ? category.entries.map(entry => this.asObject(entry)) : []
      return name ? [{ category: name, entries }] : []
    })
    if (!categories.length) throw new Error(`Index de recherche cartographique vide : ${this.mapSearchIndexPath}`)
    this.mapSearchIndexCache = categories
    return categories
  }

  private async mapSourcePoints(): Promise<MapSourcePoint[]> {
    if (this.mapSourceCatalogueCache) return this.mapSourceCatalogueCache
    const parsed = JSON.parse(await readFile(this.mapSourceCataloguePath, 'utf8')) as { points?: unknown }
    const points = Array.isArray(parsed.points) ? parsed.points.flatMap(raw => {
      const item = this.asObject(raw)
      const coordinates = Array.isArray(item.coordinates) ? item.coordinates.flatMap(rawCoordinate => {
        if (!Array.isArray(rawCoordinate) || rawCoordinate.length < 2) return []
        const longitude = Number(rawCoordinate[0]); const latitude = Number(rawCoordinate[1])
        return Number.isFinite(longitude) && Number.isFinite(latitude) ? [[longitude, latitude] as [number, number]] : []
      }) : []
      const sourceKey = typeof item.sourceKey === 'string' ? item.sourceKey : ''
      const label = typeof item.label === 'string' ? item.label : ''
      const kind = item.kind === 'city' ? 'city' : item.kind === 'location' ? 'location' : null
      const fid = Number(item.fid)
      if (!sourceKey || !label || !kind || !Number.isInteger(fid) || !coordinates.length) return []
      return [{
        sourceKey,
        fid,
        kind,
        label,
        type: typeof item.type === 'string' ? item.type : '',
        icon: typeof item.icon === 'string' ? item.icon : kind === 'city' ? 'city-small' : 'location-other',
        minZoom: Number.isFinite(Number(item.minZoom)) ? Number(item.minZoom) : 4,
        coordinates,
        ...(typeof item.sourceUrl === 'string' && item.sourceUrl ? { sourceUrl: item.sourceUrl } : {}),
      } satisfies MapSourcePoint]
    }) : []
    if (!points.length) throw new Error(`Catalogue cartographique vide ou illisible : ${this.mapSourceCataloguePath}`)
    this.mapSourceCatalogueCache = points
    return points
  }

  async exportData(domain: string, id?: string): Promise<Record<string, unknown>> {
    const generatedAt = new Date().toISOString()
    if (domain === 'catalogue') {
      const catalogue = await this.persistence.readCatalogueSnapshot()
      const data = id ? this.catalogueSelection(catalogue, id) : catalogue
      return { _meta: { source: 'pf2.sqlite', generatedAt, domain, id: id ?? null, editable: true, requiresImportToApply: true }, data }
    }
    if (domain === 'geography') return { _meta: { source: 'pf2.sqlite', generatedAt, domain, editable: true, requiresImportToApply: true }, data: await this.geography(true) }
    if (this.isReferenceKind(domain)) {
      const items = await this.readReference(domain, true)
      const data = id ? items.find((item) => item.id === id) ?? null : items
      if (id && !data) throw new Error(`${domain} introuvable : ${id}.`)
      return { _meta: { source: 'pf2.sqlite', generatedAt, domain, id: id ?? null, editable: true, requiresImportToApply: true }, data }
    }
    if (domain === 'curation') return { _meta: { source: 'pf2.sqlite', generatedAt, domain, editable: true, requiresImportToApply: true }, data: await this.readCuration() }
    throw new Error(`Domaine d’export inconnu : ${domain}.`)
  }

  async importData(domain: string, body: unknown, dryRun = false): Promise<Record<string, unknown>> {
    const envelope = this.asObject(body)
    const data = envelope.data ?? body
    if (domain === 'catalogue') {
      const incoming = this.asObject(data)
      const current = await this.persistence.readCatalogueSnapshot()
      const next = incoming.scope === 'catalogue-selection' ? this.mergeCatalogueSelection(current, incoming) : incoming
      this.validateCatalogue(next)
      const diff = this.catalogueDiff(current, next)
      if (!dryRun) await this.persistence.replaceCatalogueSnapshot(next)
      return { dryRun, domain, ...diff }
    }
    if (domain === 'geography') {
      const incoming = this.asObject(data)
      const lieux = Array.isArray(incoming.lieux) ? incoming.lieux.map((item) => this.asObject(item)) : null
      const regions = Array.isArray(incoming.regions) ? incoming.regions.map((item) => this.asObject(item)) : null
      if (!lieux || !regions) throw new Error('L’export géographique doit contenir lieux[] et regions[].')
      this.validateUniqueIds(lieux, 'lieux')
      this.validateUniqueIds(regions, 'regions')
      const current = await this.geography()
      const summary = {
        lieux: this.arrayDiff(this.records(current.lieux), lieux),
        regions: this.arrayDiff(this.records(current.regions), regions),
        aliases: Object.keys(this.asObject(incoming.aliases)).length,
        parents: Object.keys(this.asObject(incoming.parents)).length
      }
      if (!dryRun) {
        await this.persistence.replaceReference('lieux', lieux)
        await this.persistence.replaceReference('regions', regions)
        await this.persistence.saveGeographyConfig({ aliases: this.asObject(incoming.aliases), parents: this.asObject(incoming.parents) })
      }
      return { dryRun, domain, summary }
    }
    if (this.isReferenceKind(domain)) {
      const objectData = this.asObject(data)
      const items = Array.isArray(data) ? data.map((item) => this.normalizeReferenceItem(domain, this.asObject(item))) : Array.isArray(objectData.items) ? (objectData.items as unknown[]).map((item) => this.normalizeReferenceItem(domain, this.asObject(item))) : typeof objectData.id === 'string' ? [this.normalizeReferenceItem(domain, objectData)] : null
      if (!items) throw new Error('Le fichier doit contenir un tableau de données.')
      this.validateUniqueIds(items, domain)
      const current = await this.readReference(domain)
      const single = !Array.isArray(data) && typeof objectData.id === 'string' && !Array.isArray(objectData.items)
      const next = single ? [...new Map([...current, ...items].map((item) => [String(item.id), item])).values()] : items
      const summary = this.arrayDiff(current, next)
      if (!dryRun) await this.persistence.replaceReference(domain, next)
      return { dryRun, domain, summary }
    }
    if (domain === 'curation') {
      const incoming = this.asObject(data)
      if (!dryRun) await this.persistence.saveCuration(this.normalizeCuration(incoming))
      return { dryRun, domain, changed: JSON.stringify(await this.readCuration()) !== JSON.stringify(incoming) }
    }
    throw new Error(`Domaine d’import inconnu : ${domain}.`)
  }

  async updateReference(kind: ReferenceKind, body: unknown): Promise<{ items: Record<string, unknown>[]; added: number; updated: number }> {
    const input = this.asObject(body)
    const rawItems = input.action === 'upsert' ? [input.item] : input.action === 'import' && Array.isArray(input.items) ? input.items : null
    if (!rawItems) throw new Error('Action invalide : utilisez upsert ou import.')

    const current = await this.readReference(kind)
    const byId = new Map(current.map((item) => [this.identifier(item), item]))
    let added = 0
    let updated = 0
    rawItems.forEach((raw) => {
      const item = this.normalizeReferenceItem(kind, this.asObject(raw))
      const id = this.identifier(item)
      if (byId.has(id)) updated++
      else added++
      byId.set(id, item)
    })

    const items = [...byId.values()].sort((left, right) => this.name(left).localeCompare(this.name(right), 'fr'))
    await this.persistence.replaceReference(kind, items)
    return { items, added, updated }
  }

  async readCuration(): Promise<Record<string, unknown>> {
    const current = await this.persistence.readCuration()
    const normalized = this.normalizeCuration(current)
    if (JSON.stringify(normalized) !== JSON.stringify(current)) await this.persistence.saveCuration(normalized)
    return normalized
  }

  async saveResumeActorCache(actors: ResumeActorReference[]): Promise<void> {
    await this.persistence.saveFoundryActorCache(actors)
  }

  async readResumeActorCache(): Promise<ResumeActorReference[]> {
    return this.persistence.readFoundryActorCache()
  }

  async updateCuration(body: unknown): Promise<Record<string, unknown>> {
    const input = this.asObject(body)
    const data = await this.readCuration()

    // V3 : toutes les nouvelles écritures sont centralisées par id.
    // Les anciennes maps restent intactes pour la lecture rétrocompatible.
    const byId = this.asObject(data.byId)
    data.byId = byId
    data.schemaVersion = 4

    if (input.operation === 'place-add') {
      const value = typeof input.to === 'string' ? input.to.trim() : ''
      if (!value) throw new Error('Nom de lieu manquant.')
      const places = this.strings(data.customPlaces)
      if (!places.includes(value)) places.push(value)
      data.customPlaces = places
    } else if (input.operation === 'place-rename') {
      const from = typeof input.from === 'string' ? input.from.trim() : ''
      const to = typeof input.to === 'string' ? input.to.trim() : ''
      if (!from || !to) throw new Error('Ancien ou nouveau lieu manquant.')
      const names = this.asObject(data.placeRenames)
      names[from] = to
      data.placeRenames = names
    } else if (input.operation === 'place-delete') {
      const value = typeof input.from === 'string' ? input.from.trim() : ''
      if (!value) throw new Error('Lieu à supprimer manquant.')
      const deleted = this.strings(data.deletedPlaces)
      if (!deleted.includes(value)) deleted.push(value)
      data.deletedPlaces = deleted
    } else {
      const id = typeof input.id === 'string' ? input.id.trim() : ''
      const aliases: Record<string, string> = {
        levels: 'levelsOverride',
        places: 'placesOverride'
      }
      const field = aliases[String(input.field)] ?? String(input.field ?? '')
      const allowed = new Set([
        'excluded',
        'excludedReason',
        'exclusionStatus',
        'inclusion',
        'playability',
        'progress', // compatibilité V3
        'preparationStatus',
        'playStatus',
        'levelsOverride',
        'placesOverride',
        'relevance',
        'locations',
        'playableComponentStatus',
        'chatgptUrl'
      ])
      if (!id || !allowed.has(field)) throw new Error('Entrée ou champ de curation invalide.')

      const value =
        field === 'excluded'
          ? (input.value ?? input.excluded)
          : field === 'excludedReason'
            ? (input.value ?? input.excludedReason)
          : field === 'placesOverride'
            ? (input.value ?? input.places)
            : input.value

      const entry = this.asObject(byId[id])

      // PF2_EXCLUSION_STATUS_ATOMIC_V1      // PF2_EXCLUSION_CASCADE_V1
      if (field === 'exclusionStatus') {
        if (!['active', 'later', 'rejected'].includes(String(value))) throw new Error('Statut d’exclusion invalide.')
        const status = String(value) as 'active' | 'later' | 'rejected'
        const applyStatus = (targetId: string) => {
          const target = this.asObject(byId[targetId])
          if (status === 'active') {
            target.excluded = false
            delete target.excludedReason
          } else {
            target.excluded = true
            target.excludedReason = status === 'later' ? 'later' : 'rejected'
          }
          if (Object.keys(target).length) byId[targetId] = target
          else delete byId[targetId]
        }

        applyStatus(id)
        const catalogue = await this.readScanCatalogue()
        const targets = this.scanTargets(catalogue)
        const root = targets.find((target) => target.id === id)
        if (root?.kind === 'container') {
          const descendants = this.curationDescendantTargets(targets, id)
          for (const descendant of descendants) {
            if (descendant.kind === 'container' || descendant.kind === 'playable') applyStatus(descendant.id)
          }
        }
      } else if (field === 'progress') {
        delete entry.progress
        const migrated = this.legacyProgressStatus(value)
        if (value !== null && value !== '' && value !== 'Écarté') entry.excluded = false
        if (migrated.excluded !== undefined) entry.excluded = migrated.excluded
        if (entry.excluded === false) entry.excludedReason = null
        if (migrated.preparationStatus !== undefined) entry.preparationStatus = migrated.preparationStatus
        if (migrated.playStatus !== undefined) entry.playStatus = migrated.playStatus
        if (value === null || value === '' || value === 'Non spécifié') { delete entry.preparationStatus; delete entry.playStatus }
      } else {
        if (field === 'preparationStatus' && value !== null && value !== '' && !['untreated','selected','ready'].includes(String(value))) throw new Error('Statut de préparation invalide.')
        if (field === 'playStatus' && value !== null && value !== '' && !['none','to_play','in_progress','played'].includes(String(value))) throw new Error('Statut de jeu invalide.')
        if (field === 'playableComponentStatus' && (value === null || typeof value !== 'object' || Array.isArray(value) || Object.values(value as Record<string, unknown>).some((status) => status !== 'played'))) throw new Error('Statut des composants jouables invalide.')
        if (field === 'chatgptUrl' && value !== null && value !== '') {
          if (typeof value !== 'string') throw new Error('Lien ChatGPT invalide.')
          const trimmed = value.trim()
          if (!/^https:\/\/(?:chatgpt\.com|chat\.openai\.com)\//i.test(trimmed)) throw new Error('Le lien doit pointer vers ChatGPT.')
        }
        const normalizedValue = field === 'chatgptUrl' && typeof value === 'string' ? value.trim() : value
        if (normalizedValue === null || normalizedValue === '' || (Array.isArray(normalizedValue) && normalizedValue.length === 0)) delete entry[field]
        else entry[field] = normalizedValue
      }

      if (Object.keys(entry).length) byId[id] = entry
      else delete byId[id]
    }

    await this.persistence.saveCuration(data)
    return data
  }

  async resolvePdf(encodedPath: string): Promise<{ stream: ReturnType<typeof createReadStream>; size: number; filename: string }> {
    const relativePath = decodeURIComponent(encodedPath).replace(/^\/+/, '')
    const target = resolve(this.libraryRoot, relativePath)
    if (target !== this.libraryRoot && !target.startsWith(`${this.libraryRoot}${sep}`)) throw new Error('Chemin refusé')
    const info = await stat(target)
    if (!info.isFile() || !/\.(?:pdf|pd)$/i.test(target)) throw new Error('Document PDF introuvable')
    return { stream: createReadStream(target), size: info.size, filename: target.split(sep).at(-1) ?? 'document.pdf' }
  }

  async resourceBundles(): Promise<ResourceBundleInventory> {
    const catalogue = await this.readScanCatalogue()
    const files = await this.walkLibraryFiles(this.libraryRoot)
    return this.buildResourceInventory(catalogue, files.zips)
  }

  /**
   * Assets indexed for an oeuvre and its catalogue-owned components.
   *
   * A PDF stays linked to the volume/guide it describes in `pf2_library_asset`.
   * This projection only makes it visible on the parent campaign/scenario sheet;
   * it never creates a second association in SQLite.
   */
  async libraryAssetsForScenario(scenarioId: string): Promise<ScenarioLibraryAsset[]> {
    const catalogue = await this.readScanCatalogue()
    const targets = this.scenarioResourceTargets(catalogue, scenarioId)
    const linkedFiles = this.scenarioDocumentLinks(catalogue, targets)

    const projected = (await this.persistence.listLibraryAssets())
      .flatMap((asset) => {
        const attachedTarget =
          asset.targetId !== null
            ? targets.get(asset.targetId)
            : undefined

        const linkedTarget = linkedFiles.get(asset.id)
        const target = attachedTarget ?? linkedTarget

        if (!target) return []

        return [{
          ...asset,
          resourceTargetId: target.id,
          resourceScope:
            target.id === scenarioId
              ? 'direct' as const
              : 'component' as const,
          resourceTargetLabel: target.label,
          libraryCategory: this.firstText(
            asset.metadata.libraryCategory,
            asset.metadata.roleHint
          )
        }]
      })

    return Promise.all(projected.map(async (asset) => ({ ...asset, present: await this.libraryAssetExists(asset) })))
  }

  private async libraryAssetExists(asset: Pick<LibraryAsset, 'path' | 'present'>): Promise<boolean> {
    if (!asset.path) return asset.present
    const target = resolve(this.libraryRoot, asset.path.replace(/^\/+/, ''))
    if (target !== this.libraryRoot && !target.startsWith(`${this.libraryRoot}${sep}`)) return false
    try { return (await stat(target)).isFile() } catch { return false }
  }

  /**
   * Reads only a ZIP that was previously indexed for this exact scenario.
   * The database never grants arbitrary filesystem access: its relative path is
   * resolved again below the configured PF2 library root.
   */
  async readIndexedScenarioZip(scenarioId: string, assetId: string): Promise<{ asset: LibraryAsset; bytes: Buffer }> {
    const asset = (await this.libraryAssetsForScenario(scenarioId)).find((candidate) => candidate.id === assetId)
    if (!asset || asset.assetType !== 'zip' || !asset.present) throw new Error('Package ZIP indexé introuvable pour ce scénario.')
    const target = resolve(this.libraryRoot, asset.path.replace(/^\/+/, ''))
    if (target !== this.libraryRoot && !target.startsWith(`${this.libraryRoot}${sep}`)) throw new Error('Chemin du package refusé.')
    const info = await stat(target)
    if (!info.isFile() || !target.toLowerCase().endsWith('.zip')) throw new Error('Package ZIP introuvable sur le disque.')
    return { asset, bytes: await readFile(target) }
  }

  async readIndexedScenarioPdf(scenarioId: string, assetId: string): Promise<{ asset: ScenarioLibraryAsset; bytes: Buffer }> {
    const asset = (await this.libraryAssetsForScenario(scenarioId)).find((candidate) => candidate.id === assetId)
    if (!asset || asset.assetType !== 'pdf' || !asset.present) throw new Error('PDF indexé introuvable pour ce scénario.')
    const target = resolve(this.libraryRoot, asset.path.replace(/^\/+/, ''))
    if (target !== this.libraryRoot && !target.startsWith(`${this.libraryRoot}${sep}`)) throw new Error('Chemin du PDF refusé.')
    const info = await stat(target)
    if (!info.isFile() || !target.toLowerCase().endsWith('.pdf')) throw new Error('PDF introuvable sur le disque.')
    return { asset, bytes: await readFile(target) }
  }

  async scanLibrary(apply = false): Promise<Record<string, unknown>> {
    const disk = await this.walkLibraryFiles(this.libraryRoot)
    const catalogue = await this.readScanCatalogue()
    const knownPaths = this.catalogueDocumentPaths(catalogue)
    const reconciliation = await this.reconcilePdfPaths(catalogue, knownPaths, disk.pdfs)
    const added = reconciliation.added
    const removed = reconciliation.removed
    const informationPdfs = disk.pdfs.filter((path) => this.isInformationPdf(path))
    const addedInformationPdfs = added.filter((path) => this.isInformationPdf(path))
    const resourceInventory = this.buildResourceInventory(catalogue, disk.zips)

    const targetIndex = this.scanTargets(catalogue)
    const translations = added.flatMap((path) => {
      if (!this.isTranslationPdf(path)) return []
      const candidates = disk.pdfs.filter((candidate) => candidate !== path && !this.isTranslationPdf(candidate) && this.translationIdentity(candidate) === this.translationIdentity(path))
      return [{ path, originalPath: candidates.length === 1 ? candidates[0] : null, association: candidates.length === 1 ? 'certaine' as const : 'à vérifier' as const }]
    })
    const classifiedNewPdfs = added.map((path) => {
      const match = this.matchTarget(path, targetIndex, false)
      return match.targetId && match.status !== 'unassociated'
        ? {
            path,
            entryId: match.targetId,
            campaignId: match.campaignId,
            association: match.status,
            score: match.score,
            informationOnly: this.isInformationPdf(path)
          }
        : null
    }).filter((value): value is NonNullable<typeof value> => Boolean(value))

    if (apply) {
      await this.persistence.replaceScannedZipAssets(resourceInventory.bundles, resourceInventory.scannedAt)
      const sync = await this.applyCatalogueReconciliation(catalogue, reconciliation, added, targetIndex)
      const refreshed = await this.scanLibrary(false)
      return { ...refreshed, sync }
    }

    return {
      scannedAt: resourceInventory.scannedAt,
      totalOnDisk: disk.pdfs.length,
      knownInCatalogue: knownPaths.length,
      summary: {
        added: added.length,
        translations: translations.length,
        translationsCertain: translations.filter((item) => item.association === 'certaine').length,
        removed: removed.length,
        relocated: reconciliation.relocations.length,
        ignoredMetadata: disk.ignoredMetadata,
        information: informationPdfs.length,
        informationAdded: addedInformationPdfs.length,
        zips: disk.zips.length,
        zipsAssociated: resourceInventory.bundles.filter((bundle) => bundle.associationStatus !== 'unassociated').length,
        zipsToReview: resourceInventory.bundles.filter((bundle) => bundle.associationStatus === 'review').length
      },
      translations,
      classifiedNewPdfs,
      informationPdfs,
      addedInformationPdfs,
      pdfPaths: disk.pdfs,
      pdfAliases: Object.fromEntries(reconciliation.relocations.map((item) => [item.cataloguePath, item.diskPath])),
      relocations: reconciliation.relocations,
      ignoredMetadataFiles: disk.ignoredMetadata,
      newPdfs: added,
      removed,
      resourceInventory
    }
  }

  async savePnjPortrait(bytes: Uint8Array, mimeType: string, pnjId: string): Promise<string> {
    const prepared = await this.preparePortrait(bytes, mimeType)
    const stem = this.safePortraitStem(pnjId)
    const filename = `${stem}.${prepared.extension}`
    await mkdir(this.foundryPortraitRoot, { recursive: true })
    const target = resolve(this.foundryPortraitRoot, filename)
    const temporary = resolve(this.foundryPortraitRoot, `.${filename}.${process.pid}.${Date.now()}.tmp`)
    await writeFile(temporary, prepared.bytes)
    await rename(temporary, target)
    return `${this.foundryPortraitPrefix}/${filename}`
  }

  async importPnjPortrait(urlValue: unknown, pnjId: string): Promise<string> {
    const { bytes, mimeType } = await this.downloadPortrait(urlValue)
    return this.savePnjPortrait(bytes, mimeType, pnjId)
  }

  async saveAndSyncPnjPortrait(bytes: Uint8Array, mimeType: string, pnjId: string, preserveOriginal = false): Promise<{ portrait: string; local: 'success'; foundry: 'not-linked' | 'synchronized' | 'unavailable'; foundryMessage?: string }> {
    const portrait = await this.savePnjPortrait(bytes, mimeType, preserveOriginal ? `cutout-${randomUUID()}` : pnjId)
    // Pour un PNJ existant, l'upload est une vraie modification : on persiste
    // immédiatement le chemin Foundry afin qu'un abandon du dialogue n'introduise
    // pas de divergence entre l'Actor et le référentiel PF2-MJ.
    await this.updatePnj(pnjId, { portrait })
    return this.syncPortraitForPnj(pnjId, portrait)
  }

  async importAndSyncPnjPortrait(urlValue: unknown, pnjId: string): Promise<{ portrait: string; local: 'success'; foundry: 'not-linked' | 'synchronized' | 'unavailable'; foundryMessage?: string }> {
    const portrait = await this.importPnjPortrait(urlValue, pnjId)
    await this.updatePnj(pnjId, { portrait })
    return this.syncPortraitForPnj(pnjId, portrait)
  }

  async foundryForPnj(id: string): Promise<{ actorUuid: string | null; actor: FoundryNpcSummary | null; status: 'not-linked' | 'available' | 'unavailable'; message?: string }> {
    const pnj = await this.requirePnj(id)
    const actorUuid = this.foundryActorUuid(pnj)
    if (!actorUuid) return { actorUuid: null, actor: null, status: 'not-linked' }
    try { return { actorUuid, actor: await this.foundry.getNpcSummary(actorUuid), status: 'available' } }
    catch (error) { return { actorUuid, actor: null, status: 'unavailable', message: this.errorMessage(error) } }
  }

  async listFoundryActorCandidates(): Promise<Array<{ uuid: string; name: string; type: string }>> { return this.foundry.listNpcCandidates() }

  async associateFoundryActor(id: string, actorUuid: unknown): Promise<Record<string, unknown>> {
    if (typeof actorUuid !== 'string' || !/^Actor\.[A-Za-z0-9]+$/.test(actorUuid)) throw new Error('UUID Actor Foundry invalide.')
    // Confirm the target exists before persisting the stable association.
    await this.foundry.getNpcSummary(actorUuid)
    return this.updatePnj(id, { foundryActorUuid: actorUuid })
  }

  async detachFoundryActor(id: string): Promise<Record<string, unknown>> { return this.updatePnj(id, { foundryActorUuid: null }) }

  async createFoundryPlaceholder(id: string): Promise<{ pnj: Record<string, unknown>; actor: { uuid: string; name: string }; portrait: string | null }> {
    const pnj = await this.requirePnj(id)
    if (this.foundryActorUuid(pnj)) throw new Error('Ce PNJ possède déjà un Actor Foundry associé.')
    const portrait = this.normalizePortraitPath(pnj.portrait)
    if (portrait) await this.assertFoundryPortraitExists(portrait)
    const actor = await this.foundry.createNpcPlaceholder(this.name(pnj), portrait)
    const updated = await this.updatePnj(id, { foundryActorUuid: actor.uuid })
    return { pnj: updated, actor, portrait }
  }

  async resyncPnjPortrait(id: string): Promise<{ portrait: string; local: 'success'; foundry: 'not-linked' | 'synchronized' | 'unavailable'; foundryMessage?: string }> {
    const pnj = await this.requirePnj(id)
    const portrait = this.normalizePortraitPath(pnj.portrait)
    if (!portrait) throw new Error('Ce PNJ ne possède pas de portrait Foundry synchronisable.')
    return this.syncPortraitForPnj(id, portrait)
  }

  async resolvePnjPortrait(encodedFilename: string): Promise<{ stream: ReturnType<typeof createReadStream>; size: number; filename: string; mimeType: string }> {
    const filename = decodeURIComponent(encodedFilename)
    if (basename(filename) !== filename || !/\.(?:webp|gif|png|jpe?g)$/i.test(filename)) throw new Error('Chemin refusé')
    const target = resolve(this.foundryPortraitRoot, filename)
    if (target !== this.foundryPortraitRoot && !target.startsWith(`${this.foundryPortraitRoot}${sep}`)) throw new Error('Chemin refusé')
    const info = await stat(target)
    if (!info.isFile()) throw new Error('Image introuvable')
    const extension = filename.split('.').at(-1)?.toLowerCase()
    const mimeType = extension === 'gif' ? 'image/gif' : extension === 'png' ? 'image/png' : extension === 'jpg' || extension === 'jpeg' ? 'image/jpeg' : 'image/webp'
    return { stream: createReadStream(target), size: info.size, filename, mimeType }
  }

  private async preparePortrait(value: Uint8Array, mimeType: string): Promise<{ bytes: Buffer; extension: 'webp' | 'gif' }> {
    if (!value.byteLength) throw new Error('Image vide.')
    if (value.byteLength > MAX_PORTRAIT_BYTES) throw new Error('Image trop volumineuse (maximum 10 Mo).')
    const type = mimeType.split(';', 1)[0].trim().toLowerCase()
    if (!PORTRAIT_INPUT_TYPES.has(type)) throw new Error('Format non supporté. Utilise PNG, JPEG, WebP ou GIF.')
    const bytes = Buffer.from(value)
    await sharp(bytes, { animated: true }).metadata().catch(() => { throw new Error('Le fichier ne contient pas une image valide.') })
    if (type === 'image/gif') return { bytes, extension: 'gif' }
    return { bytes: await sharp(bytes).rotate().webp({ quality: 88 }).toBuffer(), extension: 'webp' }
  }

  private async syncPortraitForPnj(id: string, portraitValue: string): Promise<{ portrait: string; local: 'success'; foundry: 'not-linked' | 'synchronized' | 'unavailable'; foundryMessage?: string }> {
    const portrait = this.normalizePortraitPath(portraitValue)
    if (!portrait) throw new Error('Portrait Foundry invalide.')
    await this.assertFoundryPortraitExists(portrait)
    const pnj = await this.requirePnj(id)
    const actorUuid = this.foundryActorUuid(pnj)
    if (!actorUuid) return { portrait, local: 'success', foundry: 'not-linked' }
    try {
      // Le fichier est déjà dans Foundry : on ne le ré-uploade pas via le relay.
      // L'Actor référence exactement le même asset que PF2-MJ.
      await this.foundry.syncActorPortrait(actorUuid, portrait)
      return { portrait, local: 'success', foundry: 'synchronized' }
    } catch (error) {
      return { portrait, local: 'success', foundry: 'unavailable', foundryMessage: this.errorMessage(error) }
    }
  }

  private normalizeReferenceItem(kind: ReferenceKind, item: Record<string, unknown>): Record<string, unknown> {
    return kind === 'pnj' ? this.normalizePnjRecord(item) : item
  }

  private normalizePnjRecord(item: Record<string, unknown>): Record<string, unknown> {
    const normalized = { ...item }
    // `image` était l'ancien champ permettant les hotlinks. Il est supprimé de
    // la donnée active, même lorsqu'il contient une URL valide.
    delete normalized.image
    const portrait = this.normalizePortraitPath(normalized.portrait)
    if (portrait) normalized.portrait = portrait
    else delete normalized.portrait
    return normalized
  }

  private normalizePortraitPath(value: unknown): string | null {
    if (typeof value !== 'string') return null
    const trimmed = value.trim().replace(/^\/+/, '')
    if (!trimmed || /^https?:\/\//i.test(trimmed)) return null
    const current = /^assets\/l7r\/portraits\/pnj\/([^/]+\.(?:webp|gif|png|jpe?g))$/i.exec(trimmed)
    if (current) return `${this.foundryPortraitPrefix}/${current[1]}`
    // Compatibilité de lecture avec la V3.2. Une prochaine écriture convertit
    // automatiquement `portraits/foo.webp` vers le chemin Foundry canonique.
    const legacy = /^portraits\/([^/]+\.(?:webp|gif|png|jpe?g))$/i.exec(trimmed)
    return legacy ? `${this.foundryPortraitPrefix}/${legacy[1]}` : null
  }

  private portraitFilename(portrait: string): string {
    const normalized = this.normalizePortraitPath(portrait)
    if (!normalized) throw new Error('Portrait Foundry invalide.')
    return normalized.split('/').at(-1) as string
  }

  private async assertFoundryPortraitExists(portrait: string): Promise<void> {
    const filename = this.portraitFilename(portrait)
    const target = resolve(this.foundryPortraitRoot, filename)
    const info = await stat(target)
    if (!info.isFile()) throw new Error(`Portrait Foundry introuvable : ${portrait}`)
  }

  private safePortraitStem(value: string): string {
    const stem = value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    if (!stem) throw new Error('Identifiant de PNJ invalide pour le portrait.')
    return stem.slice(0, 120)
  }

  private async requirePnj(id: string): Promise<Record<string, unknown>> {
    const pnj = (await this.readReference('pnj')).find((item) => this.identifier(item) === id)
    if (!pnj) throw new Error('PNJ introuvable.')
    return pnj
  }

  private async updatePnj(id: string, patch: Record<string, unknown>): Promise<Record<string, unknown>> {
    const pnj = await this.requirePnj(id)
    const item = { ...pnj, ...patch }
    await this.updateReference('pnj', { action: 'upsert', item })
    return item
  }

  private foundryActorUuid(pnj: Record<string, unknown>): string | null { return typeof pnj.foundryActorUuid === 'string' && /^Actor\.[A-Za-z0-9]+$/.test(pnj.foundryActorUuid) ? pnj.foundryActorUuid : null }
  private errorMessage(error: unknown): string { return error instanceof Error ? error.message : 'Foundry indisponible.' }

  private async downloadPortrait(urlValue: unknown): Promise<{ bytes: Uint8Array; mimeType: string }> {
    if (typeof urlValue !== 'string') throw new Error('URL manquante.')
    let url: URL
    try { url = new URL(urlValue) } catch { throw new Error('URL invalide.') }
    for (let redirects = 0; redirects < 4; redirects++) {
      await this.assertPublicUrl(url)
      const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15_000) })
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('location')
        if (!location) throw new Error('Redirection invalide.')
        url = new URL(location, url)
        continue
      }
      if (!response.ok || !response.headers.get('content-type')?.toLowerCase().startsWith('image/')) throw new Error('Impossible de récupérer cette URL.')
      if (Number(response.headers.get('content-length') ?? 0) > MAX_PORTRAIT_BYTES) throw new Error('Image trop volumineuse (maximum 10 Mo).')
      const reader = response.body?.getReader()
      if (!reader) throw new Error('Impossible de récupérer cette URL.')
      const chunks: Uint8Array[] = []
      let size = 0
      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          size += value.byteLength
          if (size > MAX_PORTRAIT_BYTES) {
            await reader.cancel()
            throw new Error('Image trop volumineuse (maximum 10 Mo).')
          }
          chunks.push(value)
        }
      } finally {
        reader.releaseLock()
      }
      return { bytes: Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), size), mimeType: response.headers.get('content-type') ?? '' }
    }
    throw new Error('Trop de redirections.')
  }

  private async assertPublicUrl(url: URL): Promise<void> {
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || this.isPrivateAddress(url.hostname)) throw new Error('Cette adresse n’est pas autorisée.')
    const addresses = await lookup(url.hostname, { all: true })
    if (!addresses.length || addresses.some((entry) => this.isPrivateAddress(entry.address))) throw new Error('Cette adresse n’est pas autorisée.')
  }

  private async readScanCatalogue(): Promise<ScanCatalogue> {
    return await this.persistence.readCatalogueSnapshot() as ScanCatalogue
  }

  private scenarioDocumentLinks(
    catalogue: ScanCatalogue,
    targets: Map<string, { id: string; label: string | null }>
  ): Map<string, { id: string; label: string | null }> {
    const linked = new Map<
      string,
      { id: string; label: string | null }
    >()

    const addLinks = (
      targetId: unknown,
      documents: unknown
    ) => {
      if (
        typeof targetId !== 'string' ||
        !targets.has(targetId) ||
        !Array.isArray(documents)
      ) return

      const target = targets.get(targetId)!

      for (const rawLink of documents) {
        const link = this.asObject(rawLink)

        if (
          typeof link.fileId === 'string' &&
          !linked.has(link.fileId)
        ) {
          linked.set(link.fileId, target)
        }
      }
    }

    for (const entry of catalogue.entries ?? []) {
      addLinks(entry.id, entry.documents)

      for (const part of entry.parts ?? []) {
        addLinks(part.id, part.documents)
      }
    }

    return linked
  }

  private scenarioResourceTargets(catalogue: ScanCatalogue, scenarioId: string): Map<string, { id: string; label: string | null }> {
    const targets = new Map<string, { id: string; label: string | null }>()
    const add = (id: unknown, label: string | null) => {
      if (typeof id !== 'string' || !id.trim() || targets.has(id)) return false
      targets.set(id, { id, label })
      return true
    }
    const title = (value: Record<string, unknown>): string | null => {
      const titles = this.asObject(value.titles)
      return this.firstText(titles.fr, titles.original, value.titleFr, value.titleOriginal, value.name)
    }
    add(scenarioId, null)

    if (Number(catalogue.schemaVersion) === 3) {
      const records = [
        ...(catalogue.containers ?? []).map((value) => ({ value: this.asObject(value), parentId: value.parentId })),
        ...(catalogue.playableUnits ?? []).map((value) => ({ value: this.asObject(value), parentId: value.parentId })),
        ...(catalogue.components ?? []).map((value) => ({ value: this.asObject(value), parentId: value.ownerId }))
      ]
      let changed = true
      while (changed) {
        changed = false
        for (const { value, parentId } of records) {
          if (typeof parentId === 'string' && targets.has(parentId)) changed = add(value.id, title(value)) || changed
        }
      }
      return targets
    }

    const entries = (catalogue.entries ?? []).map((value) => this.asObject(value))
    const collections = (catalogue.collections ?? []).map((value) => this.asObject(value))
    const addParts = (parts: unknown) => {
      if (!Array.isArray(parts)) return false
      let changed = false
      for (const rawPart of parts) {
        const part = this.asObject(rawPart)
        changed = add(part.id, this.firstText(part.titleFr, part.titleOriginal, part.name)) || changed
        changed = addParts(part.parts) || changed
      }
      return changed
    }
    let changed = true
    while (changed) {
      changed = false
      for (const entry of entries) {
        if (!targets.has(String(entry.id ?? '')) && typeof entry.collectionId === 'string' && targets.has(entry.collectionId)) changed = add(entry.id, this.firstText(entry.titleFr, entry.titleOriginal, entry.name)) || changed
        if (targets.has(String(entry.id ?? ''))) changed = addParts(entry.parts) || changed
      }
      for (const collection of collections) {
        if (typeof collection.parentId === 'string' && targets.has(collection.parentId)) changed = add(collection.id, this.firstText(collection.titleFr, collection.titleOriginal, collection.name)) || changed
      }
    }
    return targets
  }

  private firstText(...values: unknown[]): string | null {
    const value = values.find((candidate) => typeof candidate === 'string' && candidate.trim())
    return typeof value === 'string' ? value.trim() : null
  }

  private async walkLibraryFiles(directory: string): Promise<{ pdfs: string[]; zips: string[]; ignoredMetadata: number }> {
    const entries = await readdir(directory, { withFileTypes: true })
    const nested = await Promise.all(entries.map(async (entry) => {
      // Les fichiers AppleDouble `._foo.pdf` sont des métadonnées macOS, pas des PDF réels.
      // Même chose pour les répertoires __MACOSX et quelques fichiers techniques courants.
      if (entry.name === '__MACOSX' || entry.name === '.DS_Store' || entry.name.startsWith('._')) {
        return { pdfs: [] as string[], zips: [] as string[], ignoredMetadata: 1 }
      }
      const target = resolve(directory, entry.name)
      if (entry.isDirectory()) return this.walkLibraryFiles(target)
      if (!entry.isFile()) return { pdfs: [] as string[], zips: [] as string[], ignoredMetadata: 0 }
      const path = this.normalizedPath(relative(this.libraryRoot, target))
      if (/\.(?:pdf|pd)$/i.test(entry.name)) return { pdfs: [path], zips: [], ignoredMetadata: 0 }
      if (/\.zip$/i.test(entry.name)) return { pdfs: [], zips: [path], ignoredMetadata: 0 }
      return { pdfs: [], zips: [], ignoredMetadata: 0 }
    }))
    return {
      pdfs: nested.flatMap((item) => item.pdfs).sort((left, right) => left.localeCompare(right, 'fr')),
      zips: nested.flatMap((item) => item.zips).sort((left, right) => left.localeCompare(right, 'fr')),
      ignoredMetadata: nested.reduce((total, item) => total + item.ignoredMetadata, 0)
    }
  }

  // PF2_SCAN_SHA256_RELOCATION_V1
  private async reconcilePdfPaths(catalogue: ScanCatalogue, knownPaths: string[], diskPaths: string[]): Promise<{
    added: string[]
    removed: string[]
    relocations: Array<{ cataloguePath: string; diskPath: string; reason: 'normalized-path' | 'unique-filename' | 'sha256' | 'sha256' }>
  }> {
    const known = [...new Set(knownPaths.map((path) => this.normalizedPath(path)))]
    const disk = [...new Set(diskPaths.map((path) => this.normalizedPath(path)))]
    const diskExact = new Set(disk)
    const exactKnown = new Set(known.filter((path) => diskExact.has(path)))
    const unmatchedKnown = known.filter((path) => !exactKnown.has(path))
    const unmatchedDisk = disk.filter((path) => !exactKnown.has(path))

    const relocations: Array<{ cataloguePath: string; diskPath: string; reason: 'normalized-path' | 'unique-filename' | 'sha256' | 'sha256' }> = []
    const usedKnown = new Set<string>()
    const usedDisk = new Set<string>()

    const pairUnique = (knownKey: (path: string) => string, diskKey: (path: string) => string, reason: 'normalized-path' | 'unique-filename' | 'sha256' | 'sha256') => {
      const knownByKey = new Map<string, string[]>()
      const diskByKey = new Map<string, string[]>()
      for (const path of unmatchedKnown) {
        if (usedKnown.has(path)) continue
        const key = knownKey(path)
        if (!key) continue
        knownByKey.set(key, [...(knownByKey.get(key) ?? []), path])
      }
      for (const path of unmatchedDisk) {
        if (usedDisk.has(path)) continue
        const key = diskKey(path)
        if (!key) continue
        diskByKey.set(key, [...(diskByKey.get(key) ?? []), path])
      }
      for (const [key, oldPaths] of knownByKey) {
        const newPaths = diskByKey.get(key) ?? []
        if (oldPaths.length !== 1 || newPaths.length !== 1) continue
        const cataloguePath = oldPaths[0]
        const diskPath = newPaths[0]
        usedKnown.add(cataloguePath)
        usedDisk.add(diskPath)
        relocations.push({ cataloguePath, diskPath, reason })
      }
    }

    pairUnique((path) => this.pathIdentity(path), (path) => this.pathIdentity(path), 'normalized-path')
    pairUnique((path) => this.filenameIdentity(path), (path) => this.filenameIdentity(path), 'unique-filename')

    const knownHash = new Map<string, string>()
    for (const file of catalogue.files ?? []) {
      const path = typeof file.path === 'string' ? this.normalizedPath(file.path) : ''
      if (!path || !unmatchedKnown.includes(path) || usedKnown.has(path)) continue
      const metadata = this.asObject(file.metadata)
      const hash = typeof file.sha256 === 'string' ? file.sha256 : typeof metadata.sha256 === 'string' ? metadata.sha256 : ''
      if (hash) knownHash.set(path, hash)
    }

    const diskHash = new Map<string, string>()
    for (const path of unmatchedDisk) {
      if (usedDisk.has(path)) continue
      const fingerprint = await this.libraryFileFingerprint(path)
      diskHash.set(path, fingerprint.sha256)
    }

    const knownByHash = new Map<string, string[]>()
    const diskByHash = new Map<string, string[]>()
    for (const [path, hash] of knownHash) knownByHash.set(hash, [...(knownByHash.get(hash) ?? []), path])
    for (const [path, hash] of diskHash) diskByHash.set(hash, [...(diskByHash.get(hash) ?? []), path])
    for (const [hash, oldPaths] of knownByHash) {
      const newPaths = diskByHash.get(hash) ?? []
      if (oldPaths.length !== 1 || newPaths.length !== 1) continue
      const cataloguePath = oldPaths[0]
      const diskPath = newPaths[0]
      usedKnown.add(cataloguePath)
      usedDisk.add(diskPath)
      relocations.push({ cataloguePath, diskPath, reason: 'sha256' })
    }

    return {
      added: unmatchedDisk.filter((path) => !usedDisk.has(path)),
      removed: unmatchedKnown.filter((path) => !usedKnown.has(path)),
      relocations: relocations.sort((left, right) => left.cataloguePath.localeCompare(right.cataloguePath, 'fr'))
    }
  }

  private async libraryFileFingerprint(relativePath: string): Promise<{ sha256: string; bytes: number }> {
    const target = resolve(this.libraryRoot, this.normalizedPath(relativePath))
    if (target !== this.libraryRoot && !target.startsWith(`${this.libraryRoot}${sep}`)) throw new Error('Chemin de bibliothèque refusé.')
    const bytes = await readFile(target)
    return { sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length }
  }

  private pathIdentity(path: string): string {
    return this.matchText(this.normalizedPath(path).replace(/\.(?:pdf|pd)$/i, ''))
  }

  private filenameIdentity(path: string): string {
    const filename = this.normalizedPath(path).split('/').at(-1) ?? path
    return this.matchText(filename.replace(/\.(?:pdf|pd)$/i, ''))
  }

  private buildResourceInventory(catalogue: ScanCatalogue, zipPaths: string[]): ResourceBundleInventory {
    const scannedAt = new Date().toISOString()
    const targets = this.scanTargets(catalogue)
    const bundles = zipPaths.map((path, index): ResourceBundleRecord => {
      const match = this.matchTarget(path, targets, true)
      const filename = path.split('/').at(-1) ?? path
      return {
        id: `zip-${this.slug(path.replace(/\.zip$/i, '')) || index + 1}`,
        filename,
        path,
        targetId: match.targetId,
        scope: match.scope,
        presence: 'present',
        associationStatus: match.status,
        associationScore: match.score,
        evidence: match.evidence
      }
    })
    return { schemaVersion: 1, inventoryKnown: true, scannedAt, totalOnDisk: zipPaths.length, bundles }
  }

  private catalogueDocumentPaths(catalogue: ScanCatalogue): string[] {
    if (Number(catalogue.schemaVersion) === 3 && Array.isArray(catalogue.documents)) {
      return catalogue.documents.map((item) => typeof item.path === 'string' ? this.normalizedPath(item.path) : '').filter(Boolean)
    }
    return Array.isArray(catalogue.files) ? catalogue.files.map((item) => typeof item.path === 'string' ? this.normalizedPath(item.path) : '').filter(Boolean) : []
  }

  private async applyCatalogueReconciliation(catalogue: ScanCatalogue, reconciliation: { relocations: Array<{ cataloguePath: string; diskPath: string; reason: 'normalized-path' | 'unique-filename' | 'sha256' }> }, added: string[], targets: ScanTarget[]): Promise<{ changed: boolean; relocated: number; inventoried: number; review: number }> {
    const version = Number(catalogue.schemaVersion)
    const documents = version === 3 && Array.isArray(catalogue.documents) ? catalogue.documents : null
    const files = Array.isArray(catalogue.files) ? catalogue.files as Array<Record<string, unknown>> : null
    if (!documents && !files) throw new Error('Catalogue SQLite invalide : aucun document/fichier disponible.')

    let relocated = 0
    for (const relocation of reconciliation.relocations) {
      const collection = documents ?? files!
      const document = collection.find((item) => typeof item.path === 'string' && this.normalizedPath(item.path) === this.normalizedPath(relocation.cataloguePath))
      if (!document) continue
      document.path = relocation.diskPath
      document.filename = relocation.diskPath.split('/').at(-1) ?? relocation.diskPath
      relocated++
    }

    const pending = Array.isArray(catalogue.reconciliation?.pending) ? [...catalogue.reconciliation!.pending as unknown[]] : []
    let review = 0
    // Index originals first when both an original and its translation are new.
    // This permits the translation to inherit the just-created original's target.
    for (const path of [...added].sort((left, right) =>
      Number(this.isTranslationPdf(left)) - Number(this.isTranslationPdf(right))
    )) {
      const filename = path.split('/').at(-1) ?? path
      const normalized = this.normalizedPath(path)
      const collection = documents ?? files!
      if (collection.some((item) => typeof item.path === 'string' && this.normalizedPath(item.path) === normalized)) continue

      const fingerprint = await this.libraryFileFingerprint(path)
      const translation = this.isTranslationPdf(path)
      // An independently matched translation can be associated to the parent
      // campaign instead of the volume. The explicit original/translation
      // pairing is stronger evidence than the filename's title score.
      // Schema V2 stores an association.itemId; V3 stores targetId.
      const originalCandidates = translation ? collection.filter((item) =>
        typeof item.path === 'string' &&
        !this.isTranslationPdf(String(item.path)) &&
        this.translationIdentity(String(item.path)) === this.translationIdentity(path)
      ) : []
      const original = originalCandidates.length === 1 ? originalCandidates[0] : null
      const originalId = original && typeof original.id === 'string' ? original.id : null
      const originalAssociation = this.asObject(original?.association)
      const originalTargetId = original && typeof original.targetId === 'string'
        ? original.targetId
        : typeof originalAssociation.itemId === 'string' ? originalAssociation.itemId : null
      const originalTarget = originalTargetId ? targets.find((candidate) => candidate.id === originalTargetId) : undefined
      const rawMatch = this.matchTarget(path, targets, false)
      const originalConfirmed = originalTarget && (
        originalAssociation.confidence === 'confirmée' ||
        originalAssociation.status === 'confirmed'
      )
      const match = originalTarget ? {
        ...rawMatch,
        targetId: originalTarget.id,
        campaignId: originalTarget.isCampaign ? originalTarget.id : this.firstCampaignAncestor(originalTarget, targets),
        status: originalConfirmed ? 'confirmed' as const : rawMatch.status === 'unassociated' ? 'review' as const : rawMatch.status,
        evidence: [...new Set([...rawMatch.evidence, 'traduction liée au PDF original'])]
      } : rawMatch
      const info = this.isInformationPdf(path)
      const category = this.documentCategory(path)
      const target = match.targetId ? targets.find((item) => item.id === match.targetId) : undefined
      const status: 'confirmed' | 'review' | 'unassociated' = category === 'rules' || category === 'setting' ? 'confirmed' : match.status === 'confirmed' ? 'confirmed' : match.targetId ? 'review' : 'unassociated'
      if (status !== 'confirmed') review++

      if (documents) {
        documents.push({
          id: `scan-${this.slug(path.replace(/\.(?:pdf|pd)$/i, ''))}`,
          filename, path, targetId: match.targetId, targetKind: target?.kind ?? null,
          role: info ? 'information' : category === 'map' || category === 'playerGuide' || category === 'rules' || category === 'setting' ? 'resource' : 'core',
          libraryCategory: category, isInformationFallback: info,
          association: { status, confidence: match.score, evidence: status === 'confirmed' && !match.targetId ? [`Catégorie ${category} déterminée par le chemin`] : match.evidence },
          ...(translation ? { language: 'FR', variant: 'translationUnofficial', translationOf: originalId } : {})
        })
      } else {
        files!.push({
          id: `scan-${this.slug(path.replace(/\.(?:pdf|pd)$/i, ''))}`,
          filename, path, extension: 'pdf', bytes: fingerprint.bytes, sha256: fingerprint.sha256, pages: null,
          roleHint: info ? 'information' : category,
          languageHint: translation ? 'fr' : this.languageHint(path),
          translationVariant: translation,
          ...(originalId ? { translationOf: originalId } : {}),
          association: {
            status: status === 'unassociated' ? 'non_associé' : 'associé',
            campaignId: match.campaignId,
            itemId: match.targetId,
            confidence: status === 'confirmed' ? 'confirmé' : 'à vérifier',
            evidence: status === 'confirmed' && !match.targetId ? [`Catégorie ${category} déterminée par le chemin`] : match.evidence
          }
        })
      }
      if (status !== 'confirmed') pending.push({ path, reason: 'Association automatique à vérifier', candidateId: match.targetId, evidence: match.evidence })
    }
    catalogue.reconciliation = { ...(catalogue.reconciliation ?? {}), pending, relocationsApplied: [...(Array.isArray(catalogue.reconciliation?.relocationsApplied) ? catalogue.reconciliation!.relocationsApplied as unknown[] : []), ...reconciliation.relocations.map((item) => ({ from: item.cataloguePath, to: item.diskPath }))] }
    await this.persistence.replaceCatalogueSnapshot(catalogue as Record<string, unknown>)
    return { changed: relocated > 0 || added.length > 0, relocated, inventoried: added.length, review }
  }

  private documentCategory(path: string): 'adventure' | 'map' | 'playerGuide' | 'rules' | 'setting' | 'information' | 'other' {
    const filename = path.split('/').at(-1) ?? path
    if (this.isInformationPdf(path)) return 'information'
    if (/^Règles\//i.test(path)) return 'rules'
    if (/^Univers\//i.test(path)) return 'setting'
    if (/\(map\)/i.test(filename) || /\/Cartes\//i.test(path)) return 'map'
    if (/\(player\)/i.test(filename) || /\/Guides joueurs\//i.test(path)) return 'playerGuide'
    if (/^Campagnes\//i.test(path)) return 'adventure'
    return 'other'
  }

  private scanTargets(catalogue: ScanCatalogue): ScanTarget[] {
    const result: ScanTarget[] = []

    if (Number(catalogue.schemaVersion) === 3 && (catalogue.playableUnits || catalogue.containers || catalogue.components)) {
      for (const container of catalogue.containers ?? []) {
        const id = typeof container.id === 'string' ? container.id : ''
        if (!id) continue
        const titles = this.asObject(container.titles)
        const isCampaign = container.containerType === 'campaign'
        result.push({ id, kind: 'container', isCampaign, parentId: typeof container.parentId === 'string' ? container.parentId : null, labels: this.scanLabels(titles.fr, titles.original, titles.aliases, id), numbers: this.scanNumbers(container.season) })
      }
      for (const unit of catalogue.playableUnits ?? []) {
        const id = typeof unit.id === 'string' ? unit.id : ''
        if (!id) continue
        const titles = this.asObject(unit.titles)
        result.push({ id, kind: 'playable', isCampaign: false, parentId: typeof unit.parentId === 'string' ? unit.parentId : null, labels: this.scanLabels(titles.fr, titles.original, titles.aliases, id), numbers: this.scanNumbers(unit.number) })
      }
      for (const component of catalogue.components ?? []) {
        const id = typeof component.id === 'string' ? component.id : ''
        if (!id) continue
        const titles = this.asObject(component.titles)
        result.push({ id, kind: 'component', isCampaign: false, parentId: typeof component.ownerId === 'string' ? component.ownerId : null, labels: this.scanLabels(titles.fr, titles.original, titles.aliases, id), numbers: this.scanNumbers(component.number) })
      }
      return result
    }

    const playablePartKinds = new Set(['volume_aventure', 'aventure_autonome', 'one_shot', 'aventure_communautaire'])
    for (const entry of catalogue.entries ?? []) {
      const id = typeof entry.id === 'string' ? entry.id : ''
      if (!id) continue
      const kind = typeof entry.kind === 'string' ? entry.kind : ''
      const isCampaign = kind === 'campaign'
      result.push({ id, kind: isCampaign ? 'container' : 'playable', isCampaign, parentId: typeof entry.collectionId === 'string' ? entry.collectionId : null, labels: this.scanLabels(entry.titleFr, entry.titleOriginal, entry.aliases, id), numbers: this.scanNumbers(entry.number) })
      for (const part of entry.parts ?? []) {
        const partId = typeof part.id === 'string' ? part.id : ''
        if (!partId) continue
        const partKind = typeof part.kind === 'string' ? part.kind : ''
        result.push({ id: partId, kind: isCampaign && playablePartKinds.has(partKind) ? 'playable' : 'component', isCampaign: false, parentId: id, labels: this.scanLabels(part.titleFr, part.titleOriginal, [], partId), numbers: this.scanNumbers(part.number, part.sequence) })
      }
    }
    for (const collection of catalogue.collections ?? []) {
      const id = typeof collection.id === 'string' ? collection.id : ''
      if (!id) continue
      const season = typeof collection.season === 'number' ? collection.season : null
      result.push({ id, kind: 'container', isCampaign: false, parentId: typeof collection.parentId === 'string' ? collection.parentId : null, labels: this.scanLabels(collection.titleFr, collection.titleOriginal, [], id), numbers: season === null ? [] : [String(season)] })
    }
    return result
  }

  private curationDescendantTargets(targets: ScanTarget[], rootId: string): ScanTarget[] {
    const result: ScanTarget[] = []
    const queue = [rootId]
    const seen = new Set<string>([rootId])
    while (queue.length) {
      const parentId = queue.shift()!
      for (const target of targets) {
        if (target.parentId !== parentId || seen.has(target.id)) continue
        seen.add(target.id)
        result.push(target)
        queue.push(target.id)
      }
    }
    return result
  }

  private scanLabels(fr: unknown, original: unknown, aliases: unknown, id: string): string[] {
    const values = [
      typeof fr === 'string' ? fr : '',
      typeof original === 'string' ? original : '',
      ...(Array.isArray(aliases) ? aliases.filter((value): value is string => typeof value === 'string') : []),
      id
    ]
    return [...new Set(values.map((value) => this.matchText(value)).filter((value) => value.length >= 4))]
  }

  private scanNumbers(...values: unknown[]): string[] {
    return [...new Set(values.flatMap((value) => {
      if (typeof value === 'number' && Number.isFinite(value)) return [String(value)]
      if (typeof value !== 'string') return []
      const text = value.trim()
      return text ? [text, ...([...text.matchAll(/\b\d{1,2}[-.]\d{1,2}\b/g)].map((match) => match[0]))] : []
    }).map((value) => this.matchText(value)).filter(Boolean))]
  }

  private matchTarget(path: string, targets: ScanTarget[], resourceBundle: boolean): {
    targetId: string | null
    campaignId: string | null
    scope: 'exact' | 'descendants'
    status: 'confirmed' | 'review' | 'unassociated'
    score: number | null
    evidence: string[]
  } {
    const full = this.matchText(path.replace(/\.(?:pdf|pd|zip)$/i, ''))
    const filename = this.matchText((path.split('/').at(-1) ?? path).replace(/\.(?:pdf|pd|zip)$/i, ''))
    const base = resourceBundle ? this.stripResourceWords(filename) : this.stripDocumentWords(filename)
    const directory = this.matchText(path.split('/').slice(0, -1).join(' '))
    const scored = targets.map((target) => {
      let score = 0
      const evidence: string[] = []
      for (const label of target.labels) {
        if (base === label) {
          score = Math.max(score, 120)
          evidence.push('nom exact')
        } else if (base.length >= 5 && (base.includes(label) || label.includes(base))) {
          const candidate = 82 + Math.min(18, Math.floor(Math.min(base.length, label.length) / 4))
          if (candidate > score) score = candidate
          evidence.push('titre dans le nom')
        } else if (full.includes(label) && label.length >= 8) {
          score = Math.max(score, 78)
          evidence.push('titre dans le chemin')
        } else if (directory.includes(label) && label.length >= 8) {
          score = Math.max(score, 64)
          evidence.push('dossier parent')
        }
      }
      for (const number of target.numbers) {
        // Canonical PFS filenames use S01-01 while catalogue numbers use 1-01.
        // Match both numeric parts exactly (not substrings of other seasons).
        const structured = /^(\d+)\s+(\d+)$/.exec(number)
        const pfs = /\bpfs\s+s?0*(\d+)\s+0*(\d+)\b/.exec(base)
        if (structured && pfs && Number(structured[1]) === Number(pfs[1]) && Number(structured[2]) === Number(pfs[2])) {
          score = Math.max(score, 92)
          evidence.push('numéro PFS')
          continue
        }
        if (!number || !base.includes(number)) continue
        const isStructuredNumber = /\d+\s+\d+/.test(number)
        if (isStructuredNumber && new RegExp(`\\bpfs\\s+${number.replace(/\s+/g, '\\s+')}\\b`).test(base)) {
          score = Math.max(score, 92)
          evidence.push('numéro PFS')
        } else if (isStructuredNumber) {
          score = Math.max(score, 68)
          evidence.push('numéro structuré')
        } else if (number.length >= 2) {
          score += 18
          evidence.push('numéro')
        }
      }
      if (resourceBundle && target.kind === 'component') score -= 25
      if (resourceBundle && target.isCampaign && /campagne|campaign|adventure path|\bap\b/.test(full)) {
        score += 12
        evidence.push('marqueur campagne')
      }
      return { target, score, evidence: [...new Set(evidence)] }
    }).filter((candidate) => candidate.score > 0).sort((a, b) => b.score - a.score)

    const best = scored[0]
    if (!best || best.score < 58) {
      return { targetId: null, campaignId: null, scope: 'exact', status: 'unassociated', score: best?.score ?? null, evidence: [] }
    }

    const second = scored[1]
    const ambiguous = Boolean(second && best.score - second.score < 8)
    const status: 'confirmed' | 'review' = best.score >= 92 && !ambiguous ? 'confirmed' : 'review'
    const campaignId = best.target.isCampaign ? best.target.id : this.firstCampaignAncestor(best.target, targets)

    return {
      targetId: best.target.id,
      campaignId,
      scope: best.target.isCampaign ? 'descendants' : 'exact',
      status,
      score: best.score,
      evidence: best.evidence
    }
  }

  private firstCampaignAncestor(target: ScanTarget, targets: ScanTarget[]): string | null {
    const byId = new Map(targets.map((item) => [item.id, item]))
    const seen = new Set<string>()
    let current: ScanTarget | undefined = target
    while (current?.parentId && !seen.has(current.parentId)) {
      seen.add(current.parentId)
      current = byId.get(current.parentId)
      if (current?.isCampaign) return current.id
    }
    return null
  }

  private isInformationPdf(path: string): boolean {
    return /(?:^|[\s._(\[-])(?:info|information)(?:[\s._)\]-]|$)/i.test(path.split('/').at(-1) ?? path)
  }


  private isTranslationPdf(path: string): boolean {
    const filename = path.split('/').at(-1) ?? path
    return /(?:^|[\s._(\[-])(?:trad|traduction|translated|vf)(?:[\s._)\]-]|$)/i.test(filename)
  }

  private translationIdentity(path: string): string {
    const filename = (path.split('/').at(-1) ?? path).replace(/\.(?:pdf|pd)$/i, '')
    return this.matchText(filename).replace(/\b(?:trad|traduction|translated|vf)\b/g, ' ').replace(/\s+/g, ' ').trim()
  }

  private languageHint(path: string): 'fr' | 'en' | undefined {
    const filename = path.split('/').at(-1) ?? path
    if (this.isTranslationPdf(path) || /(?:^|[\s._(\[-])(?:fr|vf)(?:[\s._)\]-]|$)/i.test(filename)) return 'fr'
    if (/(?:^|[\s._(\[-])(?:en|vo)(?:[\s._)\]-]|$)/i.test(filename)) return 'en'
    return undefined
  }

  private stripResourceWords(value: string): string {
    return value
      .replace(/\b(?:ressources?|resources?|foundry|foundryvtt|fvtt|assets?|pack|module)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  }

  private stripDocumentWords(value: string): string {
    return value
      .replace(/\b(?:info|information|fr|en|vf|vo|traduction|trad|officiel|officielle|partial|partiel|partielle)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  }

  private normalizedPath(value: string): string {
    return value.normalize('NFC').replace(/\\/g, '/').replace(/^\/+/, '')
  }

  private matchText(value: string): string {
    return value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[’']/g, ' ')
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .replace(/\s+/g, ' ')
  }

  private slug(value: string): string {
    return this.matchText(value).replace(/\s+/g, '-').slice(0, 180)
  }

  private isPrivateAddress(address: string): boolean {
    const value = address.replace(/^\[|\]$/g, '').toLowerCase()
    if (value === '::1' || value === '::' || value.startsWith('fc') || value.startsWith('fd') || value.startsWith('fe80:')) return true
    const parts = value.split('.').map(Number)
    return parts.length === 4 && (parts[0] === 10 || parts[0] === 127 || parts[0] === 0 || (parts[0] === 169 && parts[1] === 254) || (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) || (parts[0] === 192 && parts[1] === 168))
  }

  private validateCatalogue(value: Record<string, unknown>): void {
    for (const key of ['entries', 'collections', 'files', 'sections', 'arcs']) if (!Array.isArray(value[key])) throw new Error(`Catalogue invalide : ${key} doit être un tableau.`)
    this.validateUniqueIds(this.records(value.entries), 'entries')
    this.validateUniqueIds(this.records(value.collections), 'collections')
    this.validateUniqueIds(this.records(value.files), 'files')
  }

  private validatePlayableComponents(value: unknown): PlayableComponent[] {
    if (!Array.isArray(value)) throw new Error('playableComponents doit être un tableau.')
    const identifiers = new Set<string>()
    const orders = new Set<number>()
    return value.map((raw, index) => {
      const component = this.asObject(raw)
      const id = this.requiredString(component.id, `playableComponents[${index}].id`)
      if (identifiers.has(id)) throw new Error(`playableComponents contient un id dupliqué : ${id}.`)
      identifiers.add(id)
      const title = this.requiredString(component.title, `playableComponents[${index}].title`)
      const description = this.requiredString(component.description, `playableComponents[${index}].description`)
      const order = this.requiredInteger(component.order, `playableComponents[${index}].order`, 0)
      if (orders.has(order)) throw new Error(`playableComponents contient un ordre dupliqué : ${order}.`)
      orders.add(order)
      const continuity = this.asObject(component.continuity)
      const mode = this.requiredString(continuity.mode, `playableComponents[${index}].continuity.mode`) as PlayableComponentContinuityMode
      if (!(['free', 'soft_lock', 'hard_lock'] as string[]).includes(mode)) throw new Error(`Mode de continuité invalide : ${mode}.`)
      if (typeof continuity.returnToHubPossible !== 'boolean') throw new Error(`playableComponents[${index}].continuity.returnToHubPossible doit être un booléen.`)
      if (typeof continuity.recommendedSameParty !== 'boolean') throw new Error(`playableComponents[${index}].continuity.recommendedSameParty doit être un booléen.`)
      const normalized: PlayableComponent = {
        id, title, description, order,
        continuity: { mode, returnToHubPossible: continuity.returnToHubPossible, recommendedSameParty: continuity.recommendedSameParty, notes: typeof continuity.notes === 'string' ? continuity.notes.trim() : '' }
      }
      if (component.estimatedSessions !== undefined) {
        const duration = this.asObject(component.estimatedSessions)
        const min = this.requiredInteger(duration.min, `playableComponents[${index}].estimatedSessions.min`, 0)
        const max = this.requiredInteger(duration.max, `playableComponents[${index}].estimatedSessions.max`, min)
        if (max < min) throw new Error(`playableComponents[${index}].estimatedSessions.max doit être supérieur ou égal à min.`)
        normalized.estimatedSessions = { min, max }
      }
      return normalized
    }).sort((left, right) => left.order - right.order)
  }

  private requiredString(value: unknown, label: string): string {
    if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} est obligatoire.`)
    return value.trim()
  }

  private requiredInteger(value: unknown, label: string, minimum: number): number {
    if (!Number.isInteger(value) || Number(value) < minimum) throw new Error(`${label} doit être un entier supérieur ou égal à ${minimum}.`)
    return Number(value)
  }

  private validateUniqueIds(items: Record<string, unknown>[], label: string): void {
    const seen = new Set<string>()
    for (const item of items) {
      const id = typeof item.id === 'string' ? item.id.trim() : ''
      if (!id) throw new Error(`${label} contient une entrée sans id.`)
      if (seen.has(id)) throw new Error(`${label} contient un id dupliqué : ${id}.`)
      seen.add(id)
    }
  }

  private records(value: unknown): Record<string, unknown>[] { return Array.isArray(value) ? value.filter((item): item is Record<string, unknown> => this.isRecord(item)) : [] }
  private isRecord(value: unknown): value is Record<string, unknown> { return Boolean(value) && typeof value === 'object' && !Array.isArray(value) }

  private arrayDiff(current: Record<string, unknown>[], next: Record<string, unknown>[]): { current: number; next: number; added: number; updated: number; removed: number } {
    const before = new Map(current.map((item) => [String(item.id ?? ''), JSON.stringify(item)]))
    const after = new Map(next.map((item) => [String(item.id ?? ''), JSON.stringify(item)]))
    let added = 0, updated = 0, removed = 0
    for (const [id, value] of after) { if (!before.has(id)) added++; else if (before.get(id) !== value) updated++ }
    for (const id of before.keys()) if (!after.has(id)) removed++
    return { current: current.length, next: next.length, added, updated, removed }
  }

  private catalogueDiff(current: Record<string, unknown>, next: Record<string, unknown>): Record<string, unknown> {
    return {
      summary: {
        entries: this.arrayDiff(this.records(current.entries), this.records(next.entries)),
        collections: this.arrayDiff(this.records(current.collections), this.records(next.collections)),
        files: this.arrayDiff(this.records(current.files), this.records(next.files)),
        sections: this.arrayDiff(this.records(current.sections), this.records(next.sections)),
        arcs: this.arrayDiff(this.records(current.arcs), this.records(next.arcs))
      }
    }
  }

  private catalogueSelection(catalogue: Record<string, unknown>, targetId: string): Record<string, unknown> {
    const entries = this.records(catalogue.entries)
    const collections = this.records(catalogue.collections)
    const files = this.records(catalogue.files)
    const selectedIds = new Set<string>([targetId])
    const owner = entries.find((entry) => Array.isArray(entry.parts) && entry.parts.some((part) => this.isRecord(part) && part.id === targetId))
    if (owner && typeof owner.id === 'string') selectedIds.add(owner.id)
    const collectionQueue = [...selectedIds]
    while (collectionQueue.length) {
      const parent = collectionQueue.shift()!
      for (const collection of collections) if (collection.parentId === parent && typeof collection.id === 'string' && !selectedIds.has(collection.id)) { selectedIds.add(collection.id); collectionQueue.push(collection.id) }
    }
    for (const entry of entries) if (typeof entry.id === 'string' && (entry.id === targetId || (typeof entry.collectionId === 'string' && selectedIds.has(entry.collectionId)))) selectedIds.add(entry.id)
    const selectedEntries = entries.filter((entry) => typeof entry.id === 'string' && selectedIds.has(entry.id))
    const partIds = new Set(selectedEntries.flatMap((entry) => Array.isArray(entry.parts) ? entry.parts.flatMap((part) => this.isRecord(part) && typeof part.id === 'string' ? [part.id] : []) : []))
    const fileIds = new Set<string>()
    for (const entry of selectedEntries) {
      for (const link of Array.isArray(entry.documents) ? entry.documents : []) if (this.isRecord(link) && typeof link.fileId === 'string') fileIds.add(link.fileId)
      for (const part of Array.isArray(entry.parts) ? entry.parts : []) if (this.isRecord(part)) for (const link of Array.isArray(part.documents) ? part.documents : []) if (this.isRecord(link) && typeof link.fileId === 'string') fileIds.add(link.fileId)
    }
    const selectedFiles = files.filter((file) => {
      if (typeof file.id === 'string' && fileIds.has(file.id)) return true
      const association = this.asObject(file.association)
      return (typeof association.itemId === 'string' && (selectedIds.has(association.itemId) || partIds.has(association.itemId))) || (typeof association.campaignId === 'string' && selectedIds.has(association.campaignId))
    })
    return {
      scope: 'catalogue-selection', targetId, schemaVersion: catalogue.schemaVersion ?? 2, meta: catalogue.meta ?? {},
      entries: selectedEntries, collections: collections.filter((collection) => typeof collection.id === 'string' && selectedIds.has(collection.id)),
      files: selectedFiles, sections: this.records(catalogue.sections), arcs: this.records(catalogue.arcs), narrativeThreads: this.records(catalogue.narrativeThreads)
    }
  }

  private mergeCatalogueSelection(current: Record<string, unknown>, selection: Record<string, unknown>): Record<string, unknown> {
    const merge = (key: string) => {
      const map = new Map(this.records(current[key]).map((item) => [String(item.id ?? ''), item]))
      for (const item of this.records(selection[key])) map.set(String(item.id ?? ''), item)
      return [...map.values()]
    }
    const entries = merge('entries')
    const entryIds = new Set(entries.map(entry => String(entry.id)))
    const arcs = new Map(this.records(current.arcs).map(item => [String(item.id), item]))
    for (const arc of this.records(selection.arcUpserts)) {
      if (typeof arc.id !== 'string' || !arc.id || typeof arc.titleFr !== 'string' || !arc.titleFr.trim() || !Array.isArray(arc.entryIds) || !arc.entryIds.length || arc.entryIds.some(id => typeof id !== 'string' || !entryIds.has(id)) || new Set(arc.entryIds).size !== arc.entryIds.length) throw new Error('Arc invalide dans arcUpserts.')
      arcs.set(arc.id, arc)
    }
    return { ...current, entries, collections: merge('collections'), files: merge('files'), sections: current.sections ?? [], arcs: [...arcs.values()], narrativeThreads: current.narrativeThreads ?? [] }
  }

  private normalizeCuration(value: Record<string, unknown>): Record<string, unknown> {
    const data = { ...value }
    // V4 : entries est legacy ; byId doit gagner en cas de conflit.
    const byId = { ...this.asObject(data.entries), ...this.asObject(data.byId) }
    const set = (id: string, field: string, fieldValue: unknown) => {
      if (!id) return
      const entry = { ...this.asObject(byId[id]) }
      if (entry[field] === undefined) entry[field] = fieldValue
      byId[id] = entry
    }
    const migrate = (id: string, progress: unknown) => {
      const m = this.legacyProgressStatus(progress)
      if (m.excluded !== undefined) set(id, 'excluded', m.excluded)
      if (m.preparationStatus !== undefined) set(id, 'preparationStatus', m.preparationStatus)
      if (m.playStatus !== undefined) set(id, 'playStatus', m.playStatus)
    }
    for (const [id, raw] of Object.entries(byId)) {
      const entry = { ...this.asObject(raw) }
      if (entry.progress !== undefined) {
        const m = this.legacyProgressStatus(entry.progress)
        if (entry.excluded === undefined && m.excluded !== undefined) entry.excluded = m.excluded
        if (entry.preparationStatus === undefined && m.preparationStatus !== undefined) entry.preparationStatus = m.preparationStatus
        if (entry.playStatus === undefined && m.playStatus !== undefined) entry.playStatus = m.playStatus
        delete entry.progress
      }
      if (entry.excluded === true && entry.excludedReason === undefined) entry.excludedReason = 'rejected'
      if (entry.excluded === false && entry.excludedReason !== undefined) delete entry.excludedReason
      byId[id] = entry
    }
    this.strings(data.excludedCampaignIds).forEach((id) => set(id, 'inclusion', 'excluded'))
    this.strings(data.includedCampaignIds).forEach((id) => set(id, 'inclusion', 'reinstated'))
    this.strings(data.excludedScenarioIds).forEach((id) => set(id, 'inclusion', 'excluded'))
    const maps: Array<[string, string]> = [['playabilityByCampaign','playability'],['playabilityByScenario','playability'],['levelsByCampaign','levelsOverride'],['levelsByScenario','levelsOverride'],['placesByCampaign','placesOverride'],['placesByScenario','placesOverride']]
    for (const [source, field] of maps) for (const [id, fieldValue] of Object.entries(this.asObject(data[source]))) set(id, field, fieldValue)
    for (const source of ['progressByCampaign','progressByScenario']) for (const [id, progress] of Object.entries(this.asObject(data[source]))) migrate(id, progress)
    data.schemaVersion = 4
    data.byId = byId
    return data
  }

  private legacyProgressStatus(value: unknown): { excluded?: boolean; preparationStatus?: 'untreated' | 'selected' | 'ready'; playStatus?: 'none' | 'to_play' | 'in_progress' | 'played' } {
    if (value === 'Écarté') return { excluded: true }
    if (value === 'Sélectionné') return { preparationStatus: 'selected', playStatus: 'none' }
    if (value === 'À jouer') return { preparationStatus: 'selected', playStatus: 'to_play' }
    if (value === 'En cours') return { preparationStatus: 'untreated', playStatus: 'in_progress' }
    if (value === 'Joué') return { preparationStatus: 'untreated', playStatus: 'played' }
    return {}
  }

  private identifier(item: Record<string, unknown>): string {
    const id = typeof item.id === 'string' ? item.id.trim() : ''
    if (!id) throw new Error('Chaque entrée doit avoir un identifiant.')
    if (!this.name(item)) throw new Error('Chaque entrée doit avoir un nom.')
    return id
  }

  private name(item: Record<string, unknown>): string {
    return typeof item.nom === 'string' ? item.nom.trim() : ''
  }

  private strings(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
  }

  private asObject(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
  }
}
