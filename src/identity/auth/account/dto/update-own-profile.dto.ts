import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  MaxLength,
} from 'class-validator';
import { trimOrNull } from '../../../users/user.util.js';

/** Trims the value and turns a blank string into `null`. */
const trim = ({ value }: { value: unknown }): string | null | undefined =>
  trimOrNull(value);

/**
 * Payload for `PATCH /auth/me` (self-service profile edit).
 *
 * Omitted fields stay untouched; sending `null` (or a blank string) clears a
 * field — every column is nullable. Account identifiers (email, username) are
 * deliberately not editable here: an email change has its own verification
 * flow. Avatar URLs are external links only; media uploads are out of scope.
 */
export class UpdateOwnProfileDto {
  @ApiPropertyOptional({ nullable: true, example: 'Jane' })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  firstName?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'Doe' })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  lastName?: string | null;

  @ApiPropertyOptional({ nullable: true, example: '+4915112345678' })
  @Transform(trim)
  @IsOptional()
  @Matches(/^\+?[1-9]\d{6,14}$/, {
    message: 'phone must be a valid phone number (E.164-like)',
  })
  phone?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    maxLength: 2000,
    example: 'I teach practical TypeScript and NestJS.',
  })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  bio?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    maxLength: 2048,
    example: 'https://cdn.example.com/avatars/jane.png',
  })
  @Transform(trim)
  @IsOptional()
  @IsUrl(
    { require_protocol: true, protocols: ['http', 'https'] },
    { message: 'avatarUrl must be a valid http(s) URL' },
  )
  @MaxLength(2048)
  avatarUrl?: string | null;
}
