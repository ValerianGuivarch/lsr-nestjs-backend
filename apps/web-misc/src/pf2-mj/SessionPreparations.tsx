import { GHOSTS, SOCIETY, tableForModule, type JdrTable } from './jdrScope'
"use client";

import { useEffect, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import './SessionPreparations.css'
import { removeBackgroundFromUrl } from './removeBackground'
import { moduleDisplayTitle, moduleInWork, sortedWorks } from './moduleLabels'

type BlockKind = 'personnage' | 'lore' | 'loot' | 'rencontre' | 'texte' | 'checklist' | 'illustration' | 'compteur'
type Counter = {min:number;max:number;initial:number;value:number;broadcast:boolean}
type Block = {
  id: string; kind: BlockKind; title: string; text: string; done: boolean; npcId?: string; assetId?: string;
  name?: string; ascendance?: string; portraitUrl?: string; showName?: boolean; quantity?: string;
  reference?: string; secret?: boolean; counter?: Counter;
}
type Stage = { id: string; title: string; time: string; notes: string; done: boolean; blocks: Block[] }
type Preparation = {
  id: string; title: string; campaignId: string | null; scenarioId: string | null;
  sessionId: string | null; revision: number; body: { summary: string; stages: Stage[] };
  updatedAt: string;
}
type Session = { id: string; number: number; title: string; channelId: string | null; channelName: string | null; ended: boolean }
type Npc = { id: string; nom: string; ascendance?: string; portrait?: string }
type Asset = { id: string; kind: 'personnage' | 'illustration'; campaignId: string; campaignTitle: string; title: string; portraitUrl: string; ascendance: string; revision: number }
type Option = { id: string; title: string }
const URL = '/apil7r/pf2-mj/session-preparations'
const blockLabels: Record<BlockKind, string> = { personnage: 'Personnage', lore: 'Lore', loot: 'Loot', rencontre: 'Rencontre', texte: 'Texte libre', checklist: 'Checklist', illustration: 'Illustration', compteur: 'Valeur évolutive' }
const blockKinds = Object.keys(blockLabels) as BlockKind[]

function blankStage(): Stage { return { id: crypto.randomUUID(), title: 'Nouvelle étape', time: '', notes: '', done: false, blocks: [] } }
function blankBlock(kind: BlockKind): Block {
  return { id: crypto.randomUUID(), kind, title: kind === 'personnage' ? '' : blockLabels[kind], text: '', done: false, name: '', ascendance: '', portraitUrl: '', showName: true, quantity: '', reference: '', secret: kind === 'lore', ...(kind==='compteur'?{counter:{min:0,max:10,initial:5,value:5,broadcast:false}}:{}) }
}
function ensureRecap(body: Preparation['body']): Preparation['body'] {
  if (body.stages[0]?.blocks[0]?.kind === 'texte' && body.stages[0].blocks[0].title === 'Récapitulatif') return body
  const recap = { ...blankBlock('texte'), title: 'Récapitulatif' }
  return { ...body, stages: [{ ...blankStage(), title: 'Avant de jouer', blocks: [recap] }, ...body.stages] }
}
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${URL}${path}`, { cache: 'no-store', ...init, headers: init?.headers })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(Array.isArray(data?.message) ? data.message.join(', ') : data?.message || `Erreur HTTP ${response.status}`)
  return data as T
}
function bodyInit(data: unknown): RequestInit { return { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) } }
function move<T>(items: T[], index: number, offset: number): T[] {
  const next = [...items]; const destination = index + offset
  if (destination < 0 || destination >= next.length) return next
  const [item] = next.splice(index, 1); next.splice(destination, 0, item)
  return next
}
function portraitUrl(value?: string): string {
  if (!value) return ''
  // Portraits added by the MJ app live in Foundry's assets directory and are
  // served through the existing image endpoint (not the PF2 public domain).
  const local = /^assets\/l7r\/portraits\/pnj\/([^/]+\.(?:webp|gif|png|jpe?g))$/i.exec(value)
  if (local) return `/apil7r/pf2-mj/portraits/${encodeURIComponent(local[1])}`
  return value.startsWith('assets/l7r/') ? `https://pf2.l7r.fr/${value}` : /^https:\/\//i.test(value) ? value : ''
}

type ModuleTemplate = { key:string; scenarioId?:string; title:string; group:string; campaignIds:string[]; hasTemplate:boolean; body:Preparation['body'] | null }
function ModuleTemplatePicker({draft,dirty,onImport,campaigns,table=SOCIETY}:{draft:Preparation;dirty:boolean;onImport:(stages:Stage[],summary:string)=>void;campaigns:Option[];table?:JdrTable}) {
  const [open,setOpen]=useState(false)
  const [templates,setTemplates]=useState<ModuleTemplate[]>([])
  const [selected,setSelected]=useState('')
  const [notice,setNotice]=useState('')
  const [busy,setBusy]=useState(false)
  const [onlyTemplates,setOnlyTemplates]=useState(true)
  const [campaignFilter,setCampaignFilter]=useState('')
  async function call(data?:unknown):Promise<ModuleTemplate[]> {
    const response=await fetch('/apil7r/pf2-mj/choice-libre/templates',{cache:'no-store',headers:{...(data?{'Content-Type':'application/json'}:{})},...(data?{method:'PUT',body:JSON.stringify(data)}:{})})
    if(!response.ok)throw new Error('Accès au modèle impossible (HTTP '+response.status+').')
    return response.json()
  }
  async function load() {setBusy(true);setNotice('');try{setTemplates(await call())}catch(e){setNotice(String(e))}finally{setBusy(false)}}
  const campaignOptions=sortedWorks(campaigns)
  const options=templates.filter(m=>tableForModule(m)===table&&campaignOptions.some(c=>moduleInWork(m,c.id))&&(!onlyTemplates||m.hasTemplate)&&(!campaignFilter||moduleInWork(m,campaignFilter)))
  const item=options.find(m=>m.key===selected)
  function importTemplate() {
    if(!item?.body)return
    if(draft.body.stages.length+item.body.stages.length>100){setNotice('100 étapes maximum par séance.');return}
    const stages=item.body.stages.map(stage=>({...stage,id:crypto.randomUUID(),done:false,blocks:stage.blocks.map(block=>({...block,id:crypto.randomUUID(),done:false,...(block.counter?{counter:{...block.counter,value:block.counter.initial,broadcast:false}}:{})}))}))
    onImport(stages,item.body.summary)
    setNotice(stages.length+' étape(s) copiée(s), sans modifier le modèle.')
  }
  async function saveTemplate() {
    if(!item||dirty||busy)return
    if(item.hasTemplate&&!window.confirm('Remplacer le modèle de ce module par la préparation enregistrée ?'))return
    setBusy(true);setNotice('')
    try{await call({moduleKey:item.key,preparationId:draft.id});setTemplates(await call());setNotice('Modèle enregistré.')}catch(e){setNotice(String(e))}finally{setBusy(false)}
  }
  return <div className="session-prep-channel"><button type="button" onClick={()=>{setOpen(!open);if(!open)void load()}}>{open?'Fermer les modèles':'Importer / enregistrer un module jouable'}</button>{open&&<div className="session-prep-fields"><label><input type="checkbox" checked={onlyTemplates} onChange={e=>{setOnlyTemplates(e.target.checked);setSelected('')}}/> Uniquement les modèles existants</label><label>Campagne / scénario<select value={campaignFilter} onChange={e=>{setCampaignFilter(e.target.value);setSelected('')}}><option value="">Tous</option>{campaignOptions.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}</select></label><label>Module<select value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Choisir un module</option>{options.map(m=><option key={m.key} value={m.key}>{moduleDisplayTitle(m,campaignOptions,campaignFilter)}{m.hasTemplate?' ✓':''}</option>)}</select></label><button type="button" disabled={!item?.hasTemplate||busy} onClick={importTemplate}>Importer les étapes</button><button type="button" disabled={!item||dirty||busy} onClick={()=>void saveTemplate()}>Copier la préparation enregistrée comme modèle</button>{dirty&&<small>Enregistre ta séance avant de créer un modèle.</small>}{notice&&<small role="status">{notice}</small>}</div>}</div>
}

export default function SessionPreparations({ campaigns, scenarios, activeWorks, templateModule, templateChecklist, onBack, table = SOCIETY }: { campaigns: Option[]; scenarios: Option[]; activeWorks?: Option[]; templateModule?: {key:string;title:string}; templateChecklist?: ReactNode; onBack?: () => void; table?: JdrTable }) {
  const ghosts=table===GHOSTS
  const scopedRequest=<T,>(path:string,init?:RequestInit)=>request<T>(path+(ghosts&&!path.startsWith('/assets')?'?table='+table:''),init)
  const location = useLocation()
  const [items, setItems] = useState<Preparation[]>([])
  const [draft, setDraft] = useState<Preparation | null>(null)
  const [sessions, setSessions] = useState<Session[]>([])
  const [npcs, setNpcs] = useState<Npc[]>([])
  const [assets, setAssets] = useState<Asset[]>([])
  const [assetEdits, setAssetEdits] = useState<Record<string, Asset>>({})
  const [mode, setMode] = useState<'edit' | 'view'>('edit')
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [uploadingPortrait, setUploadingPortrait] = useState<string | null>(null)
  const [portraitFeedback, setPortraitFeedback] = useState<Record<string, string>>({})
  const [portraitRefresh, setPortraitRefresh] = useState<Record<string, number>>({})
  const [notice, setNotice] = useState('')
  const [newTitle, setNewTitle] = useState('')
  const [addKind, setAddKind] = useState<Record<string, BlockKind>>({})
  const params = new URLSearchParams(location.search)

  useEffect(() => {
    if (!dirty) return
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warnBeforeUnload)
    return () => window.removeEventListener('beforeunload', warnBeforeUnload)
  }, [dirty])

  const refresh = async () => {
    const [list, sessionList] = await Promise.all([scopedRequest<Preparation[]>(''), scopedRequest<Session[]>('/sessions')])
    setItems(list); setSessions(sessionList)
    return list
  }
  useEffect(() => {
    if (templateModule) {
      setBusy(true)
      fetch('/apil7r/pf2-mj/choice-libre/template?moduleKey='+encodeURIComponent(templateModule.key),{cache:'no-store'}).then(async r => {
        if (!r.ok) throw new Error('Modèle inaccessible (HTTP '+r.status+')')
        const item=await r.json() as ModuleTemplate
        const original = item.body ?? {summary:'',stages:[]}
        const body = ensureRecap(original)
        setDraft({id:templateModule.key,title:templateModule.title,campaignId:item.campaignIds?.[0] ?? item.scenarioId ?? null,scenarioId:item.scenarioId ?? null,sessionId:null,revision:0,updatedAt:'',body})
        setDirty(!item.hasTemplate || body !== original)
      }).catch(e=>setNotice(String(e))).finally(()=>setBusy(false))
    } else void refresh().then(list => { if (list.length) {
      const selected = list.find(item => item.id === new URLSearchParams(location.search).get('preparationId')) ?? list[0]
      setDraft(current => current ?? selected)
    } }).catch(error => {
      setNotice(error.message)
    })
    void scopedRequest<Asset[]>('/assets').then(data => { if (Array.isArray(data)) setAssets(data) }).catch(() => undefined)
    setAssetEdits({})
    fetch('/apil7r/pf2-mj/pnj-directory').then(r => r.ok ? r.json() : null)
      .then(data => setNpcs(Array.isArray(data?.items) ? data.items : []))
      .catch(() => undefined)
  }, [location.search, templateModule?.key])

  function set(patch: Partial<Preparation>) {
    setDraft(current => current ? { ...current, ...patch } : current)
    setDirty(true)
  }
  function updateStages(transform: (stages: Stage[]) => Stage[]) {
    // Functional state protects edits typed while an image upload is in flight.
    setDraft(current => current ? {
      ...current, body: { ...current.body, stages: transform(current.body.stages) }
    } : current)
    setDirty(true)
  }
  function updateStage(id: string, patch: Partial<Stage>) { updateStages(stages => stages.map(stage => stage.id === id ? { ...stage, ...patch } : stage)) }
  function updateBlock(stageId: string, blockId: string, patch: Partial<Block>) {
    const block = draft?.body.stages.flatMap(stage => stage.blocks).find(b => b.id === blockId)
    const asset = assets.find(a => a.id === block?.assetId)
    if (asset && !('assetId' in patch) && !('npcId' in patch)) {
      const shared: Partial<Asset> = {}
      if (asset.kind === 'personnage' && 'name' in patch) { shared.title = patch.name; delete patch.name }
      if (asset.kind === 'illustration' && 'title' in patch) { shared.title = patch.title; delete patch.title }
      if ('portraitUrl' in patch) { shared.portraitUrl = patch.portraitUrl; delete patch.portraitUrl }
      if ('ascendance' in patch) { shared.ascendance = patch.ascendance; delete patch.ascendance }
      if (Object.keys(shared).length) {
        setAssetEdits(prev => ({ ...prev, [asset.id]: { ...(prev[asset.id] ?? asset), ...shared } }))
        setDirty(true)
      }
    }
    updateStages(stages => stages.map(stage => stage.id === stageId ? { ...stage, blocks: stage.blocks.map(block => block.id === blockId ? { ...block, ...patch } : block) } : stage))
  }
  function linkAsset(stageId: string, block: Block, id: string) {
    const asset = assets.find(a => a.id === id)
    updateBlock(stageId, block.id, { assetId: asset?.id, npcId: undefined, ...(asset ? { name: asset.kind === 'personnage' ? asset.title : block.name, title: asset.kind === 'illustration' ? asset.title : block.title, portraitUrl: asset.portraitUrl, ascendance: asset.ascendance } : {name:block.name,title:block.title,portraitUrl:block.portraitUrl,ascendance:block.ascendance}) })
  }
  async function saveAsset(stageId: string, block: Block) {
    if (block.assetId) { setNotice('Enregistre la préparation pour appliquer les modifications à la ressource partagée.'); return }
    const campaignId = draft?.campaignId || draft?.scenarioId
    const campaignTitle = [...campaigns, ...scenarios, ...(activeWorks ?? [])].find(c => c.id === campaignId)?.title
    if (!campaignId || !campaignTitle) { setNotice('Associe la préparation à une campagne ou un scénario pour enregistrer une ressource partagée.'); return }
    setBusy(true)
    try {
      const asset = await scopedRequest<Asset>('/assets', bodyInit({ kind: block.kind, campaignId, campaignTitle, title: block.kind === 'personnage' ? block.name : block.title, portraitUrl: block.portraitUrl, ascendance: block.ascendance }))
      setAssets(prev => [...prev, asset]); updateBlock(stageId, block.id, { assetId: asset.id, npcId: undefined })
      setNotice('Ressource enregistrée. Enregistre le modèle ou la préparation pour conserver le lien.')
    } catch (error) { setNotice((error as Error).message) } finally { setBusy(false) }
  }
  async function uploadPortrait(stageId: string, blockId: string, file?: File, cutoutUrl?: string) {
    if ((!file && !cutoutUrl) || uploadingPortrait) return
    if (file && !['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
      setPortraitFeedback(previous => ({ ...previous, [blockId]: 'Format non supporté : PNG, JPEG, WebP ou GIF.' }))
      return
    }
    if (file && file.size > 10 * 1024 * 1024) {
      setPortraitFeedback(previous => ({ ...previous, [blockId]: 'Image trop volumineuse (10 Mo maximum).' }))
      return
    }
    setUploadingPortrait(blockId)
    setPortraitFeedback(previous => ({ ...previous, [blockId]: cutoutUrl ? 'Suppression du fond…' : 'Envoi du portrait…' }))
    try {
      if (cutoutUrl) file = await removeBackgroundFromUrl(cutoutUrl)
      if (!file) return
      const form = new FormData()
      // Multipart fields are parsed in order. Send the unique block ID before
      // the file so even older API versions never fall back to "pnj.webp".
      const block = draft?.body.stages.flatMap(stage => stage.blocks).find(b => b.id === blockId)
      form.set('pnjId', cutoutUrl || block?.assetId || block?.kind === 'illustration' ? `prep-image-${crypto.randomUUID()}` : `prep-${templateModule ? 'module' : draft?.id ?? 'nouvelle'}-${blockId}`)
      form.set('file', file)
      const response = await fetch('/apil7r/pf2-mj/pnj/portrait', { method: 'POST', body: form })
      const result = await response.json().catch(() => null)
      if (!response.ok || typeof result?.portrait !== 'string' || !/^assets\/l7r\/portraits\/pnj\/[^/]+\.(?:webp|gif)$/.test(result.portrait)) {
        throw new Error(result?.message || result?.error || 'Impossible d’envoyer le portrait.')
      }
      updateBlock(stageId, blockId, { portraitUrl: result.portrait })
      // Force the image element to refresh when a file replaces the same asset path.
      setPortraitRefresh(previous => ({ ...previous, [blockId]: (previous[blockId] ?? 0) + 1 }))
      setPortraitFeedback(previous => ({ ...previous, [blockId]: 'Image envoyée. Clique sur « Enregistrer le portrait » pour conserver le lien après actualisation.' }))
    } catch (error) {
      setPortraitFeedback(previous => ({ ...previous, [blockId]: error instanceof Error ? error.message : String(error) }))
    } finally {
      setUploadingPortrait(null)
    }
  }
  function select(item: Preparation) {
    if (uploadingPortrait) return
    if (dirty && !window.confirm('Modifications non enregistrées : les abandonner ?')) return
    setAssetEdits({}); setDraft(item); setDirty(false); setMode('edit'); setNotice('')
  }
  async function create() {
    const title = newTitle.trim() || 'Préparation sans titre'
    setBusy(true); setNotice('')
    try {
      const created = await scopedRequest<Preparation>('', bodyInit({ title, campaignId: ghosts?GHOSTS:params.get('campaignId'), scenarioId: params.get('scenarioId'), body: { summary: '', stages: [blankStage()] } }))
      await refresh(); setAssetEdits({}); setDraft(created); setMode('edit'); setDirty(false); setNewTitle(''); setNotice('Préparation créée.')
    } catch (error) { setNotice((error as Error).message) }
    finally { setBusy(false) }
  }
  async function save(value: Preparation = draft!): Promise<Preparation> {
    if (!value) throw new Error('Aucune préparation sélectionnée.')
    setBusy(true); setNotice('')
    try {
      if (Object.keys(assetEdits).length) {
        if (!window.confirm('Enregistrer les modifications des ressources partagées dans tous les modules et séances liés ?')) throw new Error('Enregistrement annulé.')
        for (const asset of Object.values(assetEdits)) {
          const saved = await scopedRequest<Asset>('/assets/'+encodeURIComponent(asset.id), { ...bodyInit(asset), method: 'PATCH' })
          setAssets(prev => prev.map(a => a.id === saved.id ? saved : a)); setAssetEdits(prev => { const next = {...prev}; delete next[saved.id]; return next })
        }
      }
      if (templateModule) {
        const response=await fetch('/apil7r/pf2-mj/choice-libre/templates',{...bodyInit({moduleKey:templateModule.key,body:value.body}),method:'PUT'})
        if (!response.ok) { const failure=await response.json().catch(()=>null); throw new Error(failure?.message || 'Erreur HTTP '+response.status) }
        setDraft(value);setDirty(false);setNotice('Modèle enregistré.');return value
      }
      const updated = await scopedRequest<Preparation>(`/${encodeURIComponent(value.id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) })
      setDraft(updated); setDirty(false); await refresh(); setNotice('Préparation enregistrée.'); return updated
    } catch (error) { setNotice((error as Error).message); throw error }
    finally { setBusy(false) }
  }
  async function remove() {
    if (!draft || !window.confirm(`Supprimer définitivement « ${draft.title} » ?`)) return
    setBusy(true)
    try {
      await scopedRequest(`/${encodeURIComponent(draft.id)}`, { method: 'DELETE' })
      const list = await refresh(); setDraft(list[0] ?? null); setDirty(false); setNotice('Préparation supprimée.')
    } catch (error) { setNotice((error as Error).message) }
    finally { setBusy(false) }
  }
  async function changeCounter(stageId:string,block:Block,patch:Partial<Counter>,publish:boolean) {
    if (!draft || !block.counter || templateModule || busy) return
    const counter={...block.counter,...patch}
    if (counter.value<counter.min || counter.value>counter.max) return
    const next={...draft,body:{...draft.body,stages:draft.body.stages.map(s=>s.id===stageId?{...s,blocks:s.blocks.map(b=>b.id===block.id?{...b,counter}:b)}:s)}}
    try {
      const saved=await save(next)
      if(publish&&!ghosts) {
        setBusy(true)
        try {
          await scopedRequest('/'+encodeURIComponent(saved.id)+'/publish-counters',bodyInit({revision:saved.revision}))
          setNotice('Valeurs enregistrées et message confirmé dans Foundry.')
        } catch(e) { setNotice('Valeurs enregistrées ; diffusion non confirmée : '+(e as Error).message) }
        finally {setBusy(false)}
      }
    } catch { /* save reports the error */ }
  }
  async function share(block: Block) {
    if (!draft||ghosts) return
    if (!window.confirm(`Partager « ${block.name || block.title || 'cette ressource'} » dans le salon Discord de la séance et dans Foundry ?`)) return
    setBusy(true); setNotice('')
    try {
      let prep = draft
      if (dirty) prep = await save(draft)
      const result = await scopedRequest<{ discordUrl: string; foundry: string }>(`/${encodeURIComponent(prep.id)}/share/${encodeURIComponent(block.id)}`, { method: 'POST' })
      setNotice(`Publié sur Discord (${result.discordUrl}). Transmission à Foundry en attente de synchronisation.`)
    } catch (error) { setNotice(`Partage non confirmé : ${(error as Error).message}`) }
    finally { setBusy(false) }
  }
  async function promote(block: Block) {
    if (!draft || (ghosts&&!templateModule) || block.npcId || block.kind !== 'personnage') return
    const name = block.name?.trim()
    if (!name) { setNotice('Indique le nom du personnage avant de le convertir.'); return }
    if (!window.confirm(`Créer une fiche PNJ permanente pour « ${name} » et lier ce personnage à la préparation ? Cela ne publie rien sur Discord ou Foundry.`)) return
    setBusy(true); setNotice('')
    let prep = draft
    try {
      // Save pending fields (including ancestry, portrait and GM notes) before
      // requesting the atomic promotion using the latest revision.
      if (dirty) { prep = await save(draft); setBusy(true) }
      const result = templateModule
        ? await (async () => {
          const response = await fetch(`/apil7r/pf2-mj/choice-libre/templates/${encodeURIComponent(templateModule.key)}/promote/${encodeURIComponent(block.id)}`, bodyInit({}))
          const data = await response.json().catch(() => null)
          if (!response.ok) throw new Error(data?.message || `Erreur HTTP ${response.status}`)
          return data as { npcId:string;created:boolean;body:Preparation['body'] }
        })()
        : await scopedRequest<{ npcId: string; created: boolean; preparation: Preparation }>(
          `/${encodeURIComponent(prep.id)}/promote/${encodeURIComponent(block.id)}`,
          bodyInit({ revision: prep.revision })
        )
      setDraft(templateModule ? {...prep,body:(result as {body:Preparation['body']}).body} : (result as {preparation:Preparation}).preparation); setDirty(false)
      const directoryResponse = await fetch('/apil7r/pf2-mj/pnj-directory', { cache: 'no-store' })
      if (directoryResponse.ok) {
        const directory = await directoryResponse.json()
        if (Array.isArray(directory?.items)) setNpcs(directory.items)
      }
      if (!templateModule) await refresh()
      setNotice(result.created ? `« ${name} » est maintenant un PNJ permanent dans ta base MJ. Aucune publication aux joueurs.` : `« ${name} » était déjà lié à un PNJ permanent.`)
    } catch (error) {
      if (prep !== draft) { setDraft(prep); setDirty(false); if (!templateModule) await refresh().catch(() => undefined) }
      setNotice(`Conversion impossible : ${error instanceof Error ? error.message : String(error)}`)
    } finally { setBusy(false) }
  }
  async function toggleDone(stageId: string, blockId?: string) {
    if (!draft) return
    const next = { ...draft, body: { ...draft.body, stages: draft.body.stages.map(stage => stage.id !== stageId ? stage : blockId
      ? { ...stage, blocks: stage.blocks.map(block => block.id === blockId ? { ...block, done: !block.done } : block) }
      : { ...stage, done: !stage.done }) } }
    try { await save(next) } catch { /* Notice already shown. */ }
  }
  const currentSession = sessions.find(s => s.id === draft?.sessionId)
  const unambiguousActive = sessions.filter(s => s.channelId && !s.ended)
  const canShare = Boolean(currentSession?.channelId && !currentSession.ended) || (!draft?.sessionId && unambiguousActive.length === 1)

  return <div className="session-prep">
    <header className="session-prep-header"><div><small>JOURNAL MJ · AIDE EN PARTIE</small><h2>{templateModule ? 'Modèle · '+templateModule.title : 'Préparation séance'}</h2><p>{templateModule?'Ce modèle est indépendant des séances et peut être importé plusieurs fois.':'Crée ton conducteur à la main. Les fiches liées restent dans le référentiel MJ ; les figurants peuvent rester temporaires.'}</p>{templateModule&&<button disabled={busy||uploadingPortrait!==null} onClick={()=>{if(!dirty||window.confirm('Abandonner les modifications non enregistrées ?'))onBack?.()}}>← Retour aux modules</button>}</div></header>
    <div className="session-prep-layout" style={templateModule?{gridTemplateColumns:"minmax(0, 1fr)"}:undefined}>
      {!templateModule&&<aside className="session-prep-list">
        <h3>Mes préparations</h3>
        <label htmlFor="new-prep-title">Nouvelle préparation</label>
        <input id="new-prep-title" value={newTitle} placeholder="Titre de la séance" onChange={event => setNewTitle(event.target.value)} />
        <button disabled={busy || uploadingPortrait !== null} type="button" onClick={() => void create()}>+ Créer</button>
        {items.map(item => <button key={item.id} type="button" className={draft?.id === item.id ? 'selected' : ''} disabled={uploadingPortrait !== null} onClick={() => select(item)}><strong>{item.title}</strong><small>{item.body.stages.length} étape(s) · {item.campaignId ? (campaigns.find(c => c.id === item.campaignId)?.title ?? item.campaignId) : item.scenarioId ? (scenarios.find(s => s.id === item.scenarioId)?.title ?? item.scenarioId) : 'Sans campagne'} · v{item.revision}</small></button>)}
      </aside>}
      <section className="session-prep-editor">
        {notice && <p role="status" className="session-prep-notice">{notice}</p>}
        {!draft ? <div className="session-prep-empty"><h3>{templateModule?'Chargement du modèle…':'Commence par créer une préparation.'}</h3><p>Tu pourras la rattacher à une campagne, un scénario et une séance Discord, puis organiser librement les étapes.</p></div> : <>
          <div className="session-prep-toolbar">
            <div><strong>{draft.title}</strong><small>{dirty ? 'Modifications non enregistrées' : 'Enregistrée'}</small></div>
            <div className="session-prep-actions"><button type="button" className={mode === 'edit' ? 'selected' : ''} onClick={() => setMode('edit')}>Édition</button><button type="button" className={mode === 'view' ? 'selected' : ''} onClick={() => setMode('view')}>Vue</button>{mode === 'edit' && <button type="button" className="primary" disabled={busy || uploadingPortrait !== null || !dirty} onClick={() => void save().catch(() => undefined)}>Enregistrer</button>}</div>
          </div>
          {templateModule && mode === 'edit' && templateChecklist}
          {mode === 'edit' ? <div className="session-prep-fields">
            {!templateModule&&<><label>Titre<input value={draft.title} onChange={e => set({ title: e.target.value })} /></label>
            <label>Campagne<select disabled={ghosts} value={draft.campaignId ?? ''} onChange={e => set({ campaignId: e.target.value || null })}><option value="">— Sans campagne —</option>{campaigns.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}</select></label>
            <label>Scénario<select value={draft.scenarioId ?? ''} onChange={e => set({ scenarioId: e.target.value || null })}><option value="">— Sans scénario —</option>{scenarios.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}</select></label>
            <label>{ghosts?'Séance associée':'Séance Discord'}<select value={draft.sessionId ?? ''} onChange={e => set({ sessionId: e.target.value || null })}><option value="">{ghosts?"Non associée":"Automatique si une seule séance active"}</option>{sessions.map(s => <option key={s.id} value={s.id}>Séance n°{s.number}{s.channelName ? ` · #${s.channelName}` : ''}{s.ended ? ' (terminée)' : !s.channelId ? ' (sans canal)' : ''}</option>)}</select></label></>}
            <label className="session-prep-full">Introduction / objectif général<textarea rows={3} value={draft.body.summary} onChange={e => set({ body: { ...draft.body, summary: e.target.value } })}/></label>
          </div> : <div className="session-prep-summary">{draft.body.summary || 'Aucun objectif général renseigné.'}</div>}
          {!templateModule&&!ghosts&&<div className="session-prep-channel">Salon de partage : {currentSession?.channelId ? `#${currentSession.channelName || currentSession.channelId}${currentSession.ended ? ' · séance terminée' : ''}` : !draft.sessionId && unambiguousActive.length === 1 ? `#${unambiguousActive[0].channelName || unambiguousActive[0].channelId} (séance active)` : 'à associer via /debut-seance'} · Les partages sont envoyés sur Discord puis relayés dans Foundry.</div>}
          {!templateModule && mode === 'edit' && <ModuleTemplatePicker table={table} draft={draft} dirty={dirty} campaigns={activeWorks ?? [...campaigns,...scenarios]} onImport={(stages,summary)=>{setDraft(current=>current?({...current,body:{summary:[current.body.summary,summary].filter(Boolean).join('\n\n'),stages:[...current.body.stages,...stages]}}):current);setDirty(true)}}/>}
          <div className="session-prep-stages">{draft.body.stages.map((stage, index) => <article className={`session-prep-stage${stage.done ? ' is-done' : ''}`} key={stage.id}>
            <div className="session-prep-stage-head"><span className="session-prep-step-number">{index + 1}</span>{mode === 'edit' ? <><input aria-label="Nom de l’étape" value={stage.title} onChange={e => updateStage(stage.id, { title: e.target.value })}/><input className="session-prep-time" aria-label="Horaire indicatif" placeholder="Horaire" value={stage.time} onChange={e => updateStage(stage.id, { time: e.target.value })}/><button type="button" title="Monter l’étape" onClick={() => updateStages(stages => move(stages, index, -1))}>↑</button><button type="button" title="Descendre l’étape" onClick={() => updateStages(stages => move(stages, index, 1))}>↓</button><button type="button" className="danger" onClick={() => updateStages(stages => stages.filter(s => s.id !== stage.id))}>×</button></> : <><h3>{stage.title}</h3><small>{stage.time}</small>{!templateModule&&<button type="button" onClick={() => void toggleDone(stage.id)}>{stage.done ? '✓ Jouée' : 'Marquer jouée'}</button>}</>}</div>
            {mode === 'edit' ? <textarea className="session-prep-stage-notes" rows={2} placeholder="Déroulé, objectifs, points d’attention..." value={stage.notes} onChange={e => updateStage(stage.id, { notes: e.target.value })}/> : stage.notes && <p className="session-prep-stage-notes">{stage.notes}</p>}
            <div className="session-prep-blocks">{stage.blocks.map((storedBlock, blockIndex) => {
              const asset = storedBlock.assetId ? assetEdits[storedBlock.assetId] ?? assets.find(a => a.id === storedBlock.assetId) : undefined
              const block: Block = asset ? { ...storedBlock, ...(asset.kind === 'personnage' ? { name: asset.title } : { title: asset.title }), portraitUrl: asset.portraitUrl, ascendance: asset.ascendance } : storedBlock
              const npc = npcs.find(n => n.id === block.npcId)
              const portrait = portraitUrl(block.npcId ? (npc?.portrait || block.portraitUrl) : block.portraitUrl)
              return <div key={block.id} className={`session-prep-block ${block.done ? 'is-done' : ''}`}>
                <div className="session-prep-block-head"><span className="session-prep-kind">{blockLabels[block.kind]}</span>{mode === 'edit' ? <div className="session-prep-block-tools"><button type="button" onClick={() => updateStage(stage.id, { blocks: move(stage.blocks, blockIndex, -1) })}>↑</button><button type="button" onClick={() => updateStage(stage.id, { blocks: move(stage.blocks, blockIndex, 1) })}>↓</button><button type="button" className="danger" onClick={() => updateStage(stage.id, { blocks: stage.blocks.filter(b => b.id !== block.id) })}>Supprimer</button></div> : !templateModule && <button type="button" onClick={() => void toggleDone(stage.id, block.id)}>{block.done ? '✓ Terminé' : 'Marquer fait'}</button>}</div>
                {mode === 'edit' && (block.kind === 'illustration' || (block.kind === 'personnage' && !block.npcId)) && <div className="session-prep-block-fields">
                  <label>{block.kind === 'illustration' ? 'Illustration enregistrée' : 'Personnage temporaire enregistré'}<select disabled={busy || uploadingPortrait !== null} value={block.assetId ?? ''} onChange={e => linkAsset(stage.id, block, e.target.value)}><option value="">Unique à ce bloc</option>{assets.filter(a => a.kind === block.kind).sort((a,b) => (a.campaignTitle+' — '+a.title).localeCompare(b.campaignTitle+' — '+b.title)).map(a => <option key={a.id} value={a.id}>{a.campaignTitle} — {a.title}</option>)}</select></label>
                  {block.assetId ? <small>Ressource liée : les modifications enregistrées s’appliquent à toutes ses utilisations.</small> : <button type="button" disabled={busy || uploadingPortrait !== null || !(block.kind === 'personnage' ? block.name?.trim() : block.title.trim() && block.portraitUrl)} onClick={() => void saveAsset(stage.id, block)}>Enregistrer dans les ressources partagées</button>}
                </div>}
                {block.kind === 'illustration' && <div>
                  {portrait && <img src={portrait} alt={block.title} style={{maxWidth:'100%',maxHeight:480,objectFit:'contain',display:'block'}}/>}
                  {mode === 'edit' && <div className="session-prep-block-fields">
                    <label>{uploadingPortrait === block.id ? 'Envoi…' : 'Charger une illustration'}<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" disabled={busy || uploadingPortrait !== null} onChange={event => {const file = event.target.files?.[0]; event.target.value = ''; void uploadPortrait(stage.id, block.id, file)}}/></label>
                    <label>URL de l’illustration (HTTPS ou asset Foundry)<input value={block.portraitUrl ?? ''} onChange={e => updateBlock(stage.id, block.id, {portraitUrl:e.target.value})} /></label>
                    {portraitFeedback[block.id] && <small role="status">{portraitFeedback[block.id]}</small>}
                    <button type="button" disabled={busy || uploadingPortrait !== null || !dirty} onClick={() => void save().catch(() => undefined)}>Enregistrer l’illustration</button>
                  </div>}
                  {!templateModule && !ghosts && <button type="button" className="primary" disabled={busy || uploadingPortrait !== null || !canShare || !portrait || !block.title.trim()} onClick={() => void share(block)}>Publier l’illustration · Discord + Foundry</button>}
                </div>}
                {block.kind === 'personnage' && <div className="session-prep-character">
                  <div className={`session-prep-portrait${mode === 'edit' && !block.npcId ? ' can-upload' : ''}`}
                    role={mode === 'edit' && !block.npcId ? 'button' : undefined}
                    onClick={event => { if (mode === 'edit' && !block.npcId) event.currentTarget.focus() }}
                    onKeyDown={event => { if (mode === 'edit' && !block.npcId && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); event.currentTarget.focus() } }}
                    title={mode === 'edit' && !block.npcId ? 'Cliquer pour sélectionner le portrait, puis Ctrl+V pour coller une image' : undefined}
                    onDragOver={event => { if (mode === 'edit' && !block.npcId) event.preventDefault() }}
                    onDrop={event => { if (mode !== 'edit' || block.npcId) return; event.preventDefault(); void uploadPortrait(stage.id, block.id, [...event.dataTransfer.files].find(file => file.type.startsWith('image/'))) }}
                    onPaste={event => { if (mode !== 'edit' || block.npcId) return; const file = [...event.clipboardData.items].find(item => item.type.startsWith('image/'))?.getAsFile(); if (!file) return; event.preventDefault(); void uploadPortrait(stage.id, block.id, file) }}
                    tabIndex={mode === 'edit' && !block.npcId ? 0 : undefined}
                    aria-label={mode === 'edit' && !block.npcId ? 'Cliquer pour sélectionner le portrait, puis coller une image avec Contrôle V' : 'Portrait du personnage'}>
                    {portrait ? <img src={portrait.startsWith('/apil7r/pf2-mj/portraits/') ? `${portrait}?v=${portraitRefresh[block.id] ?? 0}` : portrait} alt="Portrait"/> : <span className="session-prep-avatar">♙</span>}
                    {mode === 'edit' && !block.npcId && <span className="session-prep-portrait-hint">Cliquer puis Ctrl+V</span>}
                  </div>
                  <div className="session-prep-character-fields">
                    {mode === 'edit' ? <><label>Source du personnage<select value={block.npcId ?? ''} onChange={e => updateBlock(stage.id, block.id, { npcId: e.target.value || undefined, assetId: undefined })}><option value="">Personnage temporaire</option>{npcs.map(n => <option key={n.id} value={n.id}>{n.nom}</option>)}</select></label>{block.npcId && <small>Ascendance : {npc?.ascendance || block.ascendance || 'non précisée'}</small>}{!block.npcId && <><label>Nom<input value={block.name ?? ''} onChange={e => updateBlock(stage.id, block.id, { name: e.target.value })}/></label><label>Ascendance (pour le portrait)<input placeholder="Humain, elfe, gnome… ou inconnue" value={block.ascendance ?? ''} onChange={e => updateBlock(stage.id, block.id, { ascendance: e.target.value })}/></label><label className="session-prep-portrait-upload">
                      <span>{uploadingPortrait === block.id ? 'Envoi en cours…' : portrait ? 'Remplacer le portrait' : 'Choisir un portrait'}</span>
                      <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" disabled={busy || uploadingPortrait !== null}
                        onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; void uploadPortrait(stage.id, block.id, file) }}/>
                    </label>
                    {portrait && <button type="button" disabled={busy || uploadingPortrait !== null} onClick={() => void uploadPortrait(stage.id, block.id, undefined, portrait)}>Remove BG</button>}
                    <small>PNG, JPEG, WebP ou GIF (10 Mo). Clique sur le portrait puis Ctrl+V pour coller, ou glisse une image dessus.</small>
                    {block.portraitUrl === 'assets/l7r/portraits/pnj/pnj.webp' && <small role="alert" className="session-prep-portrait-feedback">Ancien portrait partagé : il a pu être écrasé par un autre personnage. Réimporte une image propre à ce personnage.</small>}
                    {portraitFeedback[block.id] && <small role="status" className="session-prep-portrait-feedback">{portraitFeedback[block.id]}</small>}
                    <label>Ou URL du portrait (HTTPS ou asset Foundry)<input value={block.portraitUrl ?? ''} disabled={busy || uploadingPortrait !== null} onChange={e => {
                      updateBlock(stage.id, block.id, { portraitUrl: e.target.value })
                      setPortraitFeedback(previous => ({ ...previous, [block.id]: 'Portrait modifié : enregistre pour le conserver après actualisation.' }))
                    }}/></label>
                    <button type="button" className="session-prep-portrait-save primary"
                      disabled={busy || uploadingPortrait !== null || !dirty}
                      onClick={() => { void save().then(() => setPortraitFeedback(previous => ({ ...previous, [block.id]: 'Portrait enregistré dans la préparation.' }))).catch(error => setPortraitFeedback(previous => ({ ...previous, [block.id]: `Enregistrement impossible : ${error instanceof Error ? error.message : String(error)}` }))) }}>
                      {busy ? 'Enregistrement…' : 'Enregistrer le portrait'}
                    </button></>}<label className="session-prep-checkbox"><input type="checkbox" checked={block.showName !== false} onChange={e => updateBlock(stage.id, block.id, { showName: e.target.checked })}/> Afficher le nom aux joueurs</label></> : <><strong>{npc?.nom ?? block.name ?? 'Personnage temporaire'}</strong><small>{block.npcId ? 'Fiche MJ' : 'Temporaire · sans fiche MJ'} · Ascendance : {npc?.ascendance || block.ascendance || 'non précisée'}</small></>}
                    <div className="session-prep-actions">{block.npcId && <Link to={`/pf2-mj/npcs/${encodeURIComponent(block.npcId)}`}>Ouvrir la fiche MJ</Link>}{!block.npcId && (!ghosts||templateModule) && <button type="button" disabled={busy || uploadingPortrait !== null || !block.name?.trim()} onClick={() => void promote(block)}>Enregistrer comme PNJ permanent</button>}{!templateModule&&!ghosts&&<button disabled={busy || uploadingPortrait !== null || !canShare} type="button" className="primary" onClick={() => void share(block)}>Partager · Discord + Foundry</button>}</div>
                  </div>
                </div>}
                {block.kind==='compteur' && block.counter && <div className="session-prep-block-fields">
                  {mode==='edit' && <>{(['min','max','initial'] as const).map(field=><label key={field}>{({min:'Minimum',max:'Maximum',initial:'Valeur initiale'})[field]}<input type="number" step="1" value={block.counter![field]} onChange={e=>{const v=e.target.valueAsNumber;if(Number.isSafeInteger(v)){const c={...block.counter!,[field]:v};if(field==='initial'&&templateModule)c.value=v;updateBlock(stage.id,block.id,{counter:c})}}}/></label>)}</>}
                  <div className="session-prep-full"><strong>{block.title} : {block.counter.value} / {block.counter.max}</strong><progress style={{width:'100%'}} max={Math.max(1,block.counter.max-block.counter.min)} value={Math.max(0,block.counter.value-block.counter.min)}/>
                  {!templateModule&&<div className="session-prep-actions">
                    <button type="button" disabled={busy||block.counter.value<=block.counter.min} onClick={()=>void changeCounter(stage.id,block,{value:block.counter!.value-1},block.counter!.broadcast)}>−1</button>
                    <button type="button" disabled={busy||block.counter.value>=block.counter.max} onClick={()=>void changeCounter(stage.id,block,{value:block.counter!.value+1},block.counter!.broadcast)}>+1</button>
                    {!ghosts&&<label><input type="checkbox" disabled={busy} checked={block.counter.broadcast} onChange={e=>void changeCounter(stage.id,block,{broadcast:e.target.checked},e.target.checked)}/> Diffuser dans Foundry</label>}
                    {!ghosts&&block.counter.broadcast&&<button type="button" disabled={busy} onClick={()=>void changeCounter(stage.id,block,{},true)}>Republier</button>}
                  </div>}
                  {templateModule&&<small>La valeur repart de l’initiale à l’import ; diffusion uniquement depuis une préparation de séance.</small>}</div>
                </div>}
                {mode === 'edit' ? <div className="session-prep-block-fields">{block.kind !== 'personnage' && <label>Titre<input value={block.title} onChange={e => updateBlock(stage.id, block.id, { title: e.target.value })}/></label>}{block.kind === 'loot' && <label>Quantité<input value={block.quantity ?? ''} onChange={e => updateBlock(stage.id, block.id, { quantity: e.target.value })}/></label>}{block.kind === 'rencontre' && <label>{ghosts?'Référence / scène':'Référence Foundry / scène'}<input value={block.reference ?? ''} onChange={e => updateBlock(stage.id, block.id, { reference: e.target.value })}/></label>}<label className="session-prep-full">{block.kind === 'personnage' ? 'Notes / rôle dans cette scène' : block.kind === 'illustration' ? 'Notes MJ (non publiées, facultatives)' : 'Contenu'}<textarea rows={3} value={block.text} onChange={e => updateBlock(stage.id, block.id, { text: e.target.value })}/></label>{block.kind === 'lore' && <label className="session-prep-checkbox"><input type="checkbox" checked={block.secret === true} onChange={e => updateBlock(stage.id, block.id, { secret: e.target.checked })}/> Secret MJ</label>}</div> : <><h4>{block.kind !== 'personnage' ? block.title : ''}{block.kind === 'loot' && block.quantity ? ` · ${block.quantity}` : ''}</h4>{block.kind === 'lore' && block.secret && <small className="session-prep-secret">🔒 Secret MJ</small>}{block.text && <p className="session-prep-block-text">{block.text}</p>}{block.reference && <small>{block.reference}</small>}</>}
              </div>
            })}</div>
            {mode === 'edit' && <div className="session-prep-add"><select aria-label="Type de bloc" value={addKind[stage.id] ?? 'texte'} onChange={e => setAddKind(current => ({ ...current, [stage.id]: e.target.value as BlockKind }))}>{blockKinds.map(kind => <option key={kind} value={kind}>{blockLabels[kind]}</option>)}</select><button type="button" onClick={() => updateStage(stage.id, { blocks: [...stage.blocks, blankBlock(addKind[stage.id] ?? 'texte')] })}>+ Ajouter un bloc</button></div>}
          </article>)}</div>
          {mode === 'edit' && <div className="session-prep-footer"><button type="button" onClick={() => updateStages(stages => [...stages, blankStage()])}>+ Ajouter une étape</button>{!templateModule&&<button type="button" className="danger" disabled={busy} onClick={() => void remove()}>Supprimer la préparation</button>}</div>}
        </>}
      </section>
    </div>
  </div>
}
