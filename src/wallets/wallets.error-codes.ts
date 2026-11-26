/**
 * Error codes owned by the wallet core.
 *
 * Values are part of the public API contract and must remain lowercase
 * snake_case.
 */
export const WALLET_ERRORS = {
  creditTargetNotFound: 'wallet_credit_target_not_found',
  fundingAccountMissing: 'wallet_funding_account_unavailable',
  revenueAccountMissing: 'course_revenue_account_unavailable',
  walletMissingForRefund: 'wallet_missing_for_refund',
  invalidCreditAmount: 'wallet_credit_amount_invalid',
} as const;

/** Union of the wallet error codes. */
export type WalletErrorCode =
  (typeof WALLET_ERRORS)[keyof typeof WALLET_ERRORS];
