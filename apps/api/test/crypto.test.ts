import { describe, expect, it } from 'vitest';
import { CryptoError, CryptoService } from '../src/modules/system/application/crypto.service.js';

const k = (n: number): string => Buffer.alloc(32, n).toString('base64');
const make = (keys: string, active: string, blind = k(9)): CryptoService =>
  new CryptoService({
    ENCRYPTION_KEYS: keys,
    ENCRYPTION_ACTIVE_KEY_ID: active,
    BLIND_INDEX_KEY: blind,
  });

describe('field encryption', () => {
  const svc = make(`v1:${k(1)}`, 'v1');

  it('round-trips text, including Marathi and empty strings', () => {
    for (const text of ['+919876543210', 'कोळी महादेव', '']) {
      expect(svc.decrypt(svc.encrypt(text, 'user.mobile'), 'user.mobile')).toBe(text);
    }
  });
  it('uses a fresh IV, so equal inputs give different ciphertexts', () => {
    expect(svc.encrypt('same', 'ctx')).not.toBe(svc.encrypt('same', 'ctx'));
  });
  it('detects tampering with the ciphertext, the tag or the IV', () => {
    const [id, iv, ct, tag] = svc.encrypt('secret', 'ctx').split('.') as [
      string,
      string,
      string,
      string,
    ];
    const flip = (s: string): string => (s[0] === 'A' ? 'B' : 'A') + s.slice(1);
    for (const bad of [
      `${id}.${iv}.${flip(ct)}.${tag}`,
      `${id}.${iv}.${ct}.${flip(tag)}`,
      `${id}.${flip(iv)}.${ct}.${tag}`,
    ]) {
      expect(() => svc.decrypt(bad, 'ctx')).toThrow(CryptoError);
    }
  });
  it('refuses to decrypt under a different context (value moved to another field)', () => {
    expect(() => svc.decrypt(svc.encrypt('secret', 'user.mobile'), 'user.email')).toThrow(
      CryptoError,
    );
  });
  it('rejects malformed input', () => {
    expect(() => svc.decrypt('garbage', 'ctx')).toThrow(CryptoError);
    expect(() => svc.decrypt('v9.a.b.c', 'ctx')).toThrow(CryptoError);
  });
});

describe('key rotation', () => {
  const oldSvc = make(`v1:${k(1)}`, 'v1');
  const newSvc = make(`v1:${k(1)},v2:${k(2)}`, 'v2');

  it('keeps old values readable and encrypts new values under the active key', () => {
    const old = oldSvc.encrypt('hello', 'ctx');
    expect(newSvc.decrypt(old, 'ctx')).toBe('hello');
    expect(newSvc.encrypt('x', 'ctx').startsWith('v2.')).toBe(true);
  });
  it('re-encrypts old values under the new key', () => {
    const old = oldSvc.encrypt('hello', 'ctx');
    expect(newSvc.needsRotation(old)).toBe(true);
    const rotated = newSvc.rotate(old, 'ctx');
    expect(rotated.startsWith('v2.')).toBe(true);
    expect(newSvc.needsRotation(rotated)).toBe(false);
    expect(newSvc.decrypt(rotated, 'ctx')).toBe('hello');
    expect(() => oldSvc.decrypt(rotated, 'ctx')).toThrow(CryptoError);
  });
  it('fails fast on bad key configuration', () => {
    expect(() => make('v1:' + Buffer.alloc(16).toString('base64'), 'v1')).toThrow(/32 bytes/);
    expect(() => make(`v1:${k(1)}`, 'v2')).toThrow(/ACTIVE_KEY_ID/);
    expect(() => make('nonsense', 'v1')).toThrow(CryptoError);
    expect(() => make(`v1:${k(1)}`, 'v1', Buffer.alloc(8).toString('base64'))).toThrow(
      /BLIND_INDEX_KEY/,
    );
  });
});

describe('blind index', () => {
  const svc = make(`v1:${k(1)}`, 'v1');
  it('is deterministic and context-separated', () => {
    expect(svc.blindIndex('+919876543210', 'user.mobile')).toBe(
      svc.blindIndex('+919876543210', 'user.mobile'),
    );
    expect(svc.blindIndex('+919876543210', 'user.mobile')).not.toBe(
      svc.blindIndex('+919876543210', 'user.alt'),
    );
    expect(svc.blindIndex('a', 'c')).not.toBe(svc.blindIndex('b', 'c'));
    expect(svc.blindIndex('a', 'c')).toMatch(/^[0-9a-f]{64}$/);
  });
  it('depends on the secret key', () => {
    expect(svc.blindIndex('a', 'c')).not.toBe(make(`v1:${k(1)}`, 'v1', k(7)).blindIndex('a', 'c'));
  });
});
