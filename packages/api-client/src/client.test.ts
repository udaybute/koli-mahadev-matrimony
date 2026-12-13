import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { buildOpenApiDocument } from '@kmm/validation';
import { createApiClient, type paths } from './index.js';

describe('contract generation', () => {
  it('openapi.json is up to date with the Zod registry (run `pnpm --filter @kmm/api-client generate`)', () => {
    const committed = readFileSync(join(process.cwd(), 'openapi.json'), 'utf8');
    expect(committed).toBe(JSON.stringify(buildOpenApiDocument(), null, 2) + '\n');
  });

  it('documents the envelope, the shared error schema and the validation rules', () => {
    const doc = buildOpenApiDocument() as {
      openapi: string;
      paths: Record<
        string,
        Record<
          string,
          {
            requestBody?: {
              content: Record<
                string,
                { schema: { properties: Record<string, { pattern?: string; enum?: string[] }> } }
              >;
            };
            responses: Record<string, unknown>;
          }
        >
      >;
      components: { schemas: Record<string, unknown> };
    };
    expect(doc.openapi).toBe('3.1.0');
    const otp = doc.paths['/api/v1/auth/otp/request']?.post;
    expect(otp?.requestBody?.content['application/json']?.schema.properties.mobile?.pattern).toBe(
      '^\\+91[6-9]\\d{9}$',
    );
    expect(otp?.requestBody?.content['application/json']?.schema.properties.locale?.enum).toEqual([
      'en',
      'mr',
      'hi',
    ]);
    expect(Object.keys(otp?.responses ?? {})).toEqual(
      expect.arrayContaining(['200', '422', '429', '500']),
    );
    expect(doc.components.schemas.ErrorEnvelope).toBeDefined();
    expect(doc.paths['/health/ready']).toBeDefined(); // bare route outside /api/v1
  });
});

describe('typed client', () => {
  function recorder() {
    const calls: Request[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      calls.push(req);
      return new Response(JSON.stringify({ data: { resendAfterSeconds: 30 } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };
    return { calls, fetchImpl };
  }

  it('sends credentials, JSON and the CSRF header on POST, and returns typed data', async () => {
    const { calls, fetchImpl } = recorder();
    const client = createApiClient({
      baseUrl: 'http://api.test',
      fetch: fetchImpl,
      getCsrfToken: () => 'csrf-123',
    });
    const { data } = await client.POST('/api/v1/auth/otp/request', {
      body: { mobile: '+919876543210', locale: 'mr', purpose: 'LOGIN' },
    });

    expect(data?.data.resendAfterSeconds).toBe(30);
    expectTypeOf(data?.data.resendAfterSeconds).toEqualTypeOf<number | undefined>();
    const req = calls[0] as Request;
    expect(req.url).toBe('http://api.test/api/v1/auth/otp/request');
    expect(req.credentials).toBe('include');
    expect(req.headers.get('x-csrf-token')).toBe('csrf-123');
    expect(await req.json()).toEqual({ mobile: '+919876543210', locale: 'mr', purpose: 'LOGIN' });
  });

  it('does not send the CSRF header on GET', async () => {
    const { calls, fetchImpl } = recorder();
    const client = createApiClient({
      baseUrl: 'http://api.test',
      fetch: fetchImpl,
      getCsrfToken: () => 'csrf-123',
    });
    await client.GET('/health/ready');
    expect((calls[0] as Request).headers.get('x-csrf-token')).toBeNull();
  });

  it('rejects invalid requests at compile time', () => {
    // These lines only have to type-check. If one becomes valid, @ts-expect-error fails the build.
    type OtpBody =
      paths['/api/v1/auth/otp/request']['post']['requestBody']['content']['application/json'];
    const good: OtpBody = { mobile: '+919876543210', locale: 'hi', purpose: 'SIGNUP' };
    // @ts-expect-error mobile must be a string
    const badMobile: OtpBody = { mobile: 123, locale: 'en', purpose: 'LOGIN' };
    // @ts-expect-error unsupported locale
    const badLocale: OtpBody = { mobile: '+919876543210', locale: 'fr', purpose: 'LOGIN' };
    const unknownPath = (client: ReturnType<typeof createApiClient>) =>
      // @ts-expect-error unknown path
      client.GET('/api/v1/does-not-exist');
    expect([good, badMobile, badLocale, typeof unknownPath]).toHaveLength(4);
  });
});

describe('published types', () => {
  it('the build ships schema.d.ts next to index.d.ts, so consumers get typed paths (not any)', async () => {
    const { existsSync } = await import('node:fs');
    expect(existsSync(join(process.cwd(), 'dist/schema.d.ts'))).toBe(true);
  });
});
