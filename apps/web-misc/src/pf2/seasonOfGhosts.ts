// Adaptation de table fondée sur le guide des joueurs V2, sans révélations MJ.
// Les identifiants d'ascendance reflètent le catalogue du helper, pas leur rareté officielle.
type CampaignEntry = {
  id: string
  name: string
  nameEn?: string
  rarity?: string
  shortDescription?: string
  longDescription?: string
  originType?: string
  continent?: string
  region?: string
  accessibility?: string
  category?: string
}

type CampaignTab = 'ascendance' | 'classe' | 'historique' | 'dieu' | 'origine'

const localAncestries = new Set([
  'human', 'elf', 'halfling', 'kitsune', 'nagaji', 'tengu',
  'dwarf', 'gnome', 'goblin', 'hobgoblin', 'leshy', 'ratfolk',
  'samsaran', 'tanuki', 'yaoguai',
])

const localDeities = new Set([
  'abadar', 'calistria', 'daikitsu', 'desna', 'ketephys', 'kofusachi',
  'lady-nanbyo', 'lao-shu-po', 'nalinivati', 'pharasma', 'qi-zhong',
  'shelyn', 'shizuru', 'tsukiyo', 'yaezhing', 'hei-feng', 'lady-jingxi',
  'sangpotshi',
])

// Choix de table : ces historiques présupposent généralement un parcours
// itinérant, une position sociale ou une activité éloignée de Willowshore.
const backgroundsToDiscuss = new Set([
  'emissary', 'gladiator', 'miner', 'noble', 'nomad', 'sailor',
])

const classNotes: Record<string, string> = {
  thaumaturge: 'Très adapté : traditions populaires, objets symboliques et savoirs ésotériques.',
  animist: 'Très adapté : liens spirituels et traditions locales.',
  psychic: 'Adapté : privilégiez plusieurs types d’effets plutôt que le seul contrôle mental.',
  kineticist: 'Adapté : les traditions élémentaires du Tian Xia offrent de bonnes origines.',
  inventor: 'Adapté : artisanat et inventions sont possibles dans le village. Prévoyez des créations compatibles avec les ressources locales.',
  commander: 'Adapté : une formation dans la garde ou une école martiale locale est possible.',
  guardian: 'Adapté : protecteur du village, garde ou disciple martial.',
  necromancer: 'Adapté avec précautions : diversifiez les types de dégâts et respectez les traditions funéraires de votre communauté.',
  runesmith: 'Adapté : artisanat des signes, inscriptions et traditions magiques.',
  exemplar: 'À valider avec le MJ : classe rare, dont l’origine héroïque doit rester compatible avec une enfance à Willowshore.',
  gunslinger: 'Déconseillé : accès limité aux armes à feu et à leurs fournitures.',
}

export function seasonOfGhostsNote(tab: CampaignTab, entry: CampaignEntry): string | undefined {
  if (tab === 'classe') return classNotes[entry.id] ?? 'Compatible : choisissez une activité ou une formation cohérente avec votre vie à Willowshore.'
  if (tab === 'dieu') {
    if (entry.id === 'sangpotshi') return 'Philosophie locale : elle occupe une place importante dans les traditions du village.'
    if (entry.id === 'daikitsu' || entry.id === 'pharasma') return 'Culte local : un temple lui est consacré à Willowshore.'
    if (entry.id === 'hei-feng' || entry.id === 'lady-jingxi') return 'Foi accessible : les traditions tengus permettent d’intégrer ce culte, sans présumer d’un sanctuaire public.'
    if (['lady-nanbyo', 'lao-shu-po', 'yaezhing'].includes(entry.id)) return 'Culte connu à Willowshore : distinguez les offrandes traditionnelles d’une dévotion active. Validez des convictions compatibles avec l’entraide du groupe.'
    return localDeities.has(entry.id) ? 'Culte connu ou accessible à Willowshore.' : undefined
  }
  if (tab === 'historique') return entry.id.startsWith('sog-') ? 'Historique propre à Willowshore : recommandé.' : 'Adaptez votre parcours à une enfance et une activité dans le village ou ses environs.'
  return undefined
}

const localBackgrounds: CampaignEntry[] = [
  { id: 'sog-close-ties', name: 'Liens étroits', nameEn: 'Close Ties', shortDescription: 'Un ami, un parent, un apprenti ou un rival amical d’un habitant notable du village.' },
  { id: 'sog-folklore-enthusiast', name: 'Passionné de folklore', nameEn: 'Folklore Enthusiast', shortDescription: 'Vous collectionnez les légendes, histoires familiales et traditions de Willowshore.' },
  { id: 'sog-northridge-scholar', name: 'Érudit de Northridge', nameEn: 'Northridge Scholar', shortDescription: 'Vous rêvez de développer les lieux de savoir du village.' },
  { id: 'sog-outskirt-dweller', name: 'Habitant des environs', nameEn: 'Outskirt Dweller', shortDescription: 'Vous connaissez les bois et les chemins tranquilles autour de Willowshore.' },
  { id: 'sog-southbank-traditionalist', name: 'Traditionaliste de Southbank', nameEn: 'Southbank Traditionalist', shortDescription: 'Vous êtes attaché aux métiers de la terre, aux traditions et à l’entraide.' },
  { id: 'sog-willowshore-urchin', name: 'Enfant des rues de Willowshore', nameEn: 'Willowshore Urchin', shortDescription: 'Vous avez grandi dans les rues du village et appris à vous débrouiller.' },
].map(entry => ({
  ...entry,
  rarity: 'commune',
  longDescription: 'Historique propre à La Saison des Fantômes. Consultez le guide des joueurs pour ses caractéristiques, compétences, don et bienfait saisonnier.',
}))

const localOrigin: CampaignEntry = {
  id: 'sog-willowshore', name: 'Willowshore', region: 'Shenmen', continent: 'Tian Xia',
  originType: 'village', accessibility: 'origine de campagne',
  shortDescription: 'Vous avez grandi dans cette communauté du Shenmen.',
  longDescription: 'Vous êtes né ici ou votre famille s’est installée à Willowshore durant votre enfance. Vous connaissez les habitants, les chemins et les traditions locales.',
}

export const seasonOfGhostsHints: Record<CampaignTab, string> = {
  ascendance: 'Ascendances adaptées à Willowshore ou acceptées pour cette table. Les autres choix restent à discuter avec le MJ ; les raretés officielles ne changent pas.',
  classe: 'Les classes compatibles sont proposées, avec des conseils de campagne. Le pistolier est masqué ; l’Exemplar reste soumis à l’accord du MJ.',
  historique: 'Les historiques adaptés à une enfance à Willowshore et les six historiques locaux sont proposés. Les parcours atypiques ou éloignés de la vie du village sont à discuter avec le MJ.',
  dieu: 'Croyances du guide des joueurs V2 : cultes présents ou accessibles dans le village et philosophie du Sangpotshi. Une autre foi reste possible avec l’accord du MJ.',
  origine: 'Tous les personnages ont grandi à Willowshore, au Shenmen, même si leur famille est venue d’ailleurs.',
}

export function seasonOfGhostsEntries<T extends CampaignEntry>(tab: CampaignTab, entries: readonly T[]): (T | CampaignEntry)[] {
  switch (tab) {
    case 'ascendance': return entries.filter(entry => localAncestries.has(entry.id))
    case 'classe': return entries.filter(entry => entry.id !== 'gunslinger')
    case 'historique': return [...localBackgrounds, ...entries.filter(entry => entry.rarity === 'commune' && !backgroundsToDiscuss.has(entry.id))]
    case 'dieu': return entries.filter(entry => localDeities.has(entry.id))
    case 'origine': return [localOrigin]
  }
}
