import 'reflect-metadata';
import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';

export const TEST_ENV = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://kmm_app:kmm_app_dev@localhost:5432/kmm_test',
  REDIS_URL: 'redis://localhost:6379/15',
  ENCRYPTION_KEYS: 'v1:' + Buffer.alloc(32, 1).toString('base64'),
  ENCRYPTION_ACTIVE_KEY_ID: 'v1',
  BLIND_INDEX_KEY: Buffer.alloc(32, 2).toString('base64'),
  OTP_MIN_RESPONSE_MS: '0',
} as const;

export function applyTestEnv(overrides: Record<string, string> = {}): void {
  Object.assign(process.env, TEST_ENV, overrides);
}

export async function createTestApp(
  overrides: Record<string, string> = {},
  customize: (builder: TestingModuleBuilder) => TestingModuleBuilder = (b) => b,
): Promise<NestExpressApplication> {
  applyTestEnv(overrides);
  const moduleRef = await customize(Test.createTestingModule({ imports: [AppModule] })).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  configureApp(app);
  await app.init();
  return app;
}
