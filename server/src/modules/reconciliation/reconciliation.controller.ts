import {
  BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Post, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ReconciliationService } from './reconciliation.service';
import { ConfirmLineDto } from './dto/confirm-line.dto';
import { parseMappingOverride } from '../cases/cases-import.controller';
import { Actor } from '../actions/actions.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Role } from '../../common/enums';

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const CSV_FILE = /\.(csv|txt)$/i;

/**
 * Upload, review and ignore: Finance, Admin, Manager, CEO. Confirming (which verifies payments and
 * reduces loan balances) is Finance only, the same people who may press "Verify" on a payment.
 */
@ApiTags('Payment Reconciliation')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.FINANCE, Role.ADMIN, Role.MANAGER, Role.CEO)
@Controller('api/reconciliation')
export class ReconciliationController {
  constructor(private reconciliation: ReconciliationService) {}

  @Post('statements')
  @Throttle({ default: { limit: 10, ttl: 60_000 } }) // parses and matches a whole file
  @ApiOperation({ summary: 'Upload a bank statement CSV and auto-match its credit lines to logged payments' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES } }))
  async upload(
    @UploadedFile() file: Express.Multer.File,
    @Body('mapping') mappingRaw: string,
    @CurrentUser() user: Actor,
  ) {
    if (!file) throw new BadRequestException('No file uploaded');
    if (!CSV_FILE.test(file.originalname)) throw new BadRequestException('Upload the statement as .csv (Excel: Save As → CSV UTF-8)');
    const data = await this.reconciliation.uploadStatement(file, parseMappingOverride(mappingRaw), user);
    return { data };
  }

  @Get('statements')
  @ApiOperation({ summary: 'List uploaded statements with match summaries' })
  async list() {
    return { data: await this.reconciliation.listStatements() };
  }

  @Get('statements/:id')
  @ApiOperation({ summary: 'Statement detail: lines, candidates, summary and logged payments missing from it' })
  async get(@Param('id', ParseUUIDPipe) id: string) {
    return { data: await this.reconciliation.getStatement(id) };
  }

  @Post('statements/:id/confirm-auto')
  @Roles(Role.FINANCE)
  @ApiOperation({ summary: 'Confirm every auto-matched line (verifies each payment once)' })
  async confirmAuto(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: Actor) {
    return { data: await this.reconciliation.confirmAutoMatched(id, user) };
  }

  @Post('lines/:id/confirm')
  @Roles(Role.FINANCE)
  @ApiOperation({ summary: 'Confirm a line against a logged payment (verifies it; balance moves once)' })
  async confirm(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ConfirmLineDto, @CurrentUser() user: Actor) {
    return { data: await this.reconciliation.confirmLine(id, dto.actionId, user) };
  }

  @Post('lines/:id/ignore')
  @ApiOperation({ summary: 'Ignore a line (not a debtor payment); releases any auto-matched payment' })
  async ignore(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: Actor) {
    return { data: await this.reconciliation.ignoreLine(id, user) };
  }
}
