import { defineAttributes } from '../attributes/define-attributes.js';

/**
 * Attributes owned by the content-creator onboarding part.
 *
 * Applying is self-service and only needs an authenticated account; reading the
 * review queue and deciding applications are separate admin capabilities.
 */
export const CREATOR_REQUESTS_ATTRIBUTES = defineAttributes({
  read: {
    key: 'creator_requests:read',
    description: 'View creator requests and their applicant summaries.',
  },
  review: {
    key: 'creator_requests:review',
    description:
      'Approve or reject creator requests and revoke the content-creator capability.',
  },
});
