import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EnrollmentsModule } from '../enrollments/enrollments.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { MediaAsset } from '../media/media.entity.js';
import { Course } from './course.entity.js';
import { CourseCatalog } from './catalogs/course-catalog.entity.js';
import { CoursesController } from './courses.controller.js';
import { CoursesReadService } from './courses-read.service.js';
import { CoursesService } from './courses.service.js';
import { CourseSection } from './curriculum/course-section.entity.js';
import { CurriculumController } from './curriculum/curriculum.controller.js';
import { CurriculumReadService } from './curriculum/curriculum-read.service.js';
import { CurriculumService } from './curriculum/curriculum.service.js';
import { LessonAttachment } from './curriculum/lesson-attachment.entity.js';
import { Lesson } from './curriculum/lesson.entity.js';

/**
 * The course core: owner-facing CRUD, public visibility rules and the read
 * projection shared with the admin surface.
 *
 * The curriculum slice (ordered sections and lessons) lives under
 * `curriculum/` but shares this module because it depends on the course
 * ownership rules. Catalogs are a separate module; course writes validate
 * their ids through the shared `catalogs` table inside the same transaction.
 * Entitlement lookups come from `EnrollmentsModule`, which never imports this
 * one back.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Course,
      CourseCatalog,
      CourseSection,
      Lesson,
      LessonAttachment,
      MediaAsset,
    ]),
    IdentityModule,
    EnrollmentsModule,
  ],
  controllers: [CoursesController, CurriculumController],
  providers: [
    CoursesService,
    CoursesReadService,
    CurriculumService,
    CurriculumReadService,
  ],
  exports: [CoursesService, CoursesReadService, CurriculumService],
})
export class CoursesModule {}
