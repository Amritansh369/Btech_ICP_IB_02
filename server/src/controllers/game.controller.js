import * as aiGameService from '../services/aiGame.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const createAiGame = asyncHandler(async (req, res) => {
  const game = await aiGameService.saveAiGame(req.user, req.body);
  res.status(201).json({ success: true, data: { game } });
});
