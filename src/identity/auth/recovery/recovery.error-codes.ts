/**
 * Error codes raised by the deleted-account recovery flow.
 *
 * `@nestjs/swagger` only lists `schema.enum` (the generic HTTP fallbacks) for
 * `@ApiStandardErrors()` responses, so specific codes like this are documented
 * through the route description below instead.
 */
export const RECOVERY_ERRORS = {
  recoveryConflict: 'recovery_conflict',
} as const;

/** Swagger hint for the recovery-approve conflict response. */
export const RECOVERY_CONFLICT_DESCRIPTION =
  '409 `recovery_conflict` — the account cannot be restored automatically (an identifier was claimed meanwhile); an administrator can restore it with replacement identifiers.';
