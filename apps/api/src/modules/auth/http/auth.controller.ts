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
import { RateLimit } from '../../../common/rate-limit.js';
import { ZodValidationPipe } from '../../../common/zod-validation.pipe.js';
import { APP_CONFIG, type AppConfig } from '../../../config/env.js';
import { AuthService } from '../application/auth.service.js';

const DEVICE_COOKIE = 'kmm_did';
const DEVICE_ID_FORMAT = /^[A-Za-z0-9_-]{32,64}$/;
const DEVICE_COOKIE_MAX_AGE_MS = 400 * 24 * 3600 * 1000;

function readCookie(header: string | undefined, name: string): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return undefined;
}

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
  verify(
    @Body(new ZodValidationPipe(otpVerifySchema)) body: OtpVerify,
  ): Promise<OtpVerifyResponse> {
    return this.auth.verifyOtp(body);
  }
}
