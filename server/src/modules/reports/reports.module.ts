import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Case } from '../cases/entities/case.entity';
import { Action } from '../actions/entities/action.entity';
import { User } from '../users/entities/user.entity';
import { ReportsService } from './reports.service';
import { ReportsController } from './reports.controller';
import { PortfolioSummaryService } from './portfolio-summary.service';

@Module({
  imports: [TypeOrmModule.forFeature([Case, Action, User])],
  controllers: [ReportsController],
  providers: [ReportsService, PortfolioSummaryService],
})
export class ReportsModule {}
