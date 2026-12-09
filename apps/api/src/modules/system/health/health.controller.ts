import { Controller, Get, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { Readiness } from '@kmm/validation';
import { SkipEnvelope } from '../../../common/envelope.interceptor.js';
import { HealthService } from './health.service.js';

/** Bare bodies, outside the success envelope, as orchestrators expect (api-contracts §3). */
@Controller('health')
@SkipEnvelope()
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get('live')
  live(): { status: 'ok' } {
    return { status: 'ok' };
  }

  @Get('ready')
  async ready(@Res({ passthrough: true }) res: Response): Promise<Readiness> {
    const result = await this.health.readiness();
    if (result.status !== 'ok') res.status(503);
    return result;
  }
}
