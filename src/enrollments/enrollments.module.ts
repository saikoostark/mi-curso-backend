import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IdentityModule } from '../identity/identity.module.js';
import { Course } from '../courses/course.entity.js';
import { Enrollment } from './enrollment.entity.js';
import { EnrollmentsAccessService } from './enrollments-access.service.js';
import { EnrollmentsController } from './enrollments.controller.js';
import { EnrollmentsReadService } from './enrollments-read.service.js';

/**
 * Enrollment domain (low-level).
 *
 * Deliberately has no import of `CoursesModule` — the `Course` entity is
 * registered here only so the read service can resolve page courses through
 * its own repository. `CoursesModule` imports this module for entitlement
 * checks, never the other way around, keeping the module graph acyclic.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([Enrollment, Course]),
    IdentityModule,
  ],
  controllers: [EnrollmentsController],
  providers: [EnrollmentsAccessService, EnrollmentsReadService],
  exports: [EnrollmentsAccessService, EnrollmentsReadService],
})
export class EnrollmentsModule {}
