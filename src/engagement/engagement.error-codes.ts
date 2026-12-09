/**
 * Error codes owned by course/lesson engagement (comments and ratings).
 *
 * Values are part of the public API contract and must remain lowercase
 * snake_case.
 */
export const ENGAGEMENT_ERRORS = {
  commentNotFound: 'comment_not_found',
  commentForbidden: 'comment_forbidden',
  ratingNotFound: 'rating_not_found',
  enrollmentRequired: 'enrollment_required',
  lessonNotFound: 'lesson_not_found',
} as const;

/** Union of the engagement error codes. */
export type EngagementErrorCode =
  (typeof ENGAGEMENT_ERRORS)[keyof typeof ENGAGEMENT_ERRORS];
