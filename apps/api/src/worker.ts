import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { loadDotEnv } from './config/dotenv.js';
import { loadConfig } from './config/env.js';
import { WorkerModule } from './worker.module.js';

/** Background process: no HTTP port. Processors (outbox relay, queues) register in WorkerModule. */
async function bootstrap(): Promise<void> {
  loadDotEnv();
  loadConfig();
  const app = await NestFactory.createApplicationContext(WorkerModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  app.enableShutdownHooks();
}

bootstrap().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
