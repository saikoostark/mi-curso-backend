/** Upper bound for a single credit/balance input: USD 1,000,000,000 in cents. */
export const MAX_WALLET_AMOUNT_CENTS = 100_000_000_000n;

/** Digits-only, positive, and capped so `bigint` arithmetic stays sane. */
const CENTS_PATTERN = /^\d{1,12}$/;

/**
 * Parses a client-supplied minor-unit amount.
 *
 * Money crosses the JSON boundary as a decimal string (the database column is
 * `bigint`); this is the single place that admits strings into `BigInt` math.
 *
 * @param value - Raw string from a request body.
 * @returns The parsed positive amount, or `null` when malformed, zero or
 * above the cap.
 */
export function parseWalletAmountCents(value: unknown): bigint | null {
  if (typeof value !== 'string' || !CENTS_PATTERN.test(value.trim())) {
    return null;
  }

  const amount = BigInt(value.trim());

  return amount > 0n && amount <= MAX_WALLET_AMOUNT_CENTS ? amount : null;
}
