import { IsNumber, IsString, IsOptional, IsIn, IsPositive } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export const PAYMENT_TYPES = ['Full Payment', 'Settlement', 'Installment'] as const;
export const CONFIRMATION_METHODS = ['Slip', 'Bank Confirmation'] as const;

export class LogPaymentDto {
  @ApiProperty()
  @IsNumber()
  @IsPositive({ message: 'amountPaid must be greater than 0' })
  amountPaid: number;

  @ApiProperty({ enum: PAYMENT_TYPES })
  @IsIn(PAYMENT_TYPES)
  paymentType: (typeof PAYMENT_TYPES)[number];

  @ApiProperty({ enum: CONFIRMATION_METHODS })
  @IsIn(CONFIRMATION_METHODS)
  confirmationMethod: (typeof CONFIRMATION_METHODS)[number];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  finalSubStatus?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  attributionDate?: string;
}
