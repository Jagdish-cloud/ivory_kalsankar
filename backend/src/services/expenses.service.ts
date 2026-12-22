import { ExpenseApprovalStatus, ExpensePaymentMethod, Prisma, PettyCashEntryType, UserRole } from "@prisma/client";
import { prisma } from "@/prismaClient";
import { ApiError } from "@/middleware/errorHandler";
import { num, round2 } from "@/utils/money";
import { businessDateString, businessDateValue, dateOnlyString, parseDateOnly } from "@/utils/businessDate";

export type Tx = Prisma.TransactionClient;

const LIMIT_KEY = "expense.managerLimit";
const DEFAULT_MANAGER_LIMIT = 5000;
/** How many days back a manager may date an expense (cashiers: today only). */
const MANAGER_BACKDATE_DAYS = 7;

export interface Actor {
  userId: string;
  userName: string;
  role: UserRole;
  /** Store the request acts in. */
  storeId: string;
}

export async function getManagerLimit(db: Tx | typeof prisma = prisma): Promise<number> {
  const row = await db.appSetting.findUnique({ where: { key: LIMIT_KEY } });
  const n = row ? Number(row.value) : DEFAULT_MANAGER_LIMIT;
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_MANAGER_LIMIT;
}

export async function setManagerLimit(limit: number) {
  await prisma.appSetting.upsert({ where: { key: LIMIT_KEY }, update: { value: String(limit) }, create: { key: LIMIT_KEY, value: String(limit) } });
}

export const expenseInclude = {
  category: true,
  store: { select: { id: true, name: true, code: true, chain: true } },
  recordedBy: { select: { id: true, name: true } },
  recordedByEmployee: { select: { employeeNo: true } },
  approvedBy: { select: { id: true, name: true } },
} satisfies Prisma.ExpenseInclude;

export type ExpenseRow = Prisma.ExpenseGetPayload<{ include: typeof expenseInclude }>;

export function expenseCode(no: number) {
  return `EXP-${String(no).padStart(5, "0")}`;
}

export function toExpenseDto(e: ExpenseRow) {
  return {
    id: e.id,
    expenseNo: e.expenseNo,
    code: expenseCode(e.expenseNo),
    store: e.store,
    businessDate: dateOnlyString(e.businessDate),
    createdAt: e.createdAt,
    category: { id: e.category.id, name: e.category.name },
    description: e.description,
    amount: num(e.amount),
    paymentMethod: e.paymentMethod,
    receiptDocumentId: e.receiptDocumentId,
    noReceiptFlag: e.noReceiptFlag,
    flagReviewedAt: e.flagReviewedAt,
    recordedBy: e.recordedBy.name,
    approvalStatus: e.approvalStatus,
    approvedBy: e.approvedBy?.name ?? null,
    approvedAt: e.approvedAt,
    approvalNote: e.approvalNote,
  };
}

// ---------------------------------------------------------------------------
// Petty cash
// ---------------------------------------------------------------------------

export async function pettyCashBalance(db: Tx | typeof prisma, storeId: string): Promise<number> {
  const last = await db.pettyCashLedger.findFirst({ where: { storeId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
  return last ? num(last.balanceAfter) : 0;
}

async function addPettyCashEntry(
  tx: Tx,
  args: { storeId: string; type: PettyCashEntryType; amount: number; note?: string | null; expenseId?: string | null; actor: Pick<Actor, "userId" | "userName"> }
) {
  // Serialise petty-cash movements per store so the running balance can never be lost to a race.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"petty:" + args.storeId}))`;
  const balance = await pettyCashBalance(tx, args.storeId);
  const next = round2(balance + args.amount);
  if (next < -0.009) throw new ApiError(400, `Not enough petty cash (balance ₹${balance.toFixed(2)})`);
  return tx.pettyCashLedger.create({
    data: {
      storeId: args.storeId,
      entryType: args.type,
      amount: args.amount,
      balanceAfter: next,
      expenseId: args.expenseId ?? null,
      note: args.note ?? null,
      userId: args.actor.userId,
      userName: args.actor.userName,
      businessDate: businessDateValue(),
    },
  });
}

export async function topUpPettyCash(args: { storeId: string; amount: number; note?: string | null; actor: Actor }) {
  if (!(args.amount > 0)) throw new ApiError(400, "Enter an amount above zero");
  return prisma.$transaction((tx) => addPettyCashEntry(tx, { storeId: args.storeId, type: "TOPUP", amount: round2(args.amount), note: args.note, actor: args.actor }));
}

/** Signed correction (super admin) - e.g. after a physical count. */
export async function adjustPettyCash(args: { storeId: string; amount: number; note: string; actor: Actor }) {
  if (!args.amount) throw new ApiError(400, "Enter a non-zero adjustment");
  return prisma.$transaction((tx) => addPettyCashEntry(tx, { storeId: args.storeId, type: "ADJUSTMENT", amount: round2(args.amount), note: args.note, actor: args.actor }));
}

export async function pettyCashSummary(storeId: string) {
  const [balance, entries] = await Promise.all([
    pettyCashBalance(prisma, storeId),
    prisma.pettyCashLedger.findMany({ where: { storeId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 100 }),
  ]);
  return {
    balance,
    entries: entries.map((e) => ({
      id: e.id,
      type: e.entryType,
      amount: num(e.amount),
      balanceAfter: num(e.balanceAfter),
      note: e.note,
      userName: e.userName,
      businessDate: dateOnlyString(e.businessDate),
      createdAt: e.createdAt,
      expenseId: e.expenseId,
    })),
  };
}

// ---------------------------------------------------------------------------
// Expenses
// ---------------------------------------------------------------------------

async function audit(tx: Tx, expenseId: string, action: string, actor: Actor, before: unknown, after: unknown, note?: string | null) {
  await tx.expenseAudit.create({
    data: {
      expenseId,
      action,
      userId: actor.userId,
      userName: actor.userName,
      before: before === null || before === undefined ? Prisma.JsonNull : (before as Prisma.InputJsonValue),
      after: after === null || after === undefined ? Prisma.JsonNull : (after as Prisma.InputJsonValue),
      note: note ?? null,
    },
  });
}

const snapshot = (e: { categoryId: string; description: string; amount: Prisma.Decimal | number; paymentMethod: string; businessDate: Date; receiptDocumentId: string | null; approvalStatus: string }) => ({
  categoryId: e.categoryId,
  description: e.description,
  amount: num(e.amount),
  paymentMethod: e.paymentMethod,
  businessDate: dateOnlyString(e.businessDate),
  receiptDocumentId: e.receiptDocumentId,
  approvalStatus: e.approvalStatus,
});

function resolveBusinessDate(text: string | undefined, role: UserRole): Date {
  const today = businessDateValue();
  if (!text) return today;
  const date = parseDateOnly(text);
  if (!date) throw new ApiError(400, "Use a date like 2026-12-31");
  if (date > today) throw new ApiError(400, "An expense cannot be dated in the future");
  if (role !== "SUPER_ADMIN") {
    const days = Math.round((today.getTime() - date.getTime()) / 86_400_000);
    const allowed = role === "MANAGER" ? MANAGER_BACKDATE_DAYS : 0;
    if (days > allowed) throw new ApiError(403, role === "MANAGER" ? `Managers can date an expense up to ${MANAGER_BACKDATE_DAYS} days back` : "Cashiers can only record today's expenses");
  }
  return date;
}

/**
 * Who may approve: a cashier's expense needs a manager (up to the limit) or the super admin; anything above the
 * manager limit needs the super admin. Expenses recorded by someone who may approve them start approved.
 */
function initialStatus(role: UserRole, amount: number, limit: number): ExpenseApprovalStatus {
  if (role === "SUPER_ADMIN") return "APPROVED";
  if (role === "MANAGER" && amount <= limit) return "APPROVED";
  return "PENDING";
}

export interface ExpenseInput {
  categoryId: string;
  description: string;
  amount: number;
  paymentMethod: ExpensePaymentMethod;
  businessDate?: string;
  receiptDocumentId?: string | null;
}

async function assertCategory(tx: Tx, id: string) {
  const category = await tx.expenseCategory.findUnique({ where: { id } });
  if (!category || !category.isActive) throw new ApiError(400, "Choose a valid expense category");
}

async function assertReceipt(tx: Tx, documentId: string | null | undefined) {
  if (!documentId) return;
  const doc = await tx.document.findFirst({ where: { id: documentId, deletedAt: null } });
  if (!doc) throw new ApiError(400, "The receipt file was not found. Upload it again.");
}

export async function createExpense(input: ExpenseInput & { actor: Actor }) {
  const { actor } = input;
  if (!(input.amount > 0)) throw new ApiError(400, "Enter an amount above zero");
  const amount = round2(input.amount);
  const limit = await getManagerLimit();

  return prisma.$transaction(
    async (tx) => {
      await assertCategory(tx, input.categoryId);
      await assertReceipt(tx, input.receiptDocumentId);
      const employee = await tx.employee.findUnique({ where: { userId: actor.userId }, select: { id: true } });
      const created = await tx.expense.create({
        data: {
          storeId: actor.storeId,
          businessDate: resolveBusinessDate(input.businessDate, actor.role),
          categoryId: input.categoryId,
          description: input.description,
          amount,
          paymentMethod: input.paymentMethod,
          receiptDocumentId: input.receiptDocumentId ?? null,
          noReceiptFlag: !input.receiptDocumentId,
          recordedById: actor.userId,
          recordedByEmployeeId: employee?.id ?? null,
          approvalStatus: initialStatus(actor.role, amount, limit),
          ...(initialStatus(actor.role, amount, limit) === "APPROVED" ? { approvedById: actor.userId, approvedAt: new Date() } : {}),
        },
      });
      if (input.paymentMethod === "PETTY_CASH") {
        await addPettyCashEntry(tx, { storeId: actor.storeId, type: "EXPENSE", amount: -amount, expenseId: created.id, note: input.description, actor });
      }
      await audit(tx, created.id, "CREATED", actor, null, snapshot(created));
      return tx.expense.findUniqueOrThrow({ where: { id: created.id }, include: expenseInclude });
    },
    { timeout: 15_000 }
  );
}

function assertCanTouch(expense: { storeId: string }, actor: Actor) {
  if (actor.role !== "SUPER_ADMIN" && expense.storeId !== actor.storeId) throw new ApiError(404, "Expense not found");
}

export async function updateExpense(args: { id: string; patch: Partial<ExpenseInput>; actor: Actor }) {
  const { actor } = args;
  const limit = await getManagerLimit();
  return prisma.$transaction(
    async (tx) => {
      const existing = await tx.expense.findUnique({ where: { id: args.id } });
      if (!existing) throw new ApiError(404, "Expense not found");
      assertCanTouch(existing, actor);
      if (existing.approvalStatus === "REJECTED") throw new ApiError(409, "A rejected expense cannot be edited - record a new one");
      // Settled expenses are locked for everyone except the super admin; cashiers only touch their own pending ones.
      if (existing.approvalStatus === "APPROVED" && actor.role !== "SUPER_ADMIN") throw new ApiError(403, "Only the super admin can edit an approved expense");
      if (actor.role === "CASHIER" && existing.recordedById !== actor.userId) throw new ApiError(403, "You can only edit expenses you recorded");

      const patch = args.patch;
      if (patch.categoryId) await assertCategory(tx, patch.categoryId);
      if (patch.receiptDocumentId) await assertReceipt(tx, patch.receiptDocumentId);
      const amount = patch.amount !== undefined ? round2(patch.amount) : num(existing.amount);
      if (!(amount > 0)) throw new ApiError(400, "Enter an amount above zero");
      const method = patch.paymentMethod ?? existing.paymentMethod;
      const receiptId = patch.receiptDocumentId !== undefined ? patch.receiptDocumentId : existing.receiptDocumentId;

      // Petty cash follows the edit: reverse the old debit, apply the new one.
      const oldDebit = existing.paymentMethod === "PETTY_CASH" ? num(existing.amount) : 0;
      const newDebit = method === "PETTY_CASH" ? amount : 0;
      const net = round2(newDebit - oldDebit);
      if (net !== 0) {
        await addPettyCashEntry(tx, { storeId: existing.storeId, type: "ADJUSTMENT", amount: -net, expenseId: existing.id, note: `Expense ${expenseCode(existing.expenseNo)} edited`, actor });
      }

      // An edit that pushes a manager-approved expense over the limit sends it back for the super admin.
      let status = existing.approvalStatus;
      let approvedPatch: Prisma.ExpenseUncheckedUpdateInput = {};
      if (actor.role !== "SUPER_ADMIN" && status === "PENDING" && initialStatus(actor.role, amount, limit) === "APPROVED") {
        status = "APPROVED";
        approvedPatch = { approvedById: actor.userId, approvedAt: new Date() };
      }

      const updated = await tx.expense.update({
        where: { id: existing.id },
        data: {
          ...(patch.categoryId ? { categoryId: patch.categoryId } : {}),
          ...(patch.description !== undefined ? { description: patch.description } : {}),
          amount,
          paymentMethod: method,
          ...(patch.businessDate ? { businessDate: resolveBusinessDate(patch.businessDate, actor.role) } : {}),
          receiptDocumentId: receiptId ?? null,
          noReceiptFlag: receiptId ? false : existing.noReceiptFlag || !receiptId,
          ...(receiptId && !existing.receiptDocumentId ? { flagReviewedAt: null } : {}),
          approvalStatus: status,
          ...approvedPatch,
        },
      });
      await audit(tx, existing.id, "EDITED", actor, snapshot(existing), snapshot(updated));
      return tx.expense.findUniqueOrThrow({ where: { id: existing.id }, include: expenseInclude });
    },
    { timeout: 15_000 }
  );
}

export async function decideExpense(args: { id: string; decision: "APPROVE" | "REJECT"; note?: string | null; actor: Actor }) {
  const { actor } = args;
  if (actor.role === "CASHIER") throw new ApiError(403, "Only a manager or super admin can approve expenses");
  const limit = await getManagerLimit();
  return prisma.$transaction(
    async (tx) => {
      const existing = await tx.expense.findUnique({ where: { id: args.id } });
      if (!existing) throw new ApiError(404, "Expense not found");
      assertCanTouch(existing, actor);
      if (existing.approvalStatus !== "PENDING") throw new ApiError(409, `This expense is already ${existing.approvalStatus.toLowerCase()}`);
      const amount = num(existing.amount);
      if (actor.role === "MANAGER") {
        if (amount > limit) throw new ApiError(403, `Expenses above ₹${limit.toLocaleString("en-IN")} need the super admin's approval`);
        if (existing.recordedById === actor.userId) throw new ApiError(403, "You cannot approve an expense you recorded yourself");
      }
      if (args.decision === "REJECT" && (!args.note || args.note.trim().length < 3)) throw new ApiError(400, "Give a reason for rejecting");

      const status: ExpenseApprovalStatus = args.decision === "APPROVE" ? "APPROVED" : "REJECTED";
      const updated = await tx.expense.update({
        where: { id: existing.id },
        data: { approvalStatus: status, approvedById: actor.userId, approvedAt: new Date(), approvalNote: args.note?.trim() || null },
      });
      if (status === "REJECTED" && existing.paymentMethod === "PETTY_CASH") {
        await addPettyCashEntry(tx, { storeId: existing.storeId, type: "ADJUSTMENT", amount, expenseId: existing.id, note: `Expense ${expenseCode(existing.expenseNo)} rejected`, actor });
      }
      await audit(tx, existing.id, status, actor, snapshot(existing), snapshot(updated), args.note);
      return tx.expense.findUniqueOrThrow({ where: { id: existing.id }, include: expenseInclude });
    },
    { timeout: 15_000 }
  );
}

/** Head office marks a "no receipt" flag as looked at. */
export async function reviewNoReceiptFlag(args: { id: string; actor: Actor }) {
  if (args.actor.role !== "SUPER_ADMIN") throw new ApiError(403, "Only the super admin can review flags");
  return prisma.$transaction(async (tx) => {
    const existing = await tx.expense.findUnique({ where: { id: args.id } });
    if (!existing) throw new ApiError(404, "Expense not found");
    await tx.expense.update({ where: { id: existing.id }, data: { flagReviewedAt: new Date() } });
    await audit(tx, existing.id, "FLAG_REVIEWED", args.actor, null, null);
    return tx.expense.findUniqueOrThrow({ where: { id: existing.id }, include: expenseInclude });
  });
}

export interface ExpenseFilters {
  /** Restrict to one store; undefined = every store (super admin only). */
  storeId?: string;
  from?: string;
  to?: string;
  categoryId?: string;
  status?: ExpenseApprovalStatus;
  paymentMethod?: ExpensePaymentMethod;
  flaggedOnly?: boolean;
  recordedById?: string;
}

export function expenseWhere(filters: ExpenseFilters): Prisma.ExpenseWhereInput {
  const from = parseDateOnly(filters.from);
  const to = parseDateOnly(filters.to);
  return {
    ...(filters.storeId ? { storeId: filters.storeId } : {}),
    ...(from || to ? { businessDate: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
    ...(filters.categoryId ? { categoryId: filters.categoryId } : {}),
    ...(filters.status ? { approvalStatus: filters.status } : {}),
    ...(filters.paymentMethod ? { paymentMethod: filters.paymentMethod } : {}),
    ...(filters.recordedById ? { recordedById: filters.recordedById } : {}),
    ...(filters.flaggedOnly ? { noReceiptFlag: true, flagReviewedAt: null } : {}),
  };
}

export async function listExpenses(filters: ExpenseFilters) {
  const where = expenseWhere(filters);
  const [rows, totals] = await Promise.all([
    prisma.expense.findMany({ where, include: expenseInclude, orderBy: [{ businessDate: "desc" }, { expenseNo: "desc" }], take: 500 }),
    prisma.expense.groupBy({ by: ["approvalStatus"], where, _sum: { amount: true }, _count: { _all: true } }),
  ]);
  const sumFor = (s: ExpenseApprovalStatus) => num(totals.find((t) => t.approvalStatus === s)?._sum.amount ?? 0);
  return {
    items: rows.map(toExpenseDto),
    totals: {
      approved: sumFor("APPROVED"),
      pending: sumFor("PENDING"),
      rejected: sumFor("REJECTED"),
      pendingCount: totals.find((t) => t.approvalStatus === "PENDING")?._count._all ?? 0,
    },
  };
}

export async function expenseHistory(id: string, actor: Actor) {
  const expense = await prisma.expense.findUnique({ where: { id } });
  if (!expense) throw new ApiError(404, "Expense not found");
  assertCanTouch(expense, actor);
  return prisma.expenseAudit.findMany({ where: { expenseId: id }, orderBy: { createdAt: "asc" } });
}

export async function listCategories(includeInactive = false) {
  return prisma.expenseCategory.findMany({ where: includeInactive ? {} : { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
}

export async function saveCategory(args: { id?: string; name?: string; isActive?: boolean }) {
  if (args.id) {
    return prisma.expenseCategory.update({ where: { id: args.id }, data: { ...(args.name ? { name: args.name } : {}), ...(args.isActive !== undefined ? { isActive: args.isActive } : {}) } });
  }
  if (!args.name) throw new ApiError(400, "Category name is required");
  if (await prisma.expenseCategory.findUnique({ where: { name: args.name } })) throw new ApiError(409, "That category already exists");
  const max = await prisma.expenseCategory.aggregate({ _max: { sortOrder: true } });
  return prisma.expenseCategory.create({ data: { name: args.name, sortOrder: (max._max.sortOrder ?? 0) + 1 } });
}

export const todayString = businessDateString;
