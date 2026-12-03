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

export const gameIdParamsSchema = z.object({
  id: gameId,
});

export const saveAiGameSchema = z.object({
  pgn: z.string().trim().min(1, 'PGN is required').max(50000),
  aiLevel: z.number().int().min(1).max(8),
  colour: z.enum(['w', 'b', 'white', 'black']),
  result: z.enum(['1-0', '0-1', '1/2-1/2']),
  reason: z.enum([
    'CHECKMATE',
    'RESIGN',
    'TIMEOUT',
    'STALEMATE',
    'THREEFOLD',
    'FIFTY_MOVE',
    'INSUFFICIENT',
    'AGREEMENT',
  ]),
  timeControl: z.enum(['1+0', '3+2', '5+0', '10+0']).optional().default('10+0'),
});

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

const analysisPlySchema = z.object({
  fen: z.string().trim().min(1),
  played: z.string().trim().min(2).max(16),
  best: z.string().trim().min(2).max(16),
  pv: z.array(z.string().trim().min(2).max(16)).default([]),
  evalBefore: evalSchema,
  evalAfter: evalSchema,
  classification: z.enum(['Best', 'Excellent', 'Good', 'Inaccuracy', 'Mistake', 'Blunder']),
});

export const saveAnalysisSchema = z.object({
  depth: z.number().int().min(1).max(30),
  plies: z.array(analysisPlySchema).min(1),
  accuracy: z.object({
    w: z.number().min(0).max(100),
    b: z.number().min(0).max(100),
  }),
});
