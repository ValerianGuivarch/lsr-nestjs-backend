// @vitest-environment jsdom
import React,{act} from 'react'
import {createRoot,type Root} from 'react-dom/client'
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest'
import GhostsPreparations from './GhostsPreparations'
const base='/apil7r/pf2-mj/session-preparations'
const query='?table=season-of-ghosts'
describe('Préparations des Fantômes',()=>{
  let container:HTMLDivElement
  let root:Root
  beforeEach(()=>{
    ;(globalThis as {IS_REACT_ACT_ENVIRONMENT?:boolean}).IS_REACT_ACT_ENVIRONMENT=true
    container=document.createElement('div')
    document.body.append(container)
    root=createRoot(container)
  })
  afterEach(async()=>{
    await act(async()=>root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  })
  it('loads the empty plan and permits saving a new draft immediately',async()=>{
    let stored:Record<string,unknown>|null=null
    vi.stubGlobal('fetch',vi.fn(async(resource:RequestInfo|URL,init?:RequestInit)=>{
      const url=String(resource)
      if(url===base+query&&init?.method==='POST'){
        stored={...JSON.parse(String(init.body)),id:'new-prep',revision:1}
        return new Response(JSON.stringify(stored))
      }
      if(url===base+query)return new Response(JSON.stringify(stored?[stored]:[]))
      if(url===base+'/sessions'+query)return new Response('[]')
      if(url.endsWith('/ghosts/planning'))return new Response(JSON.stringify({date:null}))
      throw Error('Unexpected request: '+url)
    }))
    await act(async()=>root.render(<GhostsPreparations/>))
    expect(container.textContent).toContain('Non planifiée')
    await act(async()=>[...container.querySelectorAll('button')].find(b=>b.textContent==='Nouvelle préparation')!.click())
    const save=[...container.querySelectorAll('button')].find(b=>b.textContent==='Enregistrer')!
    expect(save.disabled).toBe(false)
    await act(async()=>save.click())
    expect(stored).toMatchObject({title:'Nouvelle préparation',campaignId:'season-of-ghosts'})
  })
  it('loads the confirmed date and uses only scoped endpoints when creating a preparation',async()=>{
    let stored:Record<string,unknown>|null=null
    const fetchMock=vi.fn(async(resource:RequestInfo|URL,init?:RequestInit)=>{
      const url=String(resource)
      if(url===base+query&&init?.method==='POST'){
        stored={...JSON.parse(String(init.body)),id:'new-prep',revision:1}
        return new Response(JSON.stringify(stored))
      }
      if(url===base+query)return new Response(JSON.stringify(stored?[stored]:[]))
      if(url===base+'/sessions'+query)return new Response(JSON.stringify([{id:'ghost-session',number:1,title:'Fantômes'}]))
      if(url==='/apil7r/pf2-mj/sessions/ghosts/planning')return new Response(JSON.stringify({date:'2099-01-02'}))
      throw Error('Unexpected request: '+url)
    })
    vi.stubGlobal('fetch',fetchMock)
    await act(async()=>root.render(<GhostsPreparations/>))
    expect(container.textContent).toContain('2099-01-02')
    const click=async(label:string)=>await act(async()=>[...container.querySelectorAll('button')].find(b=>b.textContent===label)!.click())
    await click('Nouvelle préparation')
    expect(container.textContent).toContain('Séance 1 — Fantômes')
    await click('Ajouter une étape')
    await click('Ajouter un bloc')
    await click('Enregistrer')
    expect(stored).toMatchObject({campaignId:'season-of-ghosts',body:{stages:[{blocks:[{kind:'texte'}]}]}})
    expect(container.textContent).not.toContain('Modifications non enregistrées')
    expect(fetchMock.mock.calls.every(([resource])=>String(resource).endsWith(query)||String(resource).endsWith('/ghosts/planning'))).toBe(true)
  })
})
