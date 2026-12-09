import { z } from 'zod';
import { LOCALES } from '@kmm/constants';

export const localeSchema = z.enum(LOCALES);
export const uuidSchema = z.uuid();

/** Indian mobile number in E.164, e.g. +919876543210. */
export const indianMobileSchema = z
  .string()
  .regex(/^\+91[6-9]\d{9}$/, 'Enter a valid Indian mobile number');
