import { Router } from 'express';
import * as userController from '../controllers/user.controller.js';
import { validate } from '../middlewares/validate.js';
import {
  ratingHistoryQuerySchema,
  userGamesQuerySchema,
  userIdParamsSchema,
} from '../validators/user.validators.js';

const router = Router();

router.get('/:id', validate(userIdParamsSchema, 'params'), userController.getProfile);
router.get(
  '/:id/games',
  validate(userIdParamsSchema, 'params'),
  validate(userGamesQuerySchema, 'query'),
  userController.getGames
);
router.get(
  '/:id/rating-history',
  validate(userIdParamsSchema, 'params'),
  validate(ratingHistoryQuerySchema, 'query'),
  userController.getRatingHistory
);

export default router;
