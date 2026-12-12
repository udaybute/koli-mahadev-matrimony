import { randomBytes } from 'node:crypto';
import { Body, Controller, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  otpRequestSchema,
  otpVerifySchema,
  type OtpRequest,
  type OtpRequestResponse,
  type OtpVerify,
  type OtpVerifyResponse,
} from '@kmm/validation';
import { readCookie } from '../../../common/cookies.js';
import { RateLimit } from '../../../common/rate-limit.js';
import { ZodValidationPipe } from '../../../common/zod-validation.pipe.js';
import { APP_CONFIG, type AppConfig } from '../../../config/env.js';
import { AuthService } from '../application/auth.service.js';
import {
  SIGNUP_COOKIE,
  sessionCookieName,
  sessionCookieOptions,
  signupCookieOptions,
} from './cookies.js';

const DEVICE_COOKIE = 'kmm_did';
const DEVICE_ID_FORMAT = /^[A-Za-z0-9_-]{32,64}$/;
const DEVICE_COOKIE_MAX_AGE_MS = 400 * 24 * 3600 * 1000;

@Controller('auth/otp')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    @Inject(APP_CONFIG) private readonly config: Pick<AppConfig, 'NODE_ENV'>,
  ) {}

  /** Opaque, random, per-browser id for abuse limits. It identifies no one. */
  private deviceId(req: Request, res: Response): string {
    const existing = readCookie(req.headers.cookie, DEVICE_COOKIE);
    if (existing && DEVICE_ID_FORMAT.test(existing)) return existing;
    const fresh = randomBytes(24).toString('base64url');
    res.cookie(DEVICE_COOKIE, fresh, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.NODE_ENV === 'production',
      maxAge: DEVICE_COOKIE_MAX_AGE_MS,
      path: '/',
    });
    return fresh;
  }

  @Post('request')
  @HttpCode(200)
  @RateLimit({ name: 'otp-request', limit: 20, windowSeconds: 3600 })
  request(
    @Body(new ZodValidationPipe(otpRequestSchema)) body: OtpRequest,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<OtpRequestResponse> {
    return this.auth.requestOtp(body, { ip: req.ip, deviceId: this.deviceId(req, res) });
  }

  @Post('verify')
  @HttpCode(200)
  @RateLimit({ name: 'otp-verify', limit: 60, windowSeconds: 3600 })
  async verify(
    @Body(new ZodValidationPipe(otpVerifySchema)) body: OtpVerify,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<OtpVerifyResponse> {
    const { response, signupToken, sessionToken } = await this.auth.verifyOtp(body, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });
    if (sessionToken) {
      res.cookie(
        sessionCookieName(this.config.NODE_ENV),
        sessionToken,
        sessionCookieOptions(this.config.NODE_ENV),
      );
    }
    if (signupToken) {
      res.cookie(SIGNUP_COOKIE, signupToken, {
        ...signupCookieOptions(this.config.NODE_ENV),
        maxAge: 30 * 60 * 1000,
      });
    }
    return response;
  }
}
