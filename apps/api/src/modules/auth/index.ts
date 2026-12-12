/** Public facade of the auth module. Other modules import from here and nowhere deeper. */
export { AuthModule } from './auth.module.js';
export { OtpService, OTP_POLICY } from './application/otp.service.js';
export { normalizeIndianMobile, maskMobile } from './domain/mobile.js';
export { MOBILE_INDEX_CONTEXT } from './domain/mobile-index.js';
export { SessionService, type AuthenticatedMember } from './application/session.service.js';
export { SessionGuard, CurrentMember } from './http/session.guard.js';
export { sessionCookieName } from './http/cookies.js';
