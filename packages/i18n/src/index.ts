import en from './messages/en.json';
import hi from './messages/hi.json';
import mr from './messages/mr.json';
import type { Locale } from '@kmm/constants';

export type Messages = typeof en;
export const messages: Record<Locale, Messages> = { en, mr, hi };

export function getMessages(locale: Locale): Messages {
  return messages[locale];
}
