import { Router } from 'express';
import * as gameController from '../controllers/game.controller.js';
import { requireAuth } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { saveAiGameSchema } from '../validators/game.validators.js';

const router = Router();

router.post('/ai', requireAuth, validate(saveAiGameSchema), gameController.createAiGame);

export default router;
