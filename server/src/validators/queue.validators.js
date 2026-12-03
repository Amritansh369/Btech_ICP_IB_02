import { z } from 'zod';
import { TIME_CONTROLS } from '../services/matchmaking.service.js';

const validTimeControls = Object.keys(TIME_CONTROLS);

export const queueJoinSchema = z
  .object({
    timeControl: z.enum(validTimeControls),
    rated: z.boolean().optional().default(true),
  })
  .strict();

export const queueLeaveSchema = z
  .object({
    timeControl: z.enum(validTimeControls).optional(),
    rated: z.boolean().optional(),
  })
  .strict()
  .optional();
