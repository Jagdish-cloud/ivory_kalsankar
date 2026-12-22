import { Router } from "express";
import { active, create, list, remove, setMaster, update } from "@/controllers/promotions.controller";
import { requireRole } from "@/middleware/auth";
import { asyncHandler } from "@/utils/asyncHandler";

const router = Router();

// Every signed-in role: the billing counter reads the promotions it may apply.
router.get("/active", asyncHandler(active));

// Only the super admin manages promotions (each promotion belongs to one brand).
router.use(requireRole("SUPER_ADMIN"));
router.get("/", asyncHandler(list));
router.post("/", asyncHandler(create));
router.put("/master", asyncHandler(setMaster));
router.patch("/:id", asyncHandler(update));
router.delete("/:id", asyncHandler(remove));

export default router;
