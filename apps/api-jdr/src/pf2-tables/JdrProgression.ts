import { levelForCareerXp, thresholdForCareerLevel } from '../pf2-sessions/Pf2CareerXp'
import { JDR_TABLES, type JdrTableId } from './JdrTables'

export type JdrProgression = {
  totalXp: number
  level: number
  xpIntoLevel: number
  xpForNextLevel: number
}

/** Pure display calculation; XP awards and participant identity remain persistence concerns. */
export function progressionForTable(tableId: JdrTableId, totalXp: number): JdrProgression {
  if (!Number.isSafeInteger(totalXp) || totalXp < 0) throw new RangeError('XP cumulée invalide.')
  if (JDR_TABLES[tableId].progression === 'standard-pf2') {
    return { totalXp, level: 1 + Math.floor(totalXp / 1000), xpIntoLevel: totalXp % 1000, xpForNextLevel: 1000 }
  }
  const level = levelForCareerXp(totalXp)
  const threshold = thresholdForCareerLevel(level)
  return { totalXp, level, xpIntoLevel: totalXp - threshold, xpForNextLevel: thresholdForCareerLevel(level + 1) - threshold }
}
