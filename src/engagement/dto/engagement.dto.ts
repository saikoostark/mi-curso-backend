import { ApiProperty } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsInt, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import { MAX_RATING, MIN_RATING } from '../course-rating.entity.js';

/** Maximum length of one comment body. */
export const MAX_COMMENT_LENGTH = 5000;

/** Trims a comment body before validation. */
const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** Body of a new course or lesson comment. */
export class CreateCommentDto {
  @ApiProperty({
    minLength: 1,
    maxLength: MAX_COMMENT_LENGTH,
    example: 'The section on migrations finally made this click for me.',
  })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_COMMENT_LENGTH)
  body: string;
}

/** Star rating submitted by an enrolled learner. */
export class UpsertRatingDto {
  @ApiProperty({
    minimum: MIN_RATING,
    maximum: MAX_RATING,
    example: 5,
    description: 'Whole stars from 1 to 5.',
  })
  @Type(() => Number)
  @IsInt()
  @Min(MIN_RATING)
  @Max(MAX_RATING)
  rating: number;
}
