import { Router } from 'express';
import authRoutes from './auth.routes.js';
import gameRoutes from './game.routes.js';

const router = Router();

router.get('/health', (req, res) => res.json({ success: true, data: { status: 'ok' } }));
router.use('/auth', authRoutes);
router.use('/games', gameRoutes);

export default router;
