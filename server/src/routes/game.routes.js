import { Router } from 'express';
import * as gameController from '../controllers/game.controller.js';
import { requireAuth } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { gameIdParamsSchema, saveAiGameSchema, saveAnalysisSchema } from '../validators/game.validators.js';

const router = Router();

router.post('/ai', requireAuth, validate(saveAiGameSchema), gameController.createAiGame);
router.get('/:id', validate(gameIdParamsSchema, 'params'), gameController.getGame);
router.get('/:id/pgn', validate(gameIdParamsSchema, 'params'), gameController.getGamePgn);
router.get('/:id/analysis', validate(gameIdParamsSchema, 'params'), gameController.getGameAnalysis);
router.post(
  '/:id/analysis',
  requireAuth,
  validate(gameIdParamsSchema, 'params'),
  validate(saveAnalysisSchema),
  gameController.createGameAnalysis
);

export default router;
