import { z } from 'zod';

const evalSchema = z.union([
  z.number(),
  z
    .object({
      cp: z.number().nullable().optional(),
      mate: z.number().int().nullable().optional(),
    })
    .refine((v) => v.cp != null || v.mate != null, {
      message: 'eval must include cp or mate',
    }),
]);

export const coachExplainSchema = z
  .object({
    fenBefore: z.string().trim().min(10, 'fenBefore is required').max(120),
    played: z.string().trim().min(2).max(16),
    best: z.string().trim().min(2).max(16),
    pv: z.array(z.string().trim().min(2).max(16)).max(30),
    evalBefore: evalSchema,
    evalAfter: evalSchema,
  })
  .strict();
