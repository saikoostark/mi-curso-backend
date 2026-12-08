import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  IsUrl,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { trimOrNull } from '../../../identity/users/user.util.js';

/** Maximum title length shared by sections and lessons. */
export const MAX_CURRICULUM_TITLE_LENGTH = 200;

/** Maximum lesson description length. */
export const MAX_LESSON_DESCRIPTION_LENGTH = 5000;

/** Maximum external video URL length. */
export const MAX_LESSON_URL_LENGTH = 2048;

/** Maximum recorded lesson duration: 24 hours, in seconds. */
export const MAX_LESSON_DURATION_SECONDS = 86_400;

/** Hard ceiling for one reorder payload. */
export const MAX_CURRICULUM_ITEMS = 500;

/** Trims a required/optional text field without hiding a blank value. */
const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** Trims a nullable free-text field, turning a blank string into `null`. */
const trimNullable = ({
  value,
}: {
  value: unknown;
}): string | null | undefined => trimOrNull(value);

/** Fields accepted when creating a section. */
export class CreateSectionDto {
  @ApiProperty({
    minLength: 1,
    maxLength: MAX_CURRICULUM_TITLE_LENGTH,
    example: 'Getting started',
  })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_CURRICULUM_TITLE_LENGTH)
  title: string;
}

/** Fields accepted when renaming a section. */
export class UpdateSectionDto {
  @ApiPropertyOptional({
    minLength: 1,
    maxLength: MAX_CURRICULUM_TITLE_LENGTH,
    example: 'Getting started',
  })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_CURRICULUM_TITLE_LENGTH)
  title?: string;
}

/** Ordered section ids replacing the current arrangement. */
export class ReorderSectionsDto {
  @ApiProperty({
    type: [String],
    format: 'uuid',
    maxItems: MAX_CURRICULUM_ITEMS,
    description:
      'Every section id of the course, in the desired order. Must match the current set exactly.',
  })
  @IsArray()
  @ArrayMaxSize(MAX_CURRICULUM_ITEMS)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  sectionIds: string[];
}

/** Fields accepted when creating a lesson. */
export class CreateLessonDto {
  @ApiProperty({
    minLength: 1,
    maxLength: MAX_CURRICULUM_TITLE_LENGTH,
    example: 'Setting up the project',
  })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_CURRICULUM_TITLE_LENGTH)
  title: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: MAX_LESSON_DESCRIPTION_LENGTH,
    example: 'Create the NestJS project and wire Postgres.',
  })
  @Transform(trimNullable)
  @IsOptional()
  @IsString()
  @MaxLength(MAX_LESSON_DESCRIPTION_LENGTH)
  description?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: MAX_LESSON_URL_LENGTH,
    example: 'https://videos.example.com/lessons/setup.mp4',
    description: 'External http(s) URL; uploads are not supported yet.',
  })
  @Transform(trimNullable)
  @IsOptional()
  @IsString()
  @IsUrl(
    { require_protocol: true, protocols: ['http', 'https'] },
    { message: 'videoUrl must be a valid http(s) URL' },
  )
  @MaxLength(MAX_LESSON_URL_LENGTH)
  videoUrl?: string | null;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description:
      'Managed video asset (transcoded HLS) played by this lesson. Takes precedence over videoUrl.',
  })
  @IsOptional()
  @IsUUID('4')
  videoAssetId?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: MAX_LESSON_URL_LENGTH,
    example: 'http://127.0.0.1:8888/buckets/app/cover/lesson.jpg',
    description:
      'Custom thumbnail image URL. Omit to use the poster cut from the video.',
  })
  @Transform(trimNullable)
  @IsOptional()
  @IsString()
  @IsUrl(
    { require_protocol: true, protocols: ['http', 'https'] },
    { message: 'thumbnailUrl must be a valid http(s) URL' },
  )
  @MaxLength(MAX_LESSON_URL_LENGTH)
  thumbnailUrl?: string | null;

  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    minimum: 0,
    maximum: MAX_LESSON_DURATION_SECONDS,
    example: 420,
    description: 'Lesson length in seconds; omit when unknown.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_LESSON_DURATION_SECONDS)
  durationSeconds?: number | null;

  @ApiPropertyOptional({
    default: false,
    description:
      'Preview lessons expose their video URL to anonymous readers of a published public course.',
  })
  @IsOptional()
  @IsBoolean()
  isPreview?: boolean;
}

/** Fields accepted when changing a lesson; `undefined` leaves a field alone. */
export class UpdateLessonDto {
  @ApiPropertyOptional({
    minLength: 1,
    maxLength: MAX_CURRICULUM_TITLE_LENGTH,
    example: 'Setting up the project',
  })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_CURRICULUM_TITLE_LENGTH)
  title?: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: MAX_LESSON_DESCRIPTION_LENGTH,
  })
  @Transform(trimNullable)
  @IsOptional()
  @IsString()
  @MaxLength(MAX_LESSON_DESCRIPTION_LENGTH)
  description?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: MAX_LESSON_URL_LENGTH,
    description: 'External http(s) URL; uploads are not supported yet.',
  })
  @Transform(trimNullable)
  @IsOptional()
  @IsString()
  @IsUrl(
    { require_protocol: true, protocols: ['http', 'https'] },
    { message: 'videoUrl must be a valid http(s) URL' },
  )
  @MaxLength(MAX_LESSON_URL_LENGTH)
  videoUrl?: string | null;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description:
      'Managed video asset (transcoded HLS) played by this lesson; `null` clears it.',
  })
  @IsOptional()
  @IsUUID('4')
  videoAssetId?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: MAX_LESSON_URL_LENGTH,
    description:
      'Custom thumbnail image URL; `null` clears it and falls back to the video poster.',
  })
  @Transform(trimNullable)
  @IsOptional()
  @IsString()
  @IsUrl(
    { require_protocol: true, protocols: ['http', 'https'] },
    { message: 'thumbnailUrl must be a valid http(s) URL' },
  )
  @MaxLength(MAX_LESSON_URL_LENGTH)
  thumbnailUrl?: string | null;

  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    minimum: 0,
    maximum: MAX_LESSON_DURATION_SECONDS,
    description: 'Lesson length in seconds; `null` clears it.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_LESSON_DURATION_SECONDS)
  durationSeconds?: number | null;

  @ApiPropertyOptional({
    description:
      'Preview lessons expose their video URL to anonymous readers of a published public course.',
  })
  @IsOptional()
  @IsBoolean()
  isPreview?: boolean;
}

/** Asset to attach to (or detach from) a lesson. */
export class AttachMediaDto {
  @ApiProperty({
    format: 'uuid',
    example: '1f1a1e2a-2a5b-4f0e-9f1a-2a5b4f0e9f1a',
    description: 'Uploaded image or file asset owned by the caller.',
  })
  @IsUUID('4')
  mediaAssetId: string;
}

/** Ordered lesson ids replacing the current arrangement in one section. */
export class ReorderLessonsDto {
  @ApiProperty({
    type: [String],
    format: 'uuid',
    maxItems: MAX_CURRICULUM_ITEMS,
    description:
      'Every lesson id of the section, in the desired order. Must match the current set exactly.',
  })
  @IsArray()
  @ArrayMaxSize(MAX_CURRICULUM_ITEMS)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  lessonIds: string[];
}
