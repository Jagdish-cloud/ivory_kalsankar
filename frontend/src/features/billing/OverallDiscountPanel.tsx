import { useEffect, useState } from "react";
import clsx from "clsx";
import { Tag, X } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { formatMoney } from "@/lib/format";
import type { OverallDiscount } from "@/types/billing";
import type { DiscountType } from "@/types/billing";

interface Props {
  overall: OverallDiscount | null;
  /** Gross (GST-inclusive, pre-discount) bill value - the base the discount is calculated on. */
  gross: number;
  /** Rupee value of the current overall discount. */
  amount: number;
  /** True when any line carries its own discount - an overall discount cannot be combined with those. */
  hasItemDiscounts: boolean;
  disabled?: boolean;
  onChange: (overall: OverallDiscount | null) => void;
}

/**
 * Bill-level discount in rupees or percent. It is mutually exclusive with per-item discounts: while one kind is in
 * use the other is locked. An auto-applied promotion shows as a tag; editing the value turns it into a manual discount.
 */
export function OverallDiscountPanel({ overall, gross, amount, hasItemDiscounts, disabled, onChange }: Props) {
  const [type, setType] = useState<DiscountType>(overall?.type ?? "PERCENT");
  useEffect(() => {
    if (overall) setType(overall.type);
  }, [overall]);
  const [text, setText] = useState(overall?.value ? String(overall.value) : "");
  useEffect(() => setText(overall?.value ? String(overall.value) : ""), [overall?.value]);

  const locked = disabled || (hasItemDiscounts && !overall);

  function commit(nextType: DiscountType, raw: string) {
    const parsed = Number(raw) || 0;
    const value = nextType === "PERCENT" ? Math.min(100, parsed) : Math.min(gross, parsed);
    // Any manual edit detaches the discount from the promotion that produced it.
    onChange(value > 0 ? { type: nextType, value } : null);
  }

  return (
    <Card className="p-4">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="flex items-center gap-1.5 text-sm font-bold text-ink-900">
          <Tag className="h-4 w-4 text-brand-500" /> Overall discount
        </h3>
        {overall && !disabled && (
          <button onClick={() => onChange(null)} className="inline-flex items-center gap-1 text-xs font-semibold text-ink-500 hover:text-red-600">
            <X className="h-3.5 w-3.5" /> Remove
          </button>
        )}
      </div>

      {overall?.promotionId && (
        <div className="mb-2 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-700">
          Promotion applied: {overall.promotionName} (- {formatMoney(amount)}). Edit the value to override, or remove it.
        </div>
      )}

      <div className={clsx("flex items-center overflow-hidden rounded-lg border border-brand-200", locked ? "bg-brand-50" : "focus-within:border-brand-400 focus-within:ring-2 focus-within:ring-brand-100")}>
        <div className="flex shrink-0 border-r border-brand-100 text-xs font-bold">
          {(["PERCENT", "AMOUNT"] as const).map((t) => (
            <button
              key={t}
              type="button"
              disabled={locked}
              onClick={() => {
                setType(t);
                if (overall) commit(t, text);
              }}
              aria-pressed={type === t}
              className={clsx("px-3 py-2 disabled:opacity-50", type === t ? "bg-brand-500 text-white" : "bg-brand-50 text-brand-700 hover:bg-brand-100")}
            >
              {t === "PERCENT" ? "%" : "₹"}
            </button>
          ))}
        </div>
        <input
          value={text}
          disabled={locked}
          inputMode="decimal"
          placeholder={type === "PERCENT" ? "Discount percent" : "Discount amount"}
          aria-label="Overall discount value"
          onChange={(e) => {
            const cleaned = e.target.value.replace(/[^\d.]/g, "");
            setText(cleaned);
            commit(type, cleaned);
          }}
          onBlur={() => setText(overall?.value ? String(overall.value) : "")}
          className="w-full min-w-0 bg-transparent px-3 py-2 text-right text-sm focus:outline-none"
        />
      </div>

      {hasItemDiscounts && !overall ? (
        <p className="mt-1.5 text-[11px] text-amber-700">Item discounts are in use. Clear them to apply an overall discount.</p>
      ) : overall ? (
        <p className="mt-1.5 text-[11px] text-ink-500">Item discounts are switched off while an overall discount is applied.</p>
      ) : (
        <p className="mt-1.5 text-[11px] text-ink-500">Use either an overall discount or per-item discounts - not both.</p>
      )}
    </Card>
  );
}
