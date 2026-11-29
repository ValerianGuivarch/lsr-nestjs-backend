/** This feature is intentionally limited to five guided PF2 characters.
 * Discord identities/owners are resolved dynamically from SQLite.
 */
export const GUIDED_CHARACTER_IDS = [
  'npc_pj_sashka', 'npc_pj_pepin', 'npc_pj_zab',
  'npc_pj_vaga', 'npc_pj_neyla_ketta',
] as const

export type PlayerHelpField = 'howToPlay' | 'nextLevel' | 'progression' | 'nextLevelFor' | 'unfinishedLevel'
export type PlayerHelpLevel = { currentLevel: number | null; theoreticalLevel: number | null;
  pendingLevelUp: boolean; levelToComplete: number | null; foundryUuid: string | null }

export function normalizeCharacterHelpName(name: string): string {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
}
export function selectHelpDiscordSection(
  help: { howToPlay: string; nextLevel: string; nextLevelFor: number | null },
  level: PlayerHelpLevel,
): { title: string; content: string; needsLevelUp: boolean } {
  if (level.pendingLevelUp) {
    const target = level.levelToComplete
    if (target === null) throw new Error('Un niveau à faire nécessite son niveau cible.')
    const isForLevel = help.nextLevelFor === target
    return {
      title: level.currentLevel === target ? 'Terminer son niveau ' + target
        : 'Faire son prochain niveau (' + target + ')',
      content: isForLevel && help.nextLevel.trim() ? help.nextLevel
        : 'Le guide pour le niveau ' + target + ' reste à préparer. Demande conseil au MJ avant de choisir tes dons.',
      needsLevelUp: true,
    }
  }
  return { title: 'Comment le jouer',
    content: help.howToPlay.trim() || 'Le guide de jeu de ce personnage reste à préparer avec le MJ.',
    needsLevelUp: false }
}

/** Split private character help at natural paragraph boundaries, without discarding text.
 * Each returned message fits Discord's 2,000-character message limit.
 * The first message contains the Foundry level context; continuations remain labelled.
 */
export function splitCharacterHelpDiscordMessages(
  displayName: string, sectionTitle: string, levelNote: string, content: string,
): string[] {
  const maxLength = 2_000
  const firstHeader = '**' + displayName + ' — ' + sectionTitle + '**\n_' + levelNote + '_\n\n'
  const continuationHeader = '**' + displayName + ' — ' + sectionTitle + ' (suite)**\n\n'
  const messages: string[] = []
  let remaining = content.trim()
  while (remaining.length) {
    const header = messages.length ? continuationHeader : firstHeader
    const space = maxLength - header.length
    if (space <= 0) throw new Error('Titre d’aide trop long pour Discord.')
    if (remaining.length <= space) {
      messages.push(header + remaining)
      break
    }
    // Prefer complete paragraphs, then lines, then words; a long paragraph
    // is still delivered in full instead of being truncated.
    let cut = remaining.lastIndexOf('\n\n', space)
    if (cut < space / 3) cut = remaining.lastIndexOf('\n', space)
    if (cut < space / 3) cut = remaining.lastIndexOf(' ', space)
    if (cut < space / 3) cut = space
    messages.push(header + remaining.slice(0, cut).trimEnd())
    remaining = remaining.slice(cut).trimStart()
  }
  return messages
}
