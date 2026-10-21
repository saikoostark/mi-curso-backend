/**
 * Error codes owned by the course core.
 *
 * Values are part of the public API contract and must remain lowercase
 * snake_case.
 */
export const COURSE_ERRORS = {
  courseNotFound: 'course_not_found',
  courseSlugTaken: 'course_slug_taken',
  courseForbidden: 'course_forbidden',
  contentCreatorRequired: 'content_creator_required',
  ownerNotCreator: 'course_owner_not_creator',
} as const;

/** Union of the course error codes. */
export type CourseErrorCode =
  (typeof COURSE_ERRORS)[keyof typeof COURSE_ERRORS];
