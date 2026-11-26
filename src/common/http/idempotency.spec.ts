import { BadRequestException } from '@nestjs/common';
import { requireIdempotencyKey } from './idempotency.js';

describe('requireIdempotencyKey', () => {
  it('returns the trimmed key', () => {
    expect(requireIdempotencyKey(' enroll-1 ')).toBe('enroll-1');
    expect(
      requireIdempotencyKey('a_.:-~b0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'),
    ).toBe('a_.:-~b0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ');
  });

  it('rejects missing, blank and oversized keys', () => {
    expect(() => requireIdempotencyKey(undefined)).toThrow(BadRequestException);
    expect(() => requireIdempotencyKey('   ')).toThrow(BadRequestException);
    expect(() => requireIdempotencyKey('x'.repeat(201))).toThrow(
      BadRequestException,
    );
  });

  it('rejects characters outside the safe set', () => {
    for (const value of [
      ' has space',
      'quote"',
      'slash/',
      'emoji🙂',
      '-lead',
    ]) {
      expect(() => requireIdempotencyKey(value)).toThrow(BadRequestException);
    }
  });
});
