import { defineAttributes } from '../../identity/attributes/define-attributes.js';

/**
 * Attributes owned by the catalog management surface.
 *
 * The public catalog tree is readable without authentication; these keys guard
 * the administrative CRUD endpoints only.
 */
export const CATALOGS_ATTRIBUTES = defineAttributes({
  create: {
    key: 'catalogs:create',
    description: 'Create a catalog node.',
  },
  read: {
    key: 'catalogs:read',
    description: 'View the flat catalog management list.',
  },
  update: {
    key: 'catalogs:update',
    description: 'Update catalog metadata and move a catalog node.',
  },
  delete: {
    key: 'catalogs:delete',
    description: 'Delete an empty, unused catalog node.',
  },
});
