import { Prisma } from "@prisma/client";
import { prisma } from "@/prismaClient";
import { logger } from "@/config/logger";
import { ApiError } from "@/middleware/errorHandler";
import { num, round2 } from "@/utils/money";
import { businessDateString, businessDayRange, dateOnlyString, parseDateOnly } from "@/utils/businessDate";
import { sendMail } from "@/services/mailer.service";
import { archiveBuffer, downloadDocument } from "@/services/documents.service";
import { dailyAttendance } from "@/services/attendance.service";
import { expenseInclude, pettyCashBalance } from "@/services/expenses.service";
import { buildStoreDailyExpenseWorkbook, expenseReportFileName, summariseExpenses } from "@/services/expenseReport.service";

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const PRICE_EDIT_REF = "Price edit:";

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const inr = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export interface DayFigures {
  date: string;
  storeId: string;
  sales: {
    invoices: number;
    pieces: number;
    total: number;
    discount: number;
    byMethod: { method: string; amount: number }[];
  };
  returns: { creditNotes: number; creditTotal: number; refunds: { method: string; amount: number }[]; cashRefunds: number };
  expenses: {
    total: number;
    count: number;
    pendingCount: number;
    noReceiptCount: number;
    cashTotal: number;
    byCategory: { name: string; amount: number; count: number }[];
    byMethod: { method: string; amount: number; count: number }[];
  };
  cash: { cashSales: number; cashRefunds: number; cashExpenses: number; pettyCashBalance: number };
  attendance: { absent: string[]; notClockedOut: string[]; onLeave: string[]; present: number; total: number };
  walkouts: { count: number; people: number; byReason: { reason: string; count: number }[]; followUpsPending: number };
}

const REASON_LABEL: Record<string, string> = {
  PRICE_TOO_HIGH: "Price too high",
  DESIGN_NOT_AVAILABLE: "Design not available",
  COLOUR_NOT_AVAILABLE: "Colour not available",
  BUDGET_MISMATCH: "Budget mismatch",
  SIZE_OR_PRODUCT_UNAVAILABLE: "Size / product unavailable",
  COMPARING_OTHER_SHOPS: "Comparing other shops",
  WILL_RETURN_LATER: "Will return later",
  JUST_BROWSING: "Just browsing",
  UNHAPPY_WITH_SERVICE: "Unhappy with service",
  OTHER: "Other",
};
export const walkoutReasonLabel = (r: string) => REASON_LABEL[r] ?? r;

const METHOD_LABEL: Record<string, string> = { CASH: "Cash", UPI: "UPI", CARD: "Card", CREDIT_NOTE: "Credit note", STORE_CREDIT: "Store credit" };

/** Everything the end-of-day report needs for one branch and one business day. */
export async function computeDayFigures(storeId: string, ymd: string): Promise<{ figures: DayFigures; expenseRows: Awaited<ReturnType<typeof loadExpenses>> }> {
  const date = parseDateOnly(ymd);
  if (!date) throw new ApiError(400, "Use a date like 2026-12-31");
  const { start, end } = businessDayRange(ymd);

  const [invoices, edits, creditNotes, exchangeRefunds, expenseRows, attendance, walkouts, petty] = await Promise.all([
    prisma.invoice.findMany({
      where: { billedAtStoreId: storeId, status: "COMPLETED", createdAt: { gte: start, lt: end } },
      select: { grandTotal: true, discountTotal: true, totalQuantity: true, payments: { select: { method: true, amount: true, reference: true } } },
    }),
    prisma.invoiceEdit.findMany({
      where: { createdAt: { gte: start, lt: end }, invoice: { billedAtStoreId: storeId, status: "COMPLETED" } },
      select: { delta: true, settlementMethod: true },
    }),
    prisma.creditNote.findMany({ where: { billedAtStoreId: storeId, createdAt: { gte: start, lt: end } }, select: { totalAmount: true } }),
    prisma.returnExchange.findMany({
      where: { billedAtStoreId: storeId, createdAt: { gte: start, lt: end }, settlementType: "REFUND" },
      select: { settlementAmount: true, settlementMethod: true },
    }),
    loadExpenses(storeId, date),
    dailyAttendance(storeId, ymd),
    prisma.walkout.findMany({ where: { storeId, businessDate: date, voidedAt: null }, select: { groupSize: true, reasons: true, followUpRequired: true, followUpStatus: true } }),
    pettyCashBalance(prisma, storeId),
  ]);

  // Payments received per method. Price-edit adjustments are booked on the day they happened, not the invoice's day.
  const methodTotals = new Map<string, number>();
  const add = (method: string, amount: number) => methodTotals.set(method, round2((methodTotals.get(method) ?? 0) + amount));
  for (const inv of invoices) {
    for (const p of inv.payments) {
      if (p.reference?.startsWith(PRICE_EDIT_REF)) continue;
      add(p.method, num(p.amount));
    }
  }
  for (const e of edits) if (e.settlementMethod) add(e.settlementMethod, num(e.delta));

  const refundTotals = new Map<string, number>();
  for (const r of exchangeRefunds) {
    const method = r.settlementMethod ?? "CASH";
    refundTotals.set(method, round2((refundTotals.get(method) ?? 0) + Math.abs(num(r.settlementAmount))));
  }

  const expenseSummary = summariseExpenses(expenseRows);
  const cashSales = round2(methodTotals.get("CASH") ?? 0);
  const cashRefunds = round2(refundTotals.get("CASH") ?? 0);

  const reasonCounts = new Map<string, number>();
  for (const w of walkouts) for (const reason of w.reasons) reasonCounts.set(reason, (reasonCounts.get(reason) ?? 0) + 1);

  const figures: DayFigures = {
    date: ymd,
    storeId,
    sales: {
      invoices: invoices.length,
      pieces: invoices.reduce((s, i) => s + i.totalQuantity, 0),
      total: round2(invoices.reduce((s, i) => s + num(i.grandTotal), 0) + edits.reduce((s, e) => s + num(e.delta), 0)),
      discount: round2(invoices.reduce((s, i) => s + num(i.discountTotal), 0)),
      byMethod: [...methodTotals.entries()].map(([method, amount]) => ({ method: METHOD_LABEL[method] ?? method, amount })),
    },
    returns: {
      creditNotes: creditNotes.length,
      creditTotal: round2(creditNotes.reduce((s, c) => s + num(c.totalAmount), 0)),
      refunds: [...refundTotals.entries()].map(([method, amount]) => ({ method: METHOD_LABEL[method] ?? method, amount })),
      cashRefunds,
    },
    expenses: {
      total: expenseSummary.total,
      count: expenseSummary.count,
      pendingCount: expenseRows.filter((e) => e.approvalStatus === "PENDING").length,
      noReceiptCount: expenseRows.filter((e) => e.approvalStatus !== "REJECTED" && !e.receiptDocumentId).length,
      cashTotal: expenseSummary.cashTotal,
      byCategory: expenseSummary.byCategory,
      byMethod: expenseSummary.byMethod,
    },
    cash: { cashSales, cashRefunds, cashExpenses: expenseSummary.cashTotal, pettyCashBalance: petty },
    attendance: {
      absent: attendance.items.filter((i) => i.status === "ABSENT").map((i) => `${i.name} (${i.code})`),
      notClockedOut: attendance.items.filter((i) => i.status === "CLOCKED_IN").map((i) => `${i.name} (${i.code})`),
      onLeave: attendance.items.filter((i) => i.status === "ON_LEAVE").map((i) => `${i.name} (${i.code})`),
      present: attendance.summary.present + attendance.summary.clockedIn,
      total: attendance.summary.total,
    },
    walkouts: {
      count: walkouts.length,
      people: walkouts.reduce((s, w) => s + w.groupSize, 0),
      byReason: [...reasonCounts.entries()].map(([reason, count]) => ({ reason: walkoutReasonLabel(reason), count })).sort((a, b) => b.count - a.count),
      followUpsPending: walkouts.filter((w) => w.followUpRequired && (w.followUpStatus === "PENDING" || w.followUpStatus === null)).length,
    },
  };
  return { figures, expenseRows };
}

async function loadExpenses(storeId: string, businessDate: Date) {
  return prisma.expense.findMany({ where: { storeId, businessDate }, include: expenseInclude, orderBy: { expenseNo: "asc" } });
}

/** Opening cash = what was counted (or expected) when the branch last closed. */
async function openingCashFor(storeId: string, date: Date): Promise<number> {
  const previous = await prisma.dailyClosing.findFirst({
    where: { storeId, businessDate: { lt: date } },
    orderBy: [{ businessDate: "desc" }, { version: "desc" }],
  });
  if (!previous) return 0;
  return num(previous.countedCash ?? previous.expectedCash);
}

export async function previewClosing(storeId: string, ymd: string) {
  const date = parseDateOnly(ymd)!;
  const [{ figures }, opening, existing] = await Promise.all([
    computeDayFigures(storeId, ymd),
    openingCashFor(storeId, parseDateOnly(ymd) ?? new Date()),
    prisma.dailyClosing.findFirst({ where: { storeId, businessDate: date }, orderBy: { version: "desc" } }),
  ]);
  const expected = round2(opening + figures.cash.cashSales - figures.cash.cashRefunds - figures.cash.cashExpenses);
  return { figures, openingCash: opening, expectedCash: expected, lastVersion: existing?.version ?? 0, lastClosedAt: existing?.closedAt ?? null };
}

// ---------------------------------------------------------------------------
// Email
// ---------------------------------------------------------------------------

function section(title: string, inner: string) {
  return `<h3 style="margin:18px 0 6px;font-size:14px;color:#111827;border-bottom:1px solid #e5e7eb;padding-bottom:4px">${escapeHtml(title)}</h3>${inner}`;
}
function table(headers: string[], rows: (string | number)[][]) {
  if (rows.length === 0) return `<p style="margin:4px 0;color:#6b7280;font-size:13px">None</p>`;
  const th = headers.map((h, i) => `<th style="text-align:${i === 0 ? "left" : "right"};padding:4px 8px;background:#f3f4f6;font-size:12px">${escapeHtml(h)}</th>`).join("");
  const body = rows
    .map((r) => `<tr>${r.map((c, i) => `<td style="text-align:${i === 0 ? "left" : "right"};padding:4px 8px;border-bottom:1px solid #f3f4f6;font-size:13px">${escapeHtml(String(c))}</td>`).join("")}</tr>`)
    .join("");
  return `<table style="border-collapse:collapse;width:100%;max-width:560px"><tr>${th}</tr>${body}</table>`;
}

export function buildEodHtml(args: {
  storeName: string;
  storeCode: string;
  figures: DayFigures;
  version: number;
  openingCash: number;
  expectedCash: number;
  countedCash: number | null;
  variance: number | null;
  automatic: boolean;
}) {
  const f = args.figures;
  const revised = args.version > 1;
  const parts: string[] = [];
  parts.push(
    `<div style="font-family:Arial,Helvetica,sans-serif;color:#111827;max-width:640px"><h2 style="margin:0">End-of-day report - ${escapeHtml(args.storeName)} (${escapeHtml(args.storeCode)})</h2>` +
      `<p style="margin:4px 0;color:#4b5563">Business date ${escapeHtml(f.date)}${args.automatic ? " - generated automatically" : ""}</p>` +
      (revised ? `<p style="margin:8px 0;padding:8px 12px;background:#fef2f2;color:#b91c1c;font-weight:bold">REVISED REPORT (version ${args.version}) - this replaces the earlier report for ${escapeHtml(f.date)}.</p>` : "")
  );
  parts.push(
    section(
      "Sales",
      `<p style="margin:4px 0;font-size:13px">${f.sales.invoices} invoice(s), ${f.sales.pieces} piece(s), total <b>${inr(f.sales.total)}</b>, discounts ${inr(f.sales.discount)}</p>` +
        table(["Payment method", "Received"], f.sales.byMethod.map((m) => [m.method, inr(m.amount)]))
    )
  );
  parts.push(
    section(
      "Returns & exchanges",
      `<p style="margin:4px 0;font-size:13px">${f.returns.creditNotes} credit note(s) worth ${inr(f.returns.creditTotal)}</p>` +
        table(["Refunded by", "Amount"], f.returns.refunds.map((m) => [m.method, inr(m.amount)]))
    )
  );
  parts.push(
    section(
      "Expenses",
      `<p style="margin:4px 0;font-size:13px">${f.expenses.count} expense(s), total <b>${inr(f.expenses.total)}</b>` +
        (f.expenses.pendingCount ? ` - <span style="color:#b45309">${f.expenses.pendingCount} awaiting approval</span>` : "") +
        (f.expenses.noReceiptCount ? ` - <span style="color:#b91c1c">${f.expenses.noReceiptCount} without receipt</span>` : "") +
        `</p>` +
        (f.expenses.count === 0 ? `<p style="margin:4px 0;font-size:13px"><b>Nil Expenses</b></p>` : table(["Category", "Amount"], f.expenses.byCategory.map((c) => [`${c.name} (${c.count})`, inr(c.amount)]))) +
        `<p style="margin:6px 0;font-size:12px;color:#6b7280">Itemised list is in the attached Excel file.</p>`
    )
  );
  parts.push(
    section(
      "Cash reconciliation",
      table(
        ["", "Amount"],
        [
          ["Opening cash", inr(args.openingCash)],
          ["+ Cash sales", inr(f.cash.cashSales)],
          ["- Cash refunds", inr(f.cash.cashRefunds)],
          ["- Cash expenses", inr(f.cash.cashExpenses)],
          ["Expected cash in drawer", inr(args.expectedCash)],
          ["Counted cash", args.countedCash === null ? "not counted" : inr(args.countedCash)],
          ["Variance", args.variance === null ? "-" : inr(args.variance)],
          ["Petty cash balance", inr(f.cash.pettyCashBalance)],
        ]
      )
    )
  );
  parts.push(
    section(
      "Attendance",
      `<p style="margin:4px 0;font-size:13px">${f.attendance.present} of ${f.attendance.total} present</p>` +
        (f.attendance.absent.length ? `<p style="margin:4px 0;font-size:13px;color:#b91c1c">Absent: ${escapeHtml(f.attendance.absent.join(", "))}</p>` : "") +
        (f.attendance.notClockedOut.length ? `<p style="margin:4px 0;font-size:13px;color:#b45309">Not clocked out: ${escapeHtml(f.attendance.notClockedOut.join(", "))}</p>` : "") +
        (f.attendance.onLeave.length ? `<p style="margin:4px 0;font-size:13px;color:#6b7280">On leave: ${escapeHtml(f.attendance.onLeave.join(", "))}</p>` : "")
    )
  );
  parts.push(
    section(
      "Customer walkouts",
      `<p style="margin:4px 0;font-size:13px">${f.walkouts.count} record(s), ${f.walkouts.people} people left without buying${f.walkouts.followUpsPending ? `, ${f.walkouts.followUpsPending} follow-up(s) pending` : ""}</p>` +
        table(["Reason", "Count"], f.walkouts.byReason.map((r) => [r.reason, r.count]))
    )
  );
  parts.push(`</div>`);
  return parts.join("");
}

// ---------------------------------------------------------------------------
// Close day
// ---------------------------------------------------------------------------

async function firstSuperAdminId() {
  const admin = await prisma.user.findFirst({ where: { role: "SUPER_ADMIN", isActive: true }, orderBy: { createdAt: "asc" }, select: { id: true } });
  return admin?.id ?? null;
}

async function emailClosing(closingId: string) {
  const closing = await prisma.dailyClosing.findUniqueOrThrow({ where: { id: closingId }, include: { store: true } });
  const ymd = dateOnlyString(closing.businessDate);
  const [{ figures, expenseRows }, recipients] = await Promise.all([
    computeDayFigures(closing.storeId, ymd),
    prisma.emailRecipient.findMany({ where: { isActive: true, receiveEod: true }, select: { email: true } }),
  ]);
  // The attachment must match what was filed, so rebuild it from the same version number and data.
  const { buffer } = await buildStoreDailyExpenseWorkbook({ storeName: closing.store.name, storeCode: closing.store.code, ymd, version: closing.version, rows: expenseRows });
  const fileName = closing.expenseReportFileName ?? expenseReportFileName(closing.store.name, ymd, closing.version);
  const html = buildEodHtml({
    storeName: closing.store.name,
    storeCode: closing.store.code,
    figures,
    version: closing.version,
    openingCash: num(closing.openingCash),
    expectedCash: num(closing.expectedCash),
    countedCash: closing.countedCash === null ? null : num(closing.countedCash),
    variance: closing.variance === null ? null : num(closing.variance),
    automatic: closing.closedById === "system",
  });
  const result = await sendMail({
    to: recipients.map((r) => r.email),
    subject: `${closing.version > 1 ? `REVISED (v${closing.version}) - ` : ""}EOD report - ${closing.store.name} - ${ymd}`,
    html,
    attachments: [{ filename: fileName, content: buffer, contentType: XLSX_MIME }],
  });
  await prisma.dailyClosing.update({
    where: { id: closing.id },
    data: { emailedAt: result.sent ? new Date() : null, emailResult: result.sent ? `Sent to ${result.recipients.length} recipient(s)` : (result.reason ?? "Not sent") },
  });
  return result;
}

export async function resendClosingEmail(closingId: string) {
  return emailClosing(closingId);
}

export interface CloseDayArgs {
  storeId: string;
  ymd: string;
  countedCash?: number | null;
  openingCash?: number | null;
  actor: { id: string; name: string };
  automatic?: boolean;
}

/** Files the day's closing as the next version (version 2+ is a "revised" report), archives the Excel and emails everyone. */
export async function closeDay(args: CloseDayArgs) {
  const date = parseDateOnly(args.ymd);
  if (!date) throw new ApiError(400, "Use a date like 2026-12-31");
  if (args.ymd > businessDateString()) throw new ApiError(400, "You cannot close a day that has not happened yet");
  const store = await prisma.store.findFirst({ where: { id: args.storeId, isActive: true } });
  if (!store) throw new ApiError(404, "Store not found");

  const { figures, expenseRows } = await computeDayFigures(args.storeId, args.ymd);
  const opening = args.openingCash ?? (await openingCashFor(args.storeId, date));
  const expected = round2(opening + figures.cash.cashSales - figures.cash.cashRefunds - figures.cash.cashExpenses);
  const counted = args.countedCash === undefined || args.countedCash === null ? null : round2(args.countedCash);
  const variance = counted === null ? null : round2(counted - expected);

  let closing;
  for (let attempt = 0; ; attempt += 1) {
    const last = await prisma.dailyClosing.findFirst({ where: { storeId: args.storeId, businessDate: date }, orderBy: { version: "desc" } });
    const version = (last?.version ?? 0) + 1;
    const fileName = expenseReportFileName(store.name, args.ymd, version);
    try {
      closing = await prisma.dailyClosing.create({
        data: {
          storeId: args.storeId,
          businessDate: date,
          version,
          isRevised: version > 1,
          openingCash: opening,
          cashSales: figures.cash.cashSales,
          cashRefunds: figures.cash.cashRefunds,
          cashExpenses: figures.cash.cashExpenses,
          expectedCash: expected,
          countedCash: counted,
          variance,
          pettyCashBalance: figures.cash.pettyCashBalance,
          expenseTotal: figures.expenses.total,
          expenseCount: figures.expenses.count,
          summary: figures as unknown as Prisma.InputJsonValue,
          expenseReportFileName: fileName,
          closedById: args.automatic ? "system" : args.actor.id,
          closedByName: args.automatic ? "System (automatic)" : args.actor.name,
        },
      });
      break;
    } catch (err) {
      // Two people closing at once: take the next version number.
      if (attempt < 2 && err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue;
      throw err;
    }
  }

  // Archive the Excel next to the other documents. Failure must not stop the email.
  try {
    const uploaderId = args.automatic ? await firstSuperAdminId() : args.actor.id;
    if (uploaderId) {
      const { buffer } = await buildStoreDailyExpenseWorkbook({ storeName: store.name, storeCode: store.code, ymd: args.ymd, version: closing.version, rows: expenseRows });
      const doc = await archiveBuffer({
        auth: { userId: uploaderId, storeId: store.id, role: "SUPER_ADMIN" },
        buffer,
        originalName: closing.expenseReportFileName ?? "expenses.xlsx",
        mimeType: XLSX_MIME,
        entityType: "EXPENSE_REPORT",
        shopId: store.id,
        entityId: closing.id,
      });
      closing = await prisma.dailyClosing.update({ where: { id: closing.id }, data: { expenseReportDocumentId: doc.id } });
    }
  } catch (err) {
    logger.warn({ err, closingId: closing.id }, "could not archive the expense report; emailing it anyway");
  }

  let emailed: Awaited<ReturnType<typeof emailClosing>> | null = null;
  try {
    emailed = await emailClosing(closing.id);
  } catch (err) {
    logger.error({ err, closingId: closing.id }, "EOD email failed");
    await prisma.dailyClosing.update({ where: { id: closing.id }, data: { emailResult: "Email failed - see server logs" } });
  }
  const fresh = await prisma.dailyClosing.findUniqueOrThrow({ where: { id: closing.id } });
  return { closing: fresh, emailed };
}

export function toClosingDto(c: Prisma.DailyClosingGetPayload<object> & { store?: { name: string; code: string } | null }) {
  return {
    id: c.id,
    storeId: c.storeId,
    store: c.store ? { name: c.store.name, code: c.store.code } : undefined,
    businessDate: dateOnlyString(c.businessDate),
    version: c.version,
    isRevised: c.isRevised,
    openingCash: num(c.openingCash),
    cashSales: num(c.cashSales),
    cashRefunds: num(c.cashRefunds),
    cashExpenses: num(c.cashExpenses),
    expectedCash: num(c.expectedCash),
    countedCash: c.countedCash === null ? null : num(c.countedCash),
    variance: c.variance === null ? null : num(c.variance),
    pettyCashBalance: num(c.pettyCashBalance),
    expenseTotal: num(c.expenseTotal),
    expenseCount: c.expenseCount,
    hasReport: Boolean(c.expenseReportDocumentId),
    reportFileName: c.expenseReportFileName,
    closedByName: c.closedByName,
    closedAt: c.closedAt,
    emailedAt: c.emailedAt,
    emailResult: c.emailResult,
  };
}

export async function closingReportUrl(closingId: string) {
  const closing = await prisma.dailyClosing.findUnique({ where: { id: closingId } });
  if (!closing) throw new ApiError(404, "Closing not found");
  if (!closing.expenseReportDocumentId) throw new ApiError(404, "The Excel report was not archived for this closing");
  const adminId = await firstSuperAdminId();
  if (!adminId) throw new ApiError(500, "No administrator available");
  return downloadDocument({ userId: adminId, storeId: closing.storeId, role: "SUPER_ADMIN" }, closing.expenseReportDocumentId);
}

/** Cron entry: close every active store that has not been closed yet for today. */
export async function autoCloseAllStores(ymd = businessDateString()) {
  const date = parseDateOnly(ymd)!;
  const stores = await prisma.store.findMany({ where: { isActive: true }, select: { id: true, name: true } });
  const results: { store: string; version?: number; skipped?: boolean; error?: string }[] = [];
  for (const store of stores) {
    try {
      const done = await prisma.dailyClosing.findFirst({ where: { storeId: store.id, businessDate: date } });
      if (done) {
        results.push({ store: store.name, skipped: true });
        continue;
      }
      const { closing } = await closeDay({ storeId: store.id, ymd, actor: { id: "system", name: "System" }, automatic: true });
      results.push({ store: store.name, version: closing.version });
    } catch (err) {
      logger.error({ err, store: store.name }, "automatic EOD failed");
      results.push({ store: store.name, error: err instanceof Error ? err.message : "failed" });
    }
  }
  return results;
}

/** Head office: which branches have filed a closing for a date. */
export async function closingStatus(ymd: string) {
  const date = parseDateOnly(ymd);
  if (!date) throw new ApiError(400, "Use a date like 2026-12-31");
  const [stores, closings] = await Promise.all([
    prisma.store.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, code: true, chain: true } }),
    prisma.dailyClosing.findMany({ where: { businessDate: date }, orderBy: { version: "desc" } }),
  ]);
  return stores.map((s) => {
    const latest = closings.find((c) => c.storeId === s.id);
    return { store: s, closing: latest ? toClosingDto(latest) : null };
  });
}
