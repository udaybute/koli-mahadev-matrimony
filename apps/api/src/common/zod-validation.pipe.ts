import { type PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';
import { AppError } from './app-error.js';

/** Validates with a Zod schema from packages/validation (ADR-005). Returns the parsed value. */
export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    throw new AppError('VALIDATION_FAILED', 'Request validation failed.', {
      fields: result.error.issues.map((i) => ({ path: i.path.join('.'), code: i.code })),
    });
  }
}
