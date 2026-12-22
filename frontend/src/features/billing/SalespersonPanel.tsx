import { useState } from "react";
import { Users, X } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { useEmployeeOptions } from "@/features/employees/api";
import type { EmployeeOption } from "@/types/employees";
import type { SalespersonShare } from "@/types/billing";

interface Props {
  salespeople: SalespersonShare[];
  disabled?: boolean;
  onChange: (next: SalespersonShare[]) => void;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Splits 100% equally; the last person absorbs the rounding so the total is always exactly 100. */
export function splitEqually(people: SalespersonShare[]): SalespersonShare[] {
  if (people.length === 0) return people;
  const each = Math.floor((10000 / people.length)) / 100;
  return people.map((p, i) => ({ ...p, sharePct: i === people.length - 1 ? round2(100 - each * (people.length - 1)) : each }));
}

export function addSalesperson(current: SalespersonShare[], employee: EmployeeOption): SalespersonShare[] {
  if (current.some((p) => p.employeeId === employee.id)) return current;
  return splitEqually([...current, { employeeId: employee.id, code: employee.code, name: employee.name, sharePct: 0 }]);
}

export const salesTotal = (people: SalespersonShare[]) => round2(people.reduce((s, p) => s + (Number(p.sharePct) || 0), 0));

/**
 * Who made the sale. Optional: pick from this store's staff or scan an ID card (EMP-0001) anywhere on the billing page.
 * With several people the credit is split by percentage and must total exactly 100.
 */
export function SalespersonPanel({ salespeople, disabled, onChange }: Props) {
  const { data: options = [] } = useEmployeeOptions();
  const [pick, setPick] = useState("");
  const total = salesTotal(salespeople);

  function add(id: string) {
    const employee = options.find((o) => o.id === id);
    if (employee) onChange(addSalesperson(salespeople, employee));
    setPick("");
  }

  return (
    <Card className="p-4">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="flex items-center gap-1.5 text-sm font-bold text-ink-900">
          <Users className="h-4 w-4 text-brand-500" /> Salesperson
        </h3>
        {salespeople.length > 1 && !disabled && (
          <button onClick={() => onChange(splitEqually(salespeople))} className="text-xs font-semibold text-brand-600 hover:underline">
            Split equally
          </button>
        )}
      </div>

      <SearchableSelect
        value={pick}
        disabled={disabled}
        placeholder="Add salesperson - type a name or scan an ID card"
        emptyText="No matching employee in this store"
        options={options
          .filter((o) => !salespeople.some((p) => p.employeeId === o.id))
          .map((o) => ({ value: o.id, label: `${o.name} (${o.code})`, hint: o.designationLabel, keywords: `${o.code} ${o.name}` }))}
        onChange={add}
      />

      {salespeople.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {salespeople.map((p) => (
            <li key={p.employeeId} className="flex items-center gap-2 rounded-lg bg-brand-50/60 px-2.5 py-1.5">
              <div className="min-w-0 flex-1 text-xs">
                <div className="truncate font-semibold text-ink-900">{p.name}</div>
                <div className="font-mono text-[11px] text-ink-500">{p.code}</div>
              </div>
              {salespeople.length > 1 && (
                <div className="flex w-20 items-center overflow-hidden rounded-md border border-brand-200 bg-white">
                  <input
                    value={p.sharePct}
                    disabled={disabled}
                    inputMode="decimal"
                    aria-label={`Share for ${p.name}`}
                    onChange={(e) => {
                      const cleaned = e.target.value.replace(/[^\d.]/g, "");
                      onChange(salespeople.map((s) => (s.employeeId === p.employeeId ? { ...s, sharePct: Math.min(100, Number(cleaned) || 0) } : s)));
                    }}
                    className="w-full min-w-0 px-2 py-1 text-right text-xs focus:outline-none"
                  />
                  <span className="pr-2 text-xs text-ink-500">%</span>
                </div>
              )}
              {!disabled && (
                <button
                  onClick={() => onChange(splitEqually(salespeople.filter((s) => s.employeeId !== p.employeeId)))}
                  aria-label={`Remove ${p.name}`}
                  className="text-ink-300 hover:text-red-600"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {salespeople.length > 1 && total !== 100 && <p className="mt-1.5 text-[11px] font-medium text-red-600">Shares total {total}% - they must add up to 100%.</p>}
      {salespeople.length === 0 && <p className="mt-1.5 text-[11px] text-ink-500">Optional. Credits the sale to the person who made it and prints their name on the bill.</p>}
    </Card>
  );
}
