import { useEffect, useState } from "react";
import { Download, Mail, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { TextField } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/context/AuthContext";
import { openClosingReport, useCloseDay, useClosingHistory, useClosingPreview, useClosingStatus, useResendClosing, type Closing } from "@/features/closing/api";
import { extractErrorMessage } from "@/lib/apiClient";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";

const today = () => new Date().toISOString().slice(0, 10);

function Row({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: string }) {
  return (
    <div className={`flex justify-between py-1.5 text-sm ${strong ? "border-t border-brand-100 font-semibold" : ""}`}>
      <span className="text-ink-600">{label}</span>
      <span className={`tabular-nums ${tone ?? ""}`}>{value}</span>
    </div>
  );
}

export function CloseDayPage() {
  const { user } = useAuth();
  const toast = useToast();
  const isAdmin = user?.role === "SUPER_ADMIN";
  const [date, setDate] = useState(today());
  const { data: preview, isLoading, isError, error, refetch, isFetching } = useClosingPreview(date);
  const close = useCloseDay();
  const resend = useResendClosing();
  const { data: history = [] } = useClosingHistory({ all: false });
  const { data: branchStatus = [] } = useClosingStatus(date, isAdmin);
  const [counted, setCounted] = useState("");
  const [opening, setOpening] = useState("");
  useEffect(() => {
    setCounted("");
    setOpening("");
  }, [date]);

  const openingCash = opening !== "" ? Number(opening) : (preview?.openingCash ?? 0);
  const f = preview?.figures;
  const expected = f ? Math.round((openingCash + f.cash.cashSales - f.cash.cashRefunds - f.cash.cashExpenses) * 100) / 100 : 0;
  const variance = counted === "" ? null : Math.round((Number(counted) - expected) * 100) / 100;

  async function submit() {
    if (!window.confirm(`${preview?.lastVersion ? "File a revised report" : "Close the day"} for ${formatDate(date)}? A report email with the expense Excel goes to head office.`)) return;
    try {
      const res = await close.mutateAsync({ date, countedCash: counted === "" ? null : Number(counted), ...(isAdmin && opening !== "" ? { openingCash: Number(opening) } : {}) });
      if (res.email.sent) toast.success(`Day closed (version ${res.closing.version}). Report emailed to ${res.email.recipients} recipient(s).`);
      else toast.warning(`Day closed (version ${res.closing.version}). Email not sent: ${res.email.reason ?? "unknown reason"}`);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not close the day"));
    }
  }

  async function doResend(c: Closing) {
    try {
      const res = await resend.mutateAsync(c.id);
      if (res.sent) toast.success("Report emailed again");
      else toast.error(res.reason ?? "Email not sent");
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not send the email"));
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-3">
        <TextField label="Business date" type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} />
        <Button variant="secondary" onClick={() => refetch()} disabled={isFetching}>
          <RefreshCw className="h-4 w-4" /> Refresh
        </Button>
        {preview && preview.lastVersion > 0 && (
          <Badge tone="warning">
            Already closed {preview.lastVersion}x (last {formatDateTime(preview.lastClosedAt)}) - closing again files a REVISED report
          </Badge>
        )}
      </div>

      {isLoading ? (
        <Card className="text-sm text-ink-500">Calculating the day...</Card>
      ) : isError || !f ? (
        <Card className="text-sm text-red-600">{extractErrorMessage(error, "Could not load the day")}</Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <h3 className="mb-2 font-semibold">Sales</h3>
            <Row label="Invoices" value={`${f.sales.invoices} (${f.sales.pieces} pcs)`} />
            <Row label="Discounts given" value={formatMoney(f.sales.discount)} />
            {f.sales.byMethod.map((m) => (
              <Row key={m.method} label={m.method} value={formatMoney(m.amount)} />
            ))}
            <Row strong label="Total sales" value={formatMoney(f.sales.total)} />
            <h3 className="mb-2 mt-5 font-semibold">Returns & exchanges</h3>
            <Row label="Credit notes" value={`${f.returns.creditNotes} (${formatMoney(f.returns.creditTotal)})`} />
            {f.returns.refunds.map((m) => (
              <Row key={m.method} label={`Refunded by ${m.method}`} value={formatMoney(m.amount)} />
            ))}
          </Card>

          <Card>
            <h3 className="mb-2 font-semibold">Cash reconciliation</h3>
            <div className="flex items-center justify-between py-1.5 text-sm">
              <span className="text-ink-600">Opening cash</span>
              {isAdmin ? (
                <input
                  type="number"
                  step="0.01"
                  value={opening}
                  placeholder={String(preview.openingCash)}
                  onChange={(e) => setOpening(e.target.value)}
                  className="w-32 rounded-lg border border-brand-200 px-2 py-1 text-right text-sm"
                  aria-label="Opening cash"
                />
              ) : (
                <span className="tabular-nums">{formatMoney(openingCash)}</span>
              )}
            </div>
            <Row label="+ Cash sales" value={formatMoney(f.cash.cashSales)} />
            <Row label="- Cash refunds" value={formatMoney(f.cash.cashRefunds)} />
            <Row label="- Cash expenses" value={formatMoney(f.cash.cashExpenses)} />
            <Row strong label="Expected cash in drawer" value={formatMoney(expected)} />
            <div className="mt-3 flex items-center justify-between gap-3">
              <label htmlFor="counted" className="text-sm font-semibold text-ink-700">
                Counted cash
              </label>
              <input
                id="counted"
                type="number"
                min="0"
                step="0.01"
                value={counted}
                onChange={(e) => setCounted(e.target.value)}
                placeholder="Enter physical count"
                className="w-44 rounded-lg border border-brand-200 px-3 py-2 text-right text-sm"
              />
            </div>
            {variance !== null && (
              <Row label="Variance (counted - expected)" value={formatMoney(variance)} tone={variance === 0 ? "text-emerald-600" : "font-semibold text-red-600"} />
            )}
            <Row label="Petty cash balance" value={formatMoney(f.cash.pettyCashBalance)} />
          </Card>

          <Card>
            <h3 className="mb-2 font-semibold">Expenses</h3>
            {f.expenses.count === 0 ? (
              <p className="text-sm text-ink-500">Nil expenses.</p>
            ) : (
              f.expenses.byCategory.map((c) => <Row key={c.name} label={`${c.name} (${c.count})`} value={formatMoney(c.amount)} />)
            )}
            <Row strong label="Total (approved + pending)" value={formatMoney(f.expenses.total)} />
            {f.expenses.pendingCount > 0 && <p className="mt-2 text-xs text-amber-600">{f.expenses.pendingCount} expense(s) still awaiting approval.</p>}
            {f.expenses.noReceiptCount > 0 && <p className="mt-1 text-xs text-red-600">{f.expenses.noReceiptCount} expense(s) have no receipt.</p>}
          </Card>

          <Card>
            <h3 className="mb-2 font-semibold">Attendance & walkouts</h3>
            <Row label="Present" value={`${f.attendance.present} of ${f.attendance.total}`} />
            {f.attendance.absent.length > 0 && <p className="py-1 text-xs text-red-600">Absent: {f.attendance.absent.join(", ")}</p>}
            {f.attendance.notClockedOut.length > 0 && <p className="py-1 text-xs text-amber-600">Not clocked out: {f.attendance.notClockedOut.join(", ")}</p>}
            <Row label="Customer walkouts" value={`${f.walkouts.count} (${f.walkouts.people} people)`} />
            {f.walkouts.byReason.map((r) => (
              <Row key={r.reason} label={`  ${r.reason}`} value={String(r.count)} />
            ))}
            {f.walkouts.followUpsPending > 0 && <p className="mt-1 text-xs text-amber-600">{f.walkouts.followUpsPending} follow-up(s) pending.</p>}
          </Card>
        </div>
      )}

      <div className="flex items-center gap-3">
        <Button onClick={submit} disabled={close.isPending || !preview}>
          {close.isPending ? "Closing..." : preview?.lastVersion ? "File revised report" : "Close day & send report"}
        </Button>
        <span className="text-xs text-ink-500">Any branch that is not closed by the cut-off time is closed automatically and reported.</span>
      </div>

      {isAdmin && (
        <Card className="overflow-x-auto p-0">
          <div className="border-b border-brand-100 px-4 py-3 font-semibold">Branch status for {formatDate(date)}</div>
          <table className="w-full text-left text-sm">
            <tbody>
              {branchStatus.map((b) => (
                <tr key={b.store.id} className="border-b border-brand-50 last:border-0">
                  <td className="px-4 py-2.5">
                    {b.store.name} <span className="text-xs text-ink-500">({b.store.code})</span>
                  </td>
                  <td className="px-3 py-2.5">
                    {b.closing ? (
                      <Badge tone={b.closing.isRevised ? "warning" : "success"}>{b.closing.isRevised ? `Revised v${b.closing.version}` : "Closed"}</Badge>
                    ) : (
                      <Badge tone="danger">Not closed</Badge>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{b.closing ? formatMoney(b.closing.expenseTotal) : ""}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    {b.closing?.variance != null && <span className={b.closing.variance === 0 ? "text-emerald-600" : "text-red-600"}>Var {formatMoney(b.closing.variance)}</span>}
                  </td>
                  <td className="px-3 py-2.5 text-xs text-ink-500">{b.closing?.closedByName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <Card className="overflow-x-auto p-0">
        <div className="border-b border-brand-100 px-4 py-3 font-semibold">Closing history</div>
        {history.length === 0 ? (
          <div className="p-4 text-sm text-ink-500">Nothing closed yet.</div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-brand-100 text-xs uppercase text-ink-500">
                <th className="px-4 py-2">Date</th>
                <th className="px-3 py-2">Version</th>
                <th className="px-3 py-2 text-right">Expected cash</th>
                <th className="px-3 py-2 text-right">Counted</th>
                <th className="px-3 py-2 text-right">Variance</th>
                <th className="px-3 py-2 text-right">Expenses</th>
                <th className="px-3 py-2">Closed by</th>
                <th className="px-3 py-2">Email</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {history.map((c) => (
                <tr key={c.id} className="border-b border-brand-50 last:border-0">
                  <td className="px-4 py-2.5">{formatDate(c.businessDate)}</td>
                  <td className="px-3 py-2.5">{c.isRevised ? <Badge tone="warning">Revised v{c.version}</Badge> : "v1"}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatMoney(c.expectedCash)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{c.countedCash === null ? "-" : formatMoney(c.countedCash)}</td>
                  <td className={`px-3 py-2.5 text-right tabular-nums ${c.variance ? "text-red-600" : ""}`}>{c.variance === null ? "-" : formatMoney(c.variance)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatMoney(c.expenseTotal)}</td>
                  <td className="px-3 py-2.5">
                    {c.closedByName}
                    <div className="text-xs text-ink-500">{formatDateTime(c.closedAt)}</div>
                  </td>
                  <td className="max-w-[200px] px-3 py-2.5 text-xs text-ink-500">{c.emailedAt ? `Sent ${formatDateTime(c.emailedAt)}` : (c.emailResult ?? "Not sent")}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right">
                    {c.hasReport && (
                      <Button size="sm" variant="ghost" onClick={() => openClosingReport(c.id).catch((err) => toast.error(extractErrorMessage(err, "Could not open the report")))} aria-label="Download expense Excel">
                        <Download className="h-4 w-4" />
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => doResend(c)} disabled={resend.isPending} aria-label="Resend email">
                      <Mail className="h-4 w-4" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
