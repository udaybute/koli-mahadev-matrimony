import { describe, expect, it } from 'vitest';
import { clearPendingOtp, loadPendingOtp, savePendingOtp } from './pending-otp';

function memoryStore() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}
const value = {
  purpose: 'LOGIN',
  mobile: '+919876543210',
  resendAvailableAt: 1_700_000_030_000,
} as const;

describe('pending otp', () => {
  it('round-trips what the code screen needs', () => {
    const store = memoryStore();
    savePendingOtp(value, store);
    expect(loadPendingOtp(store)).toEqual(value);
  });

  it('forgets it after clearing', () => {
    const store = memoryStore();
    savePendingOtp(value, store);
    clearPendingOtp(store);
    expect(loadPendingOtp(store)).toBeNull();
  });

  it('forgets a stale entry (older than 15 minutes) and removes it', () => {
    const store = memoryStore();
    savePendingOtp(value, store);
    expect(loadPendingOtp(store, Date.now() + 14 * 60_000)).not.toBeNull();
    expect(loadPendingOtp(store, Date.now() + 16 * 60_000)).toBeNull();
    expect(store.data.size).toBe(0);
  });

  it.each([
    ['not json', '{oops'],
    ['wrong shape', JSON.stringify({ hello: 'world' })],
    [
      'a number that is not +91',
      JSON.stringify({ ...value, mobile: '+14155552671', savedAt: Date.now() }),
    ],
    [
      'an Indian number that cannot be a mobile (starts below 6)',
      JSON.stringify({ ...value, mobile: '+915876543210', savedAt: Date.now() }),
    ],
    ['an unknown purpose', JSON.stringify({ ...value, purpose: 'ADMIN', savedAt: Date.now() })],
    ['a null', 'null'],
  ])('rejects tampered or damaged data: %s', (_name, raw) => {
    const store = memoryStore();
    store.setItem('kmm.auth.pending-otp', raw);
    expect(loadPendingOtp(store)).toBeNull();
  });

  it('does not break when storage is unavailable or throws', () => {
    expect(() => savePendingOtp(value, undefined)).not.toThrow();
    expect(loadPendingOtp(undefined)).toBeNull();
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    expect(() => savePendingOtp(value, broken)).not.toThrow();
    expect(loadPendingOtp(broken)).toBeNull();
    expect(() => clearPendingOtp(broken)).not.toThrow();
  });
});
