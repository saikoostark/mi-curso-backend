import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { trimOrNull } from '../../identity/users/user.util.js';
import { PaginationQueryDto } from '../../common/http/pagination.js';
import { COURSE_STATUSES, COURSE_VISIBILITIES } from '../course.entity.js';
import type { CourseStatus, CourseVisibility } from '../course.entity.js';
import {
  SLUG_MAX_LENGTH,
  SLUG_MESSAGE,
  SLUG_MIN_LENGTH,
  SLUG_PATTERN,
} from '../slug.js';

/** Hard ceiling for a course price: USD 1,000,000 in cents. */
export const MAX_COURSE_PRICE_CENTS = 100_000_000;

/** Maximum catalog attachments on one course. */
export const MAX_COURSE_CATALOGS = 20;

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

/** Trims, lowercases and normalizes an optional list filter. */
const normalizeFilter = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

/** Shared course fields accepted on creation. */
export class CreateCourseDto {
  @ApiProperty({
    minLength: 3,
    maxLength: 200,
    example: 'Practical NestJS APIs',
  })
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  title: string;

  @ApiProperty({
    minLength: SLUG_MIN_LENGTH,
    maxLength: SLUG_MAX_LENGTH,
    example: 'practical-nestjs-apis',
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
    maxLength: 10000,
    example: 'Build production-ready APIs with NestJS and Postgres.',
  })
  @Transform(trimNullable)
  @IsOptional()
  @IsString()
  @MaxLength(10000)
  description?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: 2048,
    example: 'http://127.0.0.1:8888/buckets/app/raw/cover.jpg',
    description: 'Public URL of the uploaded cover image.',
  })
  @Transform(trimNullable)
  @IsOptional()
  @IsString()
  @IsUrl(
    { require_protocol: true, protocols: ['http', 'https'] },
    { message: 'coverImageUrl must be a valid http(s) URL' },
  )
  @MaxLength(2048)
  coverImageUrl?: string | null;

  @ApiPropertyOptional({
    minimum: 0,
    maximum: MAX_COURSE_PRICE_CENTS,
    default: 0,
    description: 'Price in USD cents.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_COURSE_PRICE_CENTS)
  priceCents?: number;

  @ApiPropertyOptional({
    enum: COURSE_VISIBILITIES,
    default: 'public',
    description: 'Private courses are excluded from public discovery.',
  })
  @IsOptional()
  @IsIn(COURSE_VISIBILITIES)
  visibility?: CourseVisibility;

  @ApiPropertyOptional({
    type: [String],
    format: 'uuid',
    maxItems: MAX_COURSE_CATALOGS,
    description: 'Catalog nodes to attach to the course.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_COURSE_CATALOGS)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  catalogIds?: string[];
}

/** Fields accepted by `PATCH /courses/:id` and the admin update route. */
export class UpdateCourseDto {
  @ApiPropertyOptional({
    minLength: 3,
    maxLength: 200,
    example: 'Practical NestJS APIs',
  })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional({
    minLength: SLUG_MIN_LENGTH,
    maxLength: SLUG_MAX_LENGTH,
    example: 'practical-nestjs-apis',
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
    maxLength: 10000,
    example: 'Build production-ready APIs with NestJS and Postgres.',
  })
  @Transform(trimNullable)
  @IsOptional()
  @IsString()
  @MaxLength(10000)
  description?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: 2048,
    description: 'Public URL of the uploaded cover image; `null` removes it.',
  })
  @Transform(trimNullable)
  @IsOptional()
  @IsString()
  @IsUrl(
    { require_protocol: true, protocols: ['http', 'https'] },
    { message: 'coverImageUrl must be a valid http(s) URL' },
  )
  @MaxLength(2048)
  coverImageUrl?: string | null;

  @ApiPropertyOptional({
    minimum: 0,
    maximum: MAX_COURSE_PRICE_CENTS,
    description: 'Price in USD cents.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_COURSE_PRICE_CENTS)
  priceCents?: number;

  @ApiPropertyOptional({
    enum: COURSE_VISIBILITIES,
    description: 'Private courses are excluded from public discovery.',
  })
  @IsOptional()
  @IsIn(COURSE_VISIBILITIES)
  visibility?: CourseVisibility;

  @ApiPropertyOptional({ enum: COURSE_STATUSES })
  @IsOptional()
  @IsIn(COURSE_STATUSES)
  status?: CourseStatus;

  @ApiPropertyOptional({
    type: [String],
    format: 'uuid',
    maxItems: MAX_COURSE_CATALOGS,
    description: 'Replaces the complete set of attached catalog nodes.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_COURSE_CATALOGS)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  catalogIds?: string[];
}

/** Optional learner preview mode for course detail and curriculum reads. */
export class CourseReadQueryDto {
  @ApiPropertyOptional({
    enum: ['anonymous', 'student'],
    description:
      'Owners and admins may preview the course as an unregistered student or as an enrolled student.',
  })
  @Transform(normalizeFilter)
  @IsOptional()
  @IsIn(['anonymous', 'student'])
  viewAs?: 'anonymous' | 'student';
}

/** Filters and paging shared by the owner and admin course lists. */
export class ListCoursesQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    enum: [...COURSE_STATUSES, 'all'],
    default: 'all',
    description: 'Lifecycle filter; `all` includes drafts and archives.',
  })
  @Transform(normalizeFilter)
  @IsOptional()
  @IsIn([...COURSE_STATUSES, 'all'])
  status?: CourseStatus | 'all' = 'all';

  @ApiPropertyOptional({ enum: COURSE_VISIBILITIES })
  @Transform(normalizeFilter)
  @IsOptional()
  @IsIn(COURSE_VISIBILITIES)
  visibility?: CourseVisibility;

  @ApiPropertyOptional({
    maxLength: 200,
    description: 'Case-insensitive partial match on title, slug or author.',
  })
  @Transform(trimNullable)
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @ApiPropertyOptional({
    enum: ['createdAt', 'updatedAt', 'title', 'priceCents', 'enrollmentCount'],
    default: 'createdAt',
  })
  @Transform(trim)
  @IsOptional()
  @IsIn(['createdAt', 'updatedAt', 'title', 'priceCents', 'enrollmentCount'])
  sort?:
    'createdAt' | 'updatedAt' | 'title' | 'priceCents' | 'enrollmentCount' =
    'createdAt';

  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'desc' })
  @Transform(normalizeFilter)
  @IsOptional()
  @IsIn(['asc', 'desc'])
  order?: 'asc' | 'desc' = 'desc';
}

/** Administrative filters add explicit owner and catalog scoping. */
export class AdminListCoursesQueryDto extends ListCoursesQueryDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Only courses owned by this account.',
  })
  @IsOptional()
  @IsUUID('4')
  ownerId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Only courses attached to this catalog node.',
  })
  @IsOptional()
  @IsUUID('4')
  catalogId?: string;
}

/** Admin creation additionally chooses the owning account. */
export class AdminCreateCourseDto extends CreateCourseDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Account that will own the created course.',
  })
  @IsUUID('4')
  ownerId: string;
}

/** Public course discovery sort fields, including the publication timestamp. */
const PUBLIC_COURSE_SORT_FIELDS = [
  'publishedAt',
  'createdAt',
  'updatedAt',
  'title',
  'priceCents',
  'enrollmentCount',
  'rating',
  'durationSeconds',
] as const;

/** Splits a comma-separated catalog id list from a query string. */
const splitIds = ({ value }: { value: unknown }): unknown => {
  if (typeof value !== 'string' || value.trim() === '') {
    return undefined;
  }
  return value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
};

/**
 * Filters and paging for `GET /courses`, the anonymous discovery list.
 *
 * Only published public courses are returned; there is deliberately no status
 * or visibility filter. `catalogId` includes descendant nodes.
 */
export class ListPublicCoursesQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Only courses attached to this catalog node or one of its descendants.',
  })
  @IsOptional()
  @IsUUID('4')
  catalogId?: string;

  @ApiPropertyOptional({
    type: [String],
    format: 'uuid',
    description:
      'Comma-separated catalog ids; a course matches when any selected node or descendant is attached.',
  })
  @Transform(splitIds)
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  catalogIds?: string[];

  @ApiPropertyOptional({
    minimum: 0,
    description: 'Minimum price in USD cents.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  minPriceCents?: number;

  @ApiPropertyOptional({
    minimum: 0,
    description: 'Maximum price in USD cents.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  maxPriceCents?: number;

  @ApiPropertyOptional({
    minimum: 0,
    description: 'Minimum total duration in seconds.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  minDurationSeconds?: number;

  @ApiPropertyOptional({
    minimum: 0,
    description: 'Maximum total duration in seconds.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  maxDurationSeconds?: number;

  @ApiPropertyOptional({
    minimum: 0,
    maximum: 5,
    description: 'Only courses whose average rating is at least this value.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(5)
  minRating?: number;

  @ApiPropertyOptional({
    maxLength: 200,
    description: 'Case-insensitive partial match on title, slug or author.',
  })
  @Transform(trimNullable)
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @ApiPropertyOptional({
    enum: PUBLIC_COURSE_SORT_FIELDS,
    default: 'publishedAt',
    description: 'Sort column (whitelisted).',
  })
  @Transform(trim)
  @IsOptional()
  @IsIn([...PUBLIC_COURSE_SORT_FIELDS])
  sort?: (typeof PUBLIC_COURSE_SORT_FIELDS)[number] = 'publishedAt';

  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'desc' })
  @Transform(normalizeFilter)
  @IsOptional()
  @IsIn(['asc', 'desc'])
  order?: 'asc' | 'desc' = 'desc';
}
