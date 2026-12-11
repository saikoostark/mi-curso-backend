import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import type { EntityManager } from 'typeorm';
import { uniqueViolationConstraint } from '../database/unique-violation.js';
import { EnrollmentsAccessService } from '../enrollments/enrollments-access.service.js';
import { AttributesService } from '../identity/attributes/attributes.service.js';
import type { AuthenticatedUser } from '../identity/decorators/current-user.decorator.js';
import { UsersService } from '../identity/users/users.service.js';
import { Catalog } from './catalogs/catalog.entity.js';
import { CATALOG_ERRORS } from './catalogs/catalogs.error-codes.js';
import { CourseCatalog } from './catalogs/course-catalog.entity.js';
import { COURSES_ATTRIBUTES } from './courses.attributes.js';
import type { CourseStatus, CourseVisibility } from './course.entity.js';
import { Course } from './course.entity.js';
import type { CourseView } from './course.view.js';
import { COURSE_ERRORS } from './courses.error-codes.js';
import { CoursesReadService } from './courses-read.service.js';
import type {
  CourseListOptions,
  CoursePage,
  PublicCourseListOptions,
} from './courses-read.service.js';

/** Fields accepted when creating a course. */
export interface CreateCourseInput {
  title: string;
  slug: string;
  description?: string | null;
  coverImageUrl?: string | null;
  priceCents?: number;
  visibility?: CourseVisibility;
  catalogIds?: string[];
}

/** Mutable course fields; `undefined` leaves a field untouched. */
export interface UpdateCourseInput {
  title?: string;
  slug?: string;
  description?: string | null;
  coverImageUrl?: string | null;
  priceCents?: number;
  visibility?: CourseVisibility;
  status?: CourseStatus;
  catalogIds?: string[];
}

/**
 * Course write use cases.
 *
 * Self-service writes are open to any authenticated caller; ownership is
 * enforced per course (owner or superuser). Administrative writes are
 * authorized by concrete capability guards in the admin module and
 * intentionally bypass ownership. One owner owns 100% of a course;
 * collaborator authors arrive in a later phase.
 */
@Injectable()
export class CoursesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly reads: CoursesReadService,
    private readonly users: UsersService,
    private readonly enrollments: EnrollmentsAccessService,
    private readonly attributes: AttributesService,
  ) {}

  /**
   * Whether the caller oversees every course: the superuser, or staff holding
   * `courses:read`.
   *
   * Oversight grants full content access (every lesson unlocked) and the
   * owner-only preview switch, without being enrolled. Staff without
   * `courses:read` are treated like any other reader.
   *
   * @param actor - Optional authenticated caller.
   * @returns True when the caller may inspect any course in full.
   */
  async isOversight(actor: AuthenticatedUser | undefined): Promise<boolean> {
    if (!actor) {
      return false;
    }
    if (actor.isSuperuser) {
      return true;
    }
    if (!actor.isStaff) {
      return false;
    }
    return this.attributes.hasAll(actor.id, [COURSES_ATTRIBUTES.read.key]);
  }

  /**
   * Creates a draft owned by the caller.
   *
   * @param actor - Authenticated caller (the draft is owned by them).
   * @param input - Course fields.
   * @returns The created course.
   */
  async createForOwner(
    actor: AuthenticatedUser,
    input: CreateCourseInput,
  ): Promise<CourseView> {
    return this.create(actor.id, input);
  }

  /**
   * Creates a draft owned by a chosen account.
   *
   * @param ownerId - Target account id.
   * @param input - Course fields.
   * @returns The created course.
   * @throws NotFoundException when the owner does not exist.
   */
  async createForAdmin(
    ownerId: string,
    input: CreateCourseInput,
  ): Promise<CourseView> {
    const owner = await this.users.getById(ownerId);
    return this.create(owner.id, input);
  }

  /**
   * Updates a course owned by the caller.
   *
   * @param actor - Authenticated caller.
   * @param id - Course id.
   * @param input - Fields to change.
   * @returns The updated course.
   */
  updateOwn(
    actor: AuthenticatedUser,
    id: string,
    input: UpdateCourseInput,
  ): Promise<CourseView> {
    return this.update(id, input, actor);
  }

  /**
   * Lists the caller's courses, including drafts, private and archived rows.
   *
   * @param actor - Authenticated caller.
   * @param options - Filters and paging.
   * @returns The page and total count.
   */
  listOwn(
    actor: AuthenticatedUser,
    options: Omit<CourseListOptions, 'ownerId'>,
  ): Promise<CoursePage> {
    return this.reads.list({ ...options, ownerId: actor.id });
  }

  /**
   * Lists published public courses for anonymous discovery.
   *
   * @param options - Filters and paging.
   * @returns The page and total count.
   */
  listPublic(options: PublicCourseListOptions): Promise<CoursePage> {
    return this.reads.listPublic(options);
  }

  /**
   * Updates any course through the administrative surface.
   *
   * @param id - Course id.
   * @param input - Fields to change.
   * @returns The updated course.
   */
  updateAny(id: string, input: UpdateCourseInput): Promise<CourseView> {
    return this.update(id, input);
  }

  /**
   * Soft-deletes a course owned by the caller.
   *
   * @param actor - Authenticated caller.
   * @param id - Course id.
   */
  removeOwn(actor: AuthenticatedUser, id: string): Promise<void> {
    return this.remove(id, actor);
  }

  /**
   * Soft-deletes any course through the administrative surface.
   *
   * @param id - Course id.
   */
  removeAny(id: string): Promise<void> {
    return this.remove(id);
  }

  /**
   * Reads a course with public visibility rules and attaches the caller's
   * viewer state.
   *
   * Published public courses are anonymous. Owners and superusers can preview
   * their draft, archived and private courses. Active enrollees keep access to
   * a course even after it goes private, archived or back to draft, because
   * they already obtained it. Everyone else gets a 404 rather than learning
   * whether the id exists.
   *
   * @param actor - Optional authenticated caller.
   * @param id - Course id.
   * @returns The visible course, with `viewer` populated.
   */
  async findVisible(
    actor: AuthenticatedUser | undefined,
    id: string,
    viewAs?: 'anonymous' | 'student',
  ): Promise<CourseView> {
    const course = await this.reads.detail(id);
    if (!course) {
      throw notFound();
    }

    const isOwner = actor !== undefined && actor.id === course.ownerId;
    const isOversight = await this.isOversight(actor);
    const isManager = isOwner || isOversight;
    const enrollment = actor
      ? await this.enrollments.statusFor(actor.id, course.id)
      : null;
    const isPubliclyReadable =
      course.status === 'published' && course.visibility === 'public';

    if (!isPubliclyReadable && !isManager && enrollment !== 'active') {
      throw notFound();
    }

    // Only an owner or admin may ask the API to pretend they are a learner.
    if (viewAs !== undefined && actor !== undefined && isManager) {
      course.viewer = {
        isOwner: false,
        enrollmentStatus: viewAs === 'student' ? 'active' : null,
        canAccessContent: viewAs === 'student',
        isPurchasable: false,
        previewAs: viewAs,
      };
      return course;
    }

    course.viewer = {
      isOwner,
      enrollmentStatus: enrollment,
      canAccessContent: isManager || enrollment === 'active',
      isPurchasable:
        isPubliclyReadable && !isOwner && !isManager && enrollment !== 'active',
      previewAs: null,
    };
    return course;
  }

  /**
   * Ensures the caller may manage the course's content.
   *
   * Used by slices that own child content (curriculum) and therefore cannot see
   * the loaded course row. Course existence and visibility are resolved first,
   * then ownership (or the superuser bypass) is enforced.
   *
   * @param actor - Authenticated caller.
   * @param id - Course id.
   * @throws NotFoundException when no active course exists.
   * @throws ForbiddenException when the caller is neither the owner nor a superuser.
   */
  async assertCanManage(actor: AuthenticatedUser, id: string): Promise<void> {
    const course = await this.reads.detail(id);
    if (!course) {
      throw notFound();
    }

    this.assertOwnerId(actor, course.ownerId);
  }

  /**
   * Creates a draft after validating every catalog reference inside the same
   * transaction.
   *
   * @param ownerId - Account that owns the course.
   * @param input - Course fields.
   * @returns The created course view.
   */
  private async create(
    ownerId: string,
    input: CreateCourseInput,
  ): Promise<CourseView> {
    const catalogIds = uniqueIds(input.catalogIds ?? []);

    try {
      const course = await this.dataSource.transaction(async (manager) => {
        await this.assertCatalogs(manager, catalogIds);
        const repository = manager.getRepository(Course);
        const saved = await repository.save(
          repository.create({
            ownerId,
            title: input.title,
            slug: input.slug,
            description: input.description ?? null,
            coverImageUrl: input.coverImageUrl ?? null,
            priceCents: input.priceCents ?? 0,
            visibility: input.visibility ?? 'public',
            status: 'draft',
            enrollmentCount: 0,
            publishedAt: null,
          }),
        );

        if (catalogIds.length > 0) {
          await manager.getRepository(CourseCatalog).insert(
            catalogIds.map((catalogId) => ({
              courseId: saved.id,
              catalogId,
            })),
          );
        }

        return saved;
      });

      return this.viewOrThrow(course.id);
    } catch (error) {
      throw translateUniqueSlug(error);
    }
  }

  /**
   * Applies an update transactionally.
   *
   * @param id - Course id.
   * @param input - Fields to change.
   * @param actor - When present, enforce ownership.
   * @returns The updated course view.
   */
  private async update(
    id: string,
    input: UpdateCourseInput,
    actor?: AuthenticatedUser,
  ): Promise<CourseView> {
    try {
      await this.dataSource.transaction(async (manager) => {
        const repository = manager.getRepository(Course);
        const course = await repository.findOne({
          where: { id },
          lock: { mode: 'pessimistic_write' },
        });
        if (!course) {
          throw notFound();
        }
        if (actor) {
          this.assertOwnerId(actor, course.ownerId);
        }

        if (input.title !== undefined) {
          course.title = input.title;
        }
        if (input.slug !== undefined) {
          course.slug = input.slug;
        }
        if (input.description !== undefined) {
          course.description = input.description;
        }
        if (input.coverImageUrl !== undefined) {
          course.coverImageUrl = input.coverImageUrl;
        }
        if (input.priceCents !== undefined) {
          course.priceCents = input.priceCents;
        }
        if (input.visibility !== undefined) {
          course.visibility = input.visibility;
        }
        if (input.status !== undefined) {
          if (input.status === 'published' && course.status !== 'published') {
            course.publishedAt = new Date();
          }
          course.status = input.status;
        }

        let catalogIds: string[] | undefined;
        if (input.catalogIds !== undefined) {
          catalogIds = uniqueIds(input.catalogIds);
          await this.assertCatalogs(manager, catalogIds);
        }

        await repository.save(course);

        if (catalogIds !== undefined) {
          const links = manager.getRepository(CourseCatalog);
          await links.delete({ courseId: id });
          if (catalogIds.length > 0) {
            await links.insert(
              catalogIds.map((catalogId) => ({
                courseId: id,
                catalogId,
              })),
            );
          }
        }
      });

      return this.viewOrThrow(id);
    } catch (error) {
      throw translateUniqueSlug(error);
    }
  }

  /**
   * Soft-deletes a course, optionally enforcing owner-only access.
   *
   * @param id - Course id.
   * @param actor - When present, enforce ownership.
   */
  private async remove(id: string, actor?: AuthenticatedUser): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(Course);
      const course = await repository.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!course) {
        throw notFound();
      }
      if (actor) {
        this.assertOwnerId(actor, course.ownerId);
      }

      // Catalog links are content, not financial history. A soft-deleted course
      // cannot be restored in this phase, and retaining links would keep an
      // otherwise-unused catalog permanently undeletable.
      await manager.getRepository(CourseCatalog).delete({ courseId: id });
      await repository.softDelete({ id });
    });
  }

  /**
   * Ensures every catalog id exists within the current transaction.
   *
   * @param manager - Transaction manager.
   * @param ids - Unique catalog ids.
   */
  private async assertCatalogs(
    manager: EntityManager,
    ids: string[],
  ): Promise<void> {
    if (ids.length === 0) {
      return;
    }

    const found = await manager.getRepository(Catalog).findBy({
      id: In(ids),
    });
    if (found.length === ids.length) {
      return;
    }

    const foundIds = new Set(found.map((catalog) => catalog.id));
    const missing = ids.filter((catalogId) => !foundIds.has(catalogId));
    throw new BadRequestException({
      code: CATALOG_ERRORS.catalogNotFound,
      message: 'One or more catalogs do not exist.',
      missing,
    });
  }

  /**
   * Reloads a course after a write.
   *
   * @param id - Course id.
   * @returns The course view.
   */
  private async viewOrThrow(id: string): Promise<CourseView> {
    const view = await this.reads.detail(id);
    if (!view) {
      // Only reachable if the row disappeared between the write and the read.
      throw notFound();
    }
    return view;
  }

  /**
   * Throws the owner-only domain error when the actor is not allowed.
   *
   * @param actor - Authenticated caller.
   * @param ownerId - Course owner id.
   */
  private assertOwnerId(actor: AuthenticatedUser, ownerId: string): void {
    if (actor.id !== ownerId && !actor.isSuperuser) {
      throw new ForbiddenException({
        code: COURSE_ERRORS.courseForbidden,
        message: 'Only the course owner can perform this action.',
      });
    }
  }
}

/** Builds the canonical course-not-found exception. */
function notFound(): NotFoundException {
  return new NotFoundException({
    code: COURSE_ERRORS.courseNotFound,
    message: 'Course not found.',
  });
}

/** Deduplicates catalog ids while preserving the caller's order. */
function uniqueIds(ids: string[]): string[] {
  return [...new Set(ids)];
}

/**
 * Translates a race-safe slug unique violation into the domain conflict.
 *
 * @param error - Error thrown by the transaction.
 * @returns The original error when it is not a slug conflict.
 * @throws ConflictException when the active slug is taken.
 */
function translateUniqueSlug(error: unknown): never {
  if (uniqueViolationConstraint(error) === 'uq_courses_slug_active') {
    throw new ConflictException({
      code: COURSE_ERRORS.courseSlugTaken,
      message: 'A course with that slug already exists.',
    });
  }
  throw error;
}
