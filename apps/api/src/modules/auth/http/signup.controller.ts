import { Body, Controller, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  signupEligibilitySchema,
  type SignupEligibility,
  type SignupEligibilityResponse,
} from '@kmm/validation';
import { AppError } from '../../../common/app-error.js';
import { readCookie } from '../../../common/cookies.js';
import { RateLimit } from '../../../common/rate-limit.js';
import { APP_CONFIG, type AppConfig } from '../../../config/env.js';
import { ZodValidationPipe } from '../../../common/zod-validation.pipe.js';
import { SignupService } from '../application/signup.service.js';
import { SIGNUP_COOKIE, signupCookieOptions } from './cookies.js';

@Controller('auth/signup')
export class SignupController {
  constructor(
    private readonly signup: SignupService,
    @Inject(APP_CONFIG) private readonly config: Pick<AppConfig, 'NODE_ENV'>,
  ) {}

  @Post('eligibility')
  @HttpCode(200)
  @RateLimit({ name: 'signup-eligibility', limit: 30, windowSeconds: 3600 })
  async eligibility(
    @Body(new ZodValidationPipe(signupEligibilitySchema)) body: SignupEligibility,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SignupEligibilityResponse> {
    try {
      await this.signup.answerEligibility(readCookie(req.headers.cookie, SIGNUP_COOKIE), body);
    } catch (e) {
      // A "No" ends the flow: the session is gone, so the cookie goes too.
      if (e instanceof AppError && e.code === 'ELIGIBILITY_NOT_MET') {
        res.clearCookie(SIGNUP_COOKIE, signupCookieOptions(this.config.NODE_ENV));
      }
      throw e;
    }
    return { next: 'COMPLETE' };
  }
}
