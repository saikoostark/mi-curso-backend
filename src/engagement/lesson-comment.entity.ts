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
import { Lesson } from '../courses/curriculum/lesson.entity.js';
import { User } from '../identity/users/user.entity.js';

/**
 * One comment on a lesson.
 *
 * Lesson comments are readable by anyone who can read the lesson's course, but
 * writing one requires an active enrollment in that course (the learner must
 * actually be a student). Deleting is limited to the author, the course owner
 * and superusers. The row is hard-deleted with its lesson or author.
 */
@Entity('lesson_comments')
@Index('idx_lesson_comments_lesson_created_at', [
  'lessonId',
  'createdAt',
  'id',
])
@Index('idx_lesson_comments_author', ['authorId'])
export class LessonComment {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_lesson_comments',
  })
  id: string;

  @ManyToOne(() => Lesson, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'lessonId',
    foreignKeyConstraintName: 'FK_lesson_comments_lesson',
  })
  lesson: Relation<Lesson>;

  @Column({ type: 'uuid' })
  lessonId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'authorId',
    foreignKeyConstraintName: 'FK_lesson_comments_author',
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
