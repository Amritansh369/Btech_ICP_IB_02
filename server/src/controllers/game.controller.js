import * as aiGameService from '../services/aiGame.service.js';
import * as analysisService from '../services/analysis.service.js';
import * as gameReadService from '../services/gameRead.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const createAiGame = asyncHandler(async (req, res) => {
  const game = await aiGameService.saveAiGame(req.user, req.body);
  res.status(201).json({ success: true, data: { game } });
});

export const getGame = asyncHandler(async (req, res) => {
  const game = await gameReadService.getGameById(req.params.id);
  res.status(200).json({ success: true, data: { game } });
});

export const getGamePgn = asyncHandler(async (req, res) => {
  const pgn = await gameReadService.getGamePgn(req.params.id);
  res
    .status(200)
    .set('Content-Type', 'text/plain; charset=utf-8')
    .set('Content-Disposition', `attachment; filename="game-${req.params.id}.pgn"`)
    .send(pgn);
});

export const getGameAnalysis = asyncHandler(async (req, res) => {
  const analysis = await analysisService.getGameAnalysis(req.params.id);
  res.status(200).json({ success: true, data: { analysis } });
});

export const createGameAnalysis = asyncHandler(async (req, res) => {
  const { analysis, created } = await analysisService.saveGameAnalysis(
    req.params.id,
    req.user,
    req.body
  );
  res.status(created ? 201 : 200).json({ success: true, data: { analysis } });
});
