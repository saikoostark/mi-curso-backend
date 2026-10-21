import { Module } from '@nestjs/common';
import { IdentityModule } from '../../identity/identity.module.js';
import { CoursesModule } from '../../courses/courses.module.js';
import { AdminCoursesController } from './admin-courses.controller.js';
import { AdminCoursesService } from './admin-courses.service.js';
import {
  CanCreateCourses,
  CanDeleteCourses,
  CanReadCourses,
  CanUpdateCourses,
} from './courses.guards.js';

/**
 * Administrative course routes and their capability guards.
 *
 * `CoursesModule` owns the lifecycle rules; this module only composes the admin
 * controller with identity guards and the management service.
 */
@Module({
  imports: [IdentityModule, CoursesModule],
  controllers: [AdminCoursesController],
  providers: [
    AdminCoursesService,
    CanCreateCourses,
    CanReadCourses,
    CanUpdateCourses,
    CanDeleteCourses,
  ],
})
export class AdminCoursesModule {}
