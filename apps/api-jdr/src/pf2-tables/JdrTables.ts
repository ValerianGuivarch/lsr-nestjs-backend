/** A table is a group of players, not a campaign in the shared catalogue. */
export const JDR_TABLES = {
  'pathfinder-society': {
    name: 'Société des Éclaireurs',
    discordGuildEnv: 'DISCORD_GUILD_ID',
    progression: 'career-xpc',
    foundryEnabled: true,
    questsEnabled: true,
    reputationsEnabled: true,
    contactsEnabled: true,
  },
  'season-of-ghosts': {
    name: 'La Saison des Fantômes',
    discordGuildEnv: 'DISCORD_SEASON_OF_GHOSTS_GUILD_ID',
    progression: 'standard-pf2',
    calendar: { label: 'Calendrier impérial du Tian Xia', startYear: 7223 },
    foundryEnabled: false,
    questsEnabled: false,
    reputationsEnabled: false,
    contactsEnabled: false,
  },
} as const

export type JdrTableId = keyof typeof JDR_TABLES
export const LEGACY_JDR_TABLE_ID: JdrTableId = 'pathfinder-society'
export type JdrTable = (typeof JDR_TABLES)[JdrTableId]
export type DiscordGuildConfiguration = Readonly<Record<string, string | undefined>>

export function isJdrTableId(value: unknown): value is JdrTableId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(JDR_TABLES, value)
}

/** Unconfigured or ambiguous guilds must never fall back to the legacy table. */
export function tableForDiscordGuild(
  guildId: string | null | undefined,
  env: DiscordGuildConfiguration = process.env,
): JdrTableId | null {
  if (!guildId) return null
  const matches = (Object.keys(JDR_TABLES) as JdrTableId[]).filter(
    id => env[JDR_TABLES[id].discordGuildEnv]?.trim() === guildId,
  )
  return matches.length === 1 ? matches[0] : null
}

/** The catalogue remains common; table assignment concerns play, not ownership of resources. */
export function tableForCampaign(campaignId: string): JdrTableId {
  return campaignId === 'season-of-ghosts' ? 'season-of-ghosts' : LEGACY_JDR_TABLE_ID
}
