import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { DataSource } from 'typeorm';
import type { AuthenticatedUser } from '../identity/decorators/current-user.decorator.js';
import type { UsersService } from '../identity/users/users.service.js';
import { User } from '../identity/users/user.entity.js';
import type { CourseView } from './course.view.js';
import { CoursesService } from './courses.service.js';
import type { CoursesReadService } from './courses-read.service.js';
import { COURSE_ERRORS } from './courses.error-codes.js';

const CREATOR: AuthenticatedUser = {
  id: 'creator-id',
  isSuperuser: false,
  isContentCreator: true,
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
) {
  return new CoursesService(
    {} as DataSource,
    reads as CoursesReadService,
    users as UsersService,
  );
}

describe('CoursesService', () => {
  it('rejects course creation without the content-creator capability', async () => {
    const service = buildService({});

    await expect(
      service.createForCreator(
        { ...CREATOR, isContentCreator: false },
        { title: 'Course', slug: 'course' },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects an admin-selected owner without the capability', async () => {
    const service = buildService(
      {},
      {
        getById: vi.fn().mockResolvedValue({ isContentCreator: false } as User),
      },
    );

    await expect(
      service.createForAdmin('regular-id', {
        title: 'Course',
        slug: 'course',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('allows anonymous reads only for published public courses', async () => {
    const service = buildService({
      detail: vi.fn().mockResolvedValue(courseView()),
    });

    await expect(service.findVisible(undefined, 'course-id')).resolves.toEqual(
      courseView(),
    );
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

    await expect(service.findVisible(CREATOR, 'course-id')).resolves.toEqual(
      view,
    );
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
});
