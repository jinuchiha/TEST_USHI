import {
  Controller, Post, Body, UseGuards, UseInterceptors, UploadedFile, BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiConsumes } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CasesImportService, REQUIRED_FIELD_LABELS } from './cases-import.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Role } from '../../common/enums';

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

/** Multipart fields arrive as strings; the optional mapping override is a JSON object of strings. */
export function parseMappingOverride(raw: unknown): Record<string, string> | null {
  if (raw === undefined || raw === null || raw === '') return null;
  let value: unknown = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      throw new BadRequestException('mapping must be a JSON object');
    }
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new BadRequestException('mapping must be a JSON object');
  }
  const out: Record<string, string> = {};
  for (const [field, header] of Object.entries(value)) {
    if (typeof header === 'string' && header) out[field] = header;
  }
  return out;
}

@ApiTags('Cases - Import')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('api/cases')
export class CasesImportController {
  constructor(private importService: CasesImportService) {}

  @Post('import')
  @Throttle({ default: { limit: 10, ttl: 60_000 } }) // expensive: parses/imports whole files or remote sheets
  @Roles(Role.ADMIN, Role.MANAGER, Role.CEO)
  @ApiOperation({ summary: 'Bulk import cases from CSV' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES } }))
  async importCases(
    @UploadedFile() file: Express.Multer.File,
    @Body('assignedOfficerId') assignedOfficerId: string,
    @Body('mapping') mappingRaw: string,
    @CurrentUser('id') userId: string,
  ) {
    if (!file) throw new BadRequestException('No file uploaded');

    const { headers, rows } = this.importService.parseCsv(file.buffer.toString('utf-8'));
    const mapping = this.importService.detectFieldMapping(headers, parseMappingOverride(mappingRaw));
    const missing = this.importService.missingRequired(mapping);
    if (missing.length) throw new BadRequestException(`Map these required columns first: ${missing.map(f => REQUIRED_FIELD_LABELS[f] ?? f).join(', ')}`);

    const result = await this.importService.importCases(
      rows,
      mapping,
      assignedOfficerId || 'unassigned',
      userId,
      `CSV ${file.originalname}`,
    );

    return { data: result };
  }

  @Post('import/preview')
  @Throttle({ default: { limit: 10, ttl: 60_000 } }) // expensive: parses/imports whole files or remote sheets
  @Roles(Role.ADMIN, Role.MANAGER, Role.CEO)
  @ApiOperation({ summary: 'Preview CSV field mapping before import' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES } }))
  async previewImport(@UploadedFile() file: Express.Multer.File) {
    if (!file) throw new BadRequestException('No file uploaded');

    const { headers, rows } = this.importService.parseCsv(file.buffer.toString('utf-8'));
    return { data: this.importService.buildPreview(headers, rows, null) };
  }
}
