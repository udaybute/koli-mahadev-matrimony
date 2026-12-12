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
import { CSRF_HEADER, SAFE_METHODS, csrfTokenMatches, isAllowedOrigin } from './csrf.js';
import { AppError } from '../../../common/app-error.js';

type MemberRequest = Request & { member?: AuthenticatedMember };

/**
 * Requires a live member session (any account status). Account-status policy comes later.
 *
 * Cookies are sent automatically by the browser, so for every method that can change something
 * the guard also requires proof that the request came from our own pages: the Origin (or
 * Referer) must be our web origin, and X-CSRF-Token must match this session's token. Doing it
 * here means no new route can forget it.
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly sessions: SessionService,
    @Inject(APP_CONFIG) private readonly config: Pick<AppConfig, 'NODE_ENV' | 'WEB_ORIGIN'>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<MemberRequest>();
    const unsafe = !SAFE_METHODS.has(req.method.toUpperCase());
    // Cheap check first, before touching the database.
    if (unsafe && !isAllowedOrigin(req.headers, this.config.WEB_ORIGIN)) {
      throw new AppError('CSRF_FAILED');
    }
    const token = readCookie(req.headers.cookie, sessionCookieName(this.config.NODE_ENV));
    const member = await this.sessions.authenticate(token);
    if (unsafe) {
      const supplied = req.headers[CSRF_HEADER];
      const expected = this.sessions.csrfTokenFor(member.sessionId);
      if (!csrfTokenMatches(typeof supplied === 'string' ? supplied : undefined, expected)) {
        throw new AppError('CSRF_FAILED');
      }
    }
    req.member = member;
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
