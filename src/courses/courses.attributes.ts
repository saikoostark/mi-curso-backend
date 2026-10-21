import { defineAttributes } from '../identity/attributes/define-attributes.js';

/**
 * Attributes owned by the course core.
 *
 * Creators manage their own courses through ownership plus the
 * `isContentCreator` capability; these keys guard the administrative
 * `/admin/courses` surface and are never required for the owner routes.
 */
export const COURSES_ATTRIBUTES = defineAttributes({
  create: {
    key: 'courses:create',
    description: 'Create a course on behalf of a content creator.',
  },
  read: {
    key: 'courses:read',
    description: 'View any course through the administrative surface.',
  },
  update: {
    key: 'courses:update',
    description: 'Update any course through the administrative surface.',
  },
  delete: {
    key: 'courses:delete',
    description: 'Soft-delete any course through the administrative surface.',
  },
});
