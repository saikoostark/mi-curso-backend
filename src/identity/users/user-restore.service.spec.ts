import { HttpException } from '@nestjs/common';
import type { EmailVerificationService } from '../auth/email-verification.service.js';
import type { PasswordResetService } from '../auth/password-reset.service.js';
import type { User } from './user.entity.js';
import { USER_ERRORS } from './users.error-codes.js';
import { UserRestoreService } from './user-restore.service.js';
import type { UsersService } from './users.service.js';

/** User entity factory (a tombstone by default). */
function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: 'user-1',
    email: 'jane@example.com',
    username: 'janedoe',
    emailVerifiedAt: new Date('2026-01-01T00:00:00Z'),
    deletedAt: new Date('2026-01-02T00:00:00Z'),
    ...overrides,
  } as User;
}

/** Runs the call and returns the HTTP error body, failing when it resolves. */
async function httpErrorBody(
  run: () => Promise<unknown>,
  status: number,
): Promise<Record<string, unknown>> {
  try {
    await run();
  } catch (error) {
    expect(error).toBeInstanceOf(HttpException);
    const exception = error as HttpException;
    expect(exception.getStatus()).toBe(status);
    return exception.getResponse() as Record<string, unknown>;
  }

  throw new Error(`Expected a ${status} HttpException`);
}

/**
 * Unit coverage for the shared undelete primitive used by both admin restore
 * and self-service account recovery.
 */
describe('UserRestoreService', () => {
  let users: {
    findByEmail: ReturnType<typeof vi.fn>;
    findByUsername: ReturnType<typeof vi.fn>;
    restore: ReturnType<typeof vi.fn>;
  };
  let emailVerification: { sendVerificationTo: ReturnType<typeof vi.fn> };
  let passwordReset: { sendResetLink: ReturnType<typeof vi.fn> };
  let service: UserRestoreService;

  beforeEach(() => {
    users = {
      findByEmail: vi.fn().mockResolvedValue(null),
      findByUsername: vi.fn().mockResolvedValue(null),
      restore: vi.fn().mockResolvedValue(undefined),
    };
    emailVerification = {
      sendVerificationTo: vi.fn().mockResolvedValue(undefined),
    };
    passwordReset = { sendResetLink: vi.fn().mockResolvedValue(undefined) };

    service = new UserRestoreService(
      users as unknown as UsersService,
      emailVerification as unknown as EmailVerificationService,
      passwordReset as unknown as PasswordResetService,
    );
  });

  it('restores stored identifiers, keeps verification and forces a reset', async () => {
    const user = makeUser();

    await service.restore(user, {
      email: user.email,
      username: user.username,
    });

    expect(users.restore).toHaveBeenCalledWith('user-1', {
      email: 'jane@example.com',
      username: 'janedoe',
      emailVerifiedAt: user.emailVerifiedAt,
      passwordResetRequired: true,
    });
    // Unchanged address: no new verification, but always a reset link.
    expect(emailVerification.sendVerificationTo).not.toHaveBeenCalled();
    expect(passwordReset.sendResetLink).toHaveBeenCalledWith(
      'user-1',
      'jane@example.com',
    );
  });

  it('clears verification and re-verifies when the email is replaced', async () => {
    const user = makeUser();

    await service.restore(user, {
      email: 'fresh@example.com',
      username: user.username,
    });

    expect(users.restore).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({
        email: 'fresh@example.com',
        emailVerifiedAt: null,
      }),
    );
    expect(emailVerification.sendVerificationTo).toHaveBeenCalledWith(
      'user-1',
      'fresh@example.com',
    );
    expect(passwordReset.sendResetLink).toHaveBeenCalledWith(
      'user-1',
      'fresh@example.com',
    );
  });

  it('pre-checks active holders and reports both conflicting fields', async () => {
    users.findByEmail.mockResolvedValue(makeUser({ id: 'user-2' }));
    users.findByUsername.mockResolvedValue(makeUser({ id: 'user-3' }));

    const body = await httpErrorBody(
      () =>
        service.restore(makeUser(), {
          email: 'taken@example.com',
          username: 'taken',
        }),
      409,
    );

    expect(body.code).toBe(USER_ERRORS.restoreConflict);
    expect(body.conflicts).toEqual(['email', 'username']);
    expect(users.restore).not.toHaveBeenCalled();
    expect(passwordReset.sendResetLink).not.toHaveBeenCalled();
  });

  it('translates a racing unique violation into the same conflict', async () => {
    users.restore.mockRejectedValue({
      code: '23505',
      constraint: 'uq_users_username_active',
    });

    const body = await httpErrorBody(
      () =>
        service.restore(makeUser(), {
          email: 'jane@example.com',
          username: 'janedoe',
        }),
      409,
    );

    expect(body.code).toBe(USER_ERRORS.restoreConflict);
    expect(body.conflicts).toEqual(['username']);
    expect(passwordReset.sendResetLink).not.toHaveBeenCalled();
  });

  it('rethrows unrelated failures untouched', async () => {
    users.restore.mockRejectedValue(new Error('db down'));

    await expect(
      service.restore(makeUser(), {
        email: 'jane@example.com',
        username: 'janedoe',
      }),
    ).rejects.toThrow('db down');
  });
});
