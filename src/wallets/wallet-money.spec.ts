import { parseWalletAmountCents } from './wallet-money.js';

describe('parseWalletAmountCents', () => {
  it('accepts positive digit strings', () => {
    expect(parseWalletAmountCents('1')).toBe(1n);
    expect(parseWalletAmountCents(' 50000 ')).toBe(50000n);
    expect(parseWalletAmountCents('100000000000')).toBe(100_000_000_000n);
  });

  it('rejects zero, negatives and non-numbers', () => {
    expect(parseWalletAmountCents('0')).toBeNull();
    expect(parseWalletAmountCents('-5')).toBeNull();
    expect(parseWalletAmountCents('12.5')).toBeNull();
    expect(parseWalletAmountCents('1e3')).toBeNull();
    expect(parseWalletAmountCents('')).toBeNull();
    expect(parseWalletAmountCents(500)).toBeNull();
    expect(parseWalletAmountCents(null)).toBeNull();
  });

  it('rejects amounts above the cap', () => {
    expect(parseWalletAmountCents('100000000001')).toBeNull();
    expect(parseWalletAmountCents('999999999999')).toBeNull();
  });
});
