import { AccountDeletionService } from './account-deletion.service.js';
import type { EmailChangeService } from './email-change.service.js';
import type { AuthTokenService } from '../../token/auth-token.service.js';
import type { RefreshTokenService } from '../../token/refresh-token.service.js';
import type { UsersService } from '../../users/users.service.js';

/**
 * Unit coverage for the deletion fan-out: which stores are destroyed, in which
 * order, and that a mid-flight failure never leaves a half-deleted account
 * (the tombstone must be the LAST write so a crash cannot delete the account
 * while its sessions/links stay alive).
 */
describe('AccountDeletionService', () => {
  let users: { softDeleteById: ReturnType<typeof vi.fn> };
  let refreshTokens: {
    revokeAllForUser: ReturnType<typeof vi.fn>;
    purgeForUser: ReturnType<typeof vi.fn>;
  };
  let authTokens: { purgeForUser: ReturnType<typeof vi.fn> };
  let emailChanges: { purgeForUser: ReturnType<typeof vi.fn> };
  let service: AccountDeletionService;

  beforeEach(() => {
    users = { softDeleteById: vi.fn().mockResolvedValue(undefined) };
    refreshTokens = {
      revokeAllForUser: vi.fn().mockResolvedValue(undefined),
      purgeForUser: vi.fn().mockResolvedValue(undefined),
    };
    authTokens = { purgeForUser: vi.fn().mockResolvedValue(undefined) };
    emailChanges = { purgeForUser: vi.fn().mockResolvedValue(undefined) };
    service = new AccountDeletionService(
      users as unknown as UsersService,
      refreshTokens as unknown as RefreshTokenService,
      authTokens as unknown as AuthTokenService,
      emailChanges as unknown as EmailChangeService,
    );
  });

  it('revokes sessions before purging them and stamps the tombstone last', async () => {
    await service.softDelete('user-1');

    expect(refreshTokens.revokeAllForUser).toHaveBeenCalledWith('user-1');
    expect(refreshTokens.purgeForUser).toHaveBeenCalledWith('user-1');
    expect(authTokens.purgeForUser).toHaveBeenCalledWith('user-1');
    expect(emailChanges.purgeForUser).toHaveBeenCalledWith('user-1');
    expect(users.softDeleteById).toHaveBeenCalledWith('user-1');

    // Watermark (revoke) strictly before deleting the rows it protects, and
    // the tombstone after every purge.
    const revokeOrder =
      refreshTokens.revokeAllForUser.mock.invocationCallOrder[0];
    const purgeOrder = refreshTokens.purgeForUser.mock.invocationCallOrder[0];
    const tombstoneOrder = users.softDeleteById.mock.invocationCallOrder[0];
    expect(revokeOrder).toBeLessThan(purgeOrder);
    expect(purgeOrder).toBeLessThan(tombstoneOrder);
  });

  it('does not stamp the tombstone when a purge step fails midway', async () => {
    emailChanges.purgeForUser.mockRejectedValue(new Error('db down'));

    await expect(service.softDelete('user-1')).rejects.toThrow('db down');

    expect(users.softDeleteById).not.toHaveBeenCalled();
  });
});
