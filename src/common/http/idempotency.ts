import { BadRequestException } from '@nestjs/common';
import { COMMON_ERROR_CODES } from './error-codes.js';

/** Maximum accepted length of an `Idempotency-Key` header value. */
export const MAX_IDEMPOTENCY_KEY_LENGTH = 200;

/** Safe printable character set so the key is storable and loggable as-is. */
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:~-]*$/;

/**
 * Validates the required `Idempotency-Key` header for commerce POST routes.
 *
 * The header is the client-supplied deduplication key stored by wallet
 * top-ups (and later enrollments/refunds); malformed values are rejected at
 * the boundary so the database unique index only ever sees comparable keys.
 *
 * @param value - Raw header value (`undefined` when the client omitted it).
 * @returns The trimmed key.
 * @throws BadRequestException when the key is missing, empty or malformed.
 */
export function requireIdempotencyKey(value: string | undefined): string {
  const key = value?.trim() ?? '';

  if (
    key.length === 0 ||
    key.length > MAX_IDEMPOTENCY_KEY_LENGTH ||
    !IDEMPOTENCY_KEY_PATTERN.test(key)
  ) {
    throw new BadRequestException({
      code: COMMON_ERROR_CODES.badRequest,
      message:
        'The Idempotency-Key header is required and must be 1-200 characters from [A-Za-z0-9._:~-].',
    });
  }

  return key;
}
