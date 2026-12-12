import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { routes } from '@kmm/validation';
import { createTestApp } from './helpers.js';

let app: NestExpressApplication;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(async () => {
  await app.close();
});

/**
 * Every contract route that is actually implemented must answer exactly as documented.
 * Routes still marked as spikes are skipped until their milestone builds them.
 */
const SPIKES = new Set<string>();

describe('API matches the Zod contract registry', () => {
  for (const route of routes.filter((r) => r.method === 'get' && !SPIKES.has(r.operationId))) {
    it(`${route.method.toUpperCase()} ${route.path} returns a documented status and body`, async () => {
      const path = route.bare ? route.path : `/api/v1${route.path}`;
      const res = await request(app.getHttpServer()).get(path);
      if (route.errors?.includes('UNAUTHENTICATED')) {
        // Needs a login session. Anonymous callers get the documented error; the success shape
        // is checked with a real session in session.test.ts.
        expect(res.status).toBe(401);
        expect(route.errors).toContain(res.body.error.code);
        return;
      }
      const schema = route.responses[res.status];
      expect(
        schema,
        `status ${res.status} is not documented for ${route.operationId}`,
      ).toBeDefined();
      const payload = route.bare ? res.body : res.body.data;
      expect(schema?.safeParse(payload).success).toBe(true);
    });
  }

  it('documents every spike route explicitly, so none is forgotten', () => {
    const unimplemented = routes.filter((r) => SPIKES.has(r.operationId)).map((r) => r.operationId);
    expect(unimplemented).toEqual([]);
  });
});
