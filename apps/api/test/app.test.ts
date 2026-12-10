import { Body, Controller, Get, Post } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Writable } from 'node:stream';
import pino from 'pino';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { otpRequestSchema, errorEnvelopeSchema, type OtpRequest } from '@kmm/validation';
import { AppModule } from '../src/app.module.js';
import { ZodValidationPipe } from '../src/common/zod-validation.pipe.js';
import { RateLimit } from '../src/common/rate-limit.js';
import { REDACT_PATHS } from '../src/common/logging.js';
import { configureApp } from '../src/configure-app.js';
import { HealthService } from '../src/modules/system/health/health.service.js';
import { applyTestEnv } from './helpers.js';

@Controller('probe')
class ProbeController {
  @Get('ok') ok() {
    return { hello: 'world' };
  }
  @Get('boom') boom() {
    throw new Error('secret SQL: SELECT * FROM users');
  }
  @Post('otp') otp(@Body(new ZodValidationPipe(otpRequestSchema)) body: OtpRequest) {
    return body;
  }
  @Get('limited') @RateLimit({ name: 'probe-test', limit: 2, windowSeconds: 60 }) limited() {
    return { ok: true };
  }
}

let app: NestExpressApplication;
beforeAll(async () => {
  applyTestEnv();
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
    controllers: [ProbeController],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>();
  configureApp(app);
  await app.init();
  // Start each run with a clean rate-limit counter.
  const { REDIS } = await import('../src/infra/redis/redis.module.js');
  await app
    .get(REDIS)
    .del('rl:probe-test:::ffff:127.0.0.1', 'rl:probe-test:127.0.0.1', 'rl:probe-test:::1');
});
afterAll(async () => {
  await app.close();
});

describe('health endpoints', () => {
  it('live returns a bare ok', async () => {
    const res = await request(app.getHttpServer()).get('/health/live').expect(200);
    expect(res.body).toEqual({ status: 'ok' });
  });
  it('ready reports database and redis up', async () => {
    const res = await request(app.getHttpServer()).get('/health/ready').expect(200);
    expect(res.body).toEqual({ status: 'ok', checks: { database: 'up', redis: 'up' } });
  });
  it('ready reports degraded when the database is unreachable', async () => {
    const down = { query: () => Promise.reject(new Error('down')) };
    const up = { ping: () => Promise.resolve('PONG') };
    const result = await new HealthService(down as never, up as never).readiness();
    expect(result).toEqual({ status: 'degraded', checks: { database: 'down', redis: 'up' } });
  });
});

describe('request pipeline', () => {
  it('generates a request id and returns it', async () => {
    const res = await request(app.getHttpServer()).get('/health/live');
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });
  it('echoes a valid UUID request id and replaces an invalid one', async () => {
    const id = '3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b';
    const ok = await request(app.getHttpServer()).get('/health/live').set('X-Request-Id', id);
    expect(ok.headers['x-request-id']).toBe(id);
    const bad = await request(app.getHttpServer())
      .get('/health/live')
      .set('X-Request-Id', 'not-a-uuid');
    expect(bad.headers['x-request-id']).not.toBe('not-a-uuid');
  });
  it('sets security headers and hides the framework', async () => {
    const res = await request(app.getHttpServer()).get('/health/live');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
  it('wraps success in { data } under /api/v1', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/probe/ok').expect(200);
    expect(res.body).toEqual({ data: { hello: 'world' } });
  });
});

describe('error envelope', () => {
  it('maps unknown routes to NOT_FOUND with the request id', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/nope').expect(404);
    expect(errorEnvelopeSchema.parse(res.body).error.code).toBe('NOT_FOUND');
    expect(res.body.error.requestId).toBe(res.headers['x-request-id']);
  });
  it('never leaks internal error text or stack traces', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/probe/boom').expect(500);
    expect(res.body.error.code).toBe('INTERNAL');
    expect(JSON.stringify(res.body)).not.toMatch(/SELECT|users|at .*\.ts/);
  });
  it('returns 422 VALIDATION_FAILED with per-field codes', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/probe/otp')
      .send({ mobile: '123', locale: 'xx', purpose: 'LOGIN' })
      .expect(422);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    const paths = res.body.error.details.fields.map((f: { path: string }) => f.path).sort();
    expect(paths).toEqual(['locale', 'mobile']);
  });
  it('accepts a valid body', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/probe/otp')
      .send({ mobile: '+919876543210', locale: 'mr', purpose: 'LOGIN' })
      .expect(201);
    expect(res.body.data.locale).toBe('mr');
  });
});

describe('rate limiting', () => {
  it('allows up to the limit then returns 429 with Retry-After and headers', async () => {
    const s = request(app.getHttpServer());
    const first = await s.get('/api/v1/probe/limited').expect(200);
    expect(first.headers['ratelimit-limit']).toBe('2');
    expect(first.headers['ratelimit-remaining']).toBe('1');
    await s.get('/api/v1/probe/limited').expect(200);
    const blocked = await s.get('/api/v1/probe/limited').expect(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  });
});

describe('log redaction', () => {
  it('redacts sensitive fields from log lines', async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _enc, cb) {
        lines.push(String(chunk));
        cb();
      },
    });
    const logger = pino({ redact: { paths: REDACT_PATHS, censor: '[REDACTED]' } }, stream);
    logger.info(
      {
        req: { headers: { cookie: 'sid=abc', authorization: 'Bearer xyz' } },
        user: {
          mobile: '+919876543210',
          email: 'a@b.com',
          dateOfBirth: '1995-01-01',
          otp: '123456',
        },
        msg: { body: 'private message text' },
      },
      'test',
    );
    const out = lines.join('');
    for (const secret of [
      'sid=abc',
      'Bearer xyz',
      '+919876543210',
      'a@b.com',
      '1995-01-01',
      '123456',
      'private message text',
    ]) {
      expect(out, secret).not.toContain(secret);
    }
    expect(out).toContain('[REDACTED]');
  });
});
