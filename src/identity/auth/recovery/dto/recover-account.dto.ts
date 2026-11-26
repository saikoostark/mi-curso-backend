import { Transform } from 'class-transformer';
import { IsEmail } from 'class-validator';
import { normalizeIdentity } from '../../../users/user.util.js';

/** Trims and lowercases the address before validation. */
const normalize = ({ value }: { value: unknown }): string =>
  normalizeIdentity(typeof value === 'string' ? value : '');

/**
 * Payload for `POST /auth/recover-account`. The address is looked up among
 * soft-deleted accounts only.
 */
export class RecoverAccountDto {
  @Transform(normalize)
  @IsEmail({}, { message: 'email must be a valid email address' })
  email: string;
}
