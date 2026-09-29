import {
  Injectable,
  NotFoundException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Case } from './entities/case.entity';
import { CreateCaseDto } from './dto/create-case.dto';
import { UpdateCaseStatusDto } from './dto/update-case-status.dto';
import { CaseFilterDto } from './dto/case-filter.dto';
import { PaginatedResponse } from '../../common/dto/pagination.dto';
import { AuditLog } from '../audit-logs/entities/audit-log.entity';
import { Action } from '../actions/entities/action.entity';
import { ActionType, Role } from '../../common/enums';

@Injectable()
export class CasesService {
  constructor(
    @InjectRepository(Case)
    private casesRepo: Repository<Case>,
    @InjectRepository(AuditLog)
    private auditRepo: Repository<AuditLog>,
    @InjectRepository(Action)
    private actionsRepo: Repository<Action>,
  ) {}

  async findAll(filters: CaseFilterDto, userId?: string, userRole?: Role): Promise<PaginatedResponse<Case>> {
    const { page, limit } = filters;

    const qb = this.casesRepo
      .createQueryBuilder('case')
      .leftJoinAndSelect('case.debtor', 'debtor')
      .leftJoinAndSelect('case.loan', 'loan')
      .leftJoinAndSelect('case.officer', 'officer');

    if (userRole === Role.OFFICER && userId) {
      qb.andWhere('case.assignedOfficerId = :officerId', { officerId: userId });
    }

    if (filters.crmStatus) {
      qb.andWhere('case.crmStatus = :crmStatus', { crmStatus: filters.crmStatus });
    }
    if (filters.assignedOfficerId) {
      qb.andWhere('case.assignedOfficerId = :officerId', { officerId: filters.assignedOfficerId });
    }
    if (filters.contactStatus) {
      qb.andWhere('case.contactStatus = :contactStatus', { contactStatus: filters.contactStatus });
    }
    if (filters.workStatus) {
      qb.andWhere('case.workStatus = :workStatus', { workStatus: filters.workStatus });
    }
    if (filters.bank) {
      qb.andWhere('loan.bank = :bank', { bank: filters.bank });
    }
    if (filters.dateFrom) {
      qb.andWhere('case.creationDate >= :dateFrom', { dateFrom: filters.dateFrom });
    }
    if (filters.dateTo) {
      qb.andWhere('case.creationDate <= :dateTo', { dateTo: filters.dateTo });
    }
    if (filters.search) {
      qb.andWhere(
        '(debtor.name ILIKE :search OR loan.accountNumber ILIKE :search OR CAST(case.id AS TEXT) ILIKE :search)',
        { search: `%${filters.search}%` },
      );
    }

    // id tiebreaker: bulk imports share one createdAt, and offset paging needs a total order
    // or rows repeat/vanish between pages.
    qb.orderBy('case.createdAt', 'DESC').addOrderBy('case.id', 'DESC');

    const [data, total] = await qb.skip((page - 1) * limit).take(limit).getManyAndCount();

    return new PaginatedResponse(data, total, page, limit);
  }

  async findById(id: string, userId?: string, userRole?: Role): Promise<Case> {
    const caseEntity = await this.casesRepo.findOne({
      where: { id },
      relations: ['debtor', 'loan', 'officer', 'history', 'auditLog'],
    });
    if (!caseEntity) throw new NotFoundException('Case not found');
    if (userRole === Role.OFFICER && userId && caseEntity.assignedOfficerId !== userId) {
      throw new ForbiddenException('Access denied');
    }
    return caseEntity;
  }

  async create(dto: CreateCaseDto, userId: string): Promise<Case> {
    const caseEntity = this.casesRepo.create({
      ...dto,
      subStatus: dto.subStatus || '',
      contactStatus: dto.contactStatus || 'Non Contact',
      workStatus: dto.workStatus || 'Non Work',
      cyber: dto.cyber || 'No',
    });
    const saved = await this.casesRepo.save(caseEntity);

    // Create initial action
    const action = this.actionsRepo.create({
      caseId: saved.id,
      type: ActionType.CASE_CREATED,
      officerId: userId,
      notes: 'Case created',
    });
    await this.actionsRepo.save(action);

    // Audit log
    await this.auditRepo.save(
      this.auditRepo.create({
        userId,
        caseId: saved.id,
        details: `Case created and assigned to officer ${dto.assignedOfficerId}`,
      }),
    );

    return this.findById(saved.id);
  }

  async updateStatus(
    id: string,
    dto: UpdateCaseStatusDto,
    userId: string,
    userRole?: Role,
  ): Promise<{ success: boolean; conflict?: { caseId: string; officerName: string } | null }> {
    const caseEntity = await this.casesRepo.findOne({
      where: { id },
      relations: ['officer'],
    });
    if (!caseEntity) throw new NotFoundException('Case not found');

    if (userRole === Role.OFFICER && caseEntity.assignedOfficerId !== userId) {
      throw new ForbiddenException('You can only update cases assigned to you');
    }

    // Optimistic concurrency check
    if (dto.expectedVersion !== undefined && dto.expectedVersion !== caseEntity.version) {
      return {
        success: false,
        conflict: {
          caseId: id,
          officerName: caseEntity.officer?.name || 'Unknown',
        },
      };
    }

    const oldStatus = caseEntity.crmStatus;
    const oldSubStatus = caseEntity.subStatus;
    const oldContactStatus = caseEntity.contactStatus;
    const oldWorkStatus = caseEntity.workStatus;

    caseEntity.crmStatus = dto.crmStatus;
    caseEntity.subStatus = dto.subStatus;
    caseEntity.contactStatus = dto.contactStatus;
    caseEntity.workStatus = dto.workStatus;
    caseEntity.lastContactDate = new Date();

    await this.casesRepo.save(caseEntity);

    // Log status change action
    const action = this.actionsRepo.create({
      caseId: id,
      type: ActionType.STATUS_UPDATE,
      officerId: userId,
      notes: dto.notes || `Status changed from ${oldStatus} to ${dto.crmStatus}`,
      promisedAmount: dto.promisedAmount || null,
      promisedDate: dto.promisedDate || null,
    });
    await this.actionsRepo.save(action);

    const changes: string[] = [];
    if (oldStatus !== dto.crmStatus) changes.push(`CRM Status: ${oldStatus} → ${dto.crmStatus}`);
    if (oldSubStatus !== dto.subStatus) changes.push(`Sub-Status: ${oldSubStatus} → ${dto.subStatus}`);
    if (oldContactStatus !== dto.contactStatus) changes.push(`Contact: ${oldContactStatus} → ${dto.contactStatus}`);
    if (oldWorkStatus !== dto.workStatus) changes.push(`Work: ${oldWorkStatus} → ${dto.workStatus}`);

    const auditDetail = changes.length
      ? `Fields changed — ${changes.join(' | ')} | By: ${userId}`
      : `Status update submitted (no field changes) | By: ${userId}`;

    await this.auditRepo.save(
      this.auditRepo.create({
        userId,
        caseId: id,
        details: auditDetail,
      }),
    );

    return { success: true, conflict: null };
  }

  async reassign(caseId: string, newOfficerId: string, userId: string): Promise<Case> {
    const caseEntity = await this.findById(caseId);
    const oldOfficerId = caseEntity.assignedOfficerId;
    caseEntity.assignedOfficerId = newOfficerId;
    await this.casesRepo.save(caseEntity);

    await this.auditRepo.save(
      this.auditRepo.create({
        userId,
        caseId,
        details: `Case reassigned from ${oldOfficerId} to ${newOfficerId}`,
      }),
    );

    return this.findById(caseId);
  }

  async bulkReassign(caseIds: string[], newOfficerId: string, userId: string): Promise<void> {
    await this.casesRepo
      .createQueryBuilder()
      .update(Case)
      .set({ assignedOfficerId: newOfficerId })
      .whereInIds(caseIds)
      .execute();

    await this.auditRepo.insert(
      caseIds.map(caseId => this.auditRepo.create({
        userId,
        caseId,
        details: `Case bulk-reassigned to officer ${newOfficerId}`,
      })),
    );
  }

  async findByStatus(status: string): Promise<Case[]> {
    return this.casesRepo.find({
      where: { crmStatus: status },
      relations: ['debtor', 'loan', 'officer'],
      order: { createdAt: 'DESC' },
    });
  }

  async deleteCase(id: string, reason: string, userId: string): Promise<void> {
    const c = await this.casesRepo.findOne({ where: { id } });
    if (!c) throw new NotFoundException('Case not found');
    await this.auditRepo.save(
      this.auditRepo.create({
        userId,
        caseId: id,
        details: `Case DELETED. Reason: ${reason}. Status was: ${c.crmStatus}`,
      }),
    );
    await this.casesRepo.remove(c);
  }

  async getContactCountToday(caseId: string): Promise<number> {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    return this.actionsRepo
      .createQueryBuilder('a')
      .where('a.caseId = :caseId', { caseId })
      .andWhere('a.createdAt >= :todayStart', { todayStart })
      .andWhere("a.type IN ('Soft Call', 'Hard Call', 'Field Visit')")
      .getCount();
  }

  async flagDuplicate(caseId: string, duplicateOfCaseId: string | null, note: string, flaggedBy: string): Promise<Case> {
    const c = await this.casesRepo.findOne({ where: { id: caseId } });
    if (!c) throw new NotFoundException('Case not found');
    c.isDuplicateFlagged = true;
    c.duplicateOfCaseId = duplicateOfCaseId || null;
    c.duplicateFlagNote = note || null;
    c.duplicateFlaggedBy = flaggedBy;
    c.duplicateFlaggedAt = new Date();
    const saved = await this.casesRepo.save(c);
    await this.auditRepo.save(this.auditRepo.create({
      userId: flaggedBy, caseId,
      details: `Case flagged as duplicate${duplicateOfCaseId ? ' of ' + duplicateOfCaseId : ''}. Note: ${note || '—'}`,
    }));
    return saved;
  }

  async unflagDuplicate(caseId: string, adminId: string): Promise<Case> {
    const c = await this.casesRepo.findOne({ where: { id: caseId } });
    if (!c) throw new NotFoundException('Case not found');
    c.isDuplicateFlagged = false;
    c.duplicateOfCaseId = null;
    c.duplicateFlagNote = null;
    c.duplicateFlaggedBy = null;
    c.duplicateFlaggedAt = null;
    const saved = await this.casesRepo.save(c);
    await this.auditRepo.save(this.auditRepo.create({
      userId: adminId, caseId, details: 'Duplicate flag removed by admin.',
    }));
    return saved;
  }

  async getFlaggedDuplicates(): Promise<Case[]> {
    return this.casesRepo.createQueryBuilder('c')
      .leftJoinAndSelect('c.debtor', 'debtor')
      .leftJoinAndSelect('c.loan', 'loan')
      .leftJoinAndSelect('c.officer', 'officer')
      .where('c.isDuplicateFlagged = true')
      .orderBy('c.duplicateFlaggedAt', 'DESC')
      .getMany();
  }
}
