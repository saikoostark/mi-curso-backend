/**
 * Error codes owned by the coupon module.
 *
 * Values are part of the public API contract and must remain lowercase
 * snake_case.
 */
export const COUPON_ERRORS = {
  couponNotFound: 'coupon_not_found',
  couponCodeTaken: 'coupon_code_taken',
  couponInactive: 'coupon_inactive',
  couponNotStarted: 'coupon_not_started',
  couponExpired: 'coupon_expired',
  couponExhausted: 'coupon_exhausted',
  couponAlreadyUsed: 'coupon_already_used',
  couponValueInvalid: 'coupon_value_invalid',
  couponForbidden: 'coupon_forbidden',
} as const;

/** Union of the coupon error codes. */
export type CouponErrorCode =
  (typeof COUPON_ERRORS)[keyof typeof COUPON_ERRORS];
