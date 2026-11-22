import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/http/pagination.js';
import type { MediaKind } from '../media.entity.js';
import { MEDIA_KINDS } from '../media.entity.js';

/** Trims a required text field without hiding a blank value. */
const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** Fields accepted when minting a presigned upload. */
export class CreateUploadDto {
  @ApiProperty({ enum: MEDIA_KINDS, example: 'video' })
  @IsIn(MEDIA_KINDS)
  kind: MediaKind;

  @ApiProperty({
    maxLength: 255,
    example: 'lecture1.mp4',
    description: 'Original file name (display only; never used as the key).',
  })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  filename: string;

  @ApiProperty({ maxLength: 255, example: 'video/mp4' })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  mimeType: string;

  @ApiProperty({
    minimum: 1,
    example: 123456789,
    description: 'Declared upload size in bytes, re-verified on complete.',
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  sizeBytes: number;
}

/** Filters and paging for the owner's media list. */
export class MediaListQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    enum: MEDIA_KINDS,
    description: 'Only assets of this kind.',
  })
  @IsOptional()
  @IsIn(MEDIA_KINDS)
  kind?: MediaKind;
}
