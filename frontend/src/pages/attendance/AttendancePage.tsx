import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, LogIn, LogOut, Pencil, ScanLine, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { TextField } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/context/AuthContext";
import { useAttendanceSummary, useCorrectAttendance, useDailyAttendance, useScanAttendance } from "@/features/employees/api";
import { extractErrorMessage } from "@/lib/apiClient";
import type { DailyAttendance, DayStatus, ScanResult } from "@/types/employees";

const todayStr = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

const time = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : "-");

/** ISO instant -> value for <input type="datetime-local"> in the browser's timezone. */
function toLocalInput(iso: string | null | undefined) {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const dayTone: Record<DayStatus, "success" | "warning" | "danger" | "neutral"> = {
  PRESENT: "success",
  CLOCKED_IN: "warning",
  ABSENT: "danger",
  ON_LEAVE: "neutral",
};
const dayLabel: Record<DayStatus, string> = { PRESENT: "Present", CLOCKED_IN: "Not clocked out", ABSENT: "Absent", ON_LEAVE: "On leave" };

function ScanPanel() {
  const scan = useScanAttendance();
  const inputRef = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState("");
  const [last, setLast] = useState<{ result?: ScanResult; error?: string } | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, [last]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const value = code.trim();
    if (!value) return;
    setCode("");
    try {
      setLast({ result: await scan.mutateAsync(value) });
    } catch (err) {
      setLast({ error: extractErrorMessage(err, "Scan failed") });
    }
  }

  const r = last?.result;
  const message = r
    ? r.action === "CLOCK_IN"
      ? `Clocked in at ${time(r.attendance.clockIn)}`
      : r.action === "CLOCK_OUT"
        ? `Clocked out at ${time(r.attendance.clockOut)}${r.attendance.hours != null ? ` · ${r.attendance.hours} h today` : ""}`
        : r.action === "DUPLICATE"
          ? "Already scanned a moment ago - ignored"
          : `Already clocked out today (${time(r.attendance.clockOut)}). Ask a manager to correct it if needed.`
    : null;

  return (
    <Card>
      <h3 className="mb-1 flex items-center gap-2 text-sm font-bold text-ink-900">
        <ScanLine className="h-4 w-4" /> Scan ID card
      </h3>
      <p className="mb-3 text-xs text-ink-500">First scan of the day clocks in, the next one clocks out.</p>
      <form onSubmit={submit} className="flex gap-2">
        <input
          ref={inputRef}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          autoFocus
          autoComplete="off"
          placeholder="Scan or type EMP-0001"
          aria-label="Employee code"
          className="w-full rounded-lg border border-brand-200 bg-white px-3 py-2.5 font-mono text-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
        />
        <Button type="submit" disabled={scan.isPending || !code.trim()}>
          Record
        </Button>
      </form>

      {last?.error && (
        <div className="mt-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" /> {last.error}
        </div>
      )}
      {r && message && (
        <div
          className={`mt-3 flex items-center gap-3 rounded-xl border p-3 ${
            r.action === "CLOCK_IN" ? "border-emerald-200 bg-emerald-50" : r.action === "CLOCK_OUT" ? "border-sky-200 bg-sky-50" : "border-amber-200 bg-amber-50"
          }`}
        >
          {r.action === "CLOCK_IN" ? <LogIn className="h-6 w-6 text-emerald-600" /> : r.action === "CLOCK_OUT" ? <LogOut className="h-6 w-6 text-sky-600" /> : <CheckCircle2 className="h-6 w-6 text-amber-600" />}
          <div>
            <div className="text-sm font-bold text-ink-900">
              {r.employee.name} <span className="font-mono text-xs font-semibold text-ink-500">{r.employee.code}</span>
            </div>
            <div className="text-xs text-ink-700">
              {r.employee.designationLabel}
              {r.employee.storeName ? ` · ${r.employee.storeName}` : ""} · {message}
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}

function CorrectionModal({ date, row, onClose }: { date: string; row: DailyAttendance["items"][number]; onClose: () => void }) {
  const toast = useToast();
  const correct = useCorrectAttendance();
  const [clockIn, setClockIn] = useState(toLocalInput(row.attendance?.clockIn) || `${date}T09:00`);
  const [clockOut, setClockOut] = useState(toLocalInput(row.attendance?.clockOut));
  const [reason, setReason] = useState("");

  async function submit() {
    try {
      await correct.mutateAsync({
        employeeId: row.employeeId,
        date,
        clockIn: clockIn ? new Date(clockIn).toISOString() : null,
        clockOut: clockOut ? new Date(clockOut).toISOString() : null,
        reason: reason.trim(),
      });
      toast.success("Attendance corrected");
      onClose();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not correct attendance"));
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      locked={correct.isPending}
      title={`Correct attendance - ${row.name}`}
      description="Every correction is recorded with the reason and your name."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={correct.isPending}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={reason.trim().length < 3 || !clockIn || correct.isPending}>
            Save correction
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Clock in" type="datetime-local" value={clockIn} onChange={(e) => setClockIn(e.target.value)} />
        <TextField label="Clock out" type="datetime-local" value={clockOut} onChange={(e) => setClockOut(e.target.value)} />
        <div className="sm:col-span-2">
          <TextField label="Reason" required value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
      </div>
    </Modal>
  );
}

export function AttendancePage() {
  const { user } = useAuth();
  const canManage = user?.role !== "CASHIER";
  const [date, setDate] = useState(todayStr());
  const [fixing, setFixing] = useState<DailyAttendance["items"][number] | null>(null);
  const [from, setFrom] = useState(() => todayStr().slice(0, 8) + "01");
  const [to, setTo] = useState(todayStr());
  const allStores = user?.role === "SUPER_ADMIN";
  const { data, isLoading, isError, error } = useDailyAttendance(date, allStores);
  const summary = useAttendanceSummary(from, to, allStores);

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,420px)_1fr]">
        <ScanPanel />
        <Card>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-ink-900">Daily attendance</h3>
              <p className="text-xs text-ink-500">Everyone assigned to this store. Super admins are not tracked.</p>
            </div>
            <div className="w-44">
              <TextField label="Date" type="date" value={date} max={todayStr()} onChange={(e) => setDate(e.target.value || todayStr())} />
            </div>
          </div>
          {data && (
            <div className="mt-3 grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
              {[
                ["Present", data.summary.present, "text-emerald-700"],
                ["Not clocked out", data.summary.clockedIn, "text-amber-700"],
                ["Absent", data.summary.absent, "text-red-600"],
                ["On leave", data.summary.onLeave, "text-ink-500"],
              ].map(([label, value, cls]) => (
                <div key={label as string} className="rounded-xl bg-brand-50/60 p-2">
                  <div className={`text-xl font-bold ${cls}`}>{value}</div>
                  <div className="text-[11px] text-ink-500">{label}</div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card className="overflow-x-auto p-0">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-brand-100 bg-brand-50/60 text-xs font-semibold uppercase tracking-wide text-ink-500">
              <th className="px-4 py-3">Code</th>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Designation</th>
              <th className="px-4 py-3">Clock in</th>
              <th className="px-4 py-3">Clock out</th>
              <th className="px-4 py-3">Hours</th>
              <th className="px-4 py-3">Status</th>
              {canManage && <th className="px-4 py-3" />}
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-ink-500">
                  Loading...
                </td>
              </tr>
            )}
            {isError && (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-red-600">
                  {extractErrorMessage(error, "Could not load attendance")}
                </td>
              </tr>
            )}
            {data?.items.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-ink-500">
                  No employees in this store yet. Add them under <Link className="text-brand-600 underline" to="/employees">Employees</Link>.
                </td>
              </tr>
            )}
            {data?.items.map((i) => (
              <tr key={i.employeeId} className="border-b border-brand-50 last:border-0">
                <td className="px-4 py-3 font-mono text-xs font-semibold">{i.code}</td>
                <td className="px-4 py-3 font-semibold text-ink-900">{i.name}</td>
                <td className="px-4 py-3 text-ink-700">{i.designationLabel}</td>
                <td className="px-4 py-3">{time(i.attendance?.clockIn)}</td>
                <td className="px-4 py-3">{time(i.attendance?.clockOut)}</td>
                <td className="px-4 py-3">{i.attendance?.hours ?? "-"}</td>
                <td className="px-4 py-3">
                  <Badge tone={dayTone[i.status]}>{dayLabel[i.status]}</Badge>
                  {i.attendance?.corrected && <span className="ml-1.5 text-[11px] text-ink-500">corrected</span>}
                </td>
                {canManage && (
                  <td className="px-4 py-3 text-right">
                    <Button size="sm" variant="ghost" onClick={() => setFixing(i)} aria-label="Correct attendance">
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {canManage && (
        <Card>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h3 className="text-sm font-bold text-ink-900">Attendance summary</h3>
            <div className="flex gap-3">
              <div className="w-40">
                <TextField label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
              </div>
              <div className="w-40">
                <TextField label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
              </div>
            </div>
          </div>
          <table className="mt-3 w-full text-left text-sm">
            <thead>
              <tr className="text-xs text-ink-500">
                <th className="py-1">Code</th>
                <th>Name</th>
                <th>Designation</th>
                <th className="text-right">Days present</th>
                <th className="text-right">Hours</th>
                <th className="text-right">Missed clock-out</th>
              </tr>
            </thead>
            <tbody>
              {summary.data?.map((r) => (
                <tr key={r.employeeId} className="border-t border-brand-50">
                  <td className="py-1.5 font-mono text-xs">{r.code}</td>
                  <td>{r.name}</td>
                  <td className="text-ink-700">{r.designationLabel}</td>
                  <td className="text-right">{r.days}</td>
                  <td className="text-right">{r.hours}</td>
                  <td className="text-right">{r.openDays}</td>
                </tr>
              ))}
              {summary.data?.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-4 text-center text-ink-500">
                    No attendance in this range.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </Card>
      )}

      {fixing && <CorrectionModal date={date} row={fixing} onClose={() => setFixing(null)} />}
    </div>
  );
}
