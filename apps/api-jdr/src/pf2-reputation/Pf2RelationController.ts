import { Body, Controller, Get, Headers, Param, Post, Query, UnauthorizedException } from '@nestjs/common'
import { Pf2RelationService } from './Pf2RelationService'

@Controller(['api/pf2-mj/relations/internal','api/v1/pf2-mj/relations/internal'])
export class Pf2RelationController {
  constructor(private readonly service: Pf2RelationService) {}
  private guard(key: string) {
    const expected = process.env['PF2_WIKI_LOGIN_INTERNAL_KEY'] || process.env['PF2_JOURNALS_INTERNAL_KEY']
    if (!expected || expected !== key) throw new UnauthorizedException('Accès interne refusé.')
  }
  @Get(':npcId')
  list(@Param('npcId') npcId: string, @Query('wikiUsername') username = '',
    @Headers('x-pf2-wiki-admin') admin = '', @Headers('x-pf2-wiki-key') key = '') {
    this.guard(key)
    return this.service.catalog(npcId, username, admin === '1')
  }
  @Post(':npcId')
  update(@Param('npcId') npcId: string, @Body() body: Record<string, unknown>,
    @Headers('x-pf2-wiki-admin') admin = '', @Headers('x-pf2-wiki-key') key = '') {
    this.guard(key)
    if (admin !== '1') throw new UnauthorizedException('MJ uniquement.')
    return this.service.change(npcId, body, String(body.wikiUsername ?? ''), true)
  }
}

// Foundry player clients never receive this secret. Only an active GM's Toolkit
// invokes these endpoints after checking ownership and the roll in chat.
@Controller(['api/pf2-mj/relations/foundry','api/v1/pf2-mj/relations/foundry'])
export class Pf2RelationFoundryController {
  constructor(private readonly service: Pf2RelationService) {}
  private guard(key: string) {
    const expected = process.env['PF2_FOUNDRY_CHAT_SYNC_KEY'] ?? ''
    if (!expected || key !== expected) throw new UnauthorizedException('Relais Foundry non autorisé.')
  }
  @Get('pepin')
  async contacts(@Headers('x-pf2-foundry-sync-key') key = '') {
    this.guard(key)
    return this.service.foundryCatalog()
  }
  @Post('pepin/apply')
  async apply(@Headers('x-pf2-foundry-sync-key') key = '', @Body() body: Record<string, unknown>) {
    this.guard(key)
    return this.service.applyFoundryRoll(body)
  }
}
