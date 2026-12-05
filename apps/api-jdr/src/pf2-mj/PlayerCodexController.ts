import { BadRequestException, Body, Controller, Delete, Get, Headers, Param, Patch, Post, Query, UnauthorizedException } from '@nestjs/common'
import { PlayerCodexService } from './PlayerCodexService'
import { FoundryItemEdits } from '../foundry/FoundryItemEdits'

@Controller(['api/pf2-mj/player-codex', 'api/v1/pf2-mj/player-codex'])
export class PlayerCodexController {
  constructor(private readonly service: PlayerCodexService, private readonly itemEdits?: FoundryItemEdits) {}
  @Get('foundry-presentations') foundryPresentations(@Headers('x-pf2-foundry-sync-key') key = '', @Query('includeIllustrations') includeIllustrations = ''): Promise<unknown> {
    const expected = process.env['PF2_FOUNDRY_CHAT_SYNC_KEY'] ?? ''
    if (!expected || key !== expected) throw new UnauthorizedException('Synchronisation Foundry non autorisée.')
    return this.service.foundryPresentations(includeIllustrations === '1')
  }
  @Get('foundry-sync-state') foundrySyncState(@Headers('x-pf2-foundry-sync-key') key = ''): Promise<unknown> {
    const expected = process.env['PF2_FOUNDRY_CHAT_SYNC_KEY'] ?? ''
    if (!expected || key !== expected) throw new UnauthorizedException('Synchronisation Foundry non autorisée.')
    return this.service.foundrySyncState()
  }
  @Post('foundry-level-snapshot')
  saveFoundryLevelSnapshot(
    @Headers('x-pf2-foundry-sync-key') key = '',
    @Body() body: { players?: unknown },
  ): Promise<{ cached: number }> {
    const expected = process.env['PF2_FOUNDRY_CHAT_SYNC_KEY'] ?? ''
    if (!expected || key !== expected) throw new UnauthorizedException('Synchronisation Foundry non autorisée.')
    return this.service.storeFoundryPlayerLevelSnapshot(body?.players)
  }

  @Get('foundry-session-coins')
  foundrySessionCoins(@Headers('x-pf2-foundry-sync-key') key = '', @Query('world') world = '') {
    this.requireFoundrySyncKey(key)
    return this.service.foundrySessionCoins(world)
  }
  @Post('foundry-session-coins/claim')
  claimFoundrySessionCoin(@Headers('x-pf2-foundry-sync-key') key = '', @Body() body: {world?:unknown;sessionId?:unknown;actorUuid?:unknown}) {
    this.requireFoundrySyncKey(key)
    return this.service.claimFoundrySessionCoin(body?.world,body?.sessionId,body?.actorUuid)
  }
  @Post('foundry-session-coins/finish')
  finishFoundrySessionCoin(@Headers('x-pf2-foundry-sync-key') key = '', @Body() body: {world?:unknown;token?:unknown;status?:unknown}) {
    this.requireFoundrySyncKey(key)
    return this.service.finishFoundrySessionCoin(body?.world,body?.token,body?.status)
  }
  private requireFoundrySyncKey(key: string): void {
    const expected = process.env['PF2_FOUNDRY_CHAT_SYNC_KEY'] ?? ''
    if (!expected || key !== expected) throw new UnauthorizedException('Synchronisation Foundry non autorisée.')
  }

  @Get('foundry-item-edits')
  foundryItemEdits(@Headers('x-pf2-foundry-sync-key') key = '', @Query('world') world = '') {
    this.requireFoundrySyncKey(key)
    return this.itemEdits!.list(world)
  }
  @Post('foundry-item-edits/claim')
  claimFoundryItemEdit(@Headers('x-pf2-foundry-sync-key') key = '', @Body() data: {world?:unknown;id?:unknown}) {
    this.requireFoundrySyncKey(key)
    return this.itemEdits!.claim(data?.world,data?.id)
  }
  @Post('foundry-item-edits/finish')
  finishFoundryItemEdit(@Headers('x-pf2-foundry-sync-key') key = '', @Body() data: {world?:unknown;token?:unknown;status?:unknown;error?:unknown}) {
    this.requireFoundrySyncKey(key)
    return this.itemEdits!.finish(data?.world,data?.token,data?.status,data?.error)
  }

  @Get('foundry-factions') foundryFactions(): Promise<unknown> { return this.service.playerFactionCandidates(true) }
  @Post('foundry-presentations/:id/publish') publishFoundry(@Param('id') id: string, @Body() body: { token?: string; name?: string; description?: string; factionId?: string | null }): Promise<unknown> { return this.service.publishFoundryPresentation(id, body?.token ?? '', body?.name ?? '', body?.description ?? '', body?.factionId ?? null) }
  @Get('character-candidates') candidates(@Query('q') q = ''): Promise<unknown> { return this.service.characterCandidates(q) }
  @Get('profile-candidates') profileCandidates(@Query('q') q = ''): Promise<unknown> { return this.service.profileCandidates(q) }
  @Get('characters') characters(): Promise<unknown> { return this.service.listCharacters() }
  @Get('internal/characters') internalCharacters(@Headers('x-pf2-wiki-key') key = ''): Promise<unknown> { this.requireWikiInternalKey(key); return this.service.listAllCharacters() }
  @Get('ghosts-admin/players') ghostsAdminPlayers() { return this.service.ghostsAdminDirectory() }
  @Post('ghosts-admin/players') createGhostsPlayer(@Body() body: {displayName?:unknown;discordUserId?:unknown}) { return this.service.createGhostsPlayer(body) }
  @Get('players') players(): Promise<unknown> { return this.service.listPlayers() }
  @Get('contacts/:contactNpcId/players') contactPlayers(@Param('contactNpcId') contactNpcId: string): Promise<unknown> { return this.service.contactPlayers(contactNpcId) }
  @Post('contacts/:contactNpcId/players/:playerNpcId') async addContact(@Param('contactNpcId') contactNpcId: string, @Param('playerNpcId') playerNpcId: string): Promise<{ saved: true }> { await this.service.setPlayerContact(playerNpcId, contactNpcId, true); return { saved: true } }
  @Delete('contacts/:contactNpcId/players/:playerNpcId') async removeContact(@Param('contactNpcId') contactNpcId: string, @Param('playerNpcId') playerNpcId: string): Promise<{ removed: true }> { await this.service.setPlayerContact(playerNpcId, contactNpcId, false); return { removed: true } }
  @Patch('contacts/:contactNpcId/players/:playerNpcId/portrait-known') setContactPortraitKnown(@Param('contactNpcId') contactNpcId: string, @Param('playerNpcId') playerNpcId: string, @Body() body: { portraitKnown?: unknown }): Promise<unknown> {
    if (typeof body?.portraitKnown !== 'boolean') throw new BadRequestException('portraitKnown doit être booléen.')
    return this.service.setContactPortraitKnown(playerNpcId, contactNpcId, body.portraitKnown)
  }
  @Get('me/help')
  wikiHelp(
    @Query('wikiUsername') wikiUsername = '', @Query('npcId') npcId = '',
    @Query('wikiIsAdmin') wikiIsAdmin = '', @Headers('x-pf2-wiki-key') key = '',
  ): Promise<unknown> {
    this.requireWikiInternalKey(key)
    return this.service.wikiCharacterHelp(wikiUsername, npcId, wikiIsAdmin === '1')
  }

  @Post('me/help')
  updateWikiHelp(
    @Body() body: { wikiUsername?: unknown; npcId?: unknown; field?: unknown;
      value?: unknown; wikiIsAdmin?: boolean },
    @Headers('x-pf2-wiki-key') key = '',
  ): Promise<unknown> {
    this.requireWikiInternalKey(key)
    return this.service.updateWikiCharacterHelp(
      typeof body.wikiUsername === 'string' ? body.wikiUsername : '',
      typeof body.npcId === 'string' ? body.npcId : '',
      typeof body.field === 'string' ? body.field as any : '' as any,
      body.value, body.wikiIsAdmin === true,
    )
  }

  @Get('me') me(@Query('wikiUsername') wikiUsername = '', @Query('wikiIsAdmin') wikiIsAdmin = '', @Headers('x-pf2-wiki-key') key = ''): Promise<unknown> { this.requireWikiInternalKey(key); return this.service.myCharacters(wikiUsername, wikiIsAdmin === '1') }
  @Post('me/background') updateMyBackground(@Body() body: { wikiUsername?: unknown; npcId?: unknown; content?: unknown; wikiIsAdmin?: boolean }, @Headers('x-pf2-wiki-key') key = ''): Promise<unknown> { this.requireWikiInternalKey(key); return this.service.updateMyBackground(typeof body.wikiUsername === 'string' ? body.wikiUsername : '', typeof body.npcId === 'string' ? body.npcId : '', body.content, body.wikiIsAdmin === true) }
  @Post('me/short-description') updateMyShortDescription(@Body() body: { wikiUsername?: unknown; npcId?: unknown; content?: unknown; wikiIsAdmin?: boolean }, @Headers('x-pf2-wiki-key') key = ''): Promise<unknown> { this.requireWikiInternalKey(key); return this.service.updateMyShortDescription(typeof body.wikiUsername === 'string' ? body.wikiUsername : '', typeof body.npcId === 'string' ? body.npcId : '', body.content, body.wikiIsAdmin === true) }
  @Post('me/notes') updateMyNotes(@Body() body: { wikiUsername?: unknown; npcId?: unknown; content?: unknown; wikiIsAdmin?: boolean }, @Headers('x-pf2-wiki-key') key = ''): Promise<unknown> { this.requireWikiInternalKey(key); return this.service.updateMyText(typeof body.wikiUsername === 'string' ? body.wikiUsername : '', typeof body.npcId === 'string' ? body.npcId : '', body.content, 'notes', body.wikiIsAdmin === true) }
  @Get('internal/mj-character/:npcId') mjCharacter(@Param('npcId') npcId: string, @Headers('x-pf2-wiki-key') key = ''): Promise<unknown> { this.requireWikiInternalKey(key); return this.service.mjCharacterMarkdown(npcId) }
  @Post('me/sheet') updateMySheet(@Body() body: { wikiUsername?: unknown; npcId?: unknown; field?: unknown; value?: unknown; wikiIsAdmin?: boolean }, @Headers('x-pf2-wiki-key') key = ''): Promise<unknown> { this.requireWikiInternalKey(key); return this.service.updateMySheet(typeof body.wikiUsername === 'string' ? body.wikiUsername : '', typeof body.npcId === 'string' ? body.npcId : '', typeof body.field === 'string' ? body.field : '', body.value, body.wikiIsAdmin === true) }
  @Delete('mj-pnj/:npcId') async deleteMjPnj(@Param('npcId') id: string): Promise<{ deleted: true }> { await this.service.deleteMjPnj(id); return { deleted: true } }
  @Get('characters/:npcId') character(@Param('npcId') id: string): Promise<unknown> { return this.service.character(id) }
  @Post('characters') createCharacter(@Body() body: { npcId: string; displayName: string; wikiPageTitle: string; wikiPortraitFilename?: string | null; shortDescription?: string; isPlayer?: boolean; published?: boolean; jdrTableId?: unknown; foundryActorUuid?: unknown }): Promise<unknown> { return this.service.createCharacter(body) }
  @Patch('characters/:npcId') updateCharacter(@Param('npcId') id: string, @Body() body: { displayName?: unknown; wikiPortraitFilename?: unknown; shortDescription?: unknown; isPlayer?: unknown; published?: unknown }): Promise<unknown> { return this.service.updateCharacter(id, body) }
  @Delete('characters/:npcId') async deleteCharacter(@Param('npcId') id: string): Promise<{ deleted: true }> { await this.service.deleteCharacter(id); return { deleted: true } }
  @Post('characters/:npcId/factions') addFaction(@Param('npcId') id: string, @Body() body: { factionId?: string }, @Query('factionId') factionId = ''): Promise<unknown> { return this.service.addCharacterFaction(id, factionId || body.factionId || '') }
  @Delete('characters/:npcId/factions/:factionId') async removeFaction(@Param('npcId') id: string, @Param('factionId') faction: string): Promise<{ removed: true }> { await this.service.removeCharacterFaction(id, faction); return { removed: true } }
  @Get('factions') factions(): Promise<unknown> { return this.service.listFactions() }
  @Get('internal/factions') internalFactions(@Headers('x-pf2-wiki-key') key = ''): Promise<unknown> { this.requireWikiInternalKey(key); return this.service.listAllPlayerFactions() }
  @Get('internal/mj-factions') internalMjFactions(@Headers('x-pf2-wiki-key') key = ''): Promise<unknown> { this.requireWikiInternalKey(key); return this.service.factionCandidates(false) }
  @Post('internal/factions') createFaction(@Body() body: { name?: unknown; description?: unknown; parentFactionId?: unknown }, @Headers('x-pf2-wiki-key') key = ''): Promise<unknown> { this.requireWikiInternalKey(key); return this.service.createPlayerFaction({ ...body, published: true }) }
  @Patch('internal/factions/:id') updateFaction(@Param('id') id: string, @Body() body: { name?: unknown; description?: unknown; parentFactionId?: unknown }, @Headers('x-pf2-wiki-key') key = ''): Promise<unknown> { this.requireWikiInternalKey(key); return this.service.updatePlayerFaction(id, body) }
  @Post('internal/factions/:id/associate/:mjFactionId') associateFaction(@Param('id') id: string, @Param('mjFactionId') mjFactionId: string, @Headers('x-pf2-wiki-key') key = ''): Promise<unknown> { this.requireWikiInternalKey(key); return this.service.associateFaction(id, mjFactionId) }

  private requireWikiInternalKey(suppliedKey: string): void {
    const expectedKey = process.env['PF2_WIKI_LOGIN_INTERNAL_KEY'] ?? process.env['PF2_JOURNALS_INTERNAL_KEY'] ?? ''
    if (!expectedKey || suppliedKey !== expectedKey) throw new UnauthorizedException('Accès interne refusé.')
  }
}
