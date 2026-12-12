import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  sessionIdParamSchema,
  type LogoutResponse,
  type RevokeOtherSessionsResponse,
  type RevokeSessionResponse,
  type SessionListResponse,
} from '@kmm/validation';
import { RateLimit } from '../../../common/rate-limit.js';
import { ZodValidationPipe } from '../../../common/zod-validation.pipe.js';
import { APP_CONFIG, type AppConfig } from '../../../config/env.js';
import { SessionService, type AuthenticatedMember } from '../application/session.service.js';
import { sessionClearOptions, sessionCookieName } from './cookies.js';
import { contextOf } from './request-context.js';
import { CurrentMember, SessionGuard } from './session.guard.js';

/**
 * Logging out and managing sessions works for every account status: a suspended or paused
 * member must still be able to end their own sessions.
 */
@Controller()
@UseGuards(SessionGuard)
export class SessionsController {
  constructor(
    private readonly sessions: SessionService,
    @Inject(APP_CONFIG) private readonly config: Pick<AppConfig, 'NODE_ENV'>,
  ) {}

  private clearCookie(res: Response): void {
    res.clearCookie(
      sessionCookieName(this.config.NODE_ENV),
      sessionClearOptions(this.config.NODE_ENV),
    );
  }

  @Post('auth/logout')
  @HttpCode(200)
  @RateLimit({ name: 'session-manage', limit: 60, windowSeconds: 3600 })
  async logout(
    @CurrentMember() member: AuthenticatedMember,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LogoutResponse> {
    await this.sessions.logout(member, contextOf(req));
    this.clearCookie(res);
    return { loggedOut: true };
  }

  @Get('me/sessions')
  async list(@CurrentMember() member: AuthenticatedMember): Promise<SessionListResponse> {
    return { sessions: await this.sessions.list(member) };
  }

  // Declared before ':id' so "revoke-others" is never read as an id.
  @Post('me/sessions/revoke-others')
  @HttpCode(200)
  @RateLimit({ name: 'session-manage', limit: 60, windowSeconds: 3600 })
  async revokeOthers(
    @CurrentMember() member: AuthenticatedMember,
    @Req() req: Request,
  ): Promise<RevokeOtherSessionsResponse> {
    return { revoked: await this.sessions.revokeOthers(member, contextOf(req)) };
  }

  @Delete('me/sessions/:id')
  @HttpCode(200)
  @RateLimit({ name: 'session-manage', limit: 60, windowSeconds: 3600 })
  async revoke(
    @Param(new ZodValidationPipe(sessionIdParamSchema)) params: { id: string },
    @CurrentMember() member: AuthenticatedMember,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RevokeSessionResponse> {
    const { loggedOut } = await this.sessions.revokeOwn(member, params.id, contextOf(req));
    if (loggedOut) this.clearCookie(res);
    return { revoked: true, loggedOut };
  }
}
