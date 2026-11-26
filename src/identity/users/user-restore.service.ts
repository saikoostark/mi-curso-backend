import { Injectable } from '@nestjs/common';
import { EmailVerificationService } from '../auth/email-verification.service.js';
import { PasswordResetService } from '../auth/password-reset.service.js';
import { restoreConflict, userUniqueViolation } from './user-conflict.util.js';
import type { UserUniqueField } from './user-conflict.util.js';
import type { User } from './user.entity.js';
import { UsersService } from './users.service.js';

/** Identifiers the restored account would receive. */
export interface RestoreIdentifiers {
  email: string;
  username: string;
}

/**
 * Undelete primitive for soft-deleted accounts.
 *
 * Shared by admin restore (`AdminUsersService`, which adds the actor and
 * superuser-protection checks on top) and self-service account recovery
 * (`RecoveryService`, which authenticates via a single-use mailbox token).
 *
 * Deleted accounts release their email/username (partial unique indexes), so a
 * new registration may have claimed them in the meantime. The stored
 * identifiers are restored when still free; otherwise the request fails with
 * `restore_conflict` and `meta.conflicts` — the database stays the final
 * authority, so a concurrent claim is caught by the unique indexes and
 * reported the same way.
 *
 * If the email is replaced, its verification state is cleared and the standard
 * verification link is sent to the new address; an unchanged, previously
 * verified email stays verified. Every restore forces a password reset: the
 * account is marked (login answers 403 `password_reset_required`) and a fresh
 * single-use reset link is mailed to the restored address.
 */
@Injectable()
export class UserRestoreService {
  constructor(
    private readonly users: UsersService,
    private readonly emailVerification: EmailVerificationService,
    private readonly passwordReset: PasswordResetService,
  ) {}

  /**
   * Brings one tombstoned account back to life.
   *
   * @param user - The deleted account row (caller-loaded).
   * @param identifiers - Email/username to restore; usually the stored ones.
   * @throws ConflictException when an identifier collides with another account.
   */
  async restore(user: User, identifiers: RestoreIdentifiers): Promise<void> {
    const conflicts = await this.findConflicts(
      user.id,
      identifiers.email,
      identifiers.username,
    );
    if (conflicts.length > 0) {
      throw restoreConflict(conflicts);
    }

    const emailChanged = identifiers.email !== user.email;
    try {
      await this.users.restore(user.id, {
        email: identifiers.email,
        username: identifiers.username,
        emailVerifiedAt: emailChanged ? null : user.emailVerifiedAt,
        // The pre-deletion password must not become valid again on its own.
        passwordResetRequired: true,
      });
    } catch (error) {
      const field = userUniqueViolation(error);
      if (field) {
        throw restoreConflict([field]);
      }
      throw error;
    }

    if (emailChanged) {
      await this.emailVerification.sendVerificationTo(
        user.id,
        identifiers.email,
      );
    }

    // Always mail a fresh reset link: the account is restored but locked until
    // the owner proves control of the mailbox.
    await this.passwordReset.sendResetLink(user.id, identifiers.email);
  }

  /**
   * Lists identifiers already claimed by a different live account.
   *
   * @param id - Account being restored (its own rows never conflict).
   * @param email - Identifier the account would get.
   * @param username - Identifier the account would get.
   * @returns Conflicting fields, check order: email then username.
   */
  private async findConflicts(
    id: string,
    email: string,
    username: string,
  ): Promise<UserUniqueField[]> {
    const conflicts: UserUniqueField[] = [];

    const emailOwner = await this.users.findByEmail(email);
    if (emailOwner && emailOwner.id !== id) {
      conflicts.push('email');
    }

    const usernameOwner = await this.users.findByUsername(username);
    if (usernameOwner && usernameOwner.id !== id) {
      conflicts.push('username');
    }

    return conflicts;
  }
}
