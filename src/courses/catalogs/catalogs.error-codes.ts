/**
 * Error codes owned by the nested catalog domain.
 *
 * Values are part of the public API contract and must remain lowercase
 * snake_case.
 */
export const CATALOG_ERRORS = {
  catalogNotFound: 'catalog_not_found',
  catalogSlugTaken: 'catalog_slug_taken',
  catalogCycle: 'catalog_cycle',
  catalogHasChildren: 'catalog_has_children',
  catalogInUse: 'catalog_in_use',
} as const;

/** Union of the catalog error codes. */
export type CatalogErrorCode =
  (typeof CATALOG_ERRORS)[keyof typeof CATALOG_ERRORS];
