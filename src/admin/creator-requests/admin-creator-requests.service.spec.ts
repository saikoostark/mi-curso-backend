import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { DataSource, EntityManager } from 'typeorm';
import type { AuthenticatedUser } from '../../identity/decorators/current-user.decorator.js';
import { CreatorRequest } from '../../identity/creator-requests/creator-request.entity.js';
import type { CreatorRequestView } from '../../identity/creator-requests/creator-request.view.js';
import { CreatorRequestView as CreatorRequestViewClass } from '../../identity/creator-requests/creator-request.view.js';
import { CREATOR_REQUEST_ERRORS } from '../../identity/creator-requests/creator-requests.error-codes.js';
import type { UsersService } from '../../identity/users/users.service.js';
import { User } from '../../identity/users/user.entity.js';
import { SuperuserProtectionPolicy } from '../users/users.policies.js';
import type { AdminCreatorRequestsReadService } from './admin-creator-requests-read.service.js';
import { AdminCreatorRequestsService } from './admin-creator-requests.service.js';

/** Admin actor factory for test data. */
function makeActor(
  overrides: Partial<AuthenticatedUser> = {},
): AuthenticatedUser {
  return {
    id: 'admin-1',
    isSuperuser: false,
    isContentCreator: false,
    jti: 'admin-jti',
    accessExpiresAtMs: Date.now() + 60_000,
    ...overrides,
  };
}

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

/** Creator-request view factory for test data. */
function makeView(
  overrides: Partial<CreatorRequestView> = {},
): CreatorRequestView {
  return {
    id: 'request-1',
    userId: 'user-1',
    email: 'jane@example.com',
    username: 'janedoe',
    firstName: 'Jane',
    lastName: 'Doe',
    isContentCreator: false,
    status: 'pending',
    motivation: 'I want to publish a practical NestJS course.',
    rejectionReason: null,
    reviewedByUserId: null,
    reviewedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  } as CreatorRequestViewClass;
}

/** Returns the domain code carried by a Nest HTTP exception. */
function errorCode(error: unknown): unknown {
  return (error as { getResponse?: () => { code?: unknown } }).getResponse?.()
    .code;
}

describe('AdminCreatorRequestsService', () => {
  let reads: {
    list: ReturnType<typeof vi.fn>;
    detail: ReturnType<typeof vi.fn>;
  };
  let requestRepo: {
    findOne: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
  };
  let userRepo: { findOne: ReturnType<typeof vi.fn> };
  let manager: EntityManager;
  let users: {
    getById: ReturnType<typeof vi.fn>;
    setContentCreator: ReturnType<typeof vi.fn>;
  };
  let service: AdminCreatorRequestsService;

  beforeEach(() => {
    reads = {
      list: vi.fn().mockResolvedValue({ items: [], total: 0 }),
      detail: vi.fn().mockResolvedValue(makeView()),
    };
    requestRepo = {
      findOne: vi.fn().mockResolvedValue(makeRequest()),
      save: vi
        .fn()
        .mockImplementation((request: CreatorRequest) =>
          Promise.resolve(request),
        ),
    };
    userRepo = {
      findOne: vi.fn().mockResolvedValue(makeUser()),
    };
    manager = {
      getRepository: vi.fn((entity: unknown) =>
        entity === CreatorRequest ? requestRepo : userRepo,
      ),
    } as unknown as EntityManager;
    users = {
      getById: vi.fn().mockResolvedValue(makeUser()),
      setContentCreator: vi.fn().mockResolvedValue(undefined),
    };

    const dataSource = {
      transaction: vi.fn(
        (work: (transactionManager: EntityManager) => Promise<unknown>) =>
          work(manager),
      ),
    } as unknown as DataSource;

    service = new AdminCreatorRequestsService(
      reads as unknown as AdminCreatorRequestsReadService,
      dataSource,
      users as unknown as UsersService,
      new SuperuserProtectionPolicy(),
    );
  });

  it('delegates listing to the read model', async () => {
    const options = { offset: 0, limit: 25, status: 'pending' as const };

    await expect(service.list(options)).resolves.toEqual({
      items: [],
      total: 0,
    });
    expect(reads.list).toHaveBeenCalledWith(options);
  });

  it('approves a pending request and grants the capability atomically', async () => {
    const request = makeRequest();
    requestRepo.findOne.mockResolvedValue(request);
    reads.detail.mockResolvedValue(
      makeView({ status: 'approved', isContentCreator: true }),
    );

    const view = await service.approve(makeActor(), 'request-1');

    expect(request.status).toBe('approved');
    expect(request.rejectionReason).toBeNull();
    expect(request.reviewedByUserId).toBe('admin-1');
    expect(request.reviewedAt).toBeInstanceOf(Date);
    expect(users.setContentCreator).toHaveBeenCalledWith(
      'user-1',
      true,
      manager,
    );
    expect(view).toMatchObject({
      status: 'approved',
      isContentCreator: true,
    });
  });

  it('rejects a pending request with an optional reason', async () => {
    const request = makeRequest();
    requestRepo.findOne.mockResolvedValue(request);
    reads.detail.mockResolvedValue(
      makeView({
        status: 'rejected',
        rejectionReason: 'Please add a course outline.',
      }),
    );

    const view = await service.reject(makeActor(), 'request-1', {
      reason: 'Please add a course outline.',
    });

    expect(request.status).toBe('rejected');
    expect(request.rejectionReason).toBe('Please add a course outline.');
    expect(request.reviewedByUserId).toBe('admin-1');
    expect(users.setContentCreator).not.toHaveBeenCalled();
    expect(view.status).toBe('rejected');
  });

  it('refuses to review a request that is already decided', async () => {
    requestRepo.findOne.mockResolvedValue(makeRequest({ status: 'approved' }));

    const error = await service
      .approve(makeActor(), 'request-1')
      .catch((failure: unknown) => failure);

    expect(error).toBeInstanceOf(ConflictException);
    expect(errorCode(error)).toBe(CREATOR_REQUEST_ERRORS.requestNotPending);
    expect(requestRepo.save).not.toHaveBeenCalled();
  });

  it('fails when the request or its applicant no longer exists', async () => {
    requestRepo.findOne.mockResolvedValue(null);
    const missing = await service
      .approve(makeActor(), 'request-1')
      .catch((failure: unknown) => failure);
    expect(missing).toBeInstanceOf(NotFoundException);

    requestRepo.findOne.mockResolvedValue(makeRequest());
    userRepo.findOne.mockResolvedValue(null);
    const missingUser = await service
      .approve(makeActor(), 'request-1')
      .catch((failure: unknown) => failure);
    expect(missingUser).toBeInstanceOf(NotFoundException);
  });

  it('protects superuser accounts from non-superuser reviewers', async () => {
    requestRepo.findOne.mockResolvedValue(makeRequest());
    userRepo.findOne.mockResolvedValue(makeUser({ isSuperuser: true }));

    const error = await service
      .approve(makeActor(), 'request-1')
      .catch((failure: unknown) => failure);

    expect(error).toBeInstanceOf(ForbiddenException);
    expect(users.setContentCreator).not.toHaveBeenCalled();
  });

  it('revokes the capability idempotently after the policy check', async () => {
    await expect(service.revoke(makeActor(), 'user-1')).resolves.toEqual({
      message: 'Content-creator capability revoked.',
    });
    expect(users.setContentCreator).toHaveBeenCalledWith('user-1', false);
  });

  it('refuses to revoke a superuser capability as a non-superuser', async () => {
    users.getById.mockResolvedValue(makeUser({ isSuperuser: true }));

    await expect(service.revoke(makeActor(), 'user-1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(users.setContentCreator).not.toHaveBeenCalled();
  });
});
