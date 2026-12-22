import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, ArrowRightLeft, Pencil, Printer, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { SelectField, TextField } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/context/AuthContext";
import { EmployeeFormModal } from "@/features/employees/EmployeeFormModal";
import { EmployeeIdCard, ID_CARD_MM } from "@/features/employees/EmployeeIdCard";
import { useDeleteEmployee, useEmployee, useSetEmployeeStatus, useStoreManagers, useTransferEmployee } from "@/features/employees/api";
import { useStoreOptions } from "@/features/stores/api";
import { extractErrorMessage } from "@/lib/apiClient";
import { CHAIN_LABELS } from "@/lib/branding";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import { statusLabels, type EmployeeProfile, type EmployeeStatus } from "@/types/employees";

const statusTone = (s: EmployeeStatus) => (s === "ACTIVE" ? "success" : s === "ON_LEAVE" ? "warning" : "neutral");

function TransferModal({ employee, onClose }: { employee: EmployeeProfile; onClose: () => void }) {
  const toast = useToast();
  const { data: stores = [] } = useStoreOptions();
  const transfer = useTransferEmployee();
  const [toStoreId, setToStoreId] = useState("");
  const [managerId, setManagerId] = useState("");
  const [reason, setReason] = useState("");
  const isSalesman = employee.designation === "SALESPERSON";
  const { data: managers = [] } = useStoreManagers(isSalesman && toStoreId ? toStoreId : undefined);

  async function submit() {
    try {
      await transfer.mutateAsync({ id: employee.id, toStoreId, reason: reason.trim() || undefined, managerId: isSalesman ? managerId : undefined });
      toast.success("Employee transferred");
      onClose();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not transfer the employee"));
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      locked={transfer.isPending}
      title={`Transfer ${employee.name}`}
      description="Past attendance and bills stay with the branch where they happened."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={transfer.isPending}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!toStoreId || (isSalesman && !managerId) || transfer.isPending}>
            {transfer.isPending ? "Transferring..." : "Transfer"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <SelectField
          label="Move to"
          required
          placeholder="Select a store"
          value={toStoreId}
          onChange={(e) => {
            setToStoreId(e.target.value);
            setManagerId("");
          }}
        >
          {stores
            .filter((s) => s.id !== employee.store.id)
            .map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.code}) · {CHAIN_LABELS[s.chain]}
              </option>
            ))}
        </SelectField>
        {isSalesman && toStoreId && (
          <SelectField label="New reporting manager" required placeholder={managers.length ? "Select a manager" : "No manager in that store"} value={managerId} onChange={(e) => setManagerId(e.target.value)}>
            {managers.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} ({m.code})
              </option>
            ))}
          </SelectField>
        )}
        <TextField label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
        {employee.designation === "MANAGER" && employee.reports.length > 0 && (
          <p className="text-xs text-amber-700">{employee.reports.length} salesman/salesmen report to this manager; they will need a new manager.</p>
        )}
      </div>
    </Modal>
  );
}

function StatusModal({ employee, onClose }: { employee: EmployeeProfile; onClose: () => void }) {
  const toast = useToast();
  const setStatus = useSetEmployeeStatus();
  const [status, setLocal] = useState<EmployeeStatus>(employee.status);
  const leaving = status === "RESIGNED" || status === "TERMINATED";

  async function submit() {
    try {
      await setStatus.mutateAsync({ id: employee.id, status });
      toast.success("Status updated");
      onClose();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not change the status"));
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      locked={setStatus.isPending}
      title="Change status"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={setStatus.isPending}>
            Cancel
          </Button>
          <Button variant={leaving ? "danger" : "primary"} onClick={submit} disabled={status === employee.status || setStatus.isPending}>
            Save status
          </Button>
        </>
      }
    >
      <SelectField label="Status" value={status} onChange={(e) => setLocal(e.target.value as EmployeeStatus)}>
        {(Object.keys(statusLabels) as EmployeeStatus[]).map((s) => (
          <option key={s} value={s}>
            {statusLabels[s]}
          </option>
        ))}
      </SelectField>
      {leaving && employee.login && (
        <p className="mt-3 rounded-lg bg-red-50 p-3 text-xs text-red-700">The app login ({employee.login.email}) will be disabled immediately.</p>
      )}
      {status === "ACTIVE" && employee.login && !employee.login.isActive && (
        <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-xs text-emerald-700">The app login will be enabled again.</p>
      )}
      <p className="mt-3 text-xs text-ink-500">Billing, attendance and expense history is kept; only new activity is blocked.</p>
    </Modal>
  );
}

export function EmployeeProfilePage() {
  const { id } = useParams();
  const { user } = useAuth();
  const isAdmin = user?.role === "SUPER_ADMIN";
  const { data: employee, isLoading, isError, error } = useEmployee(id);
  const [editing, setEditing] = useState(false);
  const [transferring, setTransferring] = useState(false);
  const [changingStatus, setChangingStatus] = useState(false);
  const toast = useToast();
  const navigate = useNavigate();
  const deleteEmployee = useDeleteEmployee();

  async function onDelete() {
    if (!employee) return;
    if (!window.confirm(`Delete ${employee.name} (${employee.code}) permanently? This only works for an employee with no history.`)) return;
    try {
      await deleteEmployee.mutateAsync(employee.id);
      toast.success("Employee deleted");
      navigate("/employees");
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not delete the employee"));
    }
  }

  if (isLoading) return <div className="py-16 text-center text-sm text-ink-500">Loading...</div>;
  if (isError || !employee) {
    return <div className="py-16 text-center text-sm text-red-600">{extractErrorMessage(error, "Employee not found")}</div>;
  }

  return (
    <div className="space-y-5">
      <style>{`@media print { @page { size: ${ID_CARD_MM.w}mm ${ID_CARD_MM.h}mm; margin: 0; } }`}</style>
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link to="/employees" className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-500 hover:text-brand-600">
          <ArrowLeft className="h-4 w-4" /> All employees
        </Link>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => window.print()}>
            <Printer className="h-4 w-4" /> Print ID card
          </Button>
          {isAdmin && (
            <>
              <Button variant="secondary" onClick={() => setEditing(true)}>
                <Pencil className="h-4 w-4" /> Edit
              </Button>
              <Button variant="secondary" onClick={() => setTransferring(true)}>
                <ArrowRightLeft className="h-4 w-4" /> Transfer
              </Button>
              <Button variant="secondary" onClick={() => setChangingStatus(true)}>
                Status
              </Button>
              {!employee.userId && (
                <Button variant="danger" onClick={onDelete} disabled={deleteEmployee.isPending}>
                  <Trash2 className="h-4 w-4" /> Delete
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_auto] print:block">
        <Card className="print:hidden">
          <div className="flex flex-wrap items-start gap-4">
            <div className="h-28 w-24 shrink-0 overflow-hidden rounded-xl border border-brand-100 bg-brand-50">
              {employee.photoUrl ? <img src={employee.photoUrl} alt={employee.name} className="h-full w-full object-cover" /> : null}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold text-ink-900">{employee.name}</h2>
                <Badge tone={statusTone(employee.status)}>{statusLabels[employee.status]}</Badge>
              </div>
              <p className="font-mono text-sm font-semibold text-ink-700">{employee.code}</p>
              <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-ink-500">Designation</dt>
                  <dd className="font-medium text-ink-900">{employee.designationLabel}</dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-500">Store / brand</dt>
                  <dd className="font-medium text-ink-900">
                    {employee.store.name} ({employee.store.code}) · {CHAIN_LABELS[employee.store.chain]}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-500">Mobile</dt>
                  <dd className="font-medium text-ink-900">{employee.mobile ?? "-"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-500">Date of joining</dt>
                  <dd className="font-medium text-ink-900">{formatDate(employee.dateOfJoining)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-500">Department</dt>
                  <dd className="font-medium text-ink-900">{employee.department ?? "-"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-500">Reports to</dt>
                  <dd className="font-medium text-ink-900">{employee.manager ? `${employee.manager.name} (${employee.manager.code})` : "-"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-500">App login</dt>
                  <dd className="font-medium text-ink-900">{employee.login ? `${employee.login.email}${employee.login.isActive ? "" : " (disabled)"}` : "None"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-500">This month (credited bills)</dt>
                  <dd className="font-medium text-ink-900">
                    {employee.thisMonth.bills} bills · {formatMoney(employee.thisMonth.creditedSales)}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </Card>

        <div className="print-area">
          <EmployeeIdCard employee={employee} />
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-2 print:hidden">
        <Card>
          <h3 className="mb-3 text-sm font-bold text-ink-900">Recent attendance</h3>
          {employee.recentAttendance.length === 0 ? (
            <p className="text-sm text-ink-500">No attendance yet.</p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="text-xs text-ink-500">
                  <th className="py-1">Date</th>
                  <th>In</th>
                  <th>Out</th>
                  <th>Source</th>
                </tr>
              </thead>
              <tbody>
                {employee.recentAttendance.slice(0, 10).map((a) => (
                  <tr key={a.id} className="border-t border-brand-50">
                    <td className="py-1.5">{formatDate(a.date)}</td>
                    <td>{a.clockIn ? new Date(a.clockIn).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : "-"}</td>
                    <td>{a.clockOut ? new Date(a.clockOut).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : "-"}</td>
                    <td className="text-xs text-ink-500">{a.source === "MANUAL" ? "Manual" : "Scan"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card>
          <h3 className="mb-3 text-sm font-bold text-ink-900">Transfer history</h3>
          {employee.transfers.length === 0 ? (
            <p className="text-sm text-ink-500">Never transferred.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {employee.transfers.map((t) => (
                <li key={t.id} className="rounded-lg bg-brand-50/60 px-3 py-2">
                  <div className="font-medium text-ink-900">
                    {t.from.code} → {t.to.code}
                  </div>
                  <div className="text-xs text-ink-500">
                    {formatDateTime(t.effectiveAt)} · by {t.by}
                    {t.reason ? ` · ${t.reason}` : ""}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {employee.reports.length > 0 && (
            <>
              <h3 className="mb-2 mt-5 text-sm font-bold text-ink-900">Reporting to this manager</h3>
              <ul className="space-y-1 text-sm">
                {employee.reports.map((r) => (
                  <li key={r.id}>
                    <Link to={`/employees/${r.id}`} className="text-brand-600 hover:underline">
                      {r.name}
                    </Link>{" "}
                    <span className="text-xs text-ink-500">
                      {r.code} · {r.designationLabel}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      </div>

      <EmployeeFormModal open={editing} onClose={() => setEditing(false)} employee={employee} />
      {transferring && <TransferModal employee={employee} onClose={() => setTransferring(false)} />}
      {changingStatus && <StatusModal employee={employee} onClose={() => setChangingStatus(false)} />}
    </div>
  );
}
