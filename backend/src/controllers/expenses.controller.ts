import { Request, Response } from "express";
import { z } from "zod";
import { prisma } from "@/prismaClient";
import { isSuperAdmin } from "@/middleware/auth";
import { businessDateString } from "@/utils/businessDate";
import {
  adjustPettyCash,
  createExpense,
  decideExpense,
  expenseHistory,
  getManagerLimit,
  listCategories,
  listExpenses,
  pettyCashSummary,
  reviewNoReceiptFlag,
  saveCategory,
  setManagerLimit,
  toExpenseDto,
  topUpPettyCash,
  updateExpense,
  expenseInclude,
  expenseWhere,
  type Actor,
} from "@/services/expenses.service";
import { buildConsolidatedExpenseWorkbook } from "@/services/expenseReport.service";

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const methodSchema = z.enum(["CASH", "UPI", "BANK_TRANSFER", "PETTY_CASH"]);

async function actorOf(req: Request): Promise<Actor> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.auth!.userId }, select: { name: true } });
  return { userId: req.auth!.userId, userName: user.name, role: req.auth!.role, storeId: req.auth!.storeId };
}

const filterSchema = z.object({
  storeId: z.string().uuid().optional(),
  from: dateSchema.optional(),
  to: dateSchema.optional(),
  categoryId: z.string().uuid().optional(),
  status: z.enum(["PENDING", "APPROVED", "REJECTED"]).optional(),
  paymentMethod: methodSchema.optional(),
  flaggedOnly: z.enum(["1", "true"]).optional(),
});

/**
 * Super admin: every store (or the one picked). Manager: their store. Cashier: only expenses they recorded in their store.
 * Pass `all=1` as super admin for the head-office all-branch view; otherwise the acting store is used.
 */
function scopedFilters(req: Request) {
  const q = filterSchema.extend({ all: z.string().optional() }).parse(req.query);
  const { all, flaggedOnly, ...rest } = q;
  const base = { ...rest, flaggedOnly: Boolean(flaggedOnly) };
  if (isSuperAdmin(req)) return { ...base, storeId: all === "1" ? q.storeId : (q.storeId ?? req.auth!.storeId) };
  return { ...base, storeId: req.auth!.storeId, ...(req.auth!.role === "CASHIER" ? { recordedById: req.auth!.userId } : {}) };
}

export async function list(req: Request, res: Response) {
  res.json(await listExpenses(scopedFilters(req)));
}

const expenseSchema = z.object({
  categoryId: z.string().uuid(),
  description: z.string().trim().min(2, "Describe the expense").max(300),
  amount: z.coerce.number().positive("Enter an amount above zero").max(10_000_000),
  paymentMethod: methodSchema,
  businessDate: dateSchema.optional(),
  receiptDocumentId: z.string().uuid().nullable().optional(),
});

export async function create(req: Request, res: Response) {
  const input = expenseSchema.parse(req.body);
  const expense = await createExpense({ ...input, actor: await actorOf(req) });
  res.status(201).json(toExpenseDto(expense));
}

export async function update(req: Request, res: Response) {
  const patch = expenseSchema.partial().parse(req.body);
  const expense = await updateExpense({ id: req.params.id as string, patch, actor: await actorOf(req) });
  res.json(toExpenseDto(expense));
}

export async function decide(req: Request, res: Response) {
  const input = z.object({ decision: z.enum(["APPROVE", "REJECT"]), note: z.string().trim().max(300).optional().nullable() }).parse(req.body);
  const expense = await decideExpense({ id: req.params.id as string, ...input, actor: await actorOf(req) });
  res.json(toExpenseDto(expense));
}

export async function reviewFlag(req: Request, res: Response) {
  const expense = await reviewNoReceiptFlag({ id: req.params.id as string, actor: await actorOf(req) });
  res.json(toExpenseDto(expense));
}

export async function history(req: Request, res: Response) {
  res.json(await expenseHistory(req.params.id as string, await actorOf(req)));
}

export async function categories(req: Request, res: Response) {
  const all = isSuperAdmin(req) && req.query.all === "1";
  res.json(await listCategories(all));
}

export async function saveExpenseCategory(req: Request, res: Response) {
  const input = z.object({ name: z.string().trim().min(2).max(60).optional(), isActive: z.boolean().optional() }).parse(req.body);
  const category = await saveCategory({ id: req.params.id as string | undefined, ...input });
  res.status(req.params.id ? 200 : 201).json(category);
}

export async function getSettings(_req: Request, res: Response) {
  res.json({ managerLimit: await getManagerLimit() });
}

export async function putSettings(req: Request, res: Response) {
  const { managerLimit } = z.object({ managerLimit: z.coerce.number().min(0).max(10_000_000) }).parse(req.body);
  await setManagerLimit(managerLimit);
  res.json({ managerLimit });
}

export async function pettyCash(req: Request, res: Response) {
  res.json(await pettyCashSummary(req.auth!.storeId));
}

export async function pettyCashTopUp(req: Request, res: Response) {
  const { amount, note } = z.object({ amount: z.coerce.number().positive().max(10_000_000), note: z.string().trim().max(200).optional().nullable() }).parse(req.body);
  await topUpPettyCash({ storeId: req.auth!.storeId, amount, note, actor: await actorOf(req) });
  res.status(201).json(await pettyCashSummary(req.auth!.storeId));
}

export async function pettyCashAdjust(req: Request, res: Response) {
  const { amount, note } = z.object({ amount: z.coerce.number().refine((n) => n !== 0, "Enter a non-zero amount"), note: z.string().trim().min(3, "Give a reason").max(200) }).parse(req.body);
  await adjustPettyCash({ storeId: req.auth!.storeId, amount, note, actor: await actorOf(req) });
  res.status(201).json(await pettyCashSummary(req.auth!.storeId));
}

/** Consolidated Excel for the selected filters (head office: all branches). */
export async function exportExcel(req: Request, res: Response) {
  const filters = scopedFilters(req);
  const rows = await prisma.expense.findMany({
    where: expenseWhere(filters),
    include: expenseInclude,
    orderBy: [{ store: { name: "asc" } }, { businessDate: "asc" }, { expenseNo: "asc" }],
  });
  const buffer = await buildConsolidatedExpenseWorkbook({ rows, from: filters.from, to: filters.to, title: `Expenses ${filters.from ?? ""} ${filters.to ?? businessDateString()}` });
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="Deepakshi_Expenses_${filters.from ?? "all"}_to_${filters.to ?? businessDateString()}.xlsx"`);
  res.send(buffer);
}
