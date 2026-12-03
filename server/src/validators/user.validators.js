import { z } from 'zod';

export const objectIdSchema = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid id');

export const userIdParamsSchema = z.object({
  id: objectIdSchema,
});

export const userGamesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  category: z.enum(['bullet', 'blitz', 'rapid']).optional(),
});

export const ratingHistoryQuerySchema = z.object({
  category: z.enum(['bullet', 'blitz', 'rapid']).optional(),
});
