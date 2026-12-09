import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';

/**
 * Body of `PUT /users/:id/staff`.
 *
 * The flag is a separate command rather than a `PATCH /users/:id` field so it
 * can never travel with ordinary profile edits.
 */
export class SetStaffDto {
  @ApiProperty({
    example: true,
    description: '`true` grants the staff flag, `false` revokes it.',
  })
  @IsBoolean()
  isStaff: boolean;
}
