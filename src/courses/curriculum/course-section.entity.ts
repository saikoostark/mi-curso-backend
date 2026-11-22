import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { Course } from '../course.entity.js';

/**
 * One ordered section of a course curriculum.
 *
 * Sections are hard-deleted with their course and cascade to their lessons;
 * there is no soft delete because curriculum is content, not history. The
 * `(courseId, position, id)` index serves ordered reads, and `id` is the
 * deterministic tie-breaker when positions collide during concurrent writes.
 */
@Entity('course_sections')
@Index('idx_course_sections_course_position', ['courseId', 'position', 'id'])
@Check('CHK_course_sections_position', '"position" >= 1')
export class CourseSection {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_course_sections',
  })
  id: string;

  @ManyToOne(() => Course, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'courseId',
    foreignKeyConstraintName: 'FK_course_sections_course',
  })
  course: Relation<Course>;

  @Column({ type: 'uuid' })
  courseId: string;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  /** 1-based sort position within the course. */
  @Column({ type: 'int' })
  position: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
