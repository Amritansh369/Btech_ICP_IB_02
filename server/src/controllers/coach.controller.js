import * as coachService from '../services/coach.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const explain = asyncHandler(async (req, res) => {
  const { explanation, cached } = await coachService.explainMove(req.body);
  res.status(200).json({ success: true, data: { explanation, cached } });
});
