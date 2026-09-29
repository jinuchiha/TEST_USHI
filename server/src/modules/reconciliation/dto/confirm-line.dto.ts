import { IsUUID } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class ConfirmLineDto {
  @ApiProperty({ description: 'The logged payment (Payment Received action) this bank line settles' })
  @IsUUID()
  actionId: string;
}
