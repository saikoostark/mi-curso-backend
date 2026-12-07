import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { MediaAsset } from '../../media/media.entity.js';
import { CourseSection } from './course-section.entity.js';
import type { CurriculumView, LessonAccessContext } from './curriculum.view.js';
import { toCurriculumView } from './curriculum.view.js';
import { LessonAttachment } from './lesson-attachment.entity.js';
import { Lesson } from './lesson.entity.js';

/**
 * Read side for course curricula.
 *
 * Sections, lessons, their attachments and the referenced media assets are
 * loaded in a fixed number of queries per course (never one per lesson) using
 * the `(scope, position, id)` indexes, so ordering stays stable even while
 * positions collide during concurrent writes.
 */
@Injectable()
export class CurriculumReadService {
  constructor(
    @InjectRepository(CourseSection)
    private readonly sections: Repository<CourseSection>,
    @InjectRepository(Lesson)
    private readonly lessons: Repository<Lesson>,
    @InjectRepository(LessonAttachment)
    private readonly attachments: Repository<LessonAttachment>,
    @InjectRepository(MediaAsset)
    private readonly assets: Repository<MediaAsset>,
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

    const lessonIds = lessons.map((lesson) => lesson.id);
    const attachments =
      lessonIds.length === 0
        ? []
        : await this.attachments.find({
            where: { lessonId: In(lessonIds) },
            order: { createdAt: 'ASC', id: 'ASC' },
          });

    const assetIds = new Set<string>();
    for (const attachment of attachments) {
      assetIds.add(attachment.mediaAssetId);
    }
    for (const lesson of lessons) {
      if (lesson.videoAssetId) {
        assetIds.add(lesson.videoAssetId);
      }
    }

    const assetRows =
      assetIds.size === 0
        ? []
        : await this.assets.findBy({ id: In([...assetIds]) });
    const assets = new Map(assetRows.map((asset) => [asset.id, asset]));

    const lessonsBySection = new Map<string, Lesson[]>();
    for (const lesson of lessons) {
      const group = lessonsBySection.get(lesson.sectionId) ?? [];
      group.push(lesson);
      lessonsBySection.set(lesson.sectionId, group);
    }

    const attachmentsByLesson = new Map<string, LessonAttachment[]>();
    for (const attachment of attachments) {
      const group = attachmentsByLesson.get(attachment.lessonId) ?? [];
      group.push(attachment);
      attachmentsByLesson.set(attachment.lessonId, group);
    }

    return toCurriculumView(
      courseId,
      sections,
      lessonsBySection,
      access,
      attachmentsByLesson,
      assets,
    );
  }
}
