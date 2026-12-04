import { JDR_TABLES, isJdrTableId, tableForDiscordGuild, tableForCampaign } from './JdrTables'
import { progressionForTable } from './JdrProgression'

describe('PF2 JDR tables', () => {
  const env = { DISCORD_GUILD_ID: '111', DISCORD_SEASON_OF_GHOSTS_GUILD_ID: '222' }
  it('assigns the campaign explicitly without changing the common catalogue',()=>{
    expect(tableForCampaign('season-of-ghosts')).toBe('season-of-ghosts')
    expect(tableForCampaign('seven-dooms-for-sandpoint')).toBe('pathfinder-society')
  })
  it('uses the independent Tian Xia imperial chronology starting in 7223',()=>{
    expect(JDR_TABLES['season-of-ghosts'].calendar).toEqual({label:'Calendrier impérial du Tian Xia',startYear:7223})
    expect(JDR_TABLES['pathfinder-society']).not.toHaveProperty('calendar')
  })
  it('resolves both guilds independently', () => {
    expect(tableForDiscordGuild('111', env)).toBe('pathfinder-society')
    expect(tableForDiscordGuild('222', env)).toBe('season-of-ghosts')
  })
  it('fails closed for unknown, missing and ambiguous guilds', () => {
    expect(tableForDiscordGuild('333', env)).toBeNull()
    expect(tableForDiscordGuild(null, env)).toBeNull()
    expect(tableForDiscordGuild('222', { DISCORD_GUILD_ID: '111' })).toBeNull()
    expect(tableForDiscordGuild('111', { ...env, DISCORD_SEASON_OF_GHOSTS_GUILD_ID: '111' })).toBeNull()
  })
  it('only accepts declared table ids', () => {
    expect(isJdrTableId('season-of-ghosts')).toBe(true)
    expect(isJdrTableId('constructor')).toBe(false)
    expect(isJdrTableId(null)).toBe(false)
  })
  it('disables Foundry and quest capabilities for Ghosts only', () => {
    expect(JDR_TABLES['season-of-ghosts']).toMatchObject({ foundryEnabled: false, questsEnabled: false })
    expect(JDR_TABLES['pathfinder-society']).toMatchObject({ foundryEnabled: true, questsEnabled: true })
  })
  it.each([[0,1,0],[999,1,999],[1000,2,0],[2350,3,350]])('uses standard PF2 for %i XP', (total,level,remaining) => {
    expect(progressionForTable('season-of-ghosts',total)).toEqual({totalXp:total,level,xpIntoLevel:remaining,xpForNextLevel:1000})
  })
  it.each([[0,1,0,300],[300,2,0,600],[950,3,50,1800],[406000,21,0,50000]])('preserves the historical XPC curve for %i XP', (total,level,remaining,next) => {
    expect(progressionForTable('pathfinder-society',total)).toEqual({totalXp:total,level,xpIntoLevel:remaining,xpForNextLevel:next})
  })
  it.each([-1,1.5,NaN,Infinity])('rejects invalid XP %s', total => {
    expect(() => progressionForTable('season-of-ghosts',total)).toThrow(RangeError)
  })
})
