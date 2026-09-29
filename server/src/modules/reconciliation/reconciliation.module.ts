import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BankStatement } from './entities/bank-statement.entity';
import { BankStatementLine } from './entities/bank-statement-line.entity';
import { ReconciliationService } from './reconciliation.service';
import { ReconciliationController } from './reconciliation.controller';
import { ActionsModule } from '../actions/actions.module';
import { Action } from '../actions/entities/action.entity';
import { Case } from '../cases/entities/case.entity';
import { Debtor } from '../debtors/entities/debtor.entity';
import { Loan } from '../loans/entities/loan.entity';
import { AuditLog } from '../audit-logs/entities/audit-log.entity';
import { User } from '../users/entities/user.entity';
import { CasesImportService } from '../cases/cases-import.service';

@Module({
  imports: [
    ActionsModule, // verifyPayment: the single path that moves loan balances
    // CasesImportService (RFC 4180 CSV parser) needs these repositories; it is stateless, so a local instance is fine.
    TypeOrmModule.forFeature([BankStatement, BankStatementLine, Action, Case, Debtor, Loan, AuditLog, User]),
  ],
  controllers: [ReconciliationController],
  providers: [ReconciliationService, CasesImportService],
})
export class ReconciliationModule {}
