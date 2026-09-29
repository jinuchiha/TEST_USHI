import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Case } from './entities/case.entity';
import { AuditLog } from '../audit-logs/entities/audit-log.entity';
import { Action } from '../actions/entities/action.entity';
import { Debtor } from '../debtors/entities/debtor.entity';
import { Loan } from '../loans/entities/loan.entity';
import { User } from '../users/entities/user.entity';
import { CasesService } from './cases.service';
import { CasesController } from './cases.controller';
import { CasesImportService } from './cases-import.service';
import { CasesImportController } from './cases-import.controller';
import { SheetSource } from './entities/sheet-source.entity';
import { SheetSyncService } from './sheet-sync.service';
import { SheetSyncController } from './sheet-sync.controller';
import { Notification } from '../notifications/entities/notification.entity';

@Module({
  imports: [TypeOrmModule.forFeature([Case, AuditLog, Action, Debtor, Loan, User, SheetSource, Notification])],
  controllers: [CasesController, CasesImportController, SheetSyncController],
  providers: [CasesService, CasesImportService, SheetSyncService],
  exports: [CasesService],
})
export class CasesModule {}
