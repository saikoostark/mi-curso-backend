import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { trimOrNull } from '../../../identity/users/user.util.js';
import {
  SLUG_MAX_LENGTH,
  SLUG_MESSAGE,
  SLUG_MIN_LENGTH,
  SLUG_PATTERN,
} from '../../slug.js';

/** Trims a required/optional text field without hiding a blank value. */
const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** Trims a nullable free-text field, turning a blank string into `null`. */
const trimNullable = ({
  value,
}: {
  value: unknown;
}): string | null | undefined => trimOrNull(value);

/** Trims and lowercases a slug before validation. */
const normalizeSlug = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

/** Payload for `POST /admin/catalogs`. */
export class CreateCatalogDto {
  @ApiProperty({ minLength: 2, maxLength: 100, example: 'Backend development' })
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name: string;

  @ApiProperty({
    minLength: SLUG_MIN_LENGTH,
    maxLength: SLUG_MAX_LENGTH,
    example: 'backend-development',
  })
  @Transform(normalizeSlug)
  @IsString()
  @MinLength(SLUG_MIN_LENGTH)
  @MaxLength(SLUG_MAX_LENGTH)
  @Matches(SLUG_PATTERN, { message: SLUG_MESSAGE })
  slug: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: 2000,
    example: 'APIs, databases and server-side architecture.',
  })
  @Transform(trimNullable)
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description: 'Parent catalog; omit or send null for a root node.',
  })
  @IsOptional()
  @IsUUID('4')
  parentId?: string | null;
}

/** Payload for `PATCH /admin/catalogs/:id`. */
export class UpdateCatalogDto {
  @ApiPropertyOptional({
    minLength: 2,
    maxLength: 100,
    example: 'Backend development',
  })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name?: string;

  @ApiPropertyOptional({
    minLength: SLUG_MIN_LENGTH,
    maxLength: SLUG_MAX_LENGTH,
    example: 'backend-development',
  })
  @Transform(normalizeSlug)
  @IsOptional()
  @IsString()
  @MinLength(SLUG_MIN_LENGTH)
  @MaxLength(SLUG_MAX_LENGTH)
  @Matches(SLUG_PATTERN, { message: SLUG_MESSAGE })
  slug?: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: 2000,
    example: 'APIs, databases and server-side architecture.',
  })
  @Transform(trimNullable)
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description: 'Move the node; null makes it a root.',
  })
  @IsOptional()
  @IsUUID('4')
  parentId?: string | null;
}
