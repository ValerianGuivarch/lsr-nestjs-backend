import { Injectable, OnModuleInit, BadRequestException, NotFoundException, ConflictException } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource } from 'typeorm'
import seed from './reputation-seed'

// One-time defaults for the existing reputation catalog. New factions are common (DD 15).
// The MJ can override these values later; initialization never overrides edited rows.
const SPECIALIZED_FACTIONS = [
  'Club du Bunyip', 'Consortium Scarnetti', 'Ligue mercantile de Pointesable',
  'Brandons Enflammés', 'Maison du Nexus (Loge de Quantium)'
]
const DIFFICULT_FACTIONS = [
  'Barbiers Sanglants', 'Cartel du Sel', 'Conseil Royal des Royaumes Fluviaux',
  'Culte des Attiseurs de Tempêtes', 'Ordre infernal du Clou', 'Griffes cendrées',
  'Ermitage de la Foudre Bénie', 'Cirque de Lady Dusklight'
]


@Injectable()
export class Pf2ReputationService implements OnModuleInit {
  constructor(@InjectDataSource('pf2-sqlite') private readonly db: DataSource) {}
  async onModuleInit() {
    await this.db.query(`CREATE TABLE IF NOT EXISTS pf2_reputation_group (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE COLLATE NOCASE, sort_order INTEGER NOT NULL DEFAULT 0)`)
    await this.db.query(`CREATE TABLE IF NOT EXISTS pf2_reputation (id INTEGER PRIMARY KEY AUTOINCREMENT, group_id INTEGER NOT NULL REFERENCES pf2_reputation_group(id), name TEXT NOT NULL UNIQUE COLLATE NOCASE, score INTEGER NOT NULL DEFAULT 0 CHECK(score BETWEEN -50 AND 50), sort_order INTEGER NOT NULL DEFAULT 0)`)
    await this.db.query(`CREATE TABLE IF NOT EXISTS pf2_reputation_history (id INTEGER PRIMARY KEY AUTOINCREMENT, reputation_id INTEGER NOT NULL, previous_score INTEGER NOT NULL, new_score INTEGER NOT NULL, delta INTEGER NOT NULL, reason TEXT NOT NULL DEFAULT '', changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`)
    await this.db.query(`CREATE TABLE IF NOT EXISTS pf2_reputation_character_modifier (
      reputation_id INTEGER NOT NULL REFERENCES pf2_reputation(id),
      player_npc_id TEXT NOT NULL REFERENCES pf2_player_character_profile(npc_id),
      modifier INTEGER NOT NULL CHECK(modifier BETWEEN -50 AND 50),
      PRIMARY KEY (reputation_id,player_npc_id)
    )`)
    // Existing records remain visible; newly created groups and factions are hidden until revealed.
    for (const table of ['pf2_reputation_group','pf2_reputation']) {
      const columns = await this.db.query(`PRAGMA table_info(${table})`)
      if (!columns.some((column:any)=>column.name==='visible')) await this.db.query(`ALTER TABLE ${table} ADD COLUMN visible INTEGER NOT NULL DEFAULT 1`)
    }
    const difficultyColumns = await this.db.query('PRAGMA table_info(pf2_reputation)')
    const difficultyAdded = !difficultyColumns.some((column: any) => column.name === 'difficulty_dc')
    if (difficultyAdded) await this.db.query('ALTER TABLE pf2_reputation ADD COLUMN difficulty_dc INTEGER NOT NULL DEFAULT 15')
    // Seed once, only when there is no data. Never overwrite later GM changes.
    await this.db.transaction(async manager => {
      const rows = await manager.query('SELECT COUNT(*) as count FROM pf2_reputation_group')
      if (Number(rows[0].count) !== 0) return
      for (const [groupOrder,group] of seed.entries()) {
        await manager.query('INSERT INTO pf2_reputation_group(name,sort_order) VALUES (?,?)',[group.name,groupOrder])
        const id = (await manager.query('SELECT last_insert_rowid() as id'))[0].id
        for (const [order,entry] of group.entries.entries()) await manager.query('INSERT INTO pf2_reputation(group_id,name,score,sort_order) VALUES (?,?,?,?)',[id,entry.name,entry.score,order])
      }
    })
    if (difficultyAdded) {
      for (const name of SPECIALIZED_FACTIONS) await this.db.query('UPDATE pf2_reputation SET difficulty_dc=20 WHERE name=? COLLATE NOCASE', [name])
      for (const name of DIFFICULT_FACTIONS) await this.db.query('UPDATE pf2_reputation SET difficulty_dc=25 WHERE name=? COLLATE NOCASE', [name])
    }
  }
  async list(admin=false) {
    const groups = await this.db.query(`SELECT id,name,sort_order,visible FROM pf2_reputation_group ${admin?'':'WHERE visible=1'} ORDER BY sort_order,id`)
    const items = await this.db.query(`SELECT id,group_id,name,score,sort_order,visible,difficulty_dc AS difficultyDc FROM pf2_reputation ${admin?'':'WHERE visible=1'} ORDER BY sort_order,id`)
    return groups.map((g: any)=>({...g,entries:items.filter((r:any)=>r.group_id===g.id)}))
  }
  async listForWiki(wikiUsername: string, admin: boolean) {
    const groups = await this.list(admin) as any[]
    const characters: Array<{npcId:string;displayName:string}> = admin
      ? await this.db.query('SELECT npc_id AS npcId, display_name AS displayName FROM pf2_player_character_profile WHERE is_player=1 ORDER BY display_name COLLATE NOCASE')
      : await this.db.query(`SELECT p.npc_id AS npcId, p.display_name AS displayName
          FROM pf2_player_character_profile p
          JOIN pf2_player_character_owner o ON o.npc_id=p.npc_id
          JOIN pf2_wiki_account_link a ON a.discord_user_id=o.discord_user_id
          WHERE p.is_player=1 AND a.wiki_username=? COLLATE NOCASE ORDER BY p.display_name COLLATE NOCASE`,[wikiUsername])
    if (characters.length) {
      const modifiers = await this.db.query('SELECT reputation_id AS reputationId,player_npc_id AS npcId,modifier FROM pf2_reputation_character_modifier')
      const ids = new Set(characters.map(c => c.npcId))
      for (const group of groups) for (const entry of group.entries) {
        entry.modifiers = Object.fromEntries(modifiers
          .filter((m: any) => ids.has(m.npcId) && m.reputationId===entry.id)
          .map((m: any) => [m.npcId,m.modifier]))
      }
    }
    return {groups,characters}
  }
  async setDifficulty(id: unknown, dc: unknown) {
    const i = this.integer(id, 1, 2147483647)
    const value = this.integer(dc, 15, 30)
    if (![15, 20, 25, 30].includes(value)) throw new BadRequestException('Difficulté inconnue.')
    if (!(await this.db.query('SELECT 1 FROM pf2_reputation WHERE id=?', [i])).length) throw new NotFoundException('Faction inconnue.')
    await this.db.query('UPDATE pf2_reputation SET difficulty_dc=? WHERE id=?', [value, i])
    return this.list(true)
  }
  async setModifier(id: unknown, playerNpcId: unknown, modifier: unknown) {
    const i=this.integer(id,1,2147483647)
    const value=this.integer(modifier,-50,50)
    if(typeof playerNpcId!=='string'||!playerNpcId)throw new BadRequestException('PJ invalide')
    if(!(await this.db.query('SELECT 1 FROM pf2_player_character_profile WHERE npc_id=? AND is_player=1',[playerNpcId])).length)
      throw new NotFoundException('PJ introuvable')
    if(!(await this.db.query('SELECT 1 FROM pf2_reputation WHERE id=?',[i])).length)throw new NotFoundException('Réputation introuvable')
    if(value===0) await this.db.query('DELETE FROM pf2_reputation_character_modifier WHERE reputation_id=? AND player_npc_id=?',[i,playerNpcId])
    else await this.db.query(`INSERT INTO pf2_reputation_character_modifier (reputation_id,player_npc_id,modifier)
      VALUES (?,?,?) ON CONFLICT(reputation_id,player_npc_id) DO UPDATE SET modifier=excluded.modifier`,[i,playerNpcId,value])
    return {saved:true}
  }

  private name(value:unknown) {if(typeof value!=='string'||!value.trim()||value.trim().length>120) throw new BadRequestException('Nom invalide (1–120 caractères)');return value.trim()}
  private integer(value:unknown,min:number,max:number) {if(typeof value!=='number'||!Number.isInteger(value)||value<min||value>max)throw new BadRequestException('Valeur entière hors limites');return value}
  async createGroup(name:unknown) {
    const n=this.name(name)
    if((await this.db.query('SELECT id FROM pf2_reputation_group WHERE name=? COLLATE NOCASE',[n])).length)throw new ConflictException('Groupe existant')
    await this.db.query('INSERT INTO pf2_reputation_group(name,sort_order,visible) VALUES (?,(SELECT COALESCE(MAX(sort_order),-1)+1 FROM pf2_reputation_group),0)',[n]);return this.list(true)
  }
  async create(name:unknown, groupId:unknown) {
    const n=this.name(name),g=this.integer(groupId,1,2147483647)
    if(!(await this.db.query('SELECT id FROM pf2_reputation_group WHERE id=?',[g])).length)throw new NotFoundException('Groupe inconnu')
    if((await this.db.query('SELECT id FROM pf2_reputation WHERE name=? COLLATE NOCASE',[n])).length)throw new ConflictException('Réputation existante')
    await this.db.query('INSERT INTO pf2_reputation(group_id,name,score,sort_order,visible) VALUES (?,?,0,(SELECT COALESCE(MAX(sort_order),-1)+1 FROM pf2_reputation WHERE group_id=?),0)',[g,n,g]);return this.list(true)
  }
  async move(id:unknown,groupId:unknown) {
    const i=this.integer(id,1,2147483647),g=this.integer(groupId,1,2147483647)
    if(!(await this.db.query('SELECT id FROM pf2_reputation WHERE id=?',[i])).length)throw new NotFoundException('Réputation inconnue')
    if(!(await this.db.query('SELECT id FROM pf2_reputation_group WHERE id=?',[g])).length)throw new NotFoundException('Groupe inconnu')
    await this.db.query('UPDATE pf2_reputation SET group_id=?,sort_order=(SELECT COALESCE(MAX(sort_order),-1)+1 FROM pf2_reputation WHERE group_id=?) WHERE id=?',[g,g,i]);return this.list(true)
  }
  async change(id:unknown,score:unknown,_reason:unknown) {
    const i=this.integer(id,1,2147483647),v=this.integer(score,-50,50)
    const rows=await this.db.query('SELECT score FROM pf2_reputation WHERE id=?',[i])
    if(!rows.length)throw new NotFoundException('Réputation inconnue')
    if(Number(rows[0].score)!==v)await this.db.query('UPDATE pf2_reputation SET score=? WHERE id=?',[v,i])
    return this.list(true)
  }
  /** Add a DELTA once per session, not an absolute score. Supports retries safely. */
  async applySessionDeltas(changes: Array<{ id: number; delta: number }>, sessionId: string) {
    if (!/^[a-f0-9-]{36}$/i.test(sessionId)) throw new BadRequestException('ID de séance invalide.')
    const reason = `fin-seance:${sessionId}`
    if (changes.length !== new Set(changes.map(change => change.id)).size) throw new BadRequestException('Réputation répétée.')
    await this.db.transaction(async manager => {
      for (const change of changes) {
        const id = this.integer(change.id, 1, 2147483647)
        const delta = this.integer(change.delta, -50, 50)
        if (!delta) continue
        const prior = await manager.query('SELECT score FROM pf2_reputation WHERE id=?', [id]) as Array<{ score: number }>
        if (!prior.length) throw new NotFoundException('Réputation inconnue')
        const already = await manager.query('SELECT 1 FROM pf2_reputation_history WHERE reputation_id=? AND reason=? LIMIT 1', [id, reason])
        if (already.length) continue
        const current = Number(prior[0].score)
        const next = current + delta
        if (next < -50 || next > 50) throw new BadRequestException('Score de réputation hors limites après modification.')
        await manager.query('UPDATE pf2_reputation SET score=? WHERE id=?', [next, id])
        await manager.query('INSERT INTO pf2_reputation_history(reputation_id,previous_score,new_score,delta,reason) VALUES (?,?,?,?,?)', [id,current,next,delta,reason])
      }
    })
  }

  async setVisibility(type:'group'|'reputation',id:unknown,visible:unknown) {
    const i=this.integer(id,1,2147483647)
    if(typeof visible!=='boolean')throw new BadRequestException('Visibilité invalide')
    const table=type==='group'?'pf2_reputation_group':'pf2_reputation'
    const rows=await this.db.query(`SELECT id FROM ${table} WHERE id=?`,[i])
    if(!rows.length)throw new NotFoundException('Élément inconnu')
    await this.db.query(`UPDATE ${table} SET visible=? WHERE id=?`,[visible?1:0,i])
    return this.list(true)
  }

}
