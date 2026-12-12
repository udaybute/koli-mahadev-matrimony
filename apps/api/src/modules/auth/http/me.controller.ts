import { Controller, Get, UseGuards } from '@nestjs/common';
import type { MeSessionResponse } from '@kmm/validation';
import { SessionService, type AuthenticatedMember } from '../application/session.service.js';
import { CurrentMember, SessionGuard } from './session.guard.js';

@Controller('me')
export class MeController {
  constructor(private readonly sessions: SessionService) {}

  @Get('session')
  @UseGuards(SessionGuard)
  session(@CurrentMember() member: AuthenticatedMember): MeSessionResponse {
    return {
      account: { id: member.userId, status: member.status, locale: member.locale },
      csrfToken: this.sessions.csrfTokenFor(member.sessionId),
    };
  }
}
