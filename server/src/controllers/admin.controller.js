import * as adminService from '../services/admin.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const getUsers = asyncHandler(async (req, res) => {
  const data = await adminService.listUsers(req.query);
  res.status(200).json({ success: true, data });
});

export const toggleBan = asyncHandler(async (req, res) => {
  const user = await adminService.setUserBan(req.params.id, req.user._id, req.body?.isBanned);
  res.status(200).json({ success: true, data: { user } });
});

export const getReports = asyncHandler(async (req, res) => {
  const data = await adminService.listReports(req.query);
  res.status(200).json({ success: true, data });
});

export const updateReport = asyncHandler(async (req, res) => {
  const report = await adminService.updateReportStatus(
    req.params.id,
    req.user._id,
    req.body.status
  );
  res.status(200).json({ success: true, data: { report } });
});

export const voidGame = asyncHandler(async (req, res) => {
  const game = await adminService.voidGame(req.params.id);
  res.status(200).json({ success: true, data: { game } });
});
