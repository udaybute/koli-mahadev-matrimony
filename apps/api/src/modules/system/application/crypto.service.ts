import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../../config/env.js';

const KEY_BYTES = 32;
const IV_BYTES = 12;
const b64u = (b: Buffer): string => b.toString('base64url');

export class CryptoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CryptoError';
  }
}

function parseKey(b64: string, label: string): Buffer {
  const key = Buffer.from(b64, 'base64');
  if (key.length !== KEY_BYTES)
    throw new CryptoError(`${label} must be ${KEY_BYTES} bytes (base64)`);
  return key;
}

/**
 * Application-level field encryption (AES-256-GCM) with versioned keys, plus an HMAC blind index
 * for exact-match lookups on encrypted values (ADR-010).
 * Format: `<keyId>.<iv>.<ciphertext>.<tag>` (base64url). The context is bound as AAD, so a value
 * encrypted for one field cannot be moved to another.
 */
@Injectable()
export class CryptoService {
  private readonly keys = new Map<string, Buffer>();
  private readonly activeId: string;
  private readonly blindKey: Buffer;

  constructor(
    @Inject(APP_CONFIG)
    config: Pick<AppConfig, 'ENCRYPTION_KEYS' | 'ENCRYPTION_ACTIVE_KEY_ID' | 'BLIND_INDEX_KEY'>,
  ) {
    for (const part of config.ENCRYPTION_KEYS.split(',')) {
      const [id, b64] = part.trim().split(':');
      if (!id || !b64)
        throw new CryptoError('ENCRYPTION_KEYS must look like "v1:<base64>,v2:<base64>"');
      this.keys.set(id, parseKey(b64, `ENCRYPTION_KEYS[${id}]`));
    }
    if (!this.keys.has(config.ENCRYPTION_ACTIVE_KEY_ID)) {
      throw new CryptoError('ENCRYPTION_ACTIVE_KEY_ID is not in ENCRYPTION_KEYS');
    }
    this.activeId = config.ENCRYPTION_ACTIVE_KEY_ID;
    this.blindKey = parseKey(config.BLIND_INDEX_KEY, 'BLIND_INDEX_KEY');
  }

  encrypt(plaintext: string, context: string): string {
    const key = this.keys.get(this.activeId) as Buffer;
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(context));
    const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return [this.activeId, b64u(iv), b64u(ct), b64u(cipher.getAuthTag())].join('.');
  }

  /** Throws CryptoError on a wrong key id, wrong context or any tampering. */
  decrypt(token: string, context: string): string {
    const [id, iv, ct, tag] = token.split('.');
    const key = id ? this.keys.get(id) : undefined;
    if (!key || !iv || ct === undefined || !tag) throw new CryptoError('Cannot decrypt value');
    try {
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
      decipher.setAAD(Buffer.from(context));
      decipher.setAuthTag(Buffer.from(tag, 'base64url'));
      return Buffer.concat([
        decipher.update(Buffer.from(ct, 'base64url')),
        decipher.final(),
      ]).toString('utf8');
    } catch {
      throw new CryptoError('Cannot decrypt value');
    }
  }

  /** True when the value was written with a key other than the active one. */
  needsRotation(token: string): boolean {
    return token.split('.')[0] !== this.activeId;
  }

  rotate(token: string, context: string): string {
    return this.needsRotation(token) ? this.encrypt(this.decrypt(token, context), context) : token;
  }

  /** Deterministic keyed hash for equality lookups. Normalise the value before calling. */
  blindIndex(value: string, context: string): string {
    return createHmac('sha256', this.blindKey).update(`${context}\u0000${value}`).digest('hex');
  }
}
