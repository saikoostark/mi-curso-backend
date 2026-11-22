import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { CourseSection } from './course-section.entity.js';
import type { CurriculumView, LessonAccessContext } from './curriculum.view.js';
import { toCurriculumView } from './curriculum.view.js';
import { Lesson } from './lesson.entity.js';

/**
 * Read side for course curricula.
 *
 * Sections and lessons are loaded in two queries per course (never one per
 * section) using the `(scope, position, id)` indexes, so ordering stays stable
 * even while positions collide during concurrent writes.
 */
@Injectable()
export class CurriculumReadService {
  constructor(
    @InjectRepository(CourseSection)
    private readonly sections: Repository<CourseSection>,
    @InjectRepository(Lesson)
    private readonly lessons: Repository<Lesson>,
  ) {}

  /**
   * Loads the ordered curriculum of one course.
   *
   * @param courseId - Course id.
   * @param access - Caller access context resolved from the course viewer state.
   * @returns The curriculum view.
   */
  async curriculum(
    courseId: string,
    access: LessonAccessContext,
  ): Promise<CurriculumView> {
    const sections = await this.sections.find({
      where: { courseId },
      order: { position: 'ASC', id: 'ASC' },
    });

    const sectionIds = sections.map((section) => section.id);
    const lessons =
      sectionIds.length === 0
        ? []
        : await this.lessons.find({
            where: { sectionId: In(sectionIds) },
            order: { position: 'ASC', id: 'ASC' },
          });

    const lessonsBySection = new Map<string, Lesson[]>();
    for (const lesson of lessons) {
      const group = lessonsBySection.get(lesson.sectionId) ?? [];
      group.push(lesson);
      lessonsBySection.set(lesson.sectionId, group);
    }

    return toCurriculumView(courseId, sections, lessonsBySection, access);
  }
}
