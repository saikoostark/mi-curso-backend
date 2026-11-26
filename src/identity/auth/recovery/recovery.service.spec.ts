import { ConflictException, HttpException } from '@nestjs/common';
import type { RateLimiter } from '../../../rate-limit/rate-limiter.js';
import type { AuthTokenService } from '../../token/auth-token.service.js';
import { ACCOUNT_RECOVERY_TOKEN_TTL_MS } from '../../token/token.constants.js';
import { TOKEN_ERRORS } from '../../token/token.error-codes.js';
import type { UserRestoreService } from '../../users/user-restore.service.js';
import type { User } from '../../users/user.entity.js';
import type { UsersService } from '../../users/users.service.js';
import type { RequestMeta } from '../auth.types.js';
import type { AuthMailerService } from '../auth-mailer.service.js';
import type { PasswordUpdateService } from '../account/password-update.service.js';
import type { PasswordResetService } from '../password-reset.service.js';
import { identifierLimitKey, ipLimitKey } from '../rate-limit-keys.js';
import { RECOVERY_ERRORS } from './recovery.error-codes.js';
import { RecoveryService } from './recovery.service.js';

/** User entity factory for test data. */
function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: 'user-1',
    email: 'jane@example.com',
    username: 'janedoe',
    passwordHash: 'stored-hash',
    emailVerifiedAt: new Date('2026-01-01T00:00:00Z'),
    isSuperuser: false,
    passwordResetRequired: false,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  } as unknown as User;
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

describe('RecoveryService', () => {
  let users: ReturnType<typeof createUsersMock>;
  let authTokens: ReturnType<typeof createAuthTokensMock>;
  let passwordReset: ReturnType<typeof createPasswordResetMock>;
  let rateLimiter: ReturnType<typeof createRateLimiterMock>;
  let passwordUpdate: ReturnType<typeof createPasswordUpdateMock>;
  let authMailer: ReturnType<typeof createAuthMailerMock>;
  let userRestore: ReturnType<typeof createUserRestoreMock>;
  let service: RecoveryService;

  const meta: RequestMeta = { ip: '1.2.3.4', userAgent: 'vitest' };

  beforeEach(() => {
    users = createUsersMock();
    authTokens = createAuthTokensMock();
    passwordReset = createPasswordResetMock();
    rateLimiter = createRateLimiterMock();
    passwordUpdate = createPasswordUpdateMock();
    authMailer = createAuthMailerMock();
    userRestore = createUserRestoreMock();

    service = new RecoveryService(
      users as unknown as UsersService,
      authTokens as unknown as AuthTokenService,
      passwordReset as unknown as PasswordResetService,
      rateLimiter as unknown as RateLimiter,
      passwordUpdate as unknown as PasswordUpdateService,
      authMailer as unknown as AuthMailerService,
      userRestore as unknown as UserRestoreService,
    );
  });

  describe('forgotPassword', () => {
    it('stays generic and sends nothing for unknown accounts', async () => {
      users.findByIdentifier.mockResolvedValue(null);

      const result = await service.forgotPassword('ghost@example.com', meta);

      expect(result.message).toContain('If an account exists');
      expect(passwordReset.sendResetLink).not.toHaveBeenCalled();
    });

    it('applies the identifier and IP limits', async () => {
      users.findByIdentifier.mockResolvedValue(null);

      await service.forgotPassword('Jane@Example.com', meta);

      expect(rateLimiter.consume).toHaveBeenCalledWith(
        identifierLimitKey('forgot', 'jane@example.com'),
        { limit: 3, windowSeconds: 3600 },
      );
      expect(rateLimiter.consume).toHaveBeenCalledWith(
        ipLimitKey('forgot', '1.2.3.4'),
        { limit: 10, windowSeconds: 3600 },
      );
    });

    it('sends a reset link for known accounts', async () => {
      users.findByIdentifier.mockResolvedValue(makeUser());

      await service.forgotPassword('jane@example.com', meta);

      expect(passwordReset.sendResetLink).toHaveBeenCalledWith(
        'user-1',
        'jane@example.com',
      );
    });
  });

  describe('resetPassword', () => {
    it('delegates validation and revocation to the shared password tail', async () => {
      const user = makeUser();
      authTokens.consume.mockResolvedValue('user-1');
      users.findById.mockResolvedValue(user);

      const result = await service.resetPassword(
        'reset-token',
        'NewStr0ngPassw',
        'NewStr0ngPassw',
      );

      expect(authTokens.consume).toHaveBeenCalledWith(
        'reset-token',
        'password_reset',
      );
      expect(passwordUpdate.updatePassword).toHaveBeenCalledWith(
        user,
        'NewStr0ngPassw',
        'NewStr0ngPassw',
      );
      expect(result.message).toContain('reset');
    });

    it('rejects when the token owner no longer exists', async () => {
      authTokens.consume.mockResolvedValue('user-1');
      users.findById.mockResolvedValue(null);

      const body = await httpErrorBody(
        () =>
          service.resetPassword(
            'reset-token',
            'NewStr0ngPassw',
            'NewStr0ngPassw',
          ),
        400,
      );

      expect(body.code).toBe(TOKEN_ERRORS.invalidToken);
      expect(passwordUpdate.updatePassword).not.toHaveBeenCalled();
    });
  });

  describe('recoverAccount', () => {
    it('issues a recovery link for a tombstone with a free address', async () => {
      users.findDeletedByEmail.mockResolvedValue(makeUser());
      users.findByEmail.mockResolvedValue(null);

      const result = await service.recoverAccount('JANE@example.com ', meta);

      expect(result.message).toContain('deleted account');
      expect(authTokens.issue).toHaveBeenCalledWith(
        'user-1',
        'account_recovery',
        ACCOUNT_RECOVERY_TOKEN_TTL_MS,
      );
      expect(authMailer.sendRecoveryEmail).toHaveBeenCalledWith(
        'jane@example.com',
        'link-token',
      );
    });

    it('stays generic when no tombstone exists', async () => {
      users.findDeletedByEmail.mockResolvedValue(null);

      const result = await service.recoverAccount('ghost@example.com', meta);

      expect(result.message).toContain('deleted account');
      expect(authTokens.issue).not.toHaveBeenCalled();
      expect(authMailer.sendRecoveryEmail).not.toHaveBeenCalled();
    });

    it('stays generic when a live account already holds the address', async () => {
      users.findDeletedByEmail.mockResolvedValue(makeUser());
      users.findByEmail.mockResolvedValue(makeUser({ id: 'user-2' }));

      await service.recoverAccount('jane@example.com', meta);

      expect(authTokens.issue).not.toHaveBeenCalled();
    });

    it('never recovers superuser tombstones', async () => {
      users.findDeletedByEmail.mockResolvedValue(
        makeUser({ isSuperuser: true }),
      );
      users.findByEmail.mockResolvedValue(null);

      await service.recoverAccount('root@example.com', meta);

      expect(authTokens.issue).not.toHaveBeenCalled();
    });

    it('rate-limits per normalized email and per ip', async () => {
      users.findDeletedByEmail.mockResolvedValue(null);

      await service.recoverAccount('Jane@Example.com', meta);

      expect(rateLimiter.consume).toHaveBeenCalledWith(
        identifierLimitKey('recover', 'jane@example.com'),
        expect.objectContaining({ limit: 3 }),
      );
      expect(rateLimiter.consume).toHaveBeenCalledWith(
        ipLimitKey('recover', '1.2.3.4'),
        expect.objectContaining({ limit: 10 }),
      );
    });
  });

  describe('approveRecovery', () => {
    it('restores the tombstone with its stored identifiers', async () => {
      const tombstone = makeUser({ deletedAt: new Date() });
      authTokens.consume.mockResolvedValue('user-1');
      users.findByIdWithDeleted.mockResolvedValue(tombstone);
      userRestore.restore.mockResolvedValue(undefined);

      const result = await service.approveRecovery('recovery-token');

      expect(userRestore.restore).toHaveBeenCalledWith(tombstone, {
        email: 'jane@example.com',
        username: 'janedoe',
      });
      expect(result.message).toContain('restored');
    });

    it('rejects when the link owner is not a tombstone', async () => {
      authTokens.consume.mockResolvedValue('user-1');
      users.findByIdWithDeleted.mockResolvedValue(
        makeUser({ deletedAt: null }),
      );

      const body = await httpErrorBody(
        () => service.approveRecovery('stale-token'),
        400,
      );

      expect(body.code).toBe(TOKEN_ERRORS.invalidToken);
      expect(userRestore.restore).not.toHaveBeenCalled();
    });

    it('rejects superuser tombstones even with a valid token', async () => {
      authTokens.consume.mockResolvedValue('user-1');
      users.findByIdWithDeleted.mockResolvedValue(
        makeUser({ isSuperuser: true, deletedAt: new Date() }),
      );

      const body = await httpErrorBody(
        () => service.approveRecovery('root-token'),
        400,
      );

      expect(body.code).toBe(TOKEN_ERRORS.invalidToken);
    });

    it('maps identifier conflicts to recovery_conflict with meta', async () => {
      authTokens.consume.mockResolvedValue('user-1');
      users.findByIdWithDeleted.mockResolvedValue(
        makeUser({ deletedAt: new Date() }),
      );
      userRestore.restore.mockRejectedValue(
        new ConflictException({
          code: 'restore_conflict',
          message: 'Identifiers already taken.',
          meta: { conflicts: ['username'] },
        }),
      );

      const body = await httpErrorBody(
        () => service.approveRecovery('recovery-token'),
        409,
      );

      expect(body.code).toBe(RECOVERY_ERRORS.recoveryConflict);
      expect(body.meta).toEqual({ conflicts: ['username'] });
    });
  });
});

/** UsersService mock with per-method vi.fn()s. */
function createUsersMock() {
  return {
    findByIdentifier: vi.fn(),
    findById: vi.fn(),
    findByEmail: vi.fn(),
    findDeletedByEmail: vi.fn(),
    findByIdWithDeleted: vi.fn(),
  };
}

/** AuthTokenService mock issuing a recognizable link token. */
function createAuthTokensMock() {
  return {
    issue: vi.fn().mockResolvedValue('link-token'),
    consume: vi.fn(),
  };
}

/** PasswordResetService mock. */
function createPasswordResetMock() {
  return {
    sendResetLink: vi.fn().mockResolvedValue(undefined),
  };
}

/** RateLimiter mock (all limits pass). */
function createRateLimiterMock() {
  return {
    consume: vi.fn().mockResolvedValue(undefined),
    clear: vi.fn().mockResolvedValue(undefined),
  };
}

/** PasswordUpdateService mock. */
function createPasswordUpdateMock() {
  return {
    updatePassword: vi.fn().mockResolvedValue(undefined),
  };
}

/** AuthMailerService mock. */
function createAuthMailerMock() {
  return {
    sendRecoveryEmail: vi.fn().mockResolvedValue(undefined),
  };
}

/** UserRestoreService mock. */
function createUserRestoreMock() {
  return {
    restore: vi.fn(),
  };
}
