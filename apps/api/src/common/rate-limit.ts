import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import type { Redis } from 'ioredis';
import { REDIS } from '../infra/redis/redis.module.js';
import { AppError } from './app-error.js';

export interface RateLimitRule {
  /** Route class, e.g. "otp-request". Part of the Redis key. */
  name: string;
  limit: number;
  windowSeconds: number;
}

const RATE_LIMIT = 'rateLimit';
export const RateLimit = (rule: RateLimitRule): MethodDecorator & ClassDecorator =>
  SetMetadata(RATE_LIMIT, rule);

/** Fixed-window counter on Redis. Atomic through a single Lua script. */
const SCRIPT = `
local c = redis.call('INCR', KEYS[1])
if c == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return {c, redis.call('TTL', KEYS[1])}
`;

@Injectable()
export class RateLimitService {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async hit(
    rule: RateLimitRule,
    subject: string,
  ): Promise<{ allowed: boolean; remaining: number; resetSeconds: number }> {
    const key = `rl:${rule.name}:${subject}`;
    const [count, ttl] = (await this.redis.eval(SCRIPT, 1, key, String(rule.windowSeconds))) as [
      number,
      number,
    ];
    return {
      allowed: count <= rule.limit,
      remaining: Math.max(0, rule.limit - count),
      resetSeconds: ttl > 0 ? ttl : rule.windowSeconds,
    };
  }
}

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly service: RateLimitService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const rule = this.reflector.getAllAndOverride<RateLimitRule | undefined>(RATE_LIMIT, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!rule) return true;

    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    // Express resolves req.ip through the configured trust-proxy setting.
    const result = await this.service.hit(rule, req.ip ?? 'unknown');

    res.setHeader('RateLimit-Limit', String(rule.limit));
    res.setHeader('RateLimit-Remaining', String(result.remaining));
    res.setHeader('RateLimit-Reset', String(result.resetSeconds));
    if (!result.allowed) {
      throw new AppError('RATE_LIMITED', 'Too many requests.', undefined, {
        'Retry-After': String(result.resetSeconds),
      });
    }
    return true;
  }
}
