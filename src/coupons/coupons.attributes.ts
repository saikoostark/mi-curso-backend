import { defineAttributes } from '../identity/attributes/define-attributes.js';

/**
 * Attributes owned by course coupons.
 *
 * Course owners manage their own coupons through ownership; these keys guard
 * the administrative `/admin/coupons` surface only.
 */
export const COUPONS_ATTRIBUTES = defineAttributes({
  read: {
    key: 'coupons:read',
    description: 'View course coupons through the administrative surface.',
  },
  create: {
    key: 'coupons:create',
    description: 'Create coupons for any course.',
  },
  update: {
    key: 'coupons:update',
    description: 'Update coupons for any course.',
  },
  delete: {
    key: 'coupons:delete',
    description: 'Delete coupons for any course.',
  },
});
