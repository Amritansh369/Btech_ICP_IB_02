import { Router } from 'express';
import * as reportController from '../controllers/report.controller.js';
import { requireAuth } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { createReportSchema } from '../validators/report.validators.js';

const router = Router();

router.post('/', requireAuth, validate(createReportSchema), reportController.createReport);

export default router;
