import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsObject, IsOptional, IsString, IsUUID, MaxLength,
} from 'class-validator';
import { MessageChannel } from '../entities/message.entity';

export const CHANNELS: MessageChannel[] = ['sms', 'whatsapp'];
export const MAX_BULK_CASES = 200;

export class SendMessageDto {
  @IsUUID()
  caseId: string;

  @IsIn(CHANNELS)
  channel: MessageChannel;

  @IsString()
  @MaxLength(40)
  to: string;

  // Length is enforced by the guards (so an over-long attempt is still logged as blocked).
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  message?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  templateId?: string;

  @IsOptional()
  @IsObject()
  variables?: Record<string, string>;
}

/** Legacy body of POST send/sms and send/whatsapp (channel comes from the route). */
export class LegacySendDto {
  @IsUUID()
  caseId: string;

  @IsString()
  @MaxLength(40)
  to: string;

  @IsString()
  @MaxLength(5000)
  message: string;
}

export class SendBulkDto {
  @IsIn(CHANNELS)
  channel: MessageChannel;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_BULK_CASES)
  @IsUUID('all', { each: true })
  caseIds: string[];

  @IsOptional()
  @IsString()
  @MaxLength(64)
  templateId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  message?: string;
}
