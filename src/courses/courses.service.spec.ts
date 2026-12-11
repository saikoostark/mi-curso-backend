import { NotFoundException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import type { EnrollmentsAccessService } from '../enrollments/enrollments-access.service.js';
import type { AttributesService } from '../identity/attributes/attributes.service.js';
import type { AuthenticatedUser } from '../identity/decorators/current-user.decorator.js';
import type { UsersService } from '../identity/users/users.service.js';
import type { CourseView } from './course.view.js';
import { CoursesService } from './courses.service.js';
import type { CoursesReadService } from './courses-read.service.js';
import { COURSE_ERRORS } from './courses.error-codes.js';

const CREATOR: AuthenticatedUser = {
  id: 'creator-id',
  isSuperuser: false,
  jti: 'jti',
  accessExpiresAtMs: Date.now() + 60_000,
};

/** Minimal course view for visibility tests. */
function courseView(partial: Partial<CourseView> = {}): CourseView {
  return {
    id: 'course-id',
    ownerId: CREATOR.id,
    owner: {
      id: CREATOR.id,
      username: 'creator',
      firstName: null,
      lastName: null,
      bio: null,
      avatarUrl: null,
    },
    title: 'Course',
    slug: 'course',
    description: null,
    coverImageUrl: null,
    priceCents: 0,
    visibility: 'public',
    status: 'published',
    enrollmentCount: 0,
    publishedAt: '2026-01-01T00:00:00.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    catalogs: [],
    ...partial,
  };
}

/** Builds the service with mocked reads/users; write paths are e2e-tested. */
function buildService(
  reads: Partial<CoursesReadService>,
  users: Partial<UsersService> = {},
  enrollments: Partial<EnrollmentsAccessService> = {
    statusFor: vi.fn().mockResolvedValue(null),
  },
  heldAttributes: string[] = [],
) {
  return new CoursesService(
    {} as DataSource,
    reads as CoursesReadService,
    users as UsersService,
    enrollments as EnrollmentsAccessService,
    {
      hasAll: async (_userId: string, keys: string[]) =>
        keys.every((key) => heldAttributes.includes(key)),
    } as AttributesService,
  );
}

describe('CoursesService', () => {
  it('allows anonymous reads only for published public courses', async () => {
    const service = buildService({
      detail: vi.fn().mockResolvedValue(courseView()),
    });

    const view = await service.findVisible(undefined, 'course-id');
    expect(view.viewer).toEqual({
      isOwner: false,
      enrollmentStatus: null,
      canAccessContent: false,
      isPurchasable: true,
      previewAs: null,
    });
  });

  it('hides drafts and private courses from non-owners', async () => {
    const service = buildService({
      detail: vi
        .fn()
        .mockResolvedValue(
          courseView({ status: 'draft', visibility: 'private' }),
        ),
    });

    await expect(
      service.findVisible(undefined, 'course-id'),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.findVisible({ ...CREATOR, id: 'other-id' }, 'course-id'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('lets owners preview their unpublished and private courses', async () => {
    const view = courseView({ status: 'draft', visibility: 'private' });
    const service = buildService({
      detail: vi.fn().mockResolvedValue(view),
    });

    const result = await service.findVisible(CREATOR, 'course-id');
    expect(result.viewer).toEqual({
      isOwner: true,
      enrollmentStatus: null,
      canAccessContent: true,
      isPurchasable: false,
      previewAs: null,
    });
  });

  it('grants active enrollees access after the course leaves the public catalog', async () => {
    const service = buildService(
      {
        detail: vi
          .fn()
          .mockResolvedValue(
            courseView({ status: 'archived', visibility: 'private' }),
          ),
      },
      {},
      { statusFor: vi.fn().mockResolvedValue('active') },
    );

    const result = await service.findVisible(
      { ...CREATOR, id: 'learner-id' },
      'course-id',
    );
    expect(result.viewer).toEqual({
      isOwner: false,
      enrollmentStatus: 'active',
      canAccessContent: true,
      isPurchasable: false,
      previewAs: null,
    });
  });

  it('does not let revoked enrollments keep access', async () => {
    const service = buildService(
      {
        detail: vi
          .fn()
          .mockResolvedValue(
            courseView({ status: 'archived', visibility: 'private' }),
          ),
      },
      {},
      { statusFor: vi.fn().mockResolvedValue('revoked') },
    );

    await expect(
      service.findVisible({ ...CREATOR, id: 'learner-id' }, 'course-id'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('returns the canonical not-found code for unknown courses', async () => {
    const service = buildService({
      detail: vi.fn().mockResolvedValue(null),
    });

    await expect(service.findVisible(CREATOR, 'missing')).rejects.toMatchObject(
      {
        response: { code: COURSE_ERRORS.courseNotFound },
      },
    );
  });

  it('scopes the owner list to the caller', async () => {
    const list = vi.fn().mockResolvedValue({ items: [], total: 0 });
    const service = buildService({ list });

    await service.listOwn(CREATOR, { offset: 0, limit: 25 });

    expect(list).toHaveBeenCalledWith({
      offset: 0,
      limit: 25,
      ownerId: CREATOR.id,
    });
  });

  it('delegates the public discovery list to the read service', async () => {
    const listPublic = vi.fn().mockResolvedValue({ items: [], total: 0 });
    const service = buildService({ listPublic });

    await service.listPublic({
      offset: 0,
      limit: 25,
      catalogId: 'catalog-id',
      search: 'nestjs',
      sort: 'publishedAt',
      order: 'asc',
    });

    expect(listPublic).toHaveBeenCalledWith({
      offset: 0,
      limit: 25,
      catalogId: 'catalog-id',
      search: 'nestjs',
      sort: 'publishedAt',
      order: 'asc',
    });
  });

  it('lets only the owner or a superuser manage curriculum', async () => {
    const service = buildService({
      detail: vi.fn().mockResolvedValue(courseView()),
    });

    await expect(
      service.assertCanManage(CREATOR, 'course-id'),
    ).resolves.toBeUndefined();
    await expect(
      service.assertCanManage({ ...CREATOR, id: 'other-id' }, 'course-id'),
    ).rejects.toMatchObject({
      response: { code: COURSE_ERRORS.courseForbidden },
    });
    await expect(
      service.assertCanManage(
        {
          ...CREATOR,
          id: 'admin-id',
          isSuperuser: true,
        },
        'course-id',
      ),
    ).resolves.toBeUndefined();
  });

  it('gives staff full access only with courses:read', async () => {
    const reads = { detail: vi.fn().mockResolvedValue(courseView()) };
    const staff = { ...CREATOR, id: 'staff-id', isStaff: true };

    const withoutRead = await buildService(reads).findVisible(
      staff,
      'course-id',
    );
    expect(withoutRead.viewer?.canAccessContent).toBe(false);
    expect(withoutRead.viewer?.isPurchasable).toBe(true);

    const withRead = await buildService(reads, {}, undefined, [
      'courses:read',
    ]).findVisible(staff, 'course-id');
    expect(withRead.viewer?.canAccessContent).toBe(true);
    expect(withRead.viewer?.isPurchasable).toBe(false);

    const superuser = await buildService(reads).findVisible(
      { ...CREATOR, id: 'root-id', isSuperuser: true },
      'course-id',
    );
    expect(superuser.viewer?.canAccessContent).toBe(true);
  });

  it('reports unknown courses when checking management rights', async () => {
    const service = buildService({
      detail: vi.fn().mockResolvedValue(null),
    });

    await expect(
      service.assertCanManage(CREATOR, 'missing'),
    ).rejects.toMatchObject({
      response: { code: COURSE_ERRORS.courseNotFound },
    });
  });
});
