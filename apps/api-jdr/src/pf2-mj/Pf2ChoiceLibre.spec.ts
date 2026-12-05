import { choiceCatalogue, choiceModuleKey, Pf2ChoiceLibreController, Pf2ChoiceLibreService } from './Pf2ChoiceLibre'

describe('Choix libre catalogue', () => {
  it('flattens campaign parts, independent stories and transverse arcs without duplicating modules', () => {
    const entries = [
      {id:'campaign',kind:'campaign',titleFr:'Campagne',parts:[{id:'chapter',kind:'volume_aventure',titleFr:'Partie',playableComponents:[{id:'component',titleFr:'Module'}]}]},
      {id:'pfs',kind:'pfs-scenario',titleFr:'PFS'},
      {id:'bounty-ignore',kind:'bounty'},
    ]
    const result=choiceCatalogue(entries,[{id:'arc',titleFr:'Arc',entryIds:['pfs']}])
    expect(result.modules).toHaveLength(2)
    expect(result.modules.find(m=>m.key===choiceModuleKey('chapter','component'))).toMatchObject({campaignIds:['campaign'],title:'Module',group:'Partie'})
    expect(result.modules.find(m=>m.key===choiceModuleKey('pfs'))).toMatchObject({campaignIds:['pfs','arc']})
  })
  it('keeps a simple scenario with explicit components instead of creating a second synthetic module', () => {
    expect(choiceCatalogue([{id:'one',playableComponents:[{id:'a',title:'A'}]}],[]).modules.map(m=>m.key)).toEqual([choiceModuleKey('one','a')])
  })
  it('does not duplicate an adventure source placeholder when explicit modules exist', () => {
    const result=choiceCatalogue([{id:'a',kind:'adventure',playableComponents:[{id:'m',title:'Module'}],parts:[{id:'a-main',kind:'aventure_autonome'}]}],[])
    expect(result.modules.map(m=>m.key)).toEqual([choiceModuleKey('a','m')])
  })
  it('exposes existing Ghosts templates without quests or Foundry and copies only a matching table preparation',async()=>{
    const key=choiceModuleKey('season-of-ghosts-volume-1','chapter')
    const body={summary:'MJ',stages:[{id:'s',title:'Avant de jouer',blocks:[{id:'r',kind:'texte',title:'Récapitulatif',text:'Contexte'}]}]}
    const checklist={source:'done',template:'done',entities:'partial',foundry:'todo',review:'done'}
    const query=jest.fn(async(sql:string,args?:unknown[])=>{
      if(sql.includes('FROM pf2_choice_module'))return [{moduleKey:key,checklist:JSON.stringify(checklist),progress:'todo'}]
      if(sql.includes('FROM pf2_choice_template'))return [{moduleKey:key}]
      if(sql.includes('FROM pf2_session_preparation'))return args?.[1]==='season-of-ghosts'?[{bodyJson:JSON.stringify(body)}]:[]
      return []
    })
    const service=new Pf2ChoiceLibreService({query} as never,{} as never)
    jest.spyOn(service,'catalogue').mockResolvedValue(choiceCatalogue([{id:'season-of-ghosts',kind:'campaign',parts:[{id:'season-of-ghosts-volume-1',kind:'volume_aventure',playableComponents:[{id:'chapter'}]}]},{id:'legacy'}],[]))
    const result=await service.ghostsModules()
    expect(result).toMatchObject({campaigns:[{id:'season-of-ghosts'}],quests:[],characters:[],modules:[{key,hasTemplate:true,checklist:{foundry:'na'}}]})
    expect(result.modules).toHaveLength(1)
    await expect(service.saveTemplate({moduleKey:key,preparationId:'ghost-prep'})).resolves.toEqual({ok:true})
    expect(query.mock.calls.some(([sql,args])=>sql.includes('FROM pf2_session_preparation')&&args?.[1]==='season-of-ghosts')).toBe(true)
    await expect(service.saveModule({moduleKey:key,checklist,progress:'todo'})).resolves.toEqual({ok:true})
    const write=query.mock.calls.find(([sql])=>sql.startsWith('INSERT INTO pf2_choice_module'))
    expect(JSON.parse(write![1]![1] as string).foundry).toBe('na')
  })
  it('saves a standalone template without creating a session', async () => {
    const query=jest.fn().mockResolvedValue([])
    const service=new Pf2ChoiceLibreService({query} as never, {} as never)
    jest.spyOn(service,'catalogue').mockResolvedValue(choiceCatalogue([{id:'a'}],[]))
    const moduleKey=choiceModuleKey('a')
    const body={summary:'Préparation',stages:[{id:'s',title:'Étape',blocks:[{id:'recap',kind:'texte',title:'Récapitulatif',text:'Contexte et déroulé'},{id:'b',kind:'lore',text:'Secret'}]}]}
    await expect(service.saveTemplate({moduleKey,body})).resolves.toEqual({ok:true})
    await expect(service.saveTemplate({moduleKey,body:{stages:[{id:'s',title:'Étape',blocks:[]}]}})).rejects.toThrow('Récapitulatif')
    expect(query).toHaveBeenCalledTimes(1)
    expect(query.mock.calls[0][0]).toContain('pf2_choice_template')
    expect(JSON.parse(query.mock.calls[0][1][1]).stages[0].blocks[1]).toMatchObject({kind:'lore',text:'Secret',done:false})
    await expect(service.saveTemplate({moduleKey,body:{stages:[{id:'s',title:'Étape',blocks:[{id:'s',kind:'lore'}]}]}})).rejects.toThrow('dupliqué')
  })
  it('promotes a module temporary character once, keeps its private notes, and links it in the saved template', async () => {
    const key=choiceModuleKey('adventure')
    const body={summary:'',stages:[{id:'first',title:'Avant de jouer',blocks:[
      {id:'recap',kind:'texte',title:'Récapitulatif',text:'Contexte'},
      {id:'temporary',kind:'personnage',name:'Igrigi',ascendance:'Humain',text:'Note secrète MJ',portraitUrl:'assets/l7r/portraits/pnj/igrigi.webp'}
    ]}]}
    let saved=JSON.stringify(body)
    const inserts: Array<Record<string,unknown>>=[]
    const query=jest.fn(async(sql:string,args?:unknown[])=>{
      if(sql.includes('SELECT body_json AS bodyJson'))return [{bodyJson:saved}]
      if(sql.startsWith('INSERT INTO pf2_record')){inserts.push(JSON.parse(args![3] as string));return []}
      if(sql.startsWith('UPDATE pf2_choice_template')){saved=args![0] as string;return []}
      throw new Error('Unexpected SQL '+sql)
    })
    const service=new Pf2ChoiceLibreService({transaction:async(fn:(manager:{query:typeof query})=>Promise<unknown>)=>fn({query})} as never,{} as never)
    jest.spyOn(service,'catalogue').mockResolvedValue(choiceCatalogue([{id:'adventure'}],[]))
    const result=await service.promoteTemplateCharacter(key,'temporary')
    expect(result).toEqual(expect.objectContaining({created:true,npcId:expect.stringMatching(/^npc_igrigi_/)}))
    expect(inserts).toEqual([expect.objectContaining({nom:'Igrigi',ascendance:'Humain',notes:'Note secrète MJ',portrait:'assets/l7r/portraits/pnj/igrigi.webp',scope:'global'})])
    expect(JSON.parse(saved).stages[0].blocks[1]).toEqual(expect.objectContaining({npcId:result.npcId}))
    expect(await service.promoteTemplateCharacter(key,'temporary')).toEqual(expect.objectContaining({npcId:result.npcId,created:false}))
    expect(inserts).toHaveLength(1)
  })
  it('refuses a module conversion with an external portrait before creating a PNJ', async () => {
    const key=choiceModuleKey('adventure')
    const body={summary:'',stages:[{id:'first',title:'Avant de jouer',blocks:[
      {id:'recap',kind:'texte',title:'Récapitulatif',text:'Contexte'},
      {id:'temporary',kind:'personnage',name:'Visiteur',portraitUrl:'https://elsewhere.test/image.png'}
    ]}]}
    const query=jest.fn().mockResolvedValue([{bodyJson:JSON.stringify(body)}])
    const service=new Pf2ChoiceLibreService({transaction:async(fn:(manager:{query:typeof query})=>Promise<unknown>)=>fn({query})} as never,{} as never)
    jest.spyOn(service,'catalogue').mockResolvedValue(choiceCatalogue([{id:'adventure'}],[]))
    await expect(service.promoteTemplateCharacter(key,'temporary')).rejects.toThrow(/portrait/i)
    expect(query).toHaveBeenCalledTimes(1)
  })
  it('accepts partial preparation without marking a module ready', async () => {
    const key=choiceModuleKey('a')
    const checklist={source:'done',template:'done',entities:'partial',foundry:'partial',review:'todo'}
    const query=jest.fn(async (sql:string)=>sql.includes('FROM pf2_choice_module')?[{moduleKey:key,checklist:JSON.stringify(checklist),progress:'todo',remainingTasks:'Portrait de Nalla'}]:[])
    const persistence={listDiscordQuests:async()=>[],listDiscordQuestVotes:async()=>[],listPlayerIdentities:async()=>[],questLauncherId:async()=>null}
    const service=new Pf2ChoiceLibreService({query} as never,persistence as never)
    jest.spyOn(service,'catalogue').mockResolvedValue(choiceCatalogue([{id:'a'}],[]))
    await expect(service.saveModule({moduleKey:key,checklist,progress:'todo',remainingTasks:'Portrait de Nalla'})).resolves.toEqual({ok:true})
    expect(query.mock.calls.some(([sql, ...args])=>sql.includes('INSERT INTO pf2_choice_module') && JSON.stringify(args).includes('Portrait de Nalla'))).toBe(true)
    expect((await service.snapshot()).modules[0]).toMatchObject({ready:false,checklist,remainingTasks:'Portrait de Nalla'})
    await expect(service.saveModule({moduleKey:key,checklist,progress:'todo',remainingTasks:123})).rejects.toThrow('reste à faire')
  })
  it('saves independent nature, blocking and several player characters', async () => {
    const persistence={listDiscordQuests:async()=>[{id:'a',completed:false},{id:'b',completed:false}],questLauncherId:async()=>null}
    const query=jest.fn(async (sql:string)=>sql.includes('pf2_player_character_profile')?[{id:'eos'},{id:'eryn'}]:[])
    const service=new Pf2ChoiceLibreService({query} as never,persistence as never)
    jest.spyOn(service,'catalogue').mockResolvedValue(choiceCatalogue([{id:'c'}],[]))
    const data={nature:'rp',blocked:true,personal:true,characterIds:['eos','eryn'],dependsOnQuestId:'',campaignId:'c',moduleKey:'',note:'Attendre'}
    await expect(service.saveQuest('a',data)).resolves.toEqual({ok:true})
    expect(query.mock.calls.find(([sql])=>sql.includes('INSERT INTO pf2_choice_quest'))?.[0]).toContain('character_ids')
    await expect(service.saveQuest('a',{...data,characterIds:[]})).rejects.toThrow('Choisir au moins un PJ')
    await expect(service.saveQuest('a',{...data,characterIds:['unknown']})).rejects.toThrow('Personnage joueur inconnu')
  })
  it('allows a dependent quest but rejects a self-link or independent module', async () => {
    const persistence={listDiscordQuests:async()=>[{id:'a',completed:false},{id:'b',completed:false}],questLauncherId:async()=>null}
    const query=jest.fn().mockResolvedValue([])
    const service=new Pf2ChoiceLibreService({query} as never,persistence as never)
    jest.spyOn(service,'catalogue').mockResolvedValue(choiceCatalogue([{id:'c'}],[]))
    const data={nature:'dependent',blocked:false,personal:false,characterIds:[],dependsOnQuestId:'b',campaignId:'c',moduleKey:'',note:''}
    await expect(service.saveQuest('a',data)).resolves.toEqual({ok:true})
    await expect(service.saveQuest('a',{...data,dependsOnQuestId:'a'})).rejects.toThrow('autre quête')
    await expect(service.saveQuest('a',{...data,moduleKey:choiceModuleKey('c')})).rejects.toThrow('module autonome')
    query.mockImplementation(async (sql:string)=>sql.includes('depends_on_thread_id AS dependsOnQuestId')?[{threadId:'b',nature:'dependent',dependsOnQuestId:'a'}]:[])
    await expect(service.saveQuest('a',data)).rejects.toThrow('quête principale')
  })
  it('uses the MJ trust model without a separate access key', () => {
    const controller=new Pf2ChoiceLibreController({snapshot:()=>({ok:true})} as unknown as Pf2ChoiceLibreService)
    expect(controller.list()).toEqual({ok:true})
  })
})
