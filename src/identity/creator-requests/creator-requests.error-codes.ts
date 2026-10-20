/**
 * Error codes owned by the content-creator onboarding domain.
 *
 * Values are part of the public API contract and must remain lowercase
 * snake_case.
 */
export const CREATOR_REQUEST_ERRORS = {
  requestNotFound: 'creator_request_not_found',
  requestPending: 'creator_request_pending',
  requestNotPending: 'creator_request_not_pending',
  alreadyContentCreator: 'already_content_creator',
} as const;

/** Union of the creator-request error codes. */
export type CreatorRequestErrorCode =
  (typeof CREATOR_REQUEST_ERRORS)[keyof typeof CREATOR_REQUEST_ERRORS];
