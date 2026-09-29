import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLog } from '../audit-logs/entities/audit-log.entity';
import { Case } from '../cases/entities/case.entity';
import { Debtor } from '../debtors/entities/debtor.entity';
import { Notification } from '../notifications/entities/notification.entity';
import { Message } from './entities/message.entity';
import { CommunicationService } from './communication.service';
import { CommunicationController } from './communication.controller';
import { MessagingService } from './messaging.service';
import { MESSAGING_PROVIDER, TwilioMessagingProvider } from './messaging-provider';
import { TwilioWebhookController } from './twilio-webhook.controller';

@Module({
  imports: [TypeOrmModule.forFeature([AuditLog, Message, Case, Debtor, Notification])],
  controllers: [CommunicationController, TwilioWebhookController],
  providers: [
    CommunicationService,
    MessagingService,
    { provide: MESSAGING_PROVIDER, useClass: TwilioMessagingProvider },
  ],
  exports: [CommunicationService, MessagingService],
})
export class CommunicationModule {}
