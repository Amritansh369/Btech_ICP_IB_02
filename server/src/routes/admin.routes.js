import { Router } from 'express';
import * as adminController from '../controllers/admin.controller.js';
import { requireAdmin, requireAuth } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import {
  adminIdParamsSchema,
  adminReportsQuerySchema,
  adminUsersQuerySchema,
  banUserBodySchema,
  updateReportBodySchema,
} from '../validators/admin.validators.js';

const router = Router();

router.use(requireAuth, requireAdmin);

router.get('/users', validate(adminUsersQuerySchema, 'query'), adminController.getUsers);
router.patch(
  '/users/:id',
  validate(adminIdParamsSchema, 'params'),
  validate(banUserBodySchema),
  adminController.toggleBan
);
router.patch(
  '/users/:id/ban',
  validate(adminIdParamsSchema, 'params'),
  validate(banUserBodySchema),
  adminController.toggleBan
);

router.get('/reports', validate(adminReportsQuerySchema, 'query'), adminController.getReports);
router.patch(
  '/reports/:id',
  validate(adminIdParamsSchema, 'params'),
  validate(updateReportBodySchema),
  adminController.updateReport
);

router.post(
  '/games/:id/void',
  validate(adminIdParamsSchema, 'params'),
  adminController.voidGame
);

export default router;
