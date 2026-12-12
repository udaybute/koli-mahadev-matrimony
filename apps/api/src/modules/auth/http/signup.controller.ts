import { Body, Controller, Headers, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  signupCompleteSchema,
  signupEligibilitySchema,
  type SignupComplete,
  type SignupCompleteResponse,
  type SignupEligibility,
  type SignupEligibilityResponse,
} from '@kmm/validation';
import { AppError } from '../../../common/app-error.js';
import { readCookie } from '../../../common/cookies.js';
import { RateLimit } from '../../../common/rate-limit.js';
import { APP_CONFIG, type AppConfig } from '../../../config/env.js';
import { ZodValidationPipe } from '../../../common/zod-validation.pipe.js';
import { AccountService } from '../application/account.service.js';
import { CryptoService, IdempotencyService } from '../../system/index.js';
import { SignupService } from '../application/signup.service.js';
import {
  SIGNUP_COOKIE,
  sessionCookieName,
  sessionCookieOptions,
  signupCookieOptions,
} from './cookies.js';

@Controller('auth/signup')
export class SignupController {
  constructor(
    private readonly signup: SignupService,
    private readonly account: AccountService,
    private readonly idempotency: IdempotencyService,
    private readonly crypto: CryptoService,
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

  @Post('complete')
  @RateLimit({ name: 'signup-complete', limit: 10, windowSeconds: 3600 })
  async complete(
    @Body(new ZodValidationPipe(signupCompleteSchema)) body: SignupComplete,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SignupCompleteResponse> {
    const key = this.idempotency.requireKey(idempotencyKey);
    const token = readCookie(req.headers.cookie, SIGNUP_COOKIE);
    if (!token) throw new AppError('UNAUTHENTICATED');

    const ipHash = req.ip ? this.crypto.blindIndex(req.ip, 'ip') : undefined;
    // Set when the signup session turned out to be gone or used up (not for ordinary
    // validation errors, where the member can fix the form and try again).
    let sessionSpent = false;
    // Only a request that really created the account gets a login cookie. A replay never does:
    // the token is a secret and is deliberately not stored with the replayable response.
    let sessionToken: string | undefined;
    try {
      const result = await this.idempotency.execute(
        this.signup.scopeFor(token),
        key,
        body,
        async () => {
          try {
            const done = await this.account.complete(token, body, ipHash, {
              ip: req.ip,
              userAgent: req.headers['user-agent'],
            });
            sessionToken = done.sessionToken;
            return { status: 201, body: done.response };
          } catch (e) {
            if (e instanceof AppError && (e.code === 'CONFLICT' || e.code === 'SESSION_EXPIRED')) {
              sessionSpent = true;
            }
            throw e;
          }
        },
      );
      res.status(result.status);
      if (result.replayed) res.setHeader('Idempotent-Replayed', 'true');
      // The signup session is spent: its cookie has done its job.
      res.clearCookie(SIGNUP_COOKIE, signupCookieOptions(this.config.NODE_ENV));
      if (sessionToken) {
        res.cookie(
          sessionCookieName(this.config.NODE_ENV),
          sessionToken,
          sessionCookieOptions(this.config.NODE_ENV),
        );
      }
      return result.body as SignupCompleteResponse;
    } catch (e) {
      if (sessionSpent) res.clearCookie(SIGNUP_COOKIE, signupCookieOptions(this.config.NODE_ENV));
      throw e;
    }
  }
}
