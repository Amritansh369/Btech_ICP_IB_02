import * as userService from '../services/user.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const getProfile = asyncHandler(async (req, res) => {
  const user = await userService.getUserProfile(req.params.id);
  res.status(200).json({ success: true, data: { user } });
});

export const getGames = asyncHandler(async (req, res) => {
  const data = await userService.getUserGames(req.params.id, req.query);
  res.status(200).json({ success: true, data });
});

export const getRatingHistory = asyncHandler(async (req, res) => {
  const data = await userService.getUserRatingHistory(req.params.id, req.query);
  res.status(200).json({ success: true, data });
});
