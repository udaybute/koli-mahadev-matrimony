import { Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../config/env.js';
import { SystemModule } from '../system/index.js';
import { CAPTCHA_VERIFIER } from './application/captcha/captcha-verifier.js';
import { NoopCaptchaVerifier } from './application/captcha/noop-captcha.verifier.js';
import { OtpService } from './application/otp.service.js';
import { ConsoleSmsProvider } from './application/sms/console-sms.provider.js';
import { SMS_PROVIDER } from './application/sms/sms-provider.js';
import { OtpRepository } from './data/otp.repository.js';

@Module({
  imports: [SystemModule],
  providers: [
    OtpRepository,
    OtpService,
    {
      provide: SMS_PROVIDER,
      inject: [APP_CONFIG],
      useFactory: (c: AppConfig) => new ConsoleSmsProvider(c.NODE_ENV),
    },
    {
      provide: CAPTCHA_VERIFIER,
      inject: [APP_CONFIG],
      useFactory: (c: AppConfig) => new NoopCaptchaVerifier(c.NODE_ENV),
    },
  ],
  exports: [OtpService, SMS_PROVIDER, CAPTCHA_VERIFIER],
})
export class AuthModule {}
