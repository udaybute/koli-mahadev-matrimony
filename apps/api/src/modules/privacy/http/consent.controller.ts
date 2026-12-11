import { Controller, Get } from '@nestjs/common';
import type { CurrentConsentsResponse } from '@kmm/validation';
import { ConsentService } from '../application/consent.service.js';

@Controller('legal/consents')
export class ConsentController {
  constructor(private readonly consents: ConsentService) {}

  @Get('current')
  current(): Promise<CurrentConsentsResponse> {
    return this.consents.current();
  }
}
