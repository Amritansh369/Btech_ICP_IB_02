import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import * as coachController from '../controllers/coach.controller.js';
import { requireAuth } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { coachExplainSchema } from '../validators/coach.validators.js';

export const coachLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 15,
  keyGenerator: (req) => String(req.user?._id || req.ip),
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({
      success: false,
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many coach requests, please slow down',
      },
    });
  },
});

const router = Router();

router.post('/', requireAuth, coachLimiter, validate(coachExplainSchema), coachController.explain);

export default router;
