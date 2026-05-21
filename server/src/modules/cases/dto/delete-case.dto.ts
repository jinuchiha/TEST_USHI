import { IsNotEmpty, IsString, MinLength } from 'class-validator';

export class DeleteCaseDto {
  @IsString()
  @IsNotEmpty()
  @MinLength(10)
  reason: string;
}
