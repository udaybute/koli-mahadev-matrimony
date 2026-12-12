import {
  createParamDecorator,
  Inject,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import type { Request } from 'express';
import { readCookie } from '../../../common/cookies.js';
import { APP_CONFIG, type AppConfig } from '../../../config/env.js';
import { SessionService, type AuthenticatedMember } from '../application/session.service.js';
import { sessionCookieName } from './cookies.js';

type MemberRequest = Request & { member?: AuthenticatedMember };

/** Requires a live member session (any account status). Account-status policy comes later. */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly sessions: SessionService,
    @Inject(APP_CONFIG) private readonly config: Pick<AppConfig, 'NODE_ENV'>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<MemberRequest>();
    const token = readCookie(req.headers.cookie, sessionCookieName(this.config.NODE_ENV));
    req.member = await this.sessions.authenticate(token);
    return true;
  }
}

/** The authenticated member, set by SessionGuard. */
export const CurrentMember = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedMember => {
    const member = context.switchToHttp().getRequest<MemberRequest>().member;
    if (!member) throw new Error('CurrentMember used on a route without SessionGuard');
    return member;
  },
);
