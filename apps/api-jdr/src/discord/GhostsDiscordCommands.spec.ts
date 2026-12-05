import { ghostsCommandDefinitions, handleGhostsCommand, handleGhostsSelection, parsePlanningDates } from './GhostsDiscordCommands'

describe('Ghosts Discord planning and selection', () => {
  function command(name:string, options:Record<string,string> = {}) {
    return {commandName:name,guildId:'ghosts',channelId:'table',user:{id:'mj'},memberPermissions:{has:()=>true},
      options:{getString:(key:string)=>options[key]??null},reply:jest.fn(),deferReply:jest.fn(),editReply:jest.fn(),
      channel:{isSendable:()=>true,send:jest.fn()}}
  }
  it('validates and sorts distinct real future dates',()=>{
    expect(parsePlanningDates('2099-12-03, 2099-12-01,2099-12-01','2099-01-01')).toEqual(['2099-12-01','2099-12-03'])
    expect(()=>parsePlanningDates('2099-02-30,2099-03-01','2099-01-01')).toThrow()
    expect(()=>parsePlanningDates('2098-12-31,2099-03-01','2099-01-01')).toThrow()
  })
  it('publishes a multiple-choice native poll in the originating channel',async()=>{
    const i=command('proposer-date-seance',{dates:'2099-12-01,2099-12-03'})
    await handleGhostsCommand(i as never,{} as never,undefined)
    expect(i.channel.send).toHaveBeenCalledWith(expect.objectContaining({poll:expect.objectContaining({allowMultiselect:true,answers:[{text:'2099-12-01'},{text:'2099-12-03'}]})}))
  })
  it('announces the chosen date without changing legacy scheduling',async()=>{
    const i=command('valider-date-seance',{date:'2099-12-01'})
    const db={setGhostsPlanning:jest.fn()}
    await handleGhostsCommand(i as never,db as never,undefined)
    expect(db.setGhostsPlanning).toHaveBeenCalledWith('2099-12-01','ghosts','table')
    expect(i.channel.send).toHaveBeenCalledWith(expect.objectContaining({content:expect.stringContaining('2099-12-01')}))
  })
  it('requires an authorized selection from the same user, guild and channel; consumes it once',async()=>{
    const i=command('debut-seance',{titre:'La première séance','date-jeu':'7223-06-01'})
    const db={startGhostsSession:jest.fn().mockResolvedValue({sessionNumber:1,inGameStartDate:'7223-06-01'})}
    const codex={listPlayers:jest.fn().mockResolvedValue([{npcId:'pj-a',displayName:'A'},{npcId:'pj-b',displayName:'B'}])}
    await handleGhostsCommand(i as never,db as never,codex as never)
    const menu=i.editReply.mock.calls[0][0].components[0].toJSON().components[0]
    expect(menu.options.map((o:{value:string})=>o.value)).toEqual(['pj-a','pj-b'])
    expect(codex.listPlayers).toHaveBeenCalledWith('season-of-ghosts')
    expect(db.startGhostsSession).not.toHaveBeenCalled()
    const select={customId:menu.custom_id,guildId:'ghosts',channelId:'table',user:{id:'mj'},memberPermissions:{has:()=>true},values:['pj-a'],reply:jest.fn(),deferUpdate:jest.fn(),editReply:jest.fn()}
    await handleGhostsSelection({...select,channelId:'wrong'} as never,db as never)
    await handleGhostsSelection({...select,user:{id:'other'}} as never,db as never)
    await handleGhostsSelection({...select,values:['Actor.legacy']} as never,db as never)
    expect(db.startGhostsSession).not.toHaveBeenCalled()
    await handleGhostsSelection(select as never,db as never)
    await handleGhostsSelection(select as never,db as never)
    expect(select.editReply).toHaveBeenCalledWith(expect.objectContaining({content:expect.stringContaining('Calendrier impérial du Tian Xia) : 7223-06-01')}))
    expect(db.startGhostsSession).toHaveBeenCalledTimes(1)
    expect(db.startGhostsSession).toHaveBeenCalledWith(expect.objectContaining({participants:['pj-a'],title:'La première séance',inGameStartDate:'7223-06-01'}),'table','ghosts')
  })
  it('creates a PJ only for a verified human guild member',async()=>{
    const i={...command('pj-creer',{nom:'Hero'}),guild:{members:{fetch:jest.fn().mockResolvedValue({})}}}
    Object.assign(i.options,{getUser:()=>({id:'player',bot:false})})
    const codex={createGhostsPlayer:jest.fn().mockResolvedValue({displayName:'Hero'})}
    await handleGhostsCommand(i as never,{} as never,codex as never)
    expect(codex.createGhostsPlayer).toHaveBeenCalledWith({displayName:'Hero',discordUserId:'player'})
    i.guild.members.fetch.mockRejectedValue(new Error('missing'))
    await handleGhostsCommand(i as never,{} as never,codex as never)
    expect(codex.createGhostsPlayer).toHaveBeenCalledTimes(1)
  })
  it('scopes owner changes to Ghosts',async()=>{
    const i={...command('pj-proprietaire',{personnage:'pj'}),guild:{members:{fetch:jest.fn().mockResolvedValue({})}}}
    Object.assign(i.options,{getUser:()=>({id:'player',bot:false}),getBoolean:()=>false})
    const codex={assignPlayerOwner:jest.fn(),removePlayerOwner:jest.fn().mockResolvedValue(true)}
    await handleGhostsCommand(i as never,{} as never,codex as never)
    expect(codex.assignPlayerOwner).toHaveBeenCalledWith('player','pj','season-of-ghosts')
    Object.assign(i.options,{getBoolean:()=>true})
    await handleGhostsCommand(i as never,{} as never,codex as never)
    expect(codex.removePlayerOwner).toHaveBeenCalledWith('player','pj','season-of-ghosts')
  })
  it('registers planning and removes manual participant ids',()=>{
    const defs=ghostsCommandDefinitions()
    expect(defs.map(d=>d.name)).toContain('proposer-date-seance')
    expect(defs.find(d=>d.name==='debut-seance')?.options?.map(o=>o.name)).not.toContain('participants')
  })
})
