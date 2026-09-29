import {
  Controller, Get, Post, Patch, Delete, Body, Param, Query, UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { CasesService } from './cases.service';
import { CreateCaseDto } from './dto/create-case.dto';
import { UpdateCaseStatusDto } from './dto/update-case-status.dto';
import { ReassignCaseDto, BulkReassignDto } from './dto/reassign-case.dto';
import { DeleteCaseDto } from './dto/delete-case.dto';
import { CaseFilterDto } from './dto/case-filter.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Role } from '../../common/enums';

@ApiTags('Cases')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('api/cases')
export class CasesController {
  constructor(private casesService: CasesService) {}

  @Get()
  @ApiOperation({ summary: 'List cases with filters and pagination' })
  async findAll(@Query() filters: CaseFilterDto, @CurrentUser() user: any) {
    return this.casesService.findAll(filters, user?.id, user?.role);
  }

  @Get('withdrawn')
  @Roles(Role.MANAGER, Role.ADMIN)
  @ApiOperation({ summary: 'List withdrawn cases' })
  async findWithdrawn() {
    const data = await this.casesService.findByStatus('Withdrawn');
    return { data };
  }

  @Get('pending-withdrawals')
  @Roles(Role.MANAGER, Role.ADMIN)
  @ApiOperation({ summary: 'List pending withdrawal cases' })
  async findPendingWithdrawals() {
    const data = await this.casesService.findByStatus('NIP');
    return { data };
  }

  @Get('search')
  @ApiOperation({ summary: 'Search cases' })
  async search(@Query() filters: CaseFilterDto, @CurrentUser() user: any) {
    // Same scoping as GET /api/cases: officers only ever see their own cases.
    return this.casesService.findAll(filters, user?.id, user?.role);
  }

  @Get('flagged-duplicates')
  @Roles(Role.ADMIN, Role.MANAGER)
  @ApiOperation({ summary: 'Get all cases flagged as duplicates (Admin/Manager only)' })
  async getFlaggedDuplicates() {
    return this.casesService.getFlaggedDuplicates();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get enriched case by ID' })
  async findOne(@Param('id') id: string, @CurrentUser() user: any) {
    const data = await this.casesService.findById(id, user?.id, user?.role);
    return { data };
  }

  @Post()
  @Roles(Role.ADMIN, Role.MANAGER)
  @ApiOperation({ summary: 'Create a case' })
  async create(@Body() dto: CreateCaseDto, @CurrentUser('id') userId: string) {
    const data = await this.casesService.create(dto, userId);
    return { data };
  }

  @Patch(':id/status')
  @Roles(Role.OFFICER, Role.MANAGER, Role.ADMIN)
  @ApiOperation({ summary: 'Update case CRM status' })
  async updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateCaseStatusDto,
    @CurrentUser('id') userId: string,
    @CurrentUser('role') userRole: Role,
  ) {
    return this.casesService.updateStatus(id, dto, userId, userRole);
  }

  @Patch(':id/reassign')
  @Roles(Role.MANAGER, Role.ADMIN)
  @ApiOperation({ summary: 'Reassign case to different officer' })
  async reassign(
    @Param('id') id: string,
    @Body() dto: ReassignCaseDto,
    @CurrentUser('id') userId: string,
  ) {
    const data = await this.casesService.reassign(id, dto.newOfficerId, userId);
    return { data };
  }

  @Post('bulk-reassign')
  @Roles(Role.MANAGER, Role.ADMIN)
  @ApiOperation({ summary: 'Bulk reassign cases' })
  async bulkReassign(
    @Body() dto: BulkReassignDto,
    @CurrentUser('id') userId: string,
  ) {
    await this.casesService.bulkReassign(dto.caseIds, dto.newOfficerId, userId);
    return { message: `${dto.caseIds.length} cases reassigned` };
  }

  @Get(':id/contact-count-today')
  @ApiOperation({ summary: 'Count contact actions logged today for a case' })
  async getContactCountToday(@Param('id') id: string) {
    const count = await this.casesService.getContactCountToday(id);
    return { count };
  }

  @Delete(':id')
  @Roles(Role.ADMIN, Role.MANAGER)
  @ApiOperation({ summary: 'Delete a case with mandatory reason (Admin/Manager only)' })
  async deleteCase(
    @Param('id') id: string,
    @Body() dto: DeleteCaseDto,
    @CurrentUser('id') userId: string,
  ) {
    await this.casesService.deleteCase(id, dto.reason, userId);
    return { message: 'Case deleted' };
  }

  @Patch(':id/flag-duplicate')
  @Roles(Role.OFFICER, Role.MANAGER, Role.ADMIN)
  @ApiOperation({ summary: 'Flag a case as potential duplicate' })
  async flagDuplicate(
    @Param('id') id: string,
    @Body('duplicateOfCaseId') duplicateOfCaseId: string,
    @Body('note') note: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.casesService.flagDuplicate(id, duplicateOfCaseId, note, userId);
  }

  @Patch(':id/unflag-duplicate')
  @Roles(Role.OFFICER, Role.MANAGER, Role.ADMIN)
  @ApiOperation({ summary: 'Remove duplicate flag (Admin/Manager only)' })
  async unflagDuplicate(
    @Param('id') id: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.casesService.unflagDuplicate(id, userId);
  }
}
