import { Router } from "express";
import {
  categories,
  create,
  decide,
  exportExcel,
  getSettings,
  history,
  list,
  pettyCash,
  pettyCashAdjust,
  pettyCashTopUp,
  putSettings,
  reviewFlag,
  saveExpenseCategory,
  update,
} from "@/controllers/expenses.controller";
import { requireRole } from "@/middleware/auth";
import { asyncHandler } from "@/utils/asyncHandler";

const router = Router();
const staff = requireRole("SUPER_ADMIN", "MANAGER");
const admin = requireRole("SUPER_ADMIN");

// Cashiers have no Expenses section: every expense endpoint is for managers and super admins.
router.use(staff);

router.get("/categories", asyncHandler(categories));
// Managers may add a category from the Record Expense form; renaming or hiding stays with the super admin.
router.post("/categories", staff, asyncHandler(saveExpenseCategory));
router.patch("/categories/:id", admin, asyncHandler(saveExpenseCategory));

router.get("/settings", asyncHandler(getSettings));
router.put("/settings", admin, asyncHandler(putSettings));

router.get("/petty-cash", asyncHandler(pettyCash));
router.post("/petty-cash/topup", staff, asyncHandler(pettyCashTopUp));
router.post("/petty-cash/adjust", admin, asyncHandler(pettyCashAdjust));

router.get("/export", staff, asyncHandler(exportExcel));
router.get("/", asyncHandler(list));
router.post("/", asyncHandler(create));
router.patch("/:id", asyncHandler(update));
router.post("/:id/decision", staff, asyncHandler(decide));
router.post("/:id/review-flag", admin, asyncHandler(reviewFlag));
router.get("/:id/history", asyncHandler(history));

export default router;
