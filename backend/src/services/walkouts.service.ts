import { Prisma, type FollowUpStatus, type WalkoutReason } from "@prisma/client";
import { prisma } from "@/prismaClient";
import { ApiError } from "@/middleware/errorHandler";
import { num } from "@/utils/money";
import { businessDateString, dateOnlyString, parseDateOnly } from "@/utils/businessDate";
import { formatEmployeeCode } from "@/utils/employeeCode";
import { walkoutReasonLabel } from "@/services/eod.service";

export interface WalkoutActor {
  userId: string;
  userName: string;
  role: "SUPER_ADMIN" | "MANAGER" | "CASHIER";
  storeId: string;
}

export const walkoutInclude = {
  store: { select: { name: true, code: true } },
  salesperson: { select: { id: true, name: true, employeeNo: true } },
  enteredBy: { select: { name: true } },
} satisfies Prisma.WalkoutInclude;

type WalkoutRow = Prisma.WalkoutGetPayload<{ include: typeof walkoutInclude }>;

export function toWalkoutDto(w: WalkoutRow) {
  return {
    id: w.id,
    walkoutNo: w.walkoutNo,
    walkoutCode: `WO-${String(w.walkoutNo).padStart(5, "0")}`,
    storeId: w.storeId,
    storeName: w.store.name,
    occurredAt: w.occurredAt,
    businessDate: dateOnlyString(w.businessDate),
    salesperson: { id: w.salesperson.id, name: w.salesperson.name, code: formatEmployeeCode(w.salesperson.employeeNo) },
    groupSize: w.groupSize,
    productCategory: w.productCategory,
    budget: w.budget === null ? null : num(w.budget),
    reasons: w.reasons,
    reasonLabels: w.reasons.map(walkoutReasonLabel),
    remarks: w.remarks,
    customerName: w.customerName,
    customerMobile: w.customerMobile,
    followUpConsent: w.followUpConsent,
    followUpRequired: w.followUpRequired,
    followUpDate: w.followUpDate ? dateOnlyString(w.followUpDate) : null,
    followUpStatus: w.followUpStatus,
    enteredById: w.enteredById,
    enteredByName: w.enteredBy.name,
    createdAt: w.createdAt,
    updatedAt: w.updatedAt,
    voided: Boolean(w.voidedAt),
    voidedAt: w.voidedAt,
    voidReason: w.voidReason,
  };
}

export interface WalkoutInput {
  occurredAt?: Date;
  salespersonId: string;
  groupSize: number;
  productCategory?: string | null;
  budget?: number | null;
  reasons: WalkoutReason[];
  remarks?: string | null;
  customerName?: string | null;
  customerMobile?: string | null;
  followUpConsent: boolean;
  followUpRequired: boolean;
  followUpDate?: string | null;
}

const clean = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);

/** Cross-field rules shared by create and edit. */
function validate(input: WalkoutInput) {
  if (input.reasons.length === 0) throw new ApiError(400, "Pick at least one reason");
  if (input.reasons.includes("OTHER") && !clean(input.remarks)) throw new ApiError(400, "Remarks are needed when the reason is Other");
  if (input.followUpRequired && !input.followUpConsent) throw new ApiError(400, "Follow-up needs the customer's consent");
  if (input.followUpConsent) {
    const mobile = clean(input.customerMobile);
    if (!mobile || !/^[0-9+\-\s]{7,15}$/.test(mobile)) throw new ApiError(400, "Enter the customer's mobile number to record consent");
  }
  if (input.followUpRequired && !input.followUpDate) throw new ApiError(400, "Pick the follow-up date");
}

async function assertSalesperson(storeId: string, employeeId: string) {
  const employee = await prisma.employee.findUnique({ where: { id: employeeId } });
  if (!employee || employee.storeId !== storeId) throw new ApiError(400, "Pick a salesperson from this branch");
  if (employee.status === "RESIGNED" || employee.status === "TERMINATED") throw new ApiError(400, "That employee no longer works here");
}

function snapshot(w: WalkoutRow) {
  const dto = toWalkoutDto(w);
  return JSON.parse(JSON.stringify({ ...dto, store: undefined })) as Prisma.InputJsonValue;
}

async function audit(tx: Prisma.TransactionClient, walkoutId: string, action: string, actor: WalkoutActor, before: Prisma.InputJsonValue | null, after: Prisma.InputJsonValue | null) {
  await tx.walkoutAudit.create({
    data: { walkoutId, action, userId: actor.userId, userName: actor.userName, before: before ?? Prisma.JsonNull, after: after ?? Prisma.JsonNull },
  });
}

function dataFrom(input: WalkoutInput) {
  const consent = input.followUpConsent;
  const required = consent && input.followUpRequired;
  return {
    salespersonId: input.salespersonId,
    groupSize: input.groupSize,
    productCategory: clean(input.productCategory),
    budget: input.budget ?? null,
    reasons: input.reasons,
    remarks: clean(input.remarks),
    customerName: consent ? clean(input.customerName) : clean(input.customerName),
    customerMobile: consent ? clean(input.customerMobile) : null,
    followUpConsent: consent,
    followUpRequired: required,
    followUpDate: required ? parseDateOnly(input.followUpDate) : null,
  };
}

export async function createWalkout(input: WalkoutInput, actor: WalkoutActor) {
  validate(input);
  await assertSalesperson(actor.storeId, input.salespersonId);
  const now = new Date();
  const occurredAt = input.occurredAt && actor.role !== "CASHIER" ? input.occurredAt : now;
  if (occurredAt.getTime() > now.getTime() + 60_000) throw new ApiError(400, "Time cannot be in the future");
  const ymd = businessDateString(occurredAt);
  if (actor.role === "MANAGER" && Date.parse(businessDateString()) - Date.parse(ymd) > 7 * 86_400_000) throw new ApiError(400, "Managers can record walkouts up to 7 days back");
  const data = dataFrom(input);
  return prisma.$transaction(async (tx) => {
    const row = await tx.walkout.create({
      data: {
        ...data,
        followUpStatus: data.followUpRequired ? "PENDING" : null,
        storeId: actor.storeId,
        occurredAt,
        businessDate: parseDateOnly(ymd)!,
        enteredById: actor.userId,
      },
      include: walkoutInclude,
    });
    await audit(tx, row.id, "CREATED", actor, null, snapshot(row));
    return row;
  });
}

export async function updateWalkout(id: string, input: WalkoutInput, actor: WalkoutActor) {
  validate(input);
  const existing = await prisma.walkout.findUnique({ where: { id }, include: walkoutInclude });
  if (!existing) throw new ApiError(404, "Walkout not found");
  if (actor.role !== "SUPER_ADMIN" && existing.storeId !== actor.storeId) throw new ApiError(403, "That walkout belongs to another branch");
  if (existing.voidedAt) throw new ApiError(400, "A voided walkout cannot be edited");
  if (actor.role === "CASHIER") {
    if (existing.enteredById !== actor.userId) throw new ApiError(403, "You can only edit walkouts you recorded");
    if (dateOnlyString(existing.businessDate) !== businessDateString()) throw new ApiError(403, "Cashiers can edit only today's walkouts");
  }
  await assertSalesperson(existing.storeId, input.salespersonId);
  const data = dataFrom(input);
  return prisma.$transaction(async (tx) => {
    const row = await tx.walkout.update({
      where: { id },
      data: {
        ...data,
        followUpStatus: data.followUpRequired ? (existing.followUpStatus ?? "PENDING") : null,
      },
      include: walkoutInclude,
    });
    await audit(tx, id, "EDITED", actor, snapshot(existing), snapshot(row));
    return row;
  });
}

export async function updateFollowUp(id: string, input: { status: FollowUpStatus; date?: string | null; note?: string | null }, actor: WalkoutActor) {
  const existing = await prisma.walkout.findUnique({ where: { id }, include: walkoutInclude });
  if (!existing) throw new ApiError(404, "Walkout not found");
  if (actor.role !== "SUPER_ADMIN" && existing.storeId !== actor.storeId) throw new ApiError(403, "That walkout belongs to another branch");
  if (existing.voidedAt) throw new ApiError(400, "A voided walkout cannot be changed");
  if (!existing.followUpConsent) throw new ApiError(400, "The customer did not consent to follow-up");
  const note = clean(input.note);
  return prisma.$transaction(async (tx) => {
    const row = await tx.walkout.update({
      where: { id },
      data: {
        followUpRequired: true,
        followUpStatus: input.status,
        followUpDate: input.date ? parseDateOnly(input.date) : existing.followUpDate,
        remarks: note ? [existing.remarks, `[Follow-up ${businessDateString()}] ${note}`].filter(Boolean).join("\n") : existing.remarks,
      },
      include: walkoutInclude,
    });
    await audit(tx, id, "FOLLOW_UP", actor, snapshot(existing), snapshot(row));
    return row;
  });
}

export async function voidWalkout(id: string, reason: string, actor: WalkoutActor) {
  const existing = await prisma.walkout.findUnique({ where: { id }, include: walkoutInclude });
  if (!existing) throw new ApiError(404, "Walkout not found");
  if (actor.role !== "SUPER_ADMIN" && existing.storeId !== actor.storeId) throw new ApiError(403, "That walkout belongs to another branch");
  if (existing.voidedAt) throw new ApiError(400, "Already voided");
  return prisma.$transaction(async (tx) => {
    const row = await tx.walkout.update({
      where: { id },
      data: { voidedAt: new Date(), voidedById: actor.userId, voidReason: reason.trim() },
      include: walkoutInclude,
    });
    await audit(tx, id, "VOIDED", actor, snapshot(existing), snapshot(row));
    return row;
  });
}

export async function walkoutHistory(id: string, actor: WalkoutActor) {
  const w = await prisma.walkout.findUnique({ where: { id }, select: { storeId: true } });
  if (!w) throw new ApiError(404, "Walkout not found");
  if (actor.role !== "SUPER_ADMIN" && w.storeId !== actor.storeId) throw new ApiError(403, "That walkout belongs to another branch");
  const rows = await prisma.walkoutAudit.findMany({ where: { walkoutId: id }, orderBy: { createdAt: "asc" } });
  return rows.map((r) => ({ id: r.id, action: r.action, userName: r.userName, createdAt: r.createdAt, before: r.before, after: r.after }));
}

export interface WalkoutFilters {
  storeId?: string;
  from?: string;
  to?: string;
  salespersonId?: string;
  reason?: WalkoutReason;
  followUp?: "PENDING" | "ANY";
  includeVoided?: boolean;
  enteredById?: string;
}

export async function listWalkouts(f: WalkoutFilters) {
  const where: Prisma.WalkoutWhereInput = {};
  if (f.storeId) where.storeId = f.storeId;
  if (f.salespersonId) where.salespersonId = f.salespersonId;
  if (f.reason) where.reasons = { has: f.reason };
  if (f.enteredById) where.enteredById = f.enteredById;
  if (!f.includeVoided) where.voidedAt = null;
  const from = parseDateOnly(f.from);
  const to = parseDateOnly(f.to);
  if (from || to) where.businessDate = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };
  if (f.followUp === "PENDING") {
    where.followUpRequired = true;
    where.followUpStatus = { in: ["PENDING", "CONTACTED"] };
  }
  const rows = await prisma.walkout.findMany({ where, include: walkoutInclude, orderBy: [{ occurredAt: "desc" }], take: 500 });
  const live = rows.filter((r) => !r.voidedAt);

  const byReason = new Map<string, number>();
  const bySalesperson = new Map<string, { name: string; code: string; records: number; people: number }>();
  for (const w of live) {
    for (const r of w.reasons) byReason.set(r, (byReason.get(r) ?? 0) + 1);
    const key = w.salesperson.id;
    const cur = bySalesperson.get(key) ?? { name: w.salesperson.name, code: formatEmployeeCode(w.salesperson.employeeNo), records: 0, people: 0 };
    cur.records += 1;
    cur.people += w.groupSize;
    bySalesperson.set(key, cur);
  }
  return {
    items: rows.map(toWalkoutDto),
    summary: {
      records: live.length,
      people: live.reduce((s, w) => s + w.groupSize, 0),
      followUpsPending: live.filter((w) => w.followUpRequired && (w.followUpStatus === "PENDING" || w.followUpStatus === "CONTACTED")).length,
      byReason: [...byReason.entries()].map(([reason, count]) => ({ reason, label: walkoutReasonLabel(reason), count })).sort((a, b) => b.count - a.count),
      bySalesperson: [...bySalesperson.values()].sort((a, b) => b.people - a.people),
    },
  };
}

