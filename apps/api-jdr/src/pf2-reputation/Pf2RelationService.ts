import { BadRequestException, ForbiddenException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource } from 'typeorm'

const DCS = [15, 20, 25, 30]
type Outcome = 'criticalSuccess' | 'success' | 'failure' | 'criticalFailure'

@Injectable()
export class Pf2RelationService implements OnModuleInit {
  constructor(@InjectDataSource('pf2-sqlite') private readonly db: DataSource) {}

  async onModuleInit() {
    await this.db.query(`CREATE TABLE IF NOT EXISTS pf2_player_character_relation (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      player_npc_id TEXT NOT NULL REFERENCES pf2_player_character_profile(npc_id),
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      score INTEGER NOT NULL DEFAULT 0 CHECK(score BETWEEN -50 AND 50),
      linked_npc_id TEXT REFERENCES pf2_player_character_profile(npc_id)
    )`)
    const fields = await this.db.query('PRAGMA table_info(pf2_player_character_relation)')
    if (!fields.some((field: any) => field.name === 'difficulty_dc')) await this.db.query('ALTER TABLE pf2_player_character_relation ADD COLUMN difficulty_dc INTEGER')
    await this.db.query(`CREATE TABLE IF NOT EXISTS pf2_interlude_applied_roll (
      roll_id TEXT PRIMARY KEY, player_npc_id TEXT NOT NULL, activity TEXT NOT NULL,
      relation_id INTEGER, resulting_score INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`)
    await this.db.query('CREATE INDEX IF NOT EXISTS idx_pf2_relation_player ON pf2_player_character_relation(player_npc_id)')
    await this.db.query('CREATE UNIQUE INDEX IF NOT EXISTS idx_pf2_relation_linked_npc ON pf2_player_character_relation(player_npc_id, linked_npc_id) WHERE linked_npc_id IS NOT NULL')
  }

  private async authorize(playerId: string, wikiUsername: string, admin: boolean) {
    if (playerId !== 'npc_pj_pepin') throw new ForbiddenException('Carnet réservé à Pépin.')
    const rows = await this.db.query('SELECT 1 FROM pf2_player_character_profile WHERE npc_id=? AND is_player=1 LIMIT 1', [playerId])
    if (!rows.length) throw new NotFoundException('PJ introuvable.')
    if (admin) return
    const access = await this.db.query(`SELECT 1 FROM pf2_player_character_owner o
      JOIN pf2_wiki_account_link a ON a.discord_user_id=o.discord_user_id
      WHERE o.npc_id=? AND a.wiki_username=? COLLATE NOCASE LIMIT 1`, [playerId, wikiUsername])
    if (!access.length) throw new ForbiddenException('Ce personnage ne vous appartient pas.')
  }

  private validateText(value: unknown, name: string, max: number, required = false): string {
    if (typeof value !== 'string') throw new BadRequestException(name + ' invalide.')
    const text = value.trim()
    if ((required && !text) || text.length > max) throw new BadRequestException(name + ' invalide (maximum ' + max + ' caractères).')
    return text
  }

  async list(playerId: string, wikiUsername: string, admin: boolean) {
    await this.authorize(playerId, wikiUsername, admin)
    const rows = await this.db.query(`SELECT r.id, r.player_npc_id AS playerNpcId,
      r.name, r.description, r.score, r.difficulty_dc AS difficultyDc, r.linked_npc_id AS linkedNpcId,
      CASE WHEN p.npc_id IS NOT NULL AND
        (p.is_published=1 OR c.contact_npc_id IS NOT NULL)
        THEN p.wiki_page_title ELSE NULL END AS linkedWikiPageTitle,
      CASE WHEN p.npc_id IS NOT NULL AND
        (p.is_published=1 OR c.contact_npc_id IS NOT NULL) THEN 1 ELSE 0 END AS linkVisible
      FROM pf2_player_character_relation r
      LEFT JOIN pf2_player_character_profile p ON p.npc_id=r.linked_npc_id
      LEFT JOIN pf2_player_character_contact c ON c.player_npc_id=r.player_npc_id AND c.contact_npc_id=r.linked_npc_id
      WHERE r.player_npc_id=? ORDER BY r.score DESC, r.name COLLATE NOCASE`, [playerId])
    return rows.map((row: any) => ({
      id: row.id, name: row.name, description: row.description, score: row.score, difficultyDc: row.difficultyDc,
      linkedNpcId: admin ? row.linkedNpcId : (row.linkVisible ? row.linkedNpcId : null),
      linkedWikiPageTitle: row.linkedWikiPageTitle
    }))
  }

  async catalog(playerId: string, wikiUsername: string, admin: boolean) {
    const relations = await this.list(playerId, wikiUsername, admin)
    const candidates = await this.db.query(`SELECT p.npc_id AS npcId, p.display_name AS displayName
      FROM pf2_player_character_profile p
      WHERE p.is_player=0 AND (p.is_published=1 OR EXISTS (
        SELECT 1 FROM pf2_player_character_contact c
        WHERE c.player_npc_id=? AND c.contact_npc_id=p.npc_id
      )) ORDER BY p.display_name COLLATE NOCASE, p.npc_id`, [playerId])
    return { relations, candidates }
  }

  /** Foundry requests reach this method only through an authenticated GM relay.
   * The relay checks the real PF2e chat roll and actor ownership before sending its outcome.
   * The roll id is applied at most once, even after a client timeout or reload. */
  async foundryCatalog() {
    const relations = await this.list('npc_pj_pepin', '', true)
    return relations.map(({id,name,description,score,difficultyDc}) => ({id,name,description,score,difficultyDc}))
  }

  async applyFoundryRoll(body: Record<string, unknown>) {
    const rollId = this.validateText(body.rollId, 'Identifiant du jet', 180, true)
    if (!/^[\w.-]{8,180}$/.test(rollId)) throw new BadRequestException('Identifiant du jet invalide.')
    const operation = body.operation
    if (operation !== 'create' && operation !== 'maintain') throw new BadRequestException('Activité invalide.')
    const outcome = body.outcome as Outcome
    if (!['criticalSuccess','success','failure','criticalFailure'].includes(outcome)) throw new BadRequestException('Résultat invalide.')
    const playerId = 'npc_pj_pepin'
    const delta = {criticalSuccess: 2, success: 1, failure: 0, criticalFailure: -1}[outcome]
    if (operation === 'create' && !['success','criticalSuccess'].includes(outcome)) throw new BadRequestException('Création uniquement après réussite.')
    const name = operation === 'create' ? this.validateText(body.name, 'Nom', 120, true) : ''
    const description = operation === 'create' ? this.validateText(body.description ?? '', 'Description', 500) : ''
    const dc = body.difficultyDc
    if (operation === 'create' && (typeof dc !== 'number' || !DCS.includes(dc))) throw new BadRequestException('Difficulté invalide.')
    const contactId = operation === 'maintain' ? Number(body.contactId) : null
    if (operation === 'maintain' && (!Number.isSafeInteger(contactId) || !contactId || contactId < 1)) throw new BadRequestException('Contact invalide.')
    return this.db.transaction(async manager => {
      const used = await manager.query('SELECT relation_id AS contactId,resulting_score AS score FROM pf2_interlude_applied_roll WHERE roll_id=?', [rollId])
      if (used.length) return {applied:false, contactId:used[0].contactId, score:used[0].score}
      let id: number; let score: number
      if (operation === 'create') {
        await manager.query('INSERT INTO pf2_player_character_relation(player_npc_id,name,description,score,difficulty_dc) VALUES (?,?,?,?,?)', [playerId,name,description,1,dc])
        id = Number((await manager.query('SELECT last_insert_rowid() AS id'))[0].id)
        score = 1
      } else {
        const rows = await manager.query('SELECT score,difficulty_dc FROM pf2_player_character_relation WHERE id=? AND player_npc_id=?', [contactId,playerId])
        if (!rows.length) throw new NotFoundException('Contact introuvable.')
        if (!DCS.includes(Number(rows[0].difficulty_dc))) throw new BadRequestException('Le MJ doit d’abord attribuer un DD à ce contact.')
        if (Number(body.difficultyDc) !== Number(rows[0].difficulty_dc)) throw new BadRequestException('Le DD de ce contact a changé. Relancer le formulaire.')
        id = contactId as number
        score = Math.max(-50, Math.min(50, Number(rows[0].score) + delta))
        await manager.query('UPDATE pf2_player_character_relation SET score=? WHERE id=? AND player_npc_id=?', [score,id,playerId])
      }
      await manager.query('INSERT INTO pf2_interlude_applied_roll(roll_id,player_npc_id,activity,relation_id,resulting_score) VALUES (?,?,?,?,?)', [rollId,playerId,operation,id,score])
      return {applied:true,contactId:id,score}
    })
  }

  async change(playerId: string, body: Record<string, unknown>, wikiUsername: string, admin: boolean) {
    if (!admin) throw new ForbiddenException('MJ uniquement.')
    await this.authorize(playerId, wikiUsername, true)
    const operation = String(body.operation ?? '')
    if (operation === 'delete') {
      const id = Number(body.id)
      if (!Number.isSafeInteger(id) || id < 1) throw new BadRequestException('Identifiant invalide.')
      const exists = await this.db.query('SELECT 1 FROM pf2_player_character_relation WHERE id=? AND player_npc_id=?', [id,playerId])
      if (!exists.length) throw new NotFoundException('Relation introuvable.')
      await this.db.query('DELETE FROM pf2_player_character_relation WHERE id=? AND player_npc_id=?', [id,playerId])
      return this.list(playerId,wikiUsername,true)
    }
    if (operation !== 'create' && operation !== 'update') throw new BadRequestException('Opération inconnue.')
    const name = this.validateText(body.name,'Nom',120,true)
    const description = this.validateText(body.description ?? '','Description',500)
    const score = Number(body.score ?? 0)
    if (!Number.isInteger(score) || score < -50 || score > 50) throw new BadRequestException('Score hors limites.')
    const difficultyDc = body.difficultyDc == null || body.difficultyDc === '' ? null : Number(body.difficultyDc)
    if (difficultyDc !== null && !DCS.includes(difficultyDc)) throw new BadRequestException('Difficulté invalide.')
    const linkedNpcId = body.linkedNpcId == null || body.linkedNpcId === '' ? null : this.validateText(body.linkedNpcId,'PNJ',150,true)
    if (linkedNpcId) {
      const link = await this.db.query(`SELECT 1 FROM pf2_player_character_profile p WHERE p.npc_id=? AND p.is_player=0
        AND (p.is_published=1 OR EXISTS (SELECT 1 FROM pf2_player_character_contact c
          WHERE c.player_npc_id=? AND c.contact_npc_id=p.npc_id)) LIMIT 1`,[linkedNpcId,playerId])
      if (!link.length) throw new BadRequestException('PNJ lié introuvable dans le carnet.')
    }
    if (operation === 'create') {
      await this.db.query('INSERT INTO pf2_player_character_relation(player_npc_id,name,description,score,linked_npc_id,difficulty_dc) VALUES (?,?,?,?,?,?)',
        [playerId,name,description,score,linkedNpcId,difficultyDc])
    } else {
      const id = Number(body.id)
      if (!Number.isSafeInteger(id) || id < 1) throw new BadRequestException('Identifiant invalide.')
      const existing = await this.db.query('SELECT 1 FROM pf2_player_character_relation WHERE id=? AND player_npc_id=?',[id,playerId])
      if (!existing.length) throw new NotFoundException('Relation introuvable.')
      await this.db.query('UPDATE pf2_player_character_relation SET name=?,description=?,score=?,linked_npc_id=?,difficulty_dc=? WHERE id=? AND player_npc_id=?',
        [name,description,score,linkedNpcId,difficultyDc,id,playerId])
    }
    return this.list(playerId,wikiUsername,true)
  }
}
