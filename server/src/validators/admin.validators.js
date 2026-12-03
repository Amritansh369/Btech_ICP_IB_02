import { z } from 'zod';
import { objectIdSchema } from './user.validators.js';

export const adminUsersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(100).optional().default(''),
});

export const adminReportsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['OPEN', 'REVIEWED', 'DISMISSED']).optional(),
});

export const banUserBodySchema = z
  .object({
    isBanned: z.boolean().optional(),
  })
  .optional();

export const updateReportBodySchema = z.object({
  status: z.enum(['OPEN', 'REVIEWED', 'DISMISSED']),
});

export const adminIdParamsSchema = z.object({
  id: objectIdSchema,
});
