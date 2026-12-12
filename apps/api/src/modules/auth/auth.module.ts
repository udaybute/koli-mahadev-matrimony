import { Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../config/env.js';
import { PrivacyModule } from '../privacy/index.js';
import { SystemModule } from '../system/index.js';
import { CAPTCHA_VERIFIER } from './application/captcha/captcha-verifier.js';
import { NoopCaptchaVerifier } from './application/captcha/noop-captcha.verifier.js';
import { AccountService } from './application/account.service.js';
import { SignupService } from './application/signup.service.js';
import { AuthAuditService } from './application/auth-audit.service.js';
import { SessionService } from './application/session.service.js';
import { AuthService } from './application/auth.service.js';
import { OtpService } from './application/otp.service.js';
import { ConsoleSmsProvider } from './application/sms/console-sms.provider.js';
import { SMS_PROVIDER } from './application/sms/sms-provider.js';
import { OtpRepository } from './data/otp.repository.js';
import { AccountRepository } from './data/account.repository.js';
import { SignupSessionRepository } from './data/signup-session.repository.js';
import { SessionRepository } from './data/session.repository.js';
import { UserRepository } from './data/user.repository.js';
import { SignupController } from './http/signup.controller.js';
import { SessionsController } from './http/sessions.controller.js';
import { MeController } from './http/me.controller.js';
import { SessionGuard } from './http/session.guard.js';
import { AuthController } from './http/auth.controller.js';

@Module({
  imports: [SystemModule, PrivacyModule],
  controllers: [AuthController, SignupController, MeController, SessionsController],
  providers: [
    OtpRepository,
    UserRepository,
    SignupSessionRepository,
    SignupService,
    AccountRepository,
    AccountService,
    AuthAuditService,
    SessionRepository,
    SessionService,
    SessionGuard,
    OtpService,
    AuthService,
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
  exports: [OtpService, SessionService, SessionGuard, SMS_PROVIDER, CAPTCHA_VERIFIER],
})
export class AuthModule {}
