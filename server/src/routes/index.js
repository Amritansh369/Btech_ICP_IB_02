import { Router } from 'express';
import adminRoutes from './admin.routes.js';
import authRoutes from './auth.routes.js';
import coachRoutes from './coach.routes.js';
import gameRoutes from './game.routes.js';
import reportRoutes from './report.routes.js';
import userRoutes from './user.routes.js';

const router = Router();

router.get('/health', (req, res) => res.json({ success: true, data: { status: 'ok' } }));
router.use('/admin', adminRoutes);
router.use('/auth', authRoutes);
router.use('/coach', coachRoutes);
router.use('/games', gameRoutes);
router.use('/reports', reportRoutes);
router.use('/users', userRoutes);

export default router;
