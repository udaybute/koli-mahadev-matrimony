/** Locales are always present in the URL (ADR-009), so the default can change later. */
export const LOCALES = ['en', 'mr', 'hi'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'en';

export const LOCALE_LABELS: Record<Locale, string> = {
  en: 'English',
  mr: 'मराठी',
  hi: 'हिन्दी',
};

/** Product rule: members must be adults. */
export const MIN_MEMBER_AGE = 18;

export const REQUEST_ID_HEADER = 'x-request-id';
export const IDEMPOTENCY_KEY_HEADER = 'idempotency-key';
export const CSRF_HEADER = 'x-csrf-token';
export const API_PREFIX = 'api/v1';
