import { z } from 'zod';

export const livenessSchema = z.object({ status: z.literal('ok') });

const checkSchema = z.enum(['up', 'down']);
export const readinessSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  checks: z.object({ database: checkSchema, redis: checkSchema }),
});
export type Readiness = z.infer<typeof readinessSchema>;
