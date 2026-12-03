import { z } from 'zod';

export const gameId = z.string().regex(/^[a-f0-9]{24}$/i, 'invalid gameId');

export const gameRef = z.object({ gameId }).strict();

export const moveInput = z
  .object({
    gameId,
    uci: z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/),
    promotion: z.enum(['q', 'r', 'b', 'n']).optional(),
    moveNo: z.number().int().positive(),
  })
  .strict();

export const chatInput = z
  .object({
    gameId,
    text: z.string().trim().min(1).max(200),
  })
  .strict();
