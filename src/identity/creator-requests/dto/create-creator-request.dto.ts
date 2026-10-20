import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';

/** Trims the motivation while preserving internal line breaks. */
const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/**
 * Payload for applying to become a content creator.
 *
 * The motivation is the only user-supplied field; account identity and review
 * state are owned by the server.
 */
export class CreateCreatorRequestDto {
  @ApiProperty({
    minLength: 20,
    maxLength: 2000,
    example:
      'I have five years of experience building NestJS APIs and want to publish a practical backend course.',
  })
  @Transform(trim)
  @IsString()
  @MinLength(20)
  @MaxLength(2000)
  motivation: string;
}
