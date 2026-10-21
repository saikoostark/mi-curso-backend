import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IdentityModule } from '../identity/identity.module.js';
import { Course } from './course.entity.js';
import { CourseCatalog } from './catalogs/course-catalog.entity.js';
import { CoursesController } from './courses.controller.js';
import { CoursesReadService } from './courses-read.service.js';
import { CoursesService } from './courses.service.js';
import { ContentCreatorGuard } from './guards/content-creator.guard.js';

/**
 * The course core: owner-facing CRUD, public visibility rules and the read
 * projection shared with the admin surface.
 *
 * Catalogs are a separate module; course writes validate their ids through the
 * shared `catalogs` table inside the same transaction.
 */
@Module({
  imports: [TypeOrmModule.forFeature([Course, CourseCatalog]), IdentityModule],
  controllers: [CoursesController],
  providers: [CoursesService, CoursesReadService, ContentCreatorGuard],
  exports: [CoursesService, CoursesReadService],
})
export class CoursesModule {}
