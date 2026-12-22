import { test } from "node:test";
import assert from "node:assert/strict";
import { allocateOverallDiscount, overallDiscountTotal, promotionDiscount } from "../src/utils/overallDiscount";
import { formatEmployeeCode, parseEmployeeCode } from "../src/utils/employeeCode";
import { buildStoreDailyExpenseWorkbook, expenseReportFileName } from "../src/services/expenseReport.service";
// The browser keeps its own copy of the discount maths for the live bill preview. These tests make sure both copies
// agree, because the server is the one that finally prices the invoice.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

// The frontend package is ESM, so transpile its pricing module to CommonJS here (it only has type-only imports).
const webSource = fs.readFileSync(path.resolve(__dirname, "../../frontend/src/features/billing/pricing.ts"), "utf8");
const webCode = ts.transpileModule(webSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const webExports: Record<string, any> = {};
new Function("exports", "require", webCode)(webExports, require);
const web = webExports as {
  allocateOverall: (g: number[], t: number) => number[];
  overallDiscountTotal: (g: number, type: "PERCENT" | "AMOUNT", v: number) => number;
  promotionDiscount: (g: number, p: { minPurchase: number; percent: number; maxDiscount: number }) => number;
};

const sum = (xs: number[]) => Math.round(xs.reduce((s, x) => s + x, 0) * 100) / 100;

test("overall discount is capped at the bill total and never negative", () => {
  assert.equal(overallDiscountTotal(1000, "PERCENT", 10), 100);
  assert.equal(overallDiscountTotal(1000, "AMOUNT", 2500), 1000);
  assert.equal(overallDiscountTotal(1000, "AMOUNT", -5), 0);
});

test("allocation adds up exactly to the discount", () => {
  const gross = [1999, 2499.5, 799.25, 3333.33];
  for (const total of [0.01, 100, 777.77, 2000, 8000]) {
    const parts = allocateOverallDiscount(gross, total);
    assert.equal(sum(parts), Math.min(total, sum(gross)));
    parts.forEach((p, i) => assert.ok(p >= 0 && p <= gross[i]));
  }
});

test("promotion needs the minimum purchase and honours the rupee cap", () => {
  const promo = { minPurchase: 5000, percent: 10, maxDiscount: 750 };
  assert.equal(promotionDiscount(4999, promo), 0);
  assert.equal(promotionDiscount(5000, promo), 500);
  assert.equal(promotionDiscount(20000, promo), 750);
});

test("browser and server discount maths agree", () => {
  const gross = [1999, 2499.5, 799.25, 3333.33, 120];
  for (const total of [1, 99.99, 1234.56, 5000, 8751.08]) {
    assert.deepEqual(web.allocateOverall(gross, total), allocateOverallDiscount(gross, total));
  }
  assert.equal(web.overallDiscountTotal(8751.08, "PERCENT", 12.5), overallDiscountTotal(8751.08, "PERCENT", 12.5));
  assert.equal(web.overallDiscountTotal(500, "AMOUNT", 900), overallDiscountTotal(500, "AMOUNT", 900));
  const promo = { minPurchase: 3000, percent: 7.5, maxDiscount: 400 };
  for (const g of [2999.99, 3000, 4500, 99999]) assert.equal(web.promotionDiscount(g, promo), promotionDiscount(g, promo));
});

test("employee codes round-trip", () => {
  assert.equal(formatEmployeeCode(7), "EMP-0007");
  assert.equal(parseEmployeeCode("emp-0042"), 42);
  assert.equal(parseEmployeeCode("nonsense"), null);
});

test("expense report file names are versioned", () => {
  assert.match(expenseReportFileName("Ivory Lace Main", "2026-12-05", 1), /^Deepakshi_.*_Expenses_2026-12-05\.xlsx$/);
  assert.match(expenseReportFileName("Ivory Lace Main", "2026-12-05", 2), /_Expenses_2026-12-05_v2\.xlsx$/);
});

test("an empty day still produces a workbook saying Nil Expenses, and revisions are labelled", async () => {
  const ExcelJS = (await import("exceljs")).default;
  const read = async (version: number) => {
    const { buffer } = await buildStoreDailyExpenseWorkbook({ storeName: "Test Store", storeCode: "TS", ymd: "2026-12-05", version, rows: [] });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
    const cells: string[] = [];
    wb.worksheets.forEach((ws) => ws.eachRow((row) => row.eachCell((c) => cells.push(String(c.value ?? "")))));
    return cells.join("|");
  };
  assert.match(await read(1), /Nil Expenses/);
  assert.doesNotMatch(await read(1), /REVISED/);
  assert.match(await read(2), /REVISED REPORT - version 2/);
});