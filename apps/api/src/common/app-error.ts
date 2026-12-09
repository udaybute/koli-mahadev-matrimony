import { ERROR_STATUS, type ErrorCode, type FieldError } from '@kmm/validation';

/** The only error type application code throws on purpose. */
export class AppError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message?: string,
    readonly details?: { fields?: FieldError[]; [key: string]: unknown },
    readonly headers?: Record<string, string>,
  ) {
    super(message ?? code);
    this.name = 'AppError';
    this.status = ERROR_STATUS[code];
  }
}
