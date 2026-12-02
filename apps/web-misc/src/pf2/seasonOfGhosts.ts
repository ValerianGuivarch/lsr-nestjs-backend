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
  classe: 'Toutes les classes proposées ici conviennent. Le pistolier est déconseillé en raison des ressources locales. Évitez les spécialisations sans solution de rechange.',
  historique: 'Les historiques ordinaires peuvent être adaptés à votre enfance à Willowshore. Les six historiques locaux sont également proposés ; leurs règles figurent dans le guide des joueurs.',
  dieu: 'Cultes locaux parmi les fiches actuellement disponibles. La liste complète des croyances, dont le Sangpotshi, figure dans le guide des joueurs.',
  origine: 'Tous les personnages ont grandi à Willowshore, au Shenmen, même si leur famille est venue d’ailleurs.',
}

export function seasonOfGhostsEntries<T extends CampaignEntry>(tab: CampaignTab, entries: readonly T[]): (T | CampaignEntry)[] {
  switch (tab) {
    case 'ascendance': return entries.filter(entry => localAncestries.has(entry.id))
    case 'classe': return entries.filter(entry => entry.id !== 'gunslinger')
    case 'historique': return [...localBackgrounds, ...entries.filter(entry => entry.rarity === 'commune')]
    case 'dieu': return entries.filter(entry => localDeities.has(entry.id))
    case 'origine': return [localOrigin]
  }
}
