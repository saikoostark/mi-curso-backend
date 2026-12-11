import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import type { AuthenticatedUser } from '../../identity/decorators/current-user.decorator.js';
import type { CourseView } from '../course.view.js';
import { COURSE_ERRORS } from '../courses.error-codes.js';
import type { CoursesService } from '../courses.service.js';
import type { CurriculumReadService } from './curriculum-read.service.js';
import { CURRICULUM_ERRORS } from './curriculum.error-codes.js';
import { CurriculumService } from './curriculum.service.js';
import type { CurriculumView } from './curriculum.view.js';

const OWNER: AuthenticatedUser = {
  id: 'owner-id',
  isSuperuser: false,
  jti: 'jti',
  accessExpiresAtMs: Date.now() + 60_000,
};

const OUTSIDER: AuthenticatedUser = {
  ...OWNER,
  id: 'outsider-id',
};

/** Minimal course view for curriculum visibility tests. */
function courseView(partial: Partial<CourseView> = {}): CourseView {
  return {
    id: 'course-id',
    ownerId: OWNER.id,
    owner: {
      id: OWNER.id,
      username: 'owner',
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

/** The empty curriculum returned by the mocked read service. */
const EMPTY_CURRICULUM: CurriculumView = {
  courseId: 'course-id',
  sections: [],
  totalLessons: 0,
  totalDurationSeconds: 0,
};

/** Builds the service with mocked collaborators; write SQL is e2e-tested. */
function buildService(
  courses: Partial<CoursesService>,
  reads: Partial<CurriculumReadService>,
): CurriculumService {
  return new CurriculumService(
    {} as DataSource,
    {
      isOversight: async (actor?: AuthenticatedUser) =>
        Boolean(actor?.isSuperuser),
      ...courses,
    } as CoursesService,
    reads as CurriculumReadService,
  );
}

describe('CurriculumService', () => {
  it('hides lesson content from anonymous readers', async () => {
    const read = vi.fn().mockResolvedValue(EMPTY_CURRICULUM);
    const service = buildService(
      {
        findVisible: vi.fn().mockResolvedValue(
          courseView({
            viewer: {
              isOwner: false,
              enrollmentStatus: null,
              canAccessContent: false,
              isPurchasable: true,
            },
          }),
        ),
      },
      { curriculum: read },
    );

    await expect(service.curriculum(undefined, 'course-id')).resolves.toEqual(
      EMPTY_CURRICULUM,
    );
    expect(read).toHaveBeenCalledWith('course-id', {
      isManager: false,
      canViewContent: false,
      isPaid: false,
    });
  });

  it('reveals lesson content to the owner and to superusers', async () => {
    const read = vi.fn().mockResolvedValue(EMPTY_CURRICULUM);
    const service = buildService(
      {
        findVisible: vi
          .fn()
          .mockImplementation(async (_actor: unknown, id: string) =>
            courseView({
              id,
              viewer: {
                isOwner: true,
                enrollmentStatus: null,
                canAccessContent: true,
                isPurchasable: false,
              },
            }),
          ),
      },
      { curriculum: read },
    );

    await service.curriculum(OWNER, 'course-id');
    await service.curriculum(
      { ...OWNER, id: 'admin-id', isSuperuser: true },
      'course-id',
    );

    expect(read).toHaveBeenNthCalledWith(1, 'course-id', {
      isManager: true,
      canViewContent: true,
      isPaid: false,
    });
    expect(read).toHaveBeenNthCalledWith(2, 'course-id', {
      isManager: true,
      canViewContent: true,
      isPaid: false,
    });
  });

  it('grants enrolled viewers content access on a paid course', async () => {
    const read = vi.fn().mockResolvedValue(EMPTY_CURRICULUM);
    const service = buildService(
      {
        findVisible: vi.fn().mockResolvedValue(
          courseView({
            priceCents: 4900,
            viewer: {
              isOwner: false,
              enrollmentStatus: 'active',
              canAccessContent: true,
              isPurchasable: false,
            },
          }),
        ),
      },
      { curriculum: read },
    );

    await service.curriculum(OUTSIDER, 'course-id');

    expect(read).toHaveBeenCalledWith('course-id', {
      isManager: false,
      canViewContent: true,
      isPaid: true,
    });
  });

  it('hides lesson content from other authenticated users', async () => {
    const read = vi.fn().mockResolvedValue(EMPTY_CURRICULUM);
    const service = buildService(
      {
        findVisible: vi.fn().mockResolvedValue(
          courseView({
            viewer: {
              isOwner: false,
              enrollmentStatus: null,
              canAccessContent: false,
              isPurchasable: true,
            },
          }),
        ),
      },
      { curriculum: read },
    );

    await service.curriculum(OUTSIDER, 'course-id');

    expect(read).toHaveBeenCalledWith('course-id', {
      isManager: false,
      canViewContent: false,
      isPaid: false,
    });
  });

  it('propagates the course visibility error instead of reading', async () => {
    const read = vi.fn();
    const service = buildService(
      {
        findVisible: vi
          .fn()
          .mockRejectedValue(new NotFoundException({ code: 'hidden' })),
      },
      { curriculum: read },
    );

    await expect(
      service.curriculum(undefined, 'course-id'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(read).not.toHaveBeenCalled();
  });

  it('refuses curriculum writes for non-owners before touching the database', async () => {
    const service = buildService(
      {
        assertCanManage: vi.fn().mockRejectedValue(
          new ForbiddenException({
            code: COURSE_ERRORS.courseForbidden,
            message: 'Only the course owner can perform this action.',
          }),
        ),
      },
      {},
    );

    await expect(
      service.createSection(OUTSIDER, 'course-id', { title: 'Blocked' }),
    ).rejects.toMatchObject({
      response: { code: COURSE_ERRORS.courseForbidden },
    });
  });

  it('reports unknown courses on curriculum writes', async () => {
    const service = buildService(
      {
        assertCanManage: vi.fn().mockRejectedValue(
          new NotFoundException({
            code: COURSE_ERRORS.courseNotFound,
            message: 'Course not found.',
          }),
        ),
      },
      {},
    );

    await expect(
      service.deleteLesson(OWNER, 'course-id', 'section-id', 'lesson-id'),
    ).rejects.toMatchObject({
      response: { code: COURSE_ERRORS.courseNotFound },
    });
  });

  it('owns its section and lesson error codes', () => {
    expect(CURRICULUM_ERRORS.sectionNotFound).toBe('section_not_found');
    expect(CURRICULUM_ERRORS.lessonNotFound).toBe('lesson_not_found');
    expect(CURRICULUM_ERRORS.orderMismatch).toBe('curriculum_order_mismatch');
  });
});
