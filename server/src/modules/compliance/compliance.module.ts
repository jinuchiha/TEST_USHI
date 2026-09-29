import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ComplianceEvent } from './compliance-event.entity';
import { ComplianceService } from './compliance.service';
import { ComplianceController } from './compliance.controller';
import { ComplianceInterceptor } from './compliance.interceptor';

/** Global so any module (messaging, payments, the exception filter) can record domain events. */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([ComplianceEvent])],
  controllers: [ComplianceController],
  providers: [ComplianceService, { provide: APP_INTERCEPTOR, useClass: ComplianceInterceptor }],
  exports: [ComplianceService],
})
export class ComplianceModule {}
