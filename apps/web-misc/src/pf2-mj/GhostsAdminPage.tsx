import GhostsPreparations from './GhostsPreparations'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

type Account = { discordUserId:string; wikiUsername:string; playerName:string }
type Character = {npcId:string;displayName:string;wikiPageTitle:string;owners:Account[];progression:{level:number;totalXp:number;xpIntoLevel:number}}
type Directory = {characters:Character[];accounts:Account[]}
type Session = {id:string;sessionNumber:number;title:string;date:string;inGameStartDate:string;inGameEndDate:string;sessionXp:number;published:boolean}
const endpoint='/apil7r/pf2-mj/player-codex/ghosts-admin/players'
export default function GhostsAdminPage({view}:{view:'players'|'journal'|'sessions'}) {
  const [data,setData]=useState<Directory|null>(null)
  const [sessions,setSessions]=useState<Session[]>([])
  const [calendar,setCalendar]=useState<{label:string;startYear:number}|null>(null)
  const [name,setName]=useState('')
  const [owner,setOwner]=useState('')
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [loading,setLoading]=useState(true)
  async function load() {
    setLoading(true);setError('')
    try {
      if(view==='players') {
        const response=await fetch(endpoint,{cache:'no-store'})
        if(!response.ok)throw Error('Répertoire indisponible.')
        setData(await response.json())
      } else {
        const [response,calendarResponse]=await Promise.all([fetch('/apil7r/pf2-mj/sessions?table=season-of-ghosts',{cache:'no-store'}),fetch('/apil7r/pf2-mj/sessions/ghosts/calendar',{cache:'no-store'})])
        if(!calendarResponse.ok)throw Error('Calendrier indisponible.')
        setCalendar(await calendarResponse.json())
        if(!response.ok)throw Error('Séances indisponibles.')
        setSessions(await response.json())
      }
    } catch(e){setError(e instanceof Error?e.message:String(e))}
    finally{setLoading(false)}
  }
  useEffect(()=>{void load()},[view])
  async function create() {
    setBusy(true);setError('')
    try {
      const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({displayName:name.trim(),discordUserId:owner})})
      const result=await response.json()
      if(!response.ok)throw Error(result.message||'Création impossible.')
      setName('');setOwner('');await load()
    } catch(e){setError(e instanceof Error?e.message:String(e))}
    finally{setBusy(false)}
  }
  return <section className="player-hub">
    {error&&<p role="alert">{error}</p>}
    {loading&&<p>Chargement…</p>}
    {view==='players'&&data&&<>
      <div className="player-hub-panel"><h2>Créer un PJ sans Foundry</h2>
      <form onSubmit={e=>{e.preventDefault();void create()}}>
        <label>Nom du personnage <input required maxLength={100} value={name} onChange={e=>setName(e.target.value)}/></label>
        <label>Joueur (compte Discord/Wiki) <select required value={owner} onChange={e=>setOwner(e.target.value)}><option value="">Choisir un joueur</option>{data.accounts.map(a=><option key={a.discordUserId} value={a.discordUserId}>{a.playerName} ({a.wikiUsername})</option>)}</select></label>
        <button disabled={busy||!name.trim()||!owner}>Créer le PJ</button>
      </form><p>Le joueur retrouvera sa fiche dans Mes personnages. Aucun Actor Foundry n'est créé.</p></div>
      <div className="player-hub-grid">{data.characters.map(c=><article className="player-hub-tile" key={c.npcId}><strong>{c.displayName}</strong><span>{c.owners.map(o=>o.wikiUsername).join(', ')||'Sans propriétaire'}</span><small>Niveau {c.progression.level} · {c.progression.totalXp} XP cumulés · {c.progression.xpIntoLevel}/1000 XP</small></article>)}</div>
    </>}
    {view==='journal'&&<div className="player-hub-panel"><h2>La Saison des Fantômes</h2><p>Campagne de cette table. Le catalogue et les documents restent communs.</p><Link to="/pf2-mj/campaigns/season-of-ghosts">Ouvrir la campagne</Link></div>}
    {view==='sessions'&&<GhostsPreparations/>}
    {view!=='players'&&<div className="player-hub-panel"><h2>Historique des séances</h2>{calendar&&<p>{calendar.label} — début de campagne : {calendar.startYear}.</p>}{!loading&&!sessions.length&&<p>Aucune séance enregistrée.</p>}
      {sessions.map(s=><article key={s.id}><h3>Séance {s.sessionNumber} — {s.title||'Sans titre'}</h3><p>{s.date||'Date non renseignée'} · {s.sessionXp} XP par PJ · {s.published?'Publiée':'Brouillon'}</p><p>En jeu{calendar?' ('+calendar.label+')':''} : {s.inGameStartDate||'—'} → {s.inGameEndDate||'—'}</p></article>)}
      <a href="https://wiki.l7r.fr/wiki/Sp%C3%A9cial:PF2GhostsSessions">Ouvrir les séances et résumés dans le Wiki</a>

    </div>}
  </section>
}
