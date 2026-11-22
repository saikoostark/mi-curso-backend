import { defineAttributes } from '../identity/attributes/define-attributes.js';

/**
 * Attributes owned by the wallet core.
 *
 * Learners always read their own wallet through bearer-only routes; these keys
 * guard the administrative `/admin/wallets` surface.
 */
export const WALLETS_ATTRIBUTES = defineAttributes({
  read: {
    key: 'wallets:read',
    description: 'View any learner wallet through the administrative surface.',
  },
  credit: {
    key: 'wallets:credit',
    description: 'Issue wallet credits through the administrative surface.',
  },
});
