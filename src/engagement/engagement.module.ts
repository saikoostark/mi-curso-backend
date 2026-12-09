import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CourseSection } from '../courses/curriculum/course-section.entity.js';
import { Lesson } from '../courses/curriculum/lesson.entity.js';
import { CoursesModule } from '../courses/courses.module.js';
import { EnrollmentsModule } from '../enrollments/enrollments.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { CourseComment } from './course-comment.entity.js';
import { CourseRating } from './course-rating.entity.js';
import { EngagementController } from './engagement.controller.js';
import { EngagementService } from './engagement.service.js';
import { LessonComment } from './lesson-comment.entity.js';

/**
 * Course and lesson engagement: public comments plus learner star ratings.
 *
 * Imports `CoursesModule` for the shared visibility rules and
 * `EnrollmentsModule` for the "must be a student" checks. Nothing imports this
 * module back, so the module graph stays acyclic.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      CourseComment,
      LessonComment,
      CourseRating,
      Lesson,
      CourseSection,
    ]),
    IdentityModule,
    CoursesModule,
    EnrollmentsModule,
  ],
  controllers: [EngagementController],
  providers: [EngagementService],
  exports: [EngagementService],
})
export class EngagementModule {}
