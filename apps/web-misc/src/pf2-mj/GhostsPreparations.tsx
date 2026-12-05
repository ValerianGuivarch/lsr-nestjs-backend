import { useEffect, useState } from 'react'
type Stage={id:string;title:string;time:string;notes:string;done:boolean;blocks:Block[]}
type Block={id:string;kind:'texte'|'checklist'|'rencontre'|'loot'|'lore';title:string;text:string;done:boolean}
type Preparation={id:string;title:string;campaignId:string;sessionId:string|null;revision:number;body:{summary:string;stages:Stage[]}}
type Session={id:string;number:number;title:string}
const base='/apil7r/pf2-mj/session-preparations'
async function call<T>(path='',method='GET',body?:unknown):Promise<T>{
  const response=await fetch(base+path+'?table=season-of-ghosts',{method,cache:'no-store',...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})})
  const data=await response.json()
  if(!response.ok)throw Error(data.message||'Préparation indisponible.')
  return data as T
}
const kinds={texte:'Texte',checklist:'Checklist',rencontre:'Rencontre',loot:'Butin',lore:'Contexte'}
export default function GhostsPreparations(){
  const [items,setItems]=useState<Preparation[]>([])
  const [sessions,setSessions]=useState<Session[]>([])
  const [date,setDate]=useState<string|null>(null)
  const [draft,setDraft]=useState<Preparation|null>(null)
  const [dirty,setDirty]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  async function load(){
    const [list,sess,plan]=await Promise.all([call<Preparation[]>(),call<Session[]>('/sessions'),fetch('/apil7r/pf2-mj/sessions/ghosts/planning',{cache:'no-store'}).then(async r=>{if(!r.ok)throw Error('Planification indisponible.');return r.json()})])
    setItems(list);setSessions(sess);setDate(plan?.date??null)
  }
  useEffect(()=>{void load().catch(e=>setError(String(e)))},[])
  function edit(next:Preparation){setDraft(next);setDirty(true)}
  function select(next:Preparation|null){if(dirty&&!window.confirm('Abandonner les modifications non enregistrées ?'))return;setDraft(next);setDirty(Boolean(next&&!next.id))}
  async function save(){
    if(!draft)return
    setBusy(true);setError('')
    try{const saved=await call<Preparation>(draft.id?'/'+encodeURIComponent(draft.id):'',draft.id?'PATCH':'POST',draft);setDraft(saved);setDirty(false);await load()}catch(e){setError(String(e))}finally{setBusy(false)}
  }
  async function remove(){
    if(!draft?.id||!window.confirm('Supprimer cette préparation ?'))return
    setBusy(true);setError('')
    try{await call('/'+encodeURIComponent(draft.id),'DELETE');setDraft(null);setDirty(false);await load()}catch(e){setError(String(e))}finally{setBusy(false)}
  }
  return <section className="player-hub-panel">
    <h2>Préparations — La Saison des Fantômes</h2>
    <p>Prochaine date retenue : <strong>{date||'Non planifiée'}</strong></p>
    {error&&<p role="alert">{error}</p>}
    <button disabled={busy} onClick={()=>select({id:'',title:'Nouvelle préparation',campaignId:'season-of-ghosts',sessionId:null,revision:0,body:{summary:'',stages:[]}})}>Nouvelle préparation</button>
    <ul>{items.map(p=><li key={p.id}><button disabled={busy} onClick={()=>select(p)}>{p.title}</button></li>)}</ul>
    {draft&&<fieldset disabled={busy}>
      <label>Titre <input value={draft.title} onChange={e=>edit({...draft,title:e.target.value})}/></label>
      <label>Séance associée <select value={draft.sessionId??''} onChange={e=>edit({...draft,sessionId:e.target.value||null})}><option value="">À venir / non associée</option>{sessions.map(s=><option key={s.id} value={s.id}>Séance {s.number} — {s.title}</option>)}</select></label>
      <label>Résumé MJ <textarea rows={5} value={draft.body.summary} onChange={e=>edit({...draft,body:{...draft.body,summary:e.target.value}})}/></label>
      {draft.body.stages.map((stage,index)=>{
        const change=(next:Stage)=>edit({...draft,body:{...draft.body,stages:draft.body.stages.map((s,i)=>i===index?next:s)}})
        return <article key={stage.id} className="player-hub-panel">
          <label>Étape <input value={stage.title} onChange={e=>change({...stage,title:e.target.value})}/></label>
          <label>Horaire <input value={stage.time} onChange={e=>change({...stage,time:e.target.value})}/></label>
          <label>Notes <textarea value={stage.notes} onChange={e=>change({...stage,notes:e.target.value})}/></label>
          <label><input type="checkbox" checked={stage.done} onChange={e=>change({...stage,done:e.target.checked})}/> Terminée</label>
          {stage.blocks.map((block,bi)=>{
            const patch=(next:Block)=>change({...stage,blocks:stage.blocks.map((b,i)=>i===bi?next:b)})
            return <div key={block.id}>
              <label>Type <select value={block.kind} onChange={e=>patch({...block,kind:e.target.value as Block['kind']})}>{Object.entries(kinds).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
              <label>Titre <input value={block.title} onChange={e=>patch({...block,title:e.target.value})}/></label>
              <label>Contenu <textarea value={block.text} onChange={e=>patch({...block,text:e.target.value})}/></label>
              <label><input type="checkbox" checked={block.done} onChange={e=>patch({...block,done:e.target.checked})}/> Terminé</label>
              <button onClick={()=>change({...stage,blocks:stage.blocks.filter(b=>b.id!==block.id)})}>Retirer le bloc</button>
            </div>
          })}
          <button onClick={()=>change({...stage,blocks:[...stage.blocks,{id:crypto.randomUUID(),kind:'texte',title:'',text:'',done:false}]})}>Ajouter un bloc</button>
          <button onClick={()=>edit({...draft,body:{...draft.body,stages:draft.body.stages.filter(s=>s.id!==stage.id)}})}>Retirer l’étape</button>
        </article>
      })}
      <button onClick={()=>edit({...draft,body:{...draft.body,stages:[...draft.body.stages,{id:crypto.randomUUID(),title:'Nouvelle étape',time:'',notes:'',done:false,blocks:[]}]}})}>Ajouter une étape</button>
      <button disabled={!dirty||!draft.title.trim()} onClick={()=>void save()}>Enregistrer</button>
      {draft.id&&<button onClick={()=>void remove()}>Supprimer</button>}
      {dirty&&<p>Modifications non enregistrées.</p>}
    </fieldset>}
  </section>
}
