import { randomUUID } from 'node:crypto';
import { renderOtpText, type OtpSms, type SmsProvider } from './sms-provider.js';

const KEEP_LAST = 50;

/**
 * Development and test provider: nothing leaves the machine.
 * It never uses the application logger (OTPs and numbers must not reach logs). In development
 * it prints one clearly marked line to the terminal so you can sign in; in tests it only
 * records messages in memory. It refuses to run in production.
 */
export class ConsoleSmsProvider implements SmsProvider {
  readonly sent: OtpSms[] = [];

  constructor(private readonly env: 'development' | 'test' | 'production') {
    if (env === 'production') {
      throw new Error('ConsoleSmsProvider must not be used in production');
    }
  }

  sendOtp(sms: OtpSms): Promise<{ providerMessageId: string }> {
    this.sent.push(sms);
    if (this.sent.length > KEEP_LAST) this.sent.shift();
    if (this.env === 'development') {
      process.stdout.write(`\n[DEV SMS] to ${sms.to}: ${renderOtpText(sms.locale, sms.code)}\n\n`);
    }
    return Promise.resolve({ providerMessageId: `console-${randomUUID()}` });
  }
}
