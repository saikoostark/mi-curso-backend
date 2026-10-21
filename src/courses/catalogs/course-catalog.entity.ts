import { Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import type { Relation } from 'typeorm';
import { Course } from '../course.entity.js';
import { Catalog } from './catalog.entity.js';

/**
 * Explicit join row between a course and a catalog node.
 *
 * The composite primary key prevents duplicate links. The reverse index serves
 * catalog deletion checks and future catalog-filtered discovery. A hard course
 * delete cascades its links; catalog deletion is restricted so the service can
 * explain the conflict.
 */
@Entity('course_catalogs')
@Index('idx_course_catalogs_catalog_id', ['catalogId'])
export class CourseCatalog {
  @PrimaryColumn({ type: 'uuid' })
  courseId: string;

  @PrimaryColumn({ type: 'uuid' })
  catalogId: string;

  @ManyToOne(() => Course, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'courseId',
    foreignKeyConstraintName: 'FK_course_catalogs_course',
  })
  course: Relation<Course>;

  @ManyToOne(() => Catalog, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'catalogId',
    foreignKeyConstraintName: 'FK_course_catalogs_catalog',
  })
  catalog: Relation<Catalog>;
}
