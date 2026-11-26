import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import type { RateLimitRule } from '../../../rate-limit/rate-limiter.js';
import { RateLimiter } from '../../../rate-limit/rate-limiter.js';
import { AuthTokenService } from '../../token/auth-token.service.js';
import { ACCOUNT_RECOVERY_TOKEN_TTL_MS } from '../../token/token.constants.js';
import { TOKEN_ERRORS } from '../../token/token.error-codes.js';
import { UserRestoreService } from '../../users/user-restore.service.js';
import { normalizeIdentity } from '../../users/user.util.js';
import { UsersService } from '../../users/users.service.js';
import type { RequestMeta } from '../auth.types.js';
import { AuthMailerService } from '../auth-mailer.service.js';
import { PasswordUpdateService } from '../account/password-update.service.js';
import { PasswordResetService } from '../password-reset.service.js';
import { identifierLimitKey, ipLimitKey } from '../rate-limit-keys.js';
import { RECOVERY_ERRORS } from './recovery.error-codes.js';

/** Forgot password: 3 reset emails per hour per identifier, 10 per hour per IP. */
const FORGOT_IDENTIFIER_RULE: RateLimitRule = {
  limit: 3,
  windowSeconds: 60 * 60,
};
const FORGOT_IP_RULE: RateLimitRule = { limit: 10, windowSeconds: 60 * 60 };

/** Account recovery: same cadence as forgot-password. */
const RECOVER_IDENTIFIER_RULE: RateLimitRule = {
  limit: 3,
  windowSeconds: 60 * 60,
};
const RECOVER_IP_RULE: RateLimitRule = { limit: 10, windowSeconds: 60 * 60 };

/** Generic answer so recovery requests never confirm or deny tombstones. */
const RECOVERY_GENERIC_MESSAGE =
  'If a deleted account exists for that email, a recovery link has been sent.';

/**
 * The recovery journey: start the forgot-password flow (always a generic
 * answer, so account existence is not revealed) and complete it with the token
 * from the emailed link.
 *
 * Completion shares the password-update tail with the account flow — every
 * session is revoked, so all devices must log in again.
 */
@Injectable()
export class RecoveryService {
  constructor(
    private readonly users: UsersService,
    private readonly authTokens: AuthTokenService,
    private readonly passwordReset: PasswordResetService,
    private readonly rateLimiter: RateLimiter,
    private readonly passwordUpdate: PasswordUpdateService,
    private readonly authMailer: AuthMailerService,
    private readonly userRestore: UserRestoreService,
  ) {}

  /**
   * Starts the forgot-password flow.
   *
   * @param identifier - Email or username.
   * @param meta - Request metadata (IP for rate limiting).
   * @returns Generic message.
   */
  async forgotPassword(
    identifier: string,
    meta: RequestMeta,
  ): Promise<{ message: string }> {
    await this.rateLimiter.consume(
      identifierLimitKey('forgot', identifier),
      FORGOT_IDENTIFIER_RULE,
    );
    if (meta.ip) {
      await this.rateLimiter.consume(
        ipLimitKey('forgot', meta.ip),
        FORGOT_IP_RULE,
      );
    }

    const user = await this.users.findByIdentifier(
      normalizeIdentity(identifier),
    );
    if (user) {
      await this.passwordReset.sendResetLink(user.id, user.email);
    }

    return {
      message:
        'If an account exists for that email or username, a password reset email has been sent.',
    };
  }

  /**
   * Completes the forgot-password flow with a new password.
   *
   * @param token - Raw token from the reset link.
   * @param newPassword - New password.
   * @param passwordConfirm - Confirmation of the new password.
   * @returns Success message.
   * @throws BadRequestException when the token is invalid or the policy fails.
   */
  async resetPassword(
    token: string,
    newPassword: string,
    passwordConfirm: string,
  ): Promise<{ message: string }> {
    const userId = await this.authTokens.consume(token, 'password_reset');

    const user = await this.users.findById(userId);
    if (!user) {
      throw new BadRequestException({
        code: TOKEN_ERRORS.invalidToken,
        message: 'This link is invalid or has expired.',
      });
    }

    await this.passwordUpdate.updatePassword(
      user,
      newPassword,
      passwordConfirm,
    );

    return { message: 'Password has been reset. You can now log in.' };
  }

  /**
   * Starts the deleted-account recovery flow.
   *
   * Anti-enumeration: every branch (no tombstone, email already re-registered
   * by a live account, superuser tombstone) answers with the same generic
   * message and mails nothing. Only the most recently deleted account for a
   * free address is recoverable; older duplicate tombstones stay an
   * admin-restore concern.
   *
   * @param email - Address stored on the deleted account.
   * @param meta - Request metadata (IP for rate limiting).
   * @returns Generic message.
   */
  async recoverAccount(
    email: string,
    meta: RequestMeta,
  ): Promise<{ message: string }> {
    const normalized = normalizeIdentity(email);
    await this.rateLimiter.consume(
      identifierLimitKey('recover', normalized),
      RECOVER_IDENTIFIER_RULE,
    );
    if (meta.ip) {
      await this.rateLimiter.consume(
        ipLimitKey('recover', meta.ip),
        RECOVER_IP_RULE,
      );
    }

    const tombstone = await this.users.findDeletedByEmail(normalized);
    const activeHolder = tombstone
      ? await this.users.findByEmail(normalized)
      : null;

    if (tombstone && !activeHolder && !tombstone.isSuperuser) {
      const token = await this.authTokens.issue(
        tombstone.id,
        'account_recovery',
        ACCOUNT_RECOVERY_TOKEN_TTL_MS,
      );
      await this.authMailer.sendRecoveryEmail(normalized, token);
    }

    return { message: RECOVERY_GENERIC_MESSAGE };
  }

  /**
   * Completes account recovery: undeletes the tombstone through the shared
   * restore primitive, which forces a password reset and mails the reset link.
   *
   * @param token - Raw token from the recovery email.
   * @returns Success message pointing at the reset email.
   * @throws BadRequestException when the token is unusable or the account was
   * already restored/kept deleted.
   * @throws ConflictException (`recovery_conflict`) when an identifier was
   * claimed in the meantime; an admin can still restore with replacements.
   */
  async approveRecovery(token: string): Promise<{ message: string }> {
    const userId = await this.authTokens.consume(token, 'account_recovery');

    const user = await this.users.findByIdWithDeleted(userId);
    if (!user || user.deletedAt === null || user.isSuperuser) {
      throw new BadRequestException({
        code: TOKEN_ERRORS.invalidToken,
        message: 'This link is invalid or has expired.',
      });
    }

    try {
      await this.userRestore.restore(user, {
        email: user.email,
        username: user.username,
      });
    } catch (error) {
      if (error instanceof ConflictException) {
        const original = error.getResponse() as { meta?: unknown };
        throw new ConflictException({
          code: RECOVERY_ERRORS.recoveryConflict,
          message:
            'This account cannot be restored automatically. Contact support to restore it with new identifiers.',
          meta: original.meta,
        });
      }
      throw error;
    }

    return {
      message:
        'Account restored. Check your email to set a new password, then log in as usual.',
    };
  }
}
