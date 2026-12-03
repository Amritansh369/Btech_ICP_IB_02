import * as reportService from '../services/report.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const createReport = asyncHandler(async (req, res) => {
  const report = await reportService.createReport(req.user._id, req.body);
  res.status(201).json({ success: true, data: { report } });
});
