/**
 * Error codes owned by the media slice.
 *
 * Values are part of the public API contract and must remain lowercase
 * snake_case.
 */
export const MEDIA_ERRORS = {
  mediaNotFound: 'media_not_found',
  mediaForbidden: 'media_forbidden',
  unsupportedMediaType: 'unsupported_media_type',
  mediaTooLarge: 'media_too_large',
  mediaNotUploaded: 'media_not_uploaded',
  mediaUploadFailed: 'media_upload_failed',
} as const;

/** Union of the media error codes. */
export type MediaErrorCode = (typeof MEDIA_ERRORS)[keyof typeof MEDIA_ERRORS];
