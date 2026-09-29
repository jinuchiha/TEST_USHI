import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ContactRecord } from './entities/contact-record.entity';
import { Case } from '../cases/entities/case.entity';
import { TracingService } from './tracing.service';
import { TracingController } from './tracing.controller';

@Module({
  imports: [TypeOrmModule.forFeature([ContactRecord, Case])],
  controllers: [TracingController],
  providers: [TracingService],
  exports: [TracingService],
})
export class TracingModule {}
