import {describe,it,expect} from 'vitest'
import {tableForWork,tableForModule,tableFromSearch} from './jdrScope'
describe('Table des campagnes',()=>{
  it('routes old Ghosts deep links to the closed table without reassigning the common catalogue',()=>{
    expect(tableForWork('season-of-ghosts-volume-1')).toBe('season-of-ghosts')
    expect(tableForWork('season-of-ghosts-other')).toBe('pathfinder-society')
    expect(tableForModule({campaignIds:['season-of-ghosts'],scenarioId:'chapter'})).toBe('season-of-ghosts')
    expect(tableFromSearch('?tab=templates&moduleKey='+encodeURIComponent(JSON.stringify(['season-of-ghosts-volume-1','sog-t1-c1-m1'])))).toBe('season-of-ghosts')
    expect(tableFromSearch('?campaignId=season-of-ghosts')).toBe('season-of-ghosts')
    expect(tableFromSearch('?table=pathfinder-society')).toBe('pathfinder-society')
  })
})
