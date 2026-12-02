import { useEffect, useMemo, useState } from 'react'
import './pf2.css'
import { seasonOfGhostsEntries, seasonOfGhostsHints, seasonOfGhostsNote } from './seasonOfGhosts'
import ascendancesData from './resources/pf2-ascendances.json'
import classesData from './resources/pf2-classes.json'
import historiquesData from './resources/pf2-historiques.json'
import dieuxData from './resources/pf2-dieux.json'
import originesData from './resources/pf2-origines.json'

type TabKey = 'historique' | 'ascendance' | 'classe' | 'dieu' | 'origine'

type Heritage = {
  nomHeritage: string
  descriptionHeritage: string
}

type Pf2Entry = {
  id: string
  name: string
  nameEn?: string
  urlImage?: string
  shortDescription?: string
  longDescription?: string
  rarity?: string
  difficulté?: string
  sourceUrl?: string
  sourceBook?: string
  longDescriptioon?: string
  /** Relative path of a verified PDF in PF2_LIBRARY_ROOT, never inferred from the name. */
  pdfPath?: string
  region?: string
  continent?: string
  position?: string
  category?: string
  scope?: string
  originType?: string
  accessibility?: string
  areasOfConcern?: string[]
  roleTags?: string[]
  heritages?: Heritage[]
  status?: string
}

type Pf2Data = {
  title?: string
  notes?: string[]
  ascendances?: Pf2Entry[]
  classes?: Pf2Entry[]
  historiques?: Pf2Entry[]
  dieux?: Pf2Entry[]
  origines?: Pf2Entry[]
}

type TabDefinition = {
  id: TabKey
  label: string
  title: string
  jsonKey: keyof Pick<Pf2Data, 'historiques' | 'ascendances' | 'classes' | 'dieux' | 'origines'>
}

type EntryFilterState = {
  rarity: string
  difficulty: string
}

type TabFilterState = Record<'ascendance' | 'classe', EntryFilterState>

const tabs: TabDefinition[] = [
  { id: 'ascendance', label: 'Ascendance', title: 'Ascendances', jsonKey: 'ascendances' },
  { id: 'classe', label: 'Classe', title: 'Classes', jsonKey: 'classes' },
  { id: 'historique', label: 'Historique', title: 'Historiques', jsonKey: 'historiques' },
  { id: 'dieu', label: 'Dieu', title: 'Dieux', jsonKey: 'dieux' },
  { id: 'origine', label: 'Origine', title: 'Origines', jsonKey: 'origines' }
]

function buildEntryMeta(entry: Pf2Entry): string[] {
  const values = [entry.position, entry.region, entry.continent]
  return values.filter((value): value is string => Boolean(value && value.trim()))
}

const rarityOrder = ['commune', 'peu commune', 'rare', 'unique', 'non précisée']

function normalizeRarity(rarity?: string): string {
  if (!rarity || !rarity.trim()) return 'non précisée'
  return rarity.trim().toLowerCase()
}

function toLabel(rarity?: string): string {
  return normalizeRarity(rarity)
}

function getRarityRank(rarity?: string): number {
  const normalized = normalizeRarity(rarity)
  const index = rarityOrder.indexOf(normalized)
  return index === -1 ? rarityOrder.length : index
}

function getEntryTitle(entry: Pf2Entry): string {
  return entry.name || entry.nameEn || entry.id
}

function hasUsableImage(url?: string): boolean {
  if (!url) return false
  const normalized = url.trim().toLowerCase()
  return normalized.length > 0 && normalized !== 'todo'
}

function getInitials(text: string): string {
  const parts = text.split(' ').filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase()
}

function getGroupKey(entry: Pf2Entry, tabId: TabKey): string {
  if (tabId === 'historique' && entry.id.startsWith('sog-')) return 'historiques de Willowshore'
  if (tabId === 'dieu') return entry.category ?? 'autre'
  if (tabId === 'origine') return entry.originType ?? 'autre'
  return normalizeRarity(entry.rarity)
}

function getEntryBadge(entry: Pf2Entry, tabId: TabKey): string {
  if (tabId === 'dieu') return entry.category ?? ''
  if (tabId === 'origine') return entry.accessibility ?? ''
  if (tabId === 'classe') return entry.difficulté ?? ''
  return toLabel(entry.rarity)
}

function getDifficultyLabel(value?: string): string {
  if (!value || !value.trim()) return 'non précisée'
  return value.trim().toLowerCase()
}

function getDifficultySortRank(value?: string): number {
  const normalized = getDifficultyLabel(value)
  const order = ['simple', 'intermédiaire', 'difficile', 'non précisée']
  const index = order.indexOf(normalized)
  return index === -1 ? order.length : index
}

const referenceBooks: { title: string; pdfPath?: string }[] = [
  { title: 'Livre des joueurs', pdfPath: 'Références/Règles/Règles - Livre des joueurs.pdf' },
  { title: 'Livre des joueurs 2', pdfPath: 'Références/Règles/Règles - Livre des joueurs 2.pdf' },
  { title: 'Livre du MJ', pdfPath: 'Références/Règles/Règles - Livre du MJ.pdf' }
]

function getPdfUrl(path: string): string {
  return '/apil7r/pf2-mj/bibliotheque/' + path.split('/').map(encodeURIComponent).join('/')
}


export function Pf2App() {
  useEffect(() => {
    const previousTitle = document.title
    const favicon = document.querySelector<HTMLLinkElement>('link[rel~="icon"]')
    const previousFaviconHref = favicon?.getAttribute('href') ?? null
    const previousFaviconType = favicon?.getAttribute('type') ?? null
    const icon = favicon ?? document.createElement('link')

    document.title = 'PF2 - La Société des Eclaireurs'
    icon.rel = 'icon'
    icon.type = 'image/png'
    icon.href = '/pf2-logo.png?v=2'

    if (!favicon) document.head.appendChild(icon)

    return () => {
      document.title = previousTitle

      if (!favicon) {
        icon.remove()
        return
      }

      if (previousFaviconHref === null) favicon.removeAttribute('href')
      else favicon.setAttribute('href', previousFaviconHref)

      if (previousFaviconType === null) favicon.removeAttribute('type')
      else favicon.setAttribute('type', previousFaviconType)
    }
  }, [])

  const [seasonOfGhosts, setSeasonOfGhosts] = useState(false)
  const [activeTab, setActiveTab] = useState<TabKey>('ascendance')
  const [expandedEntryId, setExpandedEntryId] = useState<string | null>(null)
  const [filtersByTab, setFiltersByTab] = useState<TabFilterState>({
    ascendance: { rarity: '', difficulty: '' },
    classe: { rarity: '', difficulty: '' }
  })

  const data = useMemo<Pf2Data>(() => ({
    ascendances: ascendancesData as Pf2Entry[],
    classes: classesData as Pf2Entry[],
    historiques: historiquesData as Pf2Entry[],
    dieux: dieuxData as Pf2Entry[],
    origines: originesData as Pf2Entry[],
  }), [])

  const currentTab = useMemo(() => tabs.find(tab => tab.id === activeTab) ?? tabs[0], [activeTab])
  const currentEntries = useMemo(() => {
    const entries = data[currentTab.jsonKey] ?? []
    return seasonOfGhosts ? seasonOfGhostsEntries(currentTab.id, entries) as Pf2Entry[] : entries
  }, [currentTab, data, seasonOfGhosts])

  const filterTabId = activeTab === 'ascendance' || activeTab === 'classe' ? activeTab : null

  const activeFilters = filterTabId ? filtersByTab[filterTabId] : null

  const rarityOptions = useMemo(() => {
    if (!activeFilters) return []
    return [...new Set(currentEntries.map(entry => normalizeRarity(entry.rarity)))]
      .sort((rarityA, rarityB) => getRarityRank(rarityA) - getRarityRank(rarityB))
  }, [activeFilters, currentEntries])

  const difficultyOptions = useMemo(() => {
    if (!activeFilters) return []
    return [...new Set(currentEntries.map(entry => getDifficultyLabel(entry.difficulté)))]
      .sort((difficultyA, difficultyB) => getDifficultySortRank(difficultyA) - getDifficultySortRank(difficultyB))
  }, [activeFilters, currentEntries])

  const filteredEntries = useMemo(() => {
    if (!activeFilters) return currentEntries

    return currentEntries.filter((entry) => {
      const matchesRarity = !activeFilters.rarity || normalizeRarity(entry.rarity) === activeFilters.rarity
      const matchesDifficulty = !activeFilters.difficulty || getDifficultyLabel(entry.difficulté) === activeFilters.difficulty
      return matchesRarity && matchesDifficulty
    })
  }, [activeFilters, currentEntries])

  const groupedEntries = useMemo(() => {
    const grouped = new Map<string, Pf2Entry[]>()

    filteredEntries.forEach((entry) => {
      const key = getGroupKey(entry, activeTab)
      const existing = grouped.get(key) ?? []
      existing.push(entry)
      grouped.set(key, existing)
    })

    return [...grouped.entries()]
      .sort(([keyA], [keyB]) => {
        if (activeTab === 'historique') {
          if (keyA === 'historiques de Willowshore') return -1
          if (keyB === 'historiques de Willowshore') return 1
        }
        if (activeTab === 'dieu' || activeTab === 'origine') return keyA.localeCompare(keyB, 'fr')
        return getRarityRank(keyA) - getRarityRank(keyB)
      })
      .map(([groupKey, entries]) => ({
        groupKey,
        entries: entries.sort((entryA, entryB) => getEntryTitle(entryA).localeCompare(getEntryTitle(entryB), 'fr'))
      }))
  }, [filteredEntries, activeTab])

  const expandedEntry = useMemo(() => {
    if (!expandedEntryId) return null
    return filteredEntries.find(entry => entry.id === expandedEntryId) ?? null
  }, [filteredEntries, expandedEntryId])

  return (
    <main className="pf2-page">
      <header className="pf2-hero">
        <p className="pf2-eyebrow">PF2 helper</p>
        <h1>Helper Pathfinder</h1>
        <p>Choisissez une ascendance, une classe, un historique, un dieu ou une origine pour votre personnage.</p>
        <section className="pf2-reference-books" aria-label="Livres de règles">
          <h2>Livres de règles</h2>
          <div className="pf2-reference-books-list">
            {referenceBooks.map(book => (
              book.pdfPath ? (
                <a key={book.title} className="pf2-pdf-link" href={getPdfUrl(book.pdfPath)} target="_blank" rel="noreferrer">
                  {book.title} — PDF
                </a>
              ) : (
                <span key={book.title} className="pf2-reference-missing">{book.title} <small>PDF non disponible</small></span>
              )
            ))}
          </div>
          <a className="pf2-reference-online" href="https://2e.aonprd.com/" target="_blank" rel="noreferrer">Consulter les règles en ligne (Archives of Nethys)</a>
        </section>
      </header>

      <section className="pf2-campaign-filter" aria-label="Filtre de campagne">
        <label className="pf2-campaign-toggle">
          <input
            type="checkbox"
            checked={seasonOfGhosts}
            onChange={(event) => {
              setSeasonOfGhosts(event.target.checked)
              setExpandedEntryId(null)
              setFiltersByTab({
                ascendance: { rarity: '', difficulty: '' },
                classe: { rarity: '', difficulty: '' },
              })
            }}
          />
          <span>La Saison des Fantômes</span>
        </label>
        <p>{seasonOfGhosts ? 'Filtre actif : choix adaptés à votre campagne.' : 'Afficher uniquement les choix adaptés à cette campagne.'}</p>
      </section>

      <nav className="pf2-tabs" aria-label="Sections Pathfinder">
        {tabs.map(tab => (
          <button
            key={tab.id}
            type="button"
            className={`pf2-tab ${tab.id === activeTab ? 'active' : ''}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      <section className="pf2-card" aria-live="polite">
        <h2>
          {currentTab.title}
          {' '}
          <span className="pf2-count">({filteredEntries.length})</span>
        </h2>

        {seasonOfGhosts && (
          <p className="pf2-campaign-hint">{seasonOfGhostsHints[activeTab]}</p>
        )}

        {activeFilters && (
          <div className="pf2-filters" aria-label="Filtres de liste">
            <label className="pf2-filter">
              <span>Rareté</span>
              <select
                value={activeFilters.rarity}
                onChange={(event) => {
                  const rarity = event.target.value
                  if (!filterTabId) return
                  setFiltersByTab((current) => ({
                    ...current,
                    [filterTabId]: {
                      ...current[filterTabId],
                      rarity
                    }
                  }))
                }}
              >
                <option value="">Tous</option>
                {rarityOptions.map(rarity => (
                  <option key={rarity} value={rarity}>{rarity}</option>
                ))}
              </select>
            </label>

            <label className="pf2-filter">
              <span>Difficulté</span>
              <select
                value={activeFilters.difficulty}
                onChange={(event) => {
                  const difficulty = event.target.value
                  if (!filterTabId) return
                  setFiltersByTab((current) => ({
                    ...current,
                    [filterTabId]: {
                      ...current[filterTabId],
                      difficulty
                    }
                  }))
                }}
              >
                <option value="">Tous</option>
                {difficultyOptions.map(difficulty => (
                  <option key={difficulty} value={difficulty}>{difficulty}</option>
                ))}
              </select>
            </label>
          </div>
        )}

        {filteredEntries.length === 0 && (
          <p>Aucune entrée ne correspond aux filtres actuels.</p>
        )}

        <div className="pf2-list">
          {groupedEntries.map((group) => (
            <section key={group.groupKey} className="pf2-rarity-group">
              <h3>
                {group.groupKey}
                {' '}
                <span className="pf2-count">({group.entries.length})</span>
              </h3>
              <div className="pf2-compact-grid">
                {group.entries.map((entry, index) => {
                  const title = getEntryTitle(entry)
                  const imageUrl = hasUsableImage(entry.urlImage) ? entry.urlImage : undefined
                  const isExpanded = expandedEntry?.id === entry.id
                  const entryKey = entry.id || `${currentTab.id}-${title}-${index}`
                  const badge = getEntryBadge(entry, activeTab)
                  const meta = buildEntryMeta(entry)
                  const campaignNote = seasonOfGhosts ? seasonOfGhostsNote(activeTab, entry) : undefined

                  return (
                    <article
                      key={entryKey}
                      className={`pf2-compact-item ${isExpanded ? 'is-expanded' : ''}`}
                    >
                      <button
                        type="button"
                        className="pf2-compact-trigger"
                        onClick={() => setExpandedEntryId(isExpanded ? null : entry.id)}
                        aria-expanded={isExpanded}
                      >
                        <div className={`pf2-compact-thumb ${activeTab === 'ascendance' ? 'pf2-compact-thumb--large' : ''}`} aria-hidden="true">
                          {imageUrl ? (
                            <>
                              <img
                                src={imageUrl}
                                alt=""
                                loading="lazy"
                                onError={(e) => {
                                  e.currentTarget.hidden = true;
                                  const sibling = e.currentTarget.nextSibling as HTMLElement | null;
                                  if (sibling) sibling.hidden = false;
                                }}
                              />
                              <span hidden>{getInitials(title)}</span>
                            </>
                          ) : (
                            <span>{getInitials(title)}</span>
                          )}
                        </div>

                        <div className="pf2-compact-content">
                          <p className="pf2-compact-title">{title}</p>
                          <p className="pf2-compact-short">{entry.shortDescription || 'Pas de résumé disponible.'}</p>
                          {campaignNote && <p className="pf2-compact-extra pf2-campaign-note">{campaignNote}</p>}
                          {activeTab === 'dieu' && entry.areasOfConcern && entry.areasOfConcern.length > 0 && (
                            <p className="pf2-compact-extra">{entry.areasOfConcern.slice(0, 4).join(' · ')}</p>
                          )}
                          {activeTab === 'classe' && entry.roleTags && entry.roleTags.length > 0 && (
                            <p className="pf2-compact-extra">{entry.roleTags.join(' · ')}</p>
                          )}                          {activeTab === 'ascendance' && entry.difficulté && (
                            <p className="pf2-compact-extra">{entry.difficulté}</p>
                          )}                          {activeTab === 'origine' && entry.continent && (
                            <p className="pf2-compact-extra">{entry.continent}</p>
                          )}
                        </div>
                        {badge && <span className="pf2-compact-rarity">{badge}</span>}
                      </button>

                      {isExpanded && (
                        <div className="pf2-inline-detail">
                          {meta.length > 0 && (
                            <p className="pf2-detail-meta">{meta.join(' · ')}</p>
                          )}
                          {activeTab === 'dieu' && entry.areasOfConcern && entry.areasOfConcern.length > 0 && (
                            <div className="pf2-tags">
                              {entry.areasOfConcern.map(concern => (
                                <span key={concern} className="pf2-tag">{concern}</span>
                              ))}
                            </div>
                          )}
                          {activeTab === 'classe' && entry.roleTags && entry.roleTags.length > 0 && (
                            <div className="pf2-tags">
                              {entry.roleTags.map(tag => (
                                <span key={tag} className="pf2-tag">{tag}</span>
                              ))}
                            </div>
                          )}
                          {(activeTab === 'ascendance' || activeTab === 'classe') && entry.difficulté && (
                            <div className="pf2-tags">
                              <span className="pf2-tag pf2-tag--difficulty">difficulté : {entry.difficulté}</span>
                            </div>
                          )}
                          {(activeTab === 'ascendance' || activeTab === 'classe' || entry.sourceBook || entry.sourceUrl) && (
                            <div className="pf2-entry-references">
                              {entry.sourceBook && <span className="pf2-reference-missing">Source : {entry.sourceBook}</span>}
                              {entry.pdfPath ? (
                                <a className="pf2-pdf-link" href={getPdfUrl(entry.pdfPath)} target="_blank" rel="noreferrer">PDF</a>
                              ) : (
                                (activeTab === 'ascendance' || activeTab === 'classe') && <span className="pf2-reference-missing">PDF non disponible</span>
                              )}
                              {entry.sourceUrl && (
                                <a className="pf2-pdf-link" href={entry.sourceUrl} target="_blank" rel="noreferrer">
                                  Règles en ligne
                                </a>
                              )}
                            </div>
                          )}
                          {activeTab === 'origine' && (entry.originType ?? entry.continent ?? entry.accessibility) && (
                            <p className="pf2-detail-meta">
                              {[entry.originType, entry.continent, entry.accessibility].filter(Boolean).join(' · ')}
                            </p>
                          )}
                          {(entry.longDescription || entry.longDescriptioon) && <p>{entry.longDescription || entry.longDescriptioon}</p>}
                          {activeTab === 'ascendance' && entry.heritages && entry.heritages.length > 0 && (
                            <div className="pf2-heritages">
                              <p className="pf2-heritages-title">Héritages</p>
                              <ul className="pf2-heritage-list">
                                {entry.heritages.map(h => (
                                  <li key={h.nomHeritage} className="pf2-heritage-item">
                                    <span className="pf2-heritage-name">{h.nomHeritage}</span>
                                    <span className="pf2-heritage-desc">{h.descriptionHeritage}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
                      )}
                    </article>
                  )
                })}
              </div>
            </section>
          ))}
        </div>
      </section>
    </main>
  )
}
