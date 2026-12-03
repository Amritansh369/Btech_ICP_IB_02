import { z } from 'zod';
import { objectIdSchema } from './user.validators.js';

export const createReportSchema = z
  .object({
    gameId: objectIdSchema,
    reportedId: objectIdSchema,
    reason: z
      .string()
      .trim()
      .min(3, 'Reason must be at least 3 characters')
      .max(500, 'Reason must be at most 500 characters'),
  })
  .strict();
