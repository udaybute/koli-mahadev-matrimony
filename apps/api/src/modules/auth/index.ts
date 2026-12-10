/** Public facade of the auth module. Other modules import from here and nowhere deeper. */
export { AuthModule } from './auth.module.js';
export { OtpService, OTP_POLICY } from './application/otp.service.js';
export { normalizeIndianMobile, maskMobile } from './domain/mobile.js';
export { MOBILE_INDEX_CONTEXT } from './domain/mobile-index.js';
