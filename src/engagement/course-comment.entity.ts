import {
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
import { Course } from '../courses/course.entity.js';
import { User } from '../identity/users/user.entity.js';

/**
 * One public comment on a course.
 *
 * Course comments are readable by anyone who can read the course (including
 * anonymous visitors of a published public course). Writing one only requires
 * an authenticated account; deleting is limited to the author, the course owner
 * and superusers. The row is hard-deleted with its course or author.
 */
@Entity('course_comments')
@Index('idx_course_comments_course_created_at', [
  'courseId',
  'createdAt',
  'id',
])
@Index('idx_course_comments_author', ['authorId'])
export class CourseComment {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_course_comments',
  })
  id: string;

  @ManyToOne(() => Course, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'courseId',
    foreignKeyConstraintName: 'FK_course_comments_course',
  })
  course: Relation<Course>;

  @Column({ type: 'uuid' })
  courseId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'authorId',
    foreignKeyConstraintName: 'FK_course_comments_author',
  })
  author: Relation<User>;

  @Column({ type: 'uuid' })
  authorId: string;

  @Column({ type: 'text' })
  body: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
