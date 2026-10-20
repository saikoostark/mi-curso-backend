import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { AUTH_ERRORS } from '../auth/auth.error-codes.js';
import type { UserProfile } from '../users/user-profile.entity.js';
import type { UserProfilesService } from '../users/user-profiles.service.js';
import type { UsersService } from '../users/users.service.js';
import type { User } from '../users/user.entity.js';
import { CreatorRequest } from './creator-request.entity.js';
import { CREATOR_REQUEST_ERRORS } from './creator-requests.error-codes.js';
import { CreatorRequestsService } from './creator-requests.service.js';

/** User entity factory for test data. */
function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: 'user-1',
    email: 'jane@example.com',
    username: 'janedoe',
    passwordHash: 'stored-hash',
    emailVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
    isSuperuser: false,
    isContentCreator: false,
    passwordResetRequired: false,
    deletedAt: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

/** Profile entity factory for test data. */
function makeProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    userId: 'user-1',
    firstName: 'Jane',
    lastName: 'Doe',
    phone: null,
    bio: 'I teach TypeScript.',
    avatarUrl: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  } as UserProfile;
}

/** Creator-request entity factory for test data. */
function makeRequest(overrides: Partial<CreatorRequest> = {}): CreatorRequest {
  return {
    id: 'request-1',
    userId: 'user-1',
    status: 'pending',
    motivation: 'I want to publish a practical NestJS course.',
    rejectionReason: null,
    reviewedByUserId: null,
    reviewedAt: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  } as CreatorRequest;
}

/** Returns the domain code carried by a Nest HTTP exception. */
function errorCode(error: unknown): unknown {
  return (error as { getResponse?: () => { code?: unknown } }).getResponse?.()
    .code;
}

describe('CreatorRequestsService', () => {
  let findOne: ReturnType<typeof vi.fn>;
  let existsBy: ReturnType<typeof vi.fn>;
  let save: ReturnType<typeof vi.fn>;
  let create: ReturnType<typeof vi.fn>;
  let remove: ReturnType<typeof vi.fn>;
  let getById: ReturnType<typeof vi.fn>;
  let findById: ReturnType<typeof vi.fn>;
  let findByUserId: ReturnType<typeof vi.fn>;
  let service: CreatorRequestsService;

  beforeEach(() => {
    findOne = vi.fn();
    existsBy = vi.fn().mockResolvedValue(false);
    save = vi.fn();
    create = vi.fn().mockImplementation((input: Partial<CreatorRequest>) => ({
      ...input,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    }));
    remove = vi.fn().mockResolvedValue(undefined);
    getById = vi.fn().mockResolvedValue(makeUser());
    findById = vi.fn().mockResolvedValue(makeUser());
    findByUserId = vi.fn().mockResolvedValue(makeProfile());

    const repository = {
      findOne,
      existsBy,
      save,
      create,
      delete: remove,
    } as unknown as Repository<CreatorRequest>;

    service = new CreatorRequestsService(
      repository,
      { getById, findById } as unknown as UsersService,
      { findByUserId } as unknown as UserProfilesService,
    );
  });

  it('requires a verified email before accepting an application', async () => {
    getById.mockResolvedValue(makeUser({ emailVerifiedAt: null }));

    const error = await service
      .apply('user-1', { motivation: 'Twenty characters minimum.' })
      .catch((failure: unknown) => failure);

    expect(error).toBeInstanceOf(ForbiddenException);
    expect(errorCode(error)).toBe(AUTH_ERRORS.emailNotVerified);
    expect(create).not.toHaveBeenCalled();
  });

  it('refuses an application when the account is already a creator', async () => {
    getById.mockResolvedValue(makeUser({ isContentCreator: true }));

    const error = await service
      .apply('user-1', { motivation: 'Twenty characters minimum.' })
      .catch((failure: unknown) => failure);

    expect(error).toBeInstanceOf(ConflictException);
    expect(errorCode(error)).toBe(CREATOR_REQUEST_ERRORS.alreadyContentCreator);
    expect(create).not.toHaveBeenCalled();
  });

  it('refuses a second pending application', async () => {
    existsBy.mockResolvedValue(true);

    const error = await service
      .apply('user-1', { motivation: 'Twenty characters minimum.' })
      .catch((failure: unknown) => failure);

    expect(error).toBeInstanceOf(ConflictException);
    expect(errorCode(error)).toBe(CREATOR_REQUEST_ERRORS.requestPending);
    expect(create).not.toHaveBeenCalled();
  });

  it('stores a pending application and returns the applicant summary', async () => {
    const request = makeRequest();
    save.mockResolvedValue(request);

    const view = await service.apply('user-1', {
      motivation: 'I want to publish a practical NestJS course.',
    });

    expect(create).toHaveBeenCalledWith({
      userId: 'user-1',
      status: 'pending',
      motivation: 'I want to publish a practical NestJS course.',
    });
    expect(view).toMatchObject({
      id: 'request-1',
      userId: 'user-1',
      email: 'jane@example.com',
      username: 'janedoe',
      status: 'pending',
      isContentCreator: false,
    });
  });

  it('translates the partial-index race into the same pending conflict', async () => {
    save.mockRejectedValue({
      code: '23505',
      constraint: 'uq_creator_requests_pending_user',
    });

    const error = await service
      .apply('user-1', { motivation: 'Twenty characters minimum.' })
      .catch((failure: unknown) => failure);

    expect(error).toBeInstanceOf(ConflictException);
    expect(errorCode(error)).toBe(CREATOR_REQUEST_ERRORS.requestPending);
  });

  it('returns the latest application or null', async () => {
    findOne.mockResolvedValueOnce(null);
    await expect(service.latestForUser('user-1')).resolves.toBeNull();

    const request = makeRequest({ status: 'rejected' });
    findOne.mockResolvedValueOnce(request);
    const view = await service.latestForUser('user-1');

    expect(findOne).toHaveBeenLastCalledWith({
      where: { userId: 'user-1' },
      order: { createdAt: 'DESC', id: 'DESC' },
    });
    expect(view).toMatchObject({ id: 'request-1', status: 'rejected' });
  });

  it('purges only undecided applications when an account is deleted', async () => {
    await service.purgePendingForUser('user-1');

    expect(remove).toHaveBeenCalledWith({
      userId: 'user-1',
      status: 'pending',
    });
  });
});
