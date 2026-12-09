import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';

/**
 * Body of `PUT /users/:id/superuser`.
 *
 * The flag is a separate command rather than a `PATCH /users/:id` field so it
 * can never travel with ordinary profile edits.
 */
export class SetSuperuserDto {
  @ApiProperty({
    example: true,
    description: '`true` grants the superuser flag, `false` revokes it.',
  })
  @IsBoolean()
  isSuperuser: boolean;
}
