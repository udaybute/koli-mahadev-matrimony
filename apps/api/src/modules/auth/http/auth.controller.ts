import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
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
import { AuthService } from '../application/auth.service.js';

@Controller('auth/otp')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('request')
  @HttpCode(200)
  @RateLimit({ name: 'otp-request', limit: 20, windowSeconds: 3600 })
  request(
    @Body(new ZodValidationPipe(otpRequestSchema)) body: OtpRequest,
    @Req() req: Request,
  ): Promise<OtpRequestResponse> {
    return this.auth.requestOtp(body, req.ip);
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
