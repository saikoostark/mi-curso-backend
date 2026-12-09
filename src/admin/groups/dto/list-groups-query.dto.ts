import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsArray, IsOptional, IsString, MaxLength } from 'class-validator';

/** Trims a filter and drops a blank one. */
const normalizeText = ({ value }: { value: unknown }): unknown => {
  if (typeof value !== 'string') {
    return value;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

/** Splits a comma-separated filter into a trimmed, de-duplicated list. */
const parseList = ({ value }: { value: unknown }): unknown => {
  const raw = Array.isArray(value) ? value : [value];
  const parts = raw
    .flatMap((entry) =>
      typeof entry === 'string' ? entry.split(',') : [String(entry)],
    )
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

  return parts.length > 0 ? [...new Set(parts)] : undefined;
};

/**
 * Query parameters for `GET /groups`.
 *
 * `search` matches the name or description; `attributeKeys` keeps only groups
 * that carry at least one of the listed attributes.
 */
export class ListGroupsQueryDto {
  @ApiPropertyOptional({
    description: 'Case-insensitive partial match on the name or description.',
    maxLength: 100,
  })
  @Transform(normalizeText)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({
    type: [String],
    description:
      'Only groups carrying at least one of these attribute keys (comma-separated or repeated).',
  })
  @Transform(parseList)
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  attributeKeys?: string[];
}
