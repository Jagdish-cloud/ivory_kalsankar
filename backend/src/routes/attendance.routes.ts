import { Router } from "express";
import { corrections, correct, daily, scan, summary } from "@/controllers/attendance.controller";
import { requireRole } from "@/middleware/auth";
import { asyncHandler } from "@/utils/asyncHandler";

const router = Router();

// The scan station at the counter (any signed-in role) records clock-in and clock-out.
router.post("/scan", asyncHandler(scan));
router.get("/daily", requireRole("SUPER_ADMIN", "MANAGER"), asyncHandler(daily));
router.get("/summary", requireRole("SUPER_ADMIN", "MANAGER"), asyncHandler(summary));
router.post("/correct", requireRole("SUPER_ADMIN", "MANAGER"), asyncHandler(correct));
router.get("/:id/corrections", requireRole("SUPER_ADMIN", "MANAGER"), asyncHandler(corrections));

export default router;
