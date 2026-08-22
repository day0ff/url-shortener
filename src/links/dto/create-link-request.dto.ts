import { IsUUID } from 'class-validator';
import { CreateLinkDto } from './create-link.dto';

export class CreateLinkRequestDto extends CreateLinkDto {
  @IsUUID()
  idempotencyKey!: string;
}
