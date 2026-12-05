import { Injectable, BadRequestException, NotFoundException, OnModuleDestroy } from '@nestjs/common'
import { randomUUID } from 'crypto'
import { mkdirSync } from 'fs'
import { dirname } from 'path'

type Column = { id: string; name: string }
type Label = { id: string; name: string; color: string }
type Ticket = { id: string; title: string; description: string; columnId: string; categoryIds: string[]; personIds: string[]; urgent: boolean }
export type Board = { columns: Column[]; categories: Label[]; people: Label[]; tickets: Ticket[] }
const initial = (): Board => ({ columns: ['À faire','En cours','Bloqué','Terminé'].map(name=>({id:randomUUID(),name})), categories:[],people:[],tickets:[] })
function str(v: unknown, name: string, max=200): string {
 if(typeof v !== 'string' || !v.trim() || v.length>max) throw new BadRequestException(name+' invalide')
 return v.trim()
}
function ids(v: unknown, allowed: {id:string}[]): string[] {
 if(!Array.isArray(v)||v.some(x=>typeof x!=='string'||!allowed.some(y=>y.id===x))) throw new BadRequestException('Identifiants invalides')
 return [...new Set(v)]
}
function color(v: unknown): string {
 if(typeof v!=='string'||!/^#[0-9a-f]{6}$/i.test(v)) throw new BadRequestException('Couleur invalide')
 return v
}
@Injectable()
export class Store implements OnModuleDestroy {
 private db: any
 constructor(){
  const file=process.env.KANBAN_DB_PATH || 'data/kanban.sqlite'
  if(file!==':memory:') mkdirSync(dirname(file),{recursive:true})
  const {DatabaseSync}=require('node:sqlite')
  this.db=new DatabaseSync(file)
  this.db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS board (id INTEGER PRIMARY KEY CHECK(id=1), state TEXT NOT NULL)')
  this.db.prepare('INSERT OR IGNORE INTO board VALUES (1, ?)').run(JSON.stringify(initial()))
 }
 onModuleDestroy(){this.db.close()}
 read(): Board {return JSON.parse(this.db.prepare('SELECT state FROM board WHERE id=1').get().state)}
 execute(action:string, p:Record<string,any>): Board {
  if(!p||typeof p!=='object'||Array.isArray(p)) throw new BadRequestException('Paramètres invalides')
  this.db.exec('BEGIN IMMEDIATE')
  try {
   const b=this.read()
   const find=<T extends {id:string}>(list:T[],id:unknown):T=>{const x=list.find(y=>y.id===id);if(!x)throw new NotFoundException('Élément introuvable');return x}
   const ticket=()=>find(b.tickets,p.id)
   const change=(t:Ticket)=>{
    if(p.title!==undefined)t.title=str(p.title,'Titre')
    if(p.description!==undefined){if(typeof p.description!=='string'||p.description.length>10000)throw new BadRequestException('Description invalide');t.description=p.description}
    if(p.columnId!==undefined)t.columnId=find(b.columns,p.columnId).id
    if(p.categoryIds!==undefined)t.categoryIds=ids(p.categoryIds,b.categories)
    if(p.personIds!==undefined)t.personIds=ids(p.personIds,b.people)
    if(p.urgent!==undefined){if(typeof p.urgent!=='boolean')throw new BadRequestException('Urgence invalide');t.urgent=p.urgent}
   }
   switch(action){
    case 'ticket_add': {const t:Ticket={id:randomUUID(),title:str(p.title,'Titre'),description:'',columnId:b.columns[0].id,categoryIds:[],personIds:[],urgent:false};change(t);b.tickets.push(t);break}
    case 'ticket_update': change(ticket());break
    case 'ticket_move': {const t=ticket();t.columnId=find(b.columns,p.columnId).id;break}
    case 'ticket_delete': {const t=ticket();b.tickets=b.tickets.filter(x=>x.id!==t.id);break}
    case 'ticket_tag': case 'ticket_untag': {const t=ticket();for(const [key,list] of [['categoryIds',b.categories],['personIds',b.people]] as const){if(p[key]!==undefined){const v=ids(p[key],list);t[key]=action==='ticket_tag'?[...new Set([...t[key],...v])]:t[key].filter(x=>!v.includes(x))}}break}
    case 'column_add': b.columns.push({id:randomUUID(),name:str(p.name,'Nom')});break
    case 'column_update': find(b.columns,p.id).name=str(p.name,'Nom');break
    case 'column_delete': {const c=find(b.columns,p.id);if(b.columns.length===1||b.tickets.some(t=>t.columnId===c.id))throw new BadRequestException('Colonne non vide ou dernière colonne');b.columns=b.columns.filter(x=>x.id!==c.id);break}
    case 'category_add': case 'person_add': {const list=action.startsWith('category')?b.categories:b.people;list.push({id:randomUUID(),name:str(p.name,'Nom'),color:color(p.color||'#64748b')});break}
    case 'category_update': case 'person_update': {const l=find(action.startsWith('category')?b.categories:b.people,p.id);if(p.name!==undefined)l.name=str(p.name,'Nom');if(p.color!==undefined)l.color=color(p.color);break}
    case 'category_delete': case 'person_delete': {const cat=action.startsWith('category');find(cat?b.categories:b.people,p.id);if(cat)b.categories=b.categories.filter(x=>x.id!==p.id);else b.people=b.people.filter(x=>x.id!==p.id);for(const t of b.tickets){const k=cat?'categoryIds':'personIds';t[k]=t[k].filter(x=>x!==p.id)}break}
    default: throw new BadRequestException('Commande inconnue')
   }
   this.db.prepare('UPDATE board SET state=? WHERE id=1').run(JSON.stringify(b));this.db.exec('COMMIT');return b
  } catch(e){this.db.exec('ROLLBACK');throw e}
 }
}
