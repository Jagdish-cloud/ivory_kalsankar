import { Router } from "express";
import { create, followUp, history, list, update, voidIt } from "@/controllers/walkouts.controller";
import { requireRole } from "@/middleware/auth";
import { asyncHandler } from "@/utils/asyncHandler";

const router = Router();
const staff = requireRole("SUPER_ADMIN", "MANAGER");

router.get("/", asyncHandler(list));
router.post("/", asyncHandler(create));
router.patch("/:id", asyncHandler(update));
router.post("/:id/follow-up", staff, asyncHandler(followUp));
router.post("/:id/void", staff, asyncHandler(voidIt));
router.get("/:id/history", staff, asyncHandler(history));

export default router;
