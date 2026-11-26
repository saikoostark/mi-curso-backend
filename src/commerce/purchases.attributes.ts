import { defineAttributes } from '../identity/attributes/define-attributes.js';

/**
 * Attributes owned by the commerce (purchases) surface.
 *
 * Learner purchase routes are bearer-only and need no capability; these keys
 * guard the administrative `/admin/purchases` surface.
 */
export const PURCHASES_ATTRIBUTES = defineAttributes({
  read: {
    key: 'purchases:read',
    description: 'View any purchase through the administrative surface.',
  },
  refund: {
    key: 'purchases:refund',
    description: 'Refund learner purchases through the administrative surface.',
  },
});
