import { Injectable, NotFoundException } from '@nestjs/common';
import type { CourseView } from '../../courses/course.view.js';
import { COURSE_ERRORS } from '../../courses/courses.error-codes.js';
import { CoursesService } from '../../courses/courses.service.js';
import type {
  CourseListOptions,
  CoursePage,
} from '../../courses/courses-read.service.js';
import { CoursesReadService } from '../../courses/courses-read.service.js';
import type {
  CreateCourseInput,
  UpdateCourseInput,
} from '../../courses/courses.service.js';

/** Admin create payload: course fields plus the selected owner. */
export interface AdminCreateCourseInput extends CreateCourseInput {
  ownerId: string;
}

/**
 * Administrative course use cases.
 *
 * Capability guards authorize the routes; this service delegates lifecycle
 * rules to the domain service and adds the admin-shaped read/not-found helpers.
 */
@Injectable()
export class AdminCoursesService {
  constructor(
    private readonly courses: CoursesService,
    private readonly reads: CoursesReadService,
  ) {}

  /** @param options - Filters and paging. @returns The course page. */
  list(options: CourseListOptions): Promise<CoursePage> {
    return this.reads.list(options);
  }

  /**
   * Reads any active course.
   *
   * @param id - Course id.
   * @returns The course view.
   * @throws NotFoundException when no active course exists.
   */
  async detail(id: string): Promise<CourseView> {
    const course = await this.reads.detail(id);
    if (!course) {
      throw new NotFoundException({
        code: COURSE_ERRORS.courseNotFound,
        message: 'Course not found.',
      });
    }
    return course;
  }

  /** @param input - Course fields and owner. @returns The created course. */
  create(input: AdminCreateCourseInput): Promise<CourseView> {
    return this.courses.createForAdmin(input.ownerId, input);
  }

  /** @param id - Course id. @param input - Fields to change. */
  update(id: string, input: UpdateCourseInput): Promise<CourseView> {
    return this.courses.updateAny(id, input);
  }

  /** @param id - Course id. */
  remove(id: string): Promise<void> {
    return this.courses.removeAny(id);
  }
}
