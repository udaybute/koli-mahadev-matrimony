import { describe, expect, it } from 'vitest';
import { errorEnvelopeSchema, indianMobileSchema, otpRequestSchema } from './index.js';

describe('validation schemas', () => {
  it('accepts a valid Indian mobile and rejects others', () => {
    expect(indianMobileSchema.safeParse('+919876543210').success).toBe(true);
    expect(indianMobileSchema.safeParse('9876543210').success).toBe(false);
    expect(indianMobileSchema.safeParse('+915876543210').success).toBe(false);
    expect(indianMobileSchema.safeParse('+91987654321').success).toBe(false);
  });
  it('requires a supported locale and a purpose on the OTP request', () => {
    const base = { mobile: '+919876543210', locale: 'mr', purpose: 'LOGIN' };
    expect(otpRequestSchema.safeParse(base).success).toBe(true);
    expect(otpRequestSchema.safeParse({ ...base, locale: 'fr' }).success).toBe(false);
    expect(otpRequestSchema.safeParse({ ...base, purpose: undefined }).success).toBe(false);
    expect(otpRequestSchema.safeParse({ ...base, purpose: 'STEP_UP' }).success).toBe(false);
  });
  it('validates the error envelope shape', () => {
    const ok = errorEnvelopeSchema.safeParse({
      error: { code: 'NOT_FOUND', message: 'x', requestId: 'r1' },
    });
    expect(ok.success).toBe(true);
    expect(
      errorEnvelopeSchema.safeParse({ error: { code: 'BOGUS', message: 'x', requestId: 'r1' } })
        .success,
    ).toBe(false);
  });
});

describe('openapi csrf documentation', () => {
  it('documents CSRF as a security scheme on unsafe session routes, not as a parameter callers pass', async () => {
    const { buildOpenApiDocument } = await import('./index.js');
    const doc = buildOpenApiDocument() as {
      components: { securitySchemes: Record<string, { name: string; in: string }> };
      paths: Record<
        string,
        Record<string, { security?: unknown; parameters?: { name: string }[] }>
      >;
    };
    expect(doc.components.securitySchemes.csrfToken).toMatchObject({
      in: 'header',
      name: 'X-CSRF-Token',
    });
    for (const [path, method] of [
      ['/api/v1/auth/logout', 'post'],
      ['/api/v1/me/sessions/revoke-others', 'post'],
      ['/api/v1/me/sessions/{id}', 'delete'],
    ] as const) {
      const op = doc.paths[path]?.[method];
      expect(op?.security, path).toEqual([{ csrfToken: [] }]);
      expect(op?.parameters?.some((p) => p.name === 'X-CSRF-Token') ?? false, path).toBe(false);
    }
    // Reads need no token.
    expect(doc.paths['/api/v1/me/sessions']?.get?.security).toBeUndefined();
  });
});
