import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { trimOrNull } from '../../../identity/users/user.util.js';

/** Trims the reason and turns a blank string into `null`. */
const trim = ({ value }: { value: unknown }): string | null | undefined =>
  trimOrNull(value);

/** Payload for rejecting a creator application. */
export class RejectCreatorRequestDto {
  @ApiPropertyOptional({
    nullable: true,
    maxLength: 500,
    example: 'Please add more detail about the course outline.',
  })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string | null;
}
