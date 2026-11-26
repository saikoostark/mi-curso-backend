/**
 * Error codes owned by the commerce module.
 *
 * Values are part of the public API contract and must remain lowercase
 * snake_case.
 */
export const COMMERCE_ERRORS = {
  courseNotPurchasable: 'course_not_purchasable',
  alreadyEnrolled: 'already_enrolled',
  insufficientFunds: 'insufficient_funds',
  purchaseNotFound: 'purchase_not_found',
  alreadyRefunded: 'purchase_already_refunded',
} as const;

/** Union of the commerce error codes. */
export type CommerceErrorCode =
  (typeof COMMERCE_ERRORS)[keyof typeof COMMERCE_ERRORS];
