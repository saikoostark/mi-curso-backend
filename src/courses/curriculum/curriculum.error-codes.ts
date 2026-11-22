/**
 * Error codes owned by the curriculum slice.
 *
 * Values are part of the public API contract and must remain lowercase
 * snake_case.
 */
export const CURRICULUM_ERRORS = {
  sectionNotFound: 'section_not_found',
  lessonNotFound: 'lesson_not_found',
  orderMismatch: 'curriculum_order_mismatch',
} as const;

/** Union of the curriculum error codes. */
export type CurriculumErrorCode =
  (typeof CURRICULUM_ERRORS)[keyof typeof CURRICULUM_ERRORS];
