import { Router } from "express";
import { close, history, preview, reportUrl, resend, status } from "@/controllers/closing.controller";
import { requireRole } from "@/middleware/auth";
import { asyncHandler } from "@/utils/asyncHandler";

const router = Router();
const staff = requireRole("SUPER_ADMIN", "MANAGER");

router.get("/preview", staff, asyncHandler(preview));
router.post("/close", staff, asyncHandler(close));
router.get("/history", staff, asyncHandler(history));
router.get("/status", requireRole("SUPER_ADMIN"), asyncHandler(status));
router.get("/:id/report-url", staff, asyncHandler(reportUrl));
router.post("/:id/resend", staff, asyncHandler(resend));

export default router;
