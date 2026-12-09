import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { loggerParams } from './common/logging.js';
import { ConfigModule } from './config/config.module.js';
import { APP_CONFIG, type AppConfig } from './config/env.js';
import { DatabaseModule } from './infra/database/database.module.js';
import { PrismaModule } from './infra/prisma/prisma.module.js';
import { OutboxRelayLoop } from './modules/system/application/outbox-relay.loop.js';
import { SystemModule } from './modules/system/system.module.js';
import { RedisModule } from './infra/redis/redis.module.js';

@Module({
  imports: [
    ConfigModule,
    LoggerModule.forRootAsync({
      inject: [APP_CONFIG],
      useFactory: (c: AppConfig) => loggerParams(c),
    }),
    RedisModule,
    DatabaseModule,
    PrismaModule,
    SystemModule,
  ],
  providers: [OutboxRelayLoop],
})
export class WorkerModule {}
