import { ApiProperty } from '@nestjs/swagger';
import type { CourseComment } from '../course-comment.entity.js';
import type { LessonComment } from '../lesson-comment.entity.js';
import type { CourseRating } from '../course-rating.entity.js';

/** Public author summary attached to a comment. */
export class CommentAuthorView {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'janedoe' })
  username: string;

  @ApiProperty({ type: String, nullable: true, example: 'Jane' })
  firstName: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'Doe' })
  lastName: string | null;

  @ApiProperty({ type: String, nullable: true, example: null })
  avatarUrl: string | null;
}

/** One course comment. */
export class CourseCommentView {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ format: 'uuid' })
  courseId: string;

  @ApiProperty({ format: 'uuid' })
  authorId: string;

  @ApiProperty({ type: CommentAuthorView })
  author: CommentAuthorView;

  @ApiProperty({ example: 'Great course!' })
  body: string;

  @ApiProperty({ format: 'date-time' })
  createdAt: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt: string;
}

/** One lesson comment. */
export class LessonCommentView {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ format: 'uuid' })
  lessonId: string;

  @ApiProperty({ format: 'uuid' })
  authorId: string;

  @ApiProperty({ type: CommentAuthorView })
  author: CommentAuthorView;

  @ApiProperty({ example: 'Could you explain the last step again?' })
  body: string;

  @ApiProperty({ format: 'date-time' })
  createdAt: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt: string;
}

/** The caller's own rating, when one exists. */
export class MyRatingView {
  @ApiProperty({ minimum: 1, maximum: 5, example: 5 })
  rating: number;

  @ApiProperty({ format: 'date-time' })
  createdAt: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt: string;
}

/** Aggregate rating state for one course. */
export class RatingSummaryView {
  @ApiProperty({ format: 'uuid' })
  courseId: string;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 4.5,
    description: 'Mean stars, rounded to two decimals; null when unrated.',
  })
  averageRating: number | null;

  @ApiProperty({ example: 12 })
  ratingCount: number;

  @ApiProperty({
    example: { 1: 0, 2: 1, 3: 2, 4: 4, 5: 5 },
    description: 'How many ratings gave each star value.',
  })
  distribution: Record<string, number>;

  @ApiProperty({
    type: MyRatingView,
    nullable: true,
    description: "The caller's rating; null when anonymous or not rated.",
  })
  mine: MyRatingView | null;
}

/** Raw joined row for a course comment. */
export interface CourseCommentRow {
  id: string;
  courseId: string;
  authorId: string;
  body: string;
  createdAt: Date | string;
  updatedAt: Date | string;
  authorUsername: string;
  authorFirstName: string | null;
  authorLastName: string | null;
  authorAvatarUrl: string | null;
}

/** Raw joined row for a lesson comment. */
export interface LessonCommentRow {
  id: string;
  lessonId: string;
  authorId: string;
  body: string;
  createdAt: Date | string;
  updatedAt: Date | string;
  authorUsername: string;
  authorFirstName: string | null;
  authorLastName: string | null;
  authorAvatarUrl: string | null;
}

/** Maps a joined course-comment row to its public view. */
export function toCourseCommentView(row: CourseCommentRow): CourseCommentView {
  return {
    id: row.id,
    courseId: row.courseId,
    authorId: row.authorId,
    author: {
      id: row.authorId,
      username: row.authorUsername,
      firstName: row.authorFirstName,
      lastName: row.authorLastName,
      avatarUrl: row.authorAvatarUrl,
    },
    body: row.body,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

/** Maps a joined lesson-comment row to its public view. */
export function toLessonCommentView(row: LessonCommentRow): LessonCommentView {
  return {
    id: row.id,
    lessonId: row.lessonId,
    authorId: row.authorId,
    author: {
      id: row.authorId,
      username: row.authorUsername,
      firstName: row.authorFirstName,
      lastName: row.authorLastName,
      avatarUrl: row.authorAvatarUrl,
    },
    body: row.body,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

/** Maps a stored rating to the caller's view. */
export function toMyRatingView(rating: CourseRating): MyRatingView {
  return {
    rating: rating.rating,
    createdAt: rating.createdAt.toISOString(),
    updatedAt: rating.updatedAt.toISOString(),
  };
}

/** Entity aliases kept for documentation references. */
export type { CourseComment, LessonComment };
