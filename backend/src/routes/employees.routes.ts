import { Router } from "express";
import { create, getOne, list, lookup, managers, options, performance, remove, setStatus, transfer, update } from "@/controllers/employees.controller";
import { requireRole } from "@/middleware/auth";
import { asyncHandler } from "@/utils/asyncHandler";

const router = Router();

// Open to every signed-in role: the billing counter needs these for the salesman picker / ID scan.
router.get("/options", asyncHandler(options));
router.get("/lookup", asyncHandler(lookup));

const staff = requireRole("SUPER_ADMIN", "MANAGER");
router.get("/", staff, asyncHandler(list));
router.get("/managers", staff, asyncHandler(managers));
router.get("/performance", staff, asyncHandler(performance));
router.get("/:id", staff, asyncHandler(getOne));

// Creating, editing, transferring and changing the status of employees is head-office only.
const admin = requireRole("SUPER_ADMIN");
router.post("/", admin, asyncHandler(create));
router.patch("/:id", admin, asyncHandler(update));
router.post("/:id/transfer", admin, asyncHandler(transfer));
router.post("/:id/status", admin, asyncHandler(setStatus));
router.delete("/:id", admin, asyncHandler(remove));

export default router;
