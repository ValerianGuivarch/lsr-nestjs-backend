import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common'
import { SessionPreparationService } from './SessionPreparationService'

@Controller(['api/pf2-mj/session-preparations' , 'api/v1/pf2-mj/session-preparations'])
export class SessionPreparationController {
  constructor(private readonly service: SessionPreparationService) {}
  @Get() list(@Query('table') table?:string): Promise<unknown[]> { return this.service.list(table) }
  @Get('sessions') sessions(@Query('table') table?:string): Promise<unknown[]> { return this.service.sessions(table) }
  @Get('assets') assets(): Promise<unknown[]> { return this.service.listAssets() }
  @Post('assets') createAsset(@Body() body: Record<string, unknown>): Promise<unknown> { return this.service.saveAsset(null, body) }
  @Patch('assets/:id') updateAsset(@Param('id') id: string, @Body() body: Record<string, unknown>): Promise<unknown> { return this.service.saveAsset(id, body) }
  @Get(':id') get(@Param('id') id: string,@Query('table') table?:string): Promise<unknown> { return this.service.get(id,table) }
  @Post() create(@Body() body: Record<string, unknown>,@Query('table') table?:string): Promise<unknown> { return this.service.create(body,table) }
  @Patch(':id') update(@Param('id') id: string, @Body() body: Record<string, unknown>,@Query('table') table?:string): Promise<unknown> { return this.service.update(id, body,table) }
  @Post(':id/promote/:blockId') promote(@Param('id') id: string, @Param('blockId') blockId: string, @Body() body: Record<string, unknown>): Promise<unknown> { return this.service.promoteCharacter(id, blockId, body) }
  @Delete(':id') remove(@Param('id') id: string,@Query('table') table?:string): Promise<unknown> { return this.service.remove(id,table) }
  @Post(':id/publish-counters') publishCounters(@Param('id') id: string, @Body() body: Record<string, unknown>): Promise<unknown> { return this.service.publishCounters(id, body.revision) }
  @Post(':id/share/:blockId') share(@Param('id') id: string, @Param('blockId') blockId: string): Promise<unknown> { return this.service.share(id, blockId) }
}
