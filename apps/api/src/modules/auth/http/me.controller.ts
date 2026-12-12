import { Controller, Get, UseGuards } from '@nestjs/common';
import type { MeSessionResponse } from '@kmm/validation';
import type { AuthenticatedMember } from '../application/session.service.js';
import { CurrentMember, SessionGuard } from './session.guard.js';

@Controller('me')
export class MeController {
  @Get('session')
  @UseGuards(SessionGuard)
  session(@CurrentMember() member: AuthenticatedMember): MeSessionResponse {
    return { account: { id: member.userId, status: member.status, locale: member.locale } };
  }
}
