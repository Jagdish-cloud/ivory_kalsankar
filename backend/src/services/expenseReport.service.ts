import ExcelJS from "exceljs";
import { num } from "@/utils/money";
import { dateOnlyString } from "@/utils/businessDate";
import { expenseCode, type ExpenseRow } from "@/services/expenses.service";

const METHOD_LABEL: Record<string, string> = { CASH: "Cash", UPI: "UPI", BANK_TRANSFER: "Bank transfer", PETTY_CASH: "Petty cash" };
const HEADER_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F2937" } };
const MONEY_FORMAT = "#,##0.00";

/** Rejected expenses are listed for the audit trail but never counted. */
export const countsTowardTotal = (e: Pick<ExpenseRow, "approvalStatus">) => e.approvalStatus !== "REJECTED";

export function expenseReportFileName(storeName: string, ymd: string, version: number) {
  const safe = storeName.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "Store";
  return `Deepakshi_${safe}_Expenses_${ymd}${version > 1 ? `_v${version}` : ""}.xlsx`;
}

function styleHeader(row: ExcelJS.Row) {
  row.eachCell((cell) => {
    cell.fill = HEADER_FILL;
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.alignment = { vertical: "middle", horizontal: "left" };
  });
}

export interface DailyExpenseTotals {
  total: number;
  count: number;
  byCategory: { name: string; amount: number; count: number }[];
  byMethod: { method: string; amount: number; count: number }[];
  cashTotal: number;
}

export function summariseExpenses(rows: ExpenseRow[]): DailyExpenseTotals {
  const counted = rows.filter(countsTowardTotal);
  const byCategory = new Map<string, { name: string; amount: number; count: number }>();
  const byMethod = new Map<string, { method: string; amount: number; count: number }>();
  let total = 0;
  let cashTotal = 0;
  for (const e of counted) {
    const amount = num(e.amount);
    total += amount;
    if (e.paymentMethod === "CASH") cashTotal += amount;
    const c = byCategory.get(e.category.id) ?? { name: e.category.name, amount: 0, count: 0 };
    c.amount += amount;
    c.count += 1;
    byCategory.set(e.category.id, c);
    const m = byMethod.get(e.paymentMethod) ?? { method: METHOD_LABEL[e.paymentMethod] ?? e.paymentMethod, amount: 0, count: 0 };
    m.amount += amount;
    m.count += 1;
    byMethod.set(e.paymentMethod, m);
  }
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return {
    total: r2(total),
    count: counted.length,
    cashTotal: r2(cashTotal),
    byCategory: [...byCategory.values()].map((c) => ({ ...c, amount: r2(c.amount) })).sort((a, b) => b.amount - a.amount),
    byMethod: [...byMethod.values()].map((m) => ({ ...m, amount: r2(m.amount) })).sort((a, b) => b.amount - a.amount),
  };
}

function addExpenseTable(sheet: ExcelJS.Worksheet, rows: ExpenseRow[], startRow: number, withStore: boolean) {
  const headers = [
    ...(withStore ? ["Store"] : []),
    "Expense no",
    "Date",
    "Category",
    "Description",
    "Payment method",
    "Amount (INR)",
    "Receipt",
    "Recorded by",
    "Status",
    "Approved by",
  ];
  const headerRow = sheet.getRow(startRow);
  headers.forEach((h, i) => (headerRow.getCell(i + 1).value = h));
  styleHeader(headerRow);

  let r = startRow + 1;
  for (const e of rows) {
    const values = [
      ...(withStore ? [e.store.name] : []),
      expenseCode(e.expenseNo),
      dateOnlyString(e.businessDate),
      e.category.name,
      e.description,
      METHOD_LABEL[e.paymentMethod] ?? e.paymentMethod,
      num(e.amount),
      e.receiptDocumentId ? "Attached" : "NO RECEIPT",
      e.recordedBy.name,
      e.approvalStatus.charAt(0) + e.approvalStatus.slice(1).toLowerCase(),
      e.approvedBy?.name ?? "",
    ];
    const row = sheet.getRow(r);
    values.forEach((v, i) => (row.getCell(i + 1).value = v));
    const amountCol = withStore ? 7 : 6;
    row.getCell(amountCol).numFmt = MONEY_FORMAT;
    if (!e.receiptDocumentId) row.getCell(amountCol + 1).font = { bold: true, color: { argb: "FFB91C1C" } };
    if (e.approvalStatus === "REJECTED") row.font = { strike: true, color: { argb: "FF6B7280" } };
    r += 1;
  }
  return r;
}

function addSummarySheet(workbook: ExcelJS.Workbook, totals: DailyExpenseTotals) {
  const sheet = workbook.addWorksheet("Summary");
  sheet.columns = [{ width: 30 }, { width: 18 }, { width: 12 }];
  let r = 1;
  const block = (title: string, header: string[], lines: (string | number)[][]) => {
    sheet.getRow(r).getCell(1).value = title;
    sheet.getRow(r).getCell(1).font = { bold: true, size: 12 };
    r += 1;
    const h = sheet.getRow(r);
    header.forEach((t, i) => (h.getCell(i + 1).value = t));
    styleHeader(h);
    r += 1;
    for (const line of lines) {
      const row = sheet.getRow(r);
      line.forEach((v, i) => (row.getCell(i + 1).value = v));
      row.getCell(2).numFmt = MONEY_FORMAT;
      r += 1;
    }
    r += 1;
  };
  block("Total by category", ["Category", "Amount (INR)", "Entries"], totals.byCategory.map((c) => [c.name, c.amount, c.count]));
  block("Total by payment method", ["Payment method", "Amount (INR)", "Entries"], totals.byMethod.map((m) => [m.method, m.amount, m.count]));
  const t = sheet.getRow(r);
  t.getCell(1).value = "Grand total";
  t.getCell(2).value = totals.total;
  t.getCell(2).numFmt = MONEY_FORMAT;
  t.font = { bold: true };
}

/**
 * One branch, one business day. Always produces a file - a day without expenses gets an explicit "Nil Expenses" report
 * so head office can tell "nothing spent" from "report missing". Revised versions say so in the header.
 */
export async function buildStoreDailyExpenseWorkbook(args: { storeName: string; storeCode: string; ymd: string; version: number; rows: ExpenseRow[] }) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Deepakshi Silks";
  workbook.created = new Date();
  const sheet = workbook.addWorksheet("Expenses");
  sheet.columns = [{ width: 13 }, { width: 12 }, { width: 22 }, { width: 38 }, { width: 16 }, { width: 14 }, { width: 13 }, { width: 18 }, { width: 11 }, { width: 18 }];

  sheet.getCell("A1").value = `Daily Expense Report - ${args.storeName} (${args.storeCode})`;
  sheet.getCell("A1").font = { bold: true, size: 14 };
  sheet.getCell("A2").value = `Business date: ${args.ymd}`;
  if (args.version > 1) {
    sheet.getCell("A3").value = `REVISED REPORT - version ${args.version}. This replaces earlier versions for ${args.ymd}.`;
    sheet.getCell("A3").font = { bold: true, color: { argb: "FFB91C1C" } };
  }

  const totals = summariseExpenses(args.rows);
  if (args.rows.length === 0) {
    sheet.getCell("A5").value = "Nil Expenses - no expenses were recorded for this day.";
    sheet.getCell("A5").font = { bold: true, size: 12 };
  } else {
    const end = addExpenseTable(sheet, args.rows, 5, false);
    const total = sheet.getRow(end + 1);
    total.getCell(5).value = "Total (excluding rejected)";
    total.getCell(6).value = totals.total;
    total.getCell(6).numFmt = MONEY_FORMAT;
    total.font = { bold: true };
  }
  addSummarySheet(workbook, totals);
  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  return { buffer, totals };
}

/** Head-office export across branches / dates. */
export async function buildConsolidatedExpenseWorkbook(args: { rows: ExpenseRow[]; from?: string; to?: string; title: string }) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Deepakshi Silks";
  const sheet = workbook.addWorksheet("Expenses");
  sheet.columns = [{ width: 24 }, { width: 13 }, { width: 12 }, { width: 22 }, { width: 38 }, { width: 16 }, { width: 14 }, { width: 13 }, { width: 18 }, { width: 11 }, { width: 18 }];
  sheet.getCell("A1").value = `Expenses - all branches (${args.from ?? "start"} to ${args.to ?? "today"})`;
  sheet.getCell("A1").font = { bold: true, size: 14 };
  if (args.rows.length === 0) {
    sheet.getCell("A3").value = "Nil Expenses for the selected filters.";
  } else {
    const end = addExpenseTable(sheet, args.rows, 3, true);
    const totals = summariseExpenses(args.rows);
    const total = sheet.getRow(end + 1);
    total.getCell(6).value = "Total (excluding rejected)";
    total.getCell(7).value = totals.total;
    total.getCell(7).numFmt = MONEY_FORMAT;
    total.font = { bold: true };
  }
  const totals = summariseExpenses(args.rows);
  addSummarySheet(workbook, totals);

  // Per-branch totals.
  const byStore = new Map<string, number>();
  for (const e of args.rows.filter(countsTowardTotal)) byStore.set(e.store.name, (byStore.get(e.store.name) ?? 0) + num(e.amount));
  const branches = workbook.addWorksheet("By branch");
  branches.columns = [{ width: 30 }, { width: 18 }];
  const h = branches.getRow(1);
  h.getCell(1).value = "Branch";
  h.getCell(2).value = "Amount (INR)";
  styleHeader(h);
  let r = 2;
  for (const [name, amount] of [...byStore.entries()].sort((a, b) => b[1] - a[1])) {
    branches.getRow(r).getCell(1).value = name;
    branches.getRow(r).getCell(2).value = Math.round(amount * 100) / 100;
    branches.getRow(r).getCell(2).numFmt = MONEY_FORMAT;
    r += 1;
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
