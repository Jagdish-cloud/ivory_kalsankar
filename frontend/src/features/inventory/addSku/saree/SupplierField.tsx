import { TextField } from "@/components/ui/Field";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { useSuppliers, type SupplierLookup } from "@/features/inventory/api";

export interface SupplierDraftFields {
  supplierCode: string;
  supplierName: string;
  supplierPhone: string;
  supplierCity: string;
  supplierState: string;
}

interface Props {
  value: SupplierDraftFields;
  onChange: (patch: Partial<SupplierDraftFields>) => void;
}

function supplierLabel(s: SupplierLookup) {
  return s.name ? `${s.code} — ${s.name}` : s.code;
}

/** Select-only supplier picker. Create/edit/delete suppliers from the Suppliers menu. */
export function SupplierField({ value, onChange }: Props) {
  const { data: suppliers = [] } = useSuppliers();

  const selected = suppliers.find((s) => s.code === value.supplierCode);
  const options = [...suppliers];
  if (value.supplierCode && !selected) {
    options.unshift({
      id: `legacy:${value.supplierCode}`,
      code: value.supplierCode,
      name: value.supplierName || null,
      phone: value.supplierPhone || null,
      city: value.supplierCity || null,
      state: value.supplierState || null,
    });
  }

  function applySupplier(s: Pick<SupplierLookup, "code" | "name" | "phone" | "city" | "state">) {
    onChange({
      supplierCode: s.code,
      supplierName: s.name ?? "",
      supplierPhone: s.phone ?? "",
      supplierCity: s.city ?? "",
      supplierState: s.state ?? "",
    });
  }

  return (
    <div className="space-y-3 sm:col-span-4">
      <div>
        <span className="mb-1.5 block text-xs font-semibold text-ink-700">
          Supplier Code<span className="text-brand-500"> *</span>
        </span>
        <SearchableSelect
          clearable
          placeholder="Type a supplier code, name or city..."
          emptyText="No supplier matches - add it from the Suppliers menu"
          value={selected?.id ?? (value.supplierCode ? `legacy:${value.supplierCode}` : "")}
          options={options.map((s) => ({
            value: s.id,
            label: supplierLabel(s),
            hint: [s.city, s.state, s.phone].filter(Boolean).join(" · ") || undefined,
            keywords: [s.code, s.name, s.city, s.state, s.phone].filter(Boolean).join(" "),
          }))}
          onChange={(id) => {
            if (!id) {
              onChange({ supplierCode: "", supplierName: "", supplierPhone: "", supplierCity: "", supplierState: "" });
              return;
            }
            const match = options.find((s) => s.id === id);
            if (match) applySupplier(match);
          }}
        />
        <span className="mt-1 block text-[11px] text-ink-500">
          Start typing to see suggestions. Add suppliers from the Suppliers menu. Selecting one fills name, number, city and state.
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        <TextField label="Name" value={value.supplierName} readOnly />
        <TextField label="Number" value={value.supplierPhone} readOnly />
        <TextField label="City" value={value.supplierCity} readOnly />
        <TextField label="State" value={value.supplierState} readOnly />
      </div>
    </div>
  );
}

