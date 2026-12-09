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
import { Course } from '../courses/course.entity.js';
import { User } from '../identity/users/user.entity.js';

/** Lowest accepted star rating. */
export const MIN_RATING = 1;

/** Highest accepted star rating. */
export const MAX_RATING = 5;

/**
 * One learner's star rating of one course.
 *
 * A `(courseId, userId)` pair exists at most once: rating again updates the
 * same row, so the average never counts one learner twice. Only actively
 * enrolled learners may rate (the owner cannot rate their own course).
 */
@Entity('course_ratings')
@Index('uq_course_ratings_course_user', ['courseId', 'userId'], {
  unique: true,
})
@Index('idx_course_ratings_course', ['courseId'])
@Check(
  'CHK_course_ratings_value',
  `"rating" >= ${MIN_RATING} AND "rating" <= ${MAX_RATING}`,
)
export class CourseRating {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_course_ratings',
  })
  id: string;

  @ManyToOne(() => Course, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'courseId',
    foreignKeyConstraintName: 'FK_course_ratings_course',
  })
  course: Relation<Course>;

  @Column({ type: 'uuid' })
  courseId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'userId',
    foreignKeyConstraintName: 'FK_course_ratings_user',
  })
  user: Relation<User>;

  @Column({ type: 'uuid' })
  userId: string;

  @Column({ type: 'int' })
  rating: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
