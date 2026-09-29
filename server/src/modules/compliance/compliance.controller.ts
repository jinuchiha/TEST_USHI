import { BadRequestException, Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { ChainAnchor, ComplianceService, ComplianceQuery } from './compliance.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { Role } from '../../common/enums';

const EXPORT_MAX_ROWS = 50_000;
const EXPORT_PAGE = 500;

/** CSV cell: quoted, quotes doubled, and a leading = + - @ neutralised so Excel cannot run it as a formula. */
export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

/** Optional ?anchorSeq=&anchorHash= on /verify: a head copied off-system earlier (see ComplianceService.head). */
export function parseAnchor(seq?: string, hash?: string): ChainAnchor | undefined {
  if (!seq && !hash) return undefined;
  const n = Number(seq);
  if (!Number.isSafeInteger(n) || n < 1 || !/^[0-9a-f]{64}$/i.test(hash ?? '')) {
    throw new BadRequestException('anchorSeq must be a positive integer and anchorHash a 64-char hex SHA-256');
  }
  return { seq: n, hash: String(hash).toLowerCase() };
}

@ApiTags('Compliance')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN, Role.CEO)
@Controller('api/compliance')
export class ComplianceController {
  constructor(private compliance: ComplianceService) {}

  @Get('events')
  @ApiOperation({ summary: 'Search the compliance audit trail (newest first)' })
  async events(@Query() q: ComplianceQuery) {
    return this.compliance.find(q);
  }

  @Get('verify')
  @Throttle({ default: { limit: 6, ttl: 60_000 } }) // walks the whole chain
  @ApiOperation({ summary: 'Recompute the hash chain and report the first tampered event, if any' })
  async verify(@Query('anchorSeq') anchorSeq?: string, @Query('anchorHash') anchorHash?: string) {
    return { data: await this.compliance.verify({ anchor: parseAnchor(anchorSeq, anchorHash) }) };
  }

  /**
   * Newest {seq, hash}. Deleting the newest rows leaves a chain that still verifies, so copy this value
   * off-system regularly (e.g. daily, into a ticket or email) and pass it back to /verify as
   * ?anchorSeq=&anchorHash= — verification then fails if the anchored event is gone or was rewritten.
   */
  @Get('head')
  @ApiOperation({ summary: 'Current chain head (seq + hash) to copy off-system as a truncation anchor' })
  async head() {
    return { data: await this.compliance.head() };
  }

  @Get('export')
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @ApiOperation({ summary: 'Export matching events as CSV (max 50,000 rows)' })
  async export(@Query() q: ComplianceQuery, @Res() res: Response) {
    const header = ['seq', 'occurredAt', 'actorName', 'actorRole', 'actorId', 'action', 'outcome', 'caseId', 'entityType', 'entityId', 'ip', 'userAgent', 'details', 'hash'];
    const lines = [header.map(csvCell).join(',')];
    // Pin the result set: events recorded while exporting (this export is one) would shift offset pages.
    const { seq: maxSeq } = await this.compliance.head();
    for (let page = 1; lines.length - 1 < EXPORT_MAX_ROWS; page++) {
      const { data } = await this.compliance.find({ ...q, maxSeq, page, limit: EXPORT_PAGE });
      for (const e of data) {
        lines.push([e.seq, new Date(e.occurredAt).toISOString(), e.actorName, e.actorRole, e.actorId, e.action, e.outcome, e.caseId, e.entityType, e.entityId, e.ip, e.userAgent, e.details, e.hash].map(csvCell).join(','));
      }
      if (data.length < EXPORT_PAGE) break;
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="compliance-trail-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(`﻿${lines.join('\r\n')}\r\n`);
  }
}
