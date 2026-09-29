import { Controller, Get, Post, Patch, Delete, Param, Body, UseGuards, ParseUUIDPipe, HttpCode } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { SheetSyncService, SheetSourceInput } from './sheet-sync.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Role } from '../../common/enums';

@ApiTags('Cases - Sheet Sources')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN, Role.MANAGER, Role.CEO)
@Controller('api/sheet-sources')
export class SheetSyncController {
  constructor(private sheetSync: SheetSyncService) {}

  @Get()
  @ApiOperation({ summary: 'List linked Google Sheets' })
  async list() {
    return { data: await this.sheetSync.list() };
  }

  @Post('preview')
  @Throttle({ default: { limit: 10, ttl: 60_000 } }) // expensive: parses/imports whole files or remote sheets
  @HttpCode(200)
  @ApiOperation({ summary: 'Read a sheet link and return the detected column mapping (no import)' })
  async preview(@Body() body: { url?: string; mapping?: Record<string, string> | null }) {
    return { data: await this.sheetSync.preview(body ?? {}) };
  }

  @Post()
  @ApiOperation({ summary: 'Link a Google Sheet tab' })
  async create(@Body() body: SheetSourceInput, @CurrentUser('id') userId: string) {
    return { data: await this.sheetSync.create(body ?? {}, userId) };
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a linked sheet (name, mapping, officer, auto-sync)' })
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() body: SheetSourceInput) {
    return { data: await this.sheetSync.update(id, body ?? {}) };
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Unlink a sheet (imported cases stay)' })
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.sheetSync.remove(id);
    return { data: { ok: true } };
  }

  @Post(':id/sync')
  @Throttle({ default: { limit: 10, ttl: 60_000 } }) // expensive: parses/imports whole files or remote sheets
  @HttpCode(200)
  @ApiOperation({ summary: 'Import new rows from the sheet now' })
  async sync(@Param('id', ParseUUIDPipe) id: string, @CurrentUser('id') userId: string) {
    return { data: await this.sheetSync.sync(id, userId, 'manual') };
  }
}
