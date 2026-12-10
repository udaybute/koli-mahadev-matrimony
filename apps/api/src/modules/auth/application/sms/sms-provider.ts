export type OtpLocale = 'en' | 'mr' | 'hi';

export interface OtpSms {
  /** E.164, for example +919876543210. */
  to: string;
  code: string;
  locale: OtpLocale;
}

export interface SmsProvider {
  /** Throws if the provider cannot accept the message. */
  sendOtp(sms: OtpSms): Promise<{ providerMessageId: string }>;
}

export const SMS_PROVIDER = Symbol('SMS_PROVIDER');

/**
 * Placeholder wording. Real production text must match the DLT-registered template
 * (OD-29), so it will move into provider configuration then.
 */
export function renderOtpText(locale: OtpLocale, code: string): string {
  switch (locale) {
    case 'mr':
      return `तुमचा कोळी महादेव मॅट्रिमोनी पडताळणी कोड ${code} आहे. हा कोड 5 मिनिटे वैध आहे. तो कोणालाही सांगू नका.`;
    case 'hi':
      return `आपका कोली महादेव मैट्रिमोनी सत्यापन कोड ${code} है। यह 5 मिनट के लिए मान्य है। इसे किसी को न बताएं।`;
    default:
      return `${code} is your Koli Mahadev Matrimony verification code. Valid for 5 minutes. Do not share it with anyone.`;
  }
}
