import { describe, expect, it } from 'vitest';
import { ERROR_CODES } from '@kmm/validation';
import { LOCALES } from '@kmm/constants';
import { messages } from './index.js';

describe('message catalogues', () => {
  it('has a localized message for every API error code in every locale', () => {
    for (const locale of LOCALES) {
      for (const code of ERROR_CODES) {
        expect(messages[locale].errors[code], `${locale}:${code}`).toBeTruthy();
      }
    }
  });
});
