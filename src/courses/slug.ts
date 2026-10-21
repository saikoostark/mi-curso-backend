/**
 * Shared URL-slug rules for catalogs and courses.
 *
 * Slugs are stored lowercase and human-readable so they can be used as stable
 * public identifiers. They are deliberately restricted to ASCII letters,
 * digits and single hyphens: no transliteration dependency is needed and the
 * same value remains safe in a URL on every client.
 */
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Shortest accepted slug. */
export const SLUG_MIN_LENGTH = 3;

/** Longest accepted slug. */
export const SLUG_MAX_LENGTH = 120;

/** Validation message shared by every slug-bearing DTO. */
export const SLUG_MESSAGE =
  'slug must be 3-120 characters long and use only a-z, 0-9 and single hyphens';
