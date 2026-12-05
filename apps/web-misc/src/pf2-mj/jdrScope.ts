export type JdrTable = 'pathfinder-society' | 'season-of-ghosts'
export const GHOSTS = 'season-of-ghosts' as const
export const SOCIETY = 'pathfinder-society' as const
export function isGhostsWork(id: string | null | undefined): boolean {
  return id === GHOSTS || /^season-of-ghosts-volume-[1-4]$/.test(id ?? '')
}
export function tableForWork(id: string | null | undefined): JdrTable {
  return isGhostsWork(id) ? GHOSTS : SOCIETY
}
export function tableForModule(module: {campaignIds:string[];scenarioId?:string}): JdrTable {
  return module.campaignIds.includes(GHOSTS) || isGhostsWork(module.scenarioId) ? GHOSTS : SOCIETY
}
export function tableFromSearch(search:string): JdrTable | null {
  const params=new URLSearchParams(search)
  const table=params.get('table')
  if(table===GHOSTS||table===SOCIETY)return table
  if(isGhostsWork(params.get('campaignId'))||isGhostsWork(params.get('scenarioId')))return GHOSTS
  try {if(isGhostsWork(JSON.parse(params.get('moduleKey')??'null')?.[0]))return GHOSTS}catch{}
  return null
}
