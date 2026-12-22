import { BarcodeBitmap } from "@/features/labels/Label";
import { CHAIN_LABELS } from "@/lib/branding";
import type { Employee } from "@/types/employees";

/** CR80 (credit-card size, 85.6 x 54 mm) ID card. The barcode value is the employee code (EMP-0001). */
export const ID_CARD_MM = { w: 85.6, h: 54 };

export function EmployeeIdCard({ employee }: { employee: Employee }) {
  const dark = employee.store.chain === "KALSANKAR_OS";
  const initials = employee.name
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div
      className="id-card relative flex flex-col overflow-hidden bg-white text-black"
      style={{ width: `${ID_CARD_MM.w}mm`, height: `${ID_CARD_MM.h}mm`, border: "0.2mm solid #999", borderRadius: "2.5mm", boxSizing: "border-box" }}
    >
      <div
        className="flex items-center justify-between px-[3mm] py-[1.2mm]"
        style={{ background: dark ? "#0f1a2e" : "#be185d", color: "#fff", printColorAdjust: "exact", WebkitPrintColorAdjust: "exact" }}
      >
        <span className="font-bold uppercase tracking-wide" style={{ fontSize: "3.2mm" }}>
          {CHAIN_LABELS[employee.store.chain]}
        </span>
        <span style={{ fontSize: "2.4mm" }}>{employee.store.name}</span>
      </div>

      <div className="flex flex-1 gap-[3mm] px-[3mm] pt-[2mm]">
        <div
          className="flex shrink-0 items-center justify-center overflow-hidden bg-neutral-100"
          style={{ width: "20mm", height: "24mm", border: "0.2mm solid #bbb" }}
        >
          {employee.photoUrl ? (
            <img src={employee.photoUrl} alt={employee.name} className="h-full w-full object-cover" />
          ) : (
            <span className="font-bold text-neutral-400" style={{ fontSize: "7mm" }}>
              {initials}
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-bold leading-tight" style={{ fontSize: "4mm" }}>
            {employee.name}
          </div>
          <div className="font-semibold" style={{ fontSize: "3mm" }}>
            {employee.designationLabel}
          </div>
          <div className="font-mono font-bold" style={{ fontSize: "3.4mm" }}>
            {employee.code}
          </div>
          {employee.mobile && <div style={{ fontSize: "2.6mm" }}>Ph: {employee.mobile}</div>}
          <div style={{ fontSize: "2.4mm" }}>Joined: {employee.dateOfJoining}</div>
        </div>
      </div>

      <div className="px-[3mm] pb-[1.5mm]" style={{ height: "13mm" }}>
        <BarcodeBitmap value={employee.code} maxWidthMm={ID_CARD_MM.w - 6} dpi={300} bold={false} showText={false} textMm={2.4} />
      </div>
    </div>
  );
}
