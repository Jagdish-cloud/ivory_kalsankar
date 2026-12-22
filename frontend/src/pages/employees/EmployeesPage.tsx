import { useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Search } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useAuth } from "@/context/AuthContext";
import { EmployeeFormModal } from "@/features/employees/EmployeeFormModal";
import { useEmployeePerformance, useEmployees } from "@/features/employees/api";
import { useStoreOptions } from "@/features/stores/api";
import { extractErrorMessage } from "@/lib/apiClient";
import { CHAIN_LABELS } from "@/lib/branding";
import { formatMoney } from "@/lib/format";
import { useDebounced } from "@/lib/useDebounced";
import { designationLabels, statusLabels, type Designation, type EmployeeStatus } from "@/types/employees";

const statusTone = (s: EmployeeStatus) => (s === "ACTIVE" ? "success" : s === "ON_LEAVE" ? "warning" : "neutral");

export function EmployeesPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "SUPER_ADMIN";
  const { data: stores = [] } = useStoreOptions();
  const [storeId, setStoreId] = useState("");
  const [designation, setDesignation] = useState<Designation | "">("");
  const [status, setStatus] = useState<EmployeeStatus | "">("");
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const q = useDebounced(search, 250);

  const { data: employees = [], isLoading, isError, error } = useEmployees({ storeId: isAdmin ? storeId : undefined, designation, status, q });

  const monthStart = new Date().toISOString().slice(0, 8) + "01";
  const monthEnd = new Date().toISOString().slice(0, 10);
  const performance = useEmployeePerformance(monthStart, monthEnd, isAdmin ? storeId || undefined : undefined);

  const selectClass = "rounded-lg border border-brand-200 bg-white px-3 py-2 text-sm";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, mobile or EMP code"
            aria-label="Search employees"
            className="w-full rounded-lg border border-brand-200 bg-white py-2 pl-9 pr-3 text-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
          />
        </div>
        {isAdmin && (
          <select value={storeId} onChange={(e) => setStoreId(e.target.value)} className={selectClass} aria-label="Store">
            <option value="">All stores</option>
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.code})
              </option>
            ))}
          </select>
        )}
        <select value={designation} onChange={(e) => setDesignation(e.target.value as Designation | "")} className={selectClass} aria-label="Designation">
          <option value="">All designations</option>
          {(Object.keys(designationLabels) as Designation[]).map((d) => (
            <option key={d} value={d}>
              {designationLabels[d]}
            </option>
          ))}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value as EmployeeStatus | "")} className={selectClass} aria-label="Status">
          <option value="">Any status</option>
          {(Object.keys(statusLabels) as EmployeeStatus[]).map((s) => (
            <option key={s} value={s}>
              {statusLabels[s]}
            </option>
          ))}
        </select>
        <div className="ml-auto flex gap-2">
          <Link to="/attendance" className="rounded-lg border border-brand-200 bg-white px-4 py-2.5 text-sm font-semibold text-ink-700 hover:bg-brand-50">
            Attendance
          </Link>
          {isAdmin && (
            <Button onClick={() => setAdding(true)}>
              <Plus className="h-4 w-4" /> Add employee
            </Button>
          )}
        </div>
      </div>

      <Card className="overflow-x-auto p-0">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-brand-100 bg-brand-50/60 text-xs font-semibold uppercase tracking-wide text-ink-500">
              <th className="px-4 py-3">Code</th>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Designation</th>
              <th className="px-4 py-3">Store</th>
              <th className="px-4 py-3">Reports to</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">App login</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-ink-500">
                  Loading employees...
                </td>
              </tr>
            )}
            {isError && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-red-600">
                  {extractErrorMessage(error, "Could not load employees")}
                </td>
              </tr>
            )}
            {!isLoading && !isError && employees.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-ink-500">
                  No employees found.
                </td>
              </tr>
            )}
            {employees.map((e) => (
              <tr key={e.id} className="border-b border-brand-50 last:border-0 hover:bg-brand-50/40">
                <td className="px-4 py-3 font-mono text-xs font-semibold text-ink-700">{e.code}</td>
                <td className="px-4 py-3">
                  <Link to={`/employees/${e.id}`} className="font-semibold text-ink-900 hover:text-brand-600">
                    {e.name}
                  </Link>
                  {e.mobile && <div className="text-xs text-ink-500">{e.mobile}</div>}
                </td>
                <td className="px-4 py-3 text-ink-700">{e.designationLabel}</td>
                <td className="px-4 py-3 text-ink-700">
                  {e.store.name} ({e.store.code})
                  <div className="text-xs text-ink-500">{CHAIN_LABELS[e.store.chain]}</div>
                </td>
                <td className="px-4 py-3 text-ink-700">{e.manager ? `${e.manager.name} (${e.manager.code})` : "-"}</td>
                <td className="px-4 py-3">
                  <Badge tone={statusTone(e.status)}>{statusLabels[e.status]}</Badge>
                </td>
                <td className="px-4 py-3 text-xs text-ink-500">{e.login ? e.login.email : "No login"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card>
        <h3 className="mb-1 text-sm font-bold text-ink-900">Sales performance - this month</h3>
        <p className="mb-3 text-xs text-ink-500">Each bill is credited to its salespeople by their split percentage.</p>
        {performance.data && performance.data.length > 0 ? (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-xs text-ink-500">
                <th className="py-1">Code</th>
                <th>Name</th>
                <th className="text-right">Bills</th>
                <th className="text-right">Pieces</th>
                <th className="text-right">Credited sales</th>
              </tr>
            </thead>
            <tbody>
              {performance.data.map((r) => (
                <tr key={r.employeeId} className="border-t border-brand-50">
                  <td className="py-1.5 font-mono text-xs">{r.code}</td>
                  <td>{r.name}</td>
                  <td className="text-right">{r.bills}</td>
                  <td className="text-right">{r.pieces}</td>
                  <td className="text-right font-semibold">{formatMoney(r.creditedSales)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-sm text-ink-500">No credited sales yet this month.</p>
        )}
      </Card>

      <EmployeeFormModal open={adding} onClose={() => setAdding(false)} employee={null} defaultStoreId={storeId || undefined} />
    </div>
  );
}
