import { round2 } from "@/utils/money";

export type OverallDiscountType = "PERCENT" | "AMOUNT";

/** Rupee value of an overall discount on a bill whose pre-discount (GST-inclusive) total is `gross`. */
export function overallDiscountTotal(gross: number, type: OverallDiscountType, value: number): number {
  const raw = type === "PERCENT" ? round2((gross * value) / 100) : round2(value);
  return Math.min(round2(gross), Math.max(0, raw));
}

/**
 * Spreads a bill-level discount over its lines in proportion to each line's gross amount. The last line takes
 * the remainder so the parts add up exactly. Mirrors `allocateOverall` in frontend/src/features/billing/pricing.ts.
 */
export function allocateOverallDiscount(lineGross: number[], total: number): number[] {
  const grossSum = round2(lineGross.reduce((s, g) => s + g, 0));
  if (grossSum <= 0 || total <= 0) return lineGross.map(() => 0);
  let used = 0;
  return lineGross.map((g, index) => {
    if (index === lineGross.length - 1) return Math.min(g, Math.max(0, round2(total - used)));
    const part = Math.min(g, round2((total * g) / grossSum));
    used = round2(used + part);
    return part;
  });
}

/** Promotion discount: percent of the bill, capped at `maxDiscount` rupees, only from `minPurchase` upwards. */
export function promotionDiscount(
  gross: number,
  promo: { minPurchase: number; percent: number; maxDiscount: number }
): number {
  if (gross + 0.0001 < promo.minPurchase) return 0;
  return round2(Math.min(round2((gross * promo.percent) / 100), promo.maxDiscount, gross));
}
