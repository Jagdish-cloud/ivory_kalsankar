import { useEffect, useState } from "react";
import { History, MessageSquare, Pencil, Plus, Ban } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { SelectField, TextAreaField, TextField } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/context/AuthContext";
import { useEmployeeOptions } from "@/features/employees/api";
import { useSaveWalkout, useUpdateFollowUp, useVoidWalkout, useWalkoutHistory, useWalkouts } from "@/features/walkouts/api";
import { extractErrorMessage } from "@/lib/apiClient";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import { followUpLabels, walkoutReasonLabels, type FollowUpStatus, type Walkout, type WalkoutReason } from "@/types/walkouts";

const today = () => new Date().toISOString().slice(0, 10);
const reasons = Object.keys(walkoutReasonLabels) as WalkoutReason[];

export function WalkoutsPage() {
  const { user } = useAuth();
  const toast = useToast();
  const isStaff = user?.role !== "CASHIER";
  const [date, setDate] = useState(today());
  const [pendingOnly, setPendingOnly] = useState(false);
  const [reason, setReason] = useState("");
  const [showVoided, setShowVoided] = useState(false);
  const { data, isLoading, isError, error } = useWalkouts(
    pendingOnly ? { followUp: "PENDING", reason, includeVoided: showVoided } : { date, reason, includeVoided: showVoided }
  );
  const [editing, setEditing] = useState<Walkout | "new" | null>(null);
  const [followUp, setFollowUp] = useState<Walkout | null>(null);
  const [voiding, setVoiding] = useState<Walkout | null>(null);
  const [historyId, setHistoryId] = useState<string | null>(null);

  const items = data?.items ?? [];
  const summary = data?.summary;
  const canEdit = (w: Walkout) => !w.voided && (isStaff || (w.enteredById === user?.id && w.businessDate === today()));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-3">
        {isStaff ? (
          <>
            <TextField label="Date" type="date" value={date} max={today()} disabled={pendingOnly} onChange={(e) => setDate(e.target.value)} />
            <SelectField label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="All reasons">
              {reasons.map((r) => (
                <option key={r} value={r}>
                  {walkoutReasonLabels[r]}
                </option>
              ))}
            </SelectField>
            <label className="mb-2 flex items-center gap-2 text-sm text-ink-700">
              <input type="checkbox" checked={pendingOnly} onChange={(e) => setPendingOnly(e.target.checked)} /> Pending follow-ups (all dates)
            </label>
            <label className="mb-2 flex items-center gap-2 text-sm text-ink-700">
              <input type="checkbox" checked={showVoided} onChange={(e) => setShowVoided(e.target.checked)} /> Show voided
            </label>
          </>
        ) : (
          <p className="text-sm text-ink-500">Your walkout entries for today.</p>
        )}
        <Button className="ml-auto" onClick={() => setEditing("new")}>
          <Plus className="h-4 w-4" /> Record walkout
        </Button>
      </div>

      {isStaff && summary && (
        <div className="grid gap-4 md:grid-cols-3">
          <Card>
            <div className="text-xs font-semibold uppercase text-ink-500">Walkout records</div>
            <div className="mt-1 text-xl font-bold">{summary.records}</div>
            <div className="text-xs text-ink-500">{summary.people} people left without buying</div>
          </Card>
          <Card>
            <div className="text-xs font-semibold uppercase text-ink-500">Top reasons</div>
            <ul className="mt-1 space-y-0.5 text-sm">
              {summary.byReason.slice(0, 4).map((r) => (
                <li key={r.reason} className="flex justify-between">
                  <span>{r.label}</span>
                  <span className="font-semibold">{r.count}</span>
                </li>
              ))}
              {summary.byReason.length === 0 && <li className="text-ink-500">None</li>}
            </ul>
          </Card>
          <Card>
            <div className="text-xs font-semibold uppercase text-ink-500">By salesperson</div>
            <ul className="mt-1 space-y-0.5 text-sm">
              {summary.bySalesperson.slice(0, 4).map((s) => (
                <li key={s.code} className="flex justify-between">
                  <span>{s.name}</span>
                  <span className="font-semibold">
                    {s.records} ({s.people})
                  </span>
                </li>
              ))}
              {summary.bySalesperson.length === 0 && <li className="text-ink-500">None</li>}
            </ul>
            {summary.followUpsPending > 0 && <div className="mt-2 text-xs text-amber-600">{summary.followUpsPending} follow-up(s) pending</div>}
          </Card>
        </div>
      )}

      <Card className="overflow-x-auto p-0">
        {isLoading ? (
          <div className="p-6 text-sm text-ink-500">Loading...</div>
        ) : isError ? (
          <div className="p-6 text-sm text-red-600">{extractErrorMessage(error, "Could not load walkouts")}</div>
        ) : items.length === 0 ? (
          <div className="p-6 text-sm text-ink-500">No walkouts recorded.</div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-brand-100 text-xs font-semibold uppercase tracking-wide text-ink-500">
                <th className="px-4 py-3">Record</th>
                <th className="px-3 py-3">Time</th>
                <th className="px-3 py-3">Salesperson</th>
                <th className="px-3 py-3 text-right">Group</th>
                <th className="px-3 py-3">Looking for</th>
                <th className="px-3 py-3">Reasons</th>
                <th className="px-3 py-3">Follow-up</th>
                <th className="px-3 py-3" />
              </tr>
            </thead>
            <tbody>
              {items.map((w) => (
                <tr key={w.id} className={`border-b border-brand-50 align-top last:border-0 ${w.voided ? "opacity-50" : ""}`}>
                  <td className="px-4 py-3 font-mono text-xs">
                    {w.walkoutCode}
                    {w.voided && <div className="font-sans text-red-600">Voided: {w.voidReason}</div>}
                  </td>
                  <td className="px-3 py-3">
                    {formatDate(w.businessDate)}
                    <div className="text-xs text-ink-500">{new Date(w.occurredAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</div>
                  </td>
                  <td className="px-3 py-3">
                    {w.salesperson.name}
                    <div className="text-xs text-ink-500">{w.salesperson.code}</div>
                  </td>
                  <td className="px-3 py-3 text-right">{w.groupSize}</td>
                  <td className="px-3 py-3">
                    {w.productCategory ?? "-"}
                    {w.budget !== null && <div className="text-xs text-ink-500">Budget {formatMoney(w.budget)}</div>}
                  </td>
                  <td className="max-w-[260px] px-3 py-3">
                    <div className="flex flex-wrap gap-1">
                      {w.reasonLabels.map((l) => (
                        <Badge key={l} tone="neutral">
                          {l}
                        </Badge>
                      ))}
                    </div>
                    {w.remarks && <div className="mt-1 whitespace-pre-line text-xs text-ink-500">{w.remarks}</div>}
                  </td>
                  <td className="px-3 py-3">
                    {!w.followUpConsent ? (
                      <span className="text-xs text-ink-400">No consent</span>
                    ) : w.followUpRequired ? (
                      <>
                        <Badge tone={w.followUpStatus === "CUSTOMER_RETURNED" ? "success" : w.followUpStatus === "CLOSED" ? "neutral" : "warning"}>
                          {followUpLabels[w.followUpStatus ?? "PENDING"]}
                        </Badge>
                        <div className="mt-1 text-xs text-ink-500">
                          {w.customerName ?? ""} {isStaff && w.customerMobile ? `- ${w.customerMobile}` : ""}
                        </div>
                        {w.followUpDate && <div className="text-xs text-ink-500">Due {formatDate(w.followUpDate)}</div>}
                      </>
                    ) : (
                      <span className="text-xs text-ink-500">Consented, no follow-up</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-right">
                    {isStaff && !w.voided && w.followUpConsent && (
                      <Button size="sm" variant="ghost" onClick={() => setFollowUp(w)} aria-label="Update follow-up">
                        <MessageSquare className="h-4 w-4" />
                      </Button>
                    )}
                    {canEdit(w) && (
                      <Button size="sm" variant="ghost" onClick={() => setEditing(w)} aria-label="Edit">
                        <Pencil className="h-4 w-4" />
                      </Button>
                    )}
                    {isStaff && !w.voided && (
                      <Button size="sm" variant="ghost" onClick={() => setVoiding(w)} aria-label="Void">
                        <Ban className="h-4 w-4 text-red-600" />
                      </Button>
                    )}
                    {isStaff && (
                      <Button size="sm" variant="ghost" onClick={() => setHistoryId(w.id)} aria-label="History">
                        <History className="h-4 w-4" />
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <WalkoutFormModal walkout={editing === "new" ? null : editing} open={editing !== null} onClose={() => setEditing(null)} />
      <FollowUpModal walkout={followUp} onClose={() => setFollowUp(null)} />
      <VoidModal walkout={voiding} onClose={() => setVoiding(null)} onDone={() => toast.success("Walkout voided")} />
      <HistoryModal id={historyId} onClose={() => setHistoryId(null)} />
    </div>
  );
}

function WalkoutFormModal({ walkout, open, onClose }: { walkout: Walkout | null; open: boolean; onClose: () => void }) {
  const toast = useToast();
  const { data: staff = [] } = useEmployeeOptions();
  const save = useSaveWalkout();
  const blank = {
    salespersonId: "",
    groupSize: "1",
    productCategory: "",
    budget: "",
    reasons: [] as WalkoutReason[],
    remarks: "",
    customerName: "",
    customerMobile: "",
    followUpConsent: false,
    followUpRequired: false,
    followUpDate: "",
  };
  const [form, setForm] = useState(blank);

  useEffect(() => {
    if (!open) return;
    setForm(
      walkout
        ? {
            salespersonId: walkout.salesperson.id,
            groupSize: String(walkout.groupSize),
            productCategory: walkout.productCategory ?? "",
            budget: walkout.budget === null ? "" : String(walkout.budget),
            reasons: walkout.reasons,
            remarks: walkout.remarks ?? "",
            customerName: walkout.customerName ?? "",
            customerMobile: walkout.customerMobile ?? "",
            followUpConsent: walkout.followUpConsent,
            followUpRequired: walkout.followUpRequired,
            followUpDate: walkout.followUpDate ?? "",
          }
        : blank
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, walkout]);

  const needsRemarks = form.reasons.includes("OTHER");
  const consentOk = !form.followUpConsent || /^[0-9+\-\s]{7,15}$/.test(form.customerMobile.trim());
  const followOk = !form.followUpRequired || !!form.followUpDate;
  const valid = !!form.salespersonId && Number(form.groupSize) >= 1 && form.reasons.length > 0 && (!needsRemarks || form.remarks.trim().length > 0) && consentOk && followOk;

  function toggleReason(r: WalkoutReason) {
    setForm((f) => ({ ...f, reasons: f.reasons.includes(r) ? f.reasons.filter((x) => x !== r) : [...f.reasons, r] }));
  }

  async function submit() {
    try {
      await save.mutateAsync({
        id: walkout?.id,
        payload: {
          salespersonId: form.salespersonId,
          groupSize: Number(form.groupSize),
          productCategory: form.productCategory.trim() || null,
          budget: form.budget === "" ? null : Number(form.budget),
          reasons: form.reasons,
          remarks: form.remarks.trim() || null,
          customerName: form.customerName.trim() || null,
          customerMobile: form.followUpConsent ? form.customerMobile.trim() : null,
          followUpConsent: form.followUpConsent,
          followUpRequired: form.followUpConsent && form.followUpRequired,
          followUpDate: form.followUpConsent && form.followUpRequired ? form.followUpDate : null,
        },
      });
      toast.success(walkout ? "Walkout updated" : "Walkout recorded");
      onClose();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not save the walkout"));
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      locked={save.isPending}
      size="lg"
      title={walkout ? `Edit ${walkout.walkoutCode}` : "Record customer walkout"}
      description="One record per customer group that left without buying."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!valid || save.isPending}>
            {save.isPending ? "Saving..." : "Save"}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Salesperson who attended" required value={form.salespersonId} onChange={(e) => setForm({ ...form, salespersonId: e.target.value })} placeholder="Select salesperson">
          {staff.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} ({s.code})
            </option>
          ))}
        </SelectField>
        <TextField label="People in the group" required type="number" min="1" max="50" value={form.groupSize} onChange={(e) => setForm({ ...form, groupSize: e.target.value })} />
        <TextField label="Looking for (category)" value={form.productCategory} placeholder="e.g. Silk saree" onChange={(e) => setForm({ ...form, productCategory: e.target.value })} />
        <TextField label="Budget" type="number" min="0" value={form.budget} onChange={(e) => setForm({ ...form, budget: e.target.value })} />

        <div className="sm:col-span-2">
          <span className="mb-1.5 block text-xs font-semibold text-ink-700">
            Reason(s) <span className="text-brand-500">*</span>
          </span>
          <div className="flex flex-wrap gap-2">
            {reasons.map((r) => {
              const on = form.reasons.includes(r);
              return (
                <button
                  key={r}
                  type="button"
                  onClick={() => toggleReason(r)}
                  aria-pressed={on}
                  className={`rounded-full border px-3 py-1.5 text-xs font-medium ${on ? "border-brand-500 bg-brand-500 text-white" : "border-brand-200 bg-white text-ink-700 hover:bg-brand-50"}`}
                >
                  {walkoutReasonLabels[r]}
                </button>
              );
            })}
          </div>
        </div>
        <div className="sm:col-span-2">
          <TextAreaField label={needsRemarks ? "Remarks (required for Other)" : "Remarks"} rows={2} required={needsRemarks} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} />
        </div>

        <div className="rounded-xl border border-brand-100 p-3 sm:col-span-2">
          <label className="flex items-center gap-2 text-sm font-medium text-ink-800">
            <input type="checkbox" checked={form.followUpConsent} onChange={(e) => setForm({ ...form, followUpConsent: e.target.checked })} />
            Customer agrees to be contacted
          </label>
          {form.followUpConsent && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <TextField label="Customer name" value={form.customerName} onChange={(e) => setForm({ ...form, customerName: e.target.value })} />
              <TextField label="Mobile" required value={form.customerMobile} inputMode="tel" onChange={(e) => setForm({ ...form, customerMobile: e.target.value })} error={form.customerMobile && !consentOk ? "Enter a valid mobile number" : undefined} />
              <label className="flex items-center gap-2 text-sm text-ink-800">
                <input type="checkbox" checked={form.followUpRequired} onChange={(e) => setForm({ ...form, followUpRequired: e.target.checked })} />
                Follow-up needed
              </label>
              {form.followUpRequired && <TextField label="Follow-up date" type="date" required min={today()} value={form.followUpDate} onChange={(e) => setForm({ ...form, followUpDate: e.target.value })} />}
            </div>
          )}
          {!form.followUpConsent && <p className="mt-1 text-xs text-ink-500">Without consent no customer contact details are stored.</p>}
        </div>
      </div>
    </Modal>
  );
}

function FollowUpModal({ walkout, onClose }: { walkout: Walkout | null; onClose: () => void }) {
  const toast = useToast();
  const update = useUpdateFollowUp();
  const [status, setStatus] = useState<FollowUpStatus>("CONTACTED");
  const [date, setDate] = useState("");
  const [note, setNote] = useState("");
  useEffect(() => {
    setStatus(walkout?.followUpStatus ?? "CONTACTED");
    setDate(walkout?.followUpDate ?? "");
    setNote("");
  }, [walkout]);
  if (!walkout) return null;
  async function submit() {
    try {
      await update.mutateAsync({ id: walkout!.id, status, date: date || null, note: note || undefined });
      toast.success("Follow-up updated");
      onClose();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not update"));
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`Follow-up ${walkout.walkoutCode}`}
      description={`${walkout.customerName ?? "Customer"} ${walkout.customerMobile ?? ""}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={update.isPending}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <SelectField label="Status" value={status} onChange={(e) => setStatus(e.target.value as FollowUpStatus)}>
          {(Object.keys(followUpLabels) as FollowUpStatus[]).map((s) => (
            <option key={s} value={s}>
              {followUpLabels[s]}
            </option>
          ))}
        </SelectField>
        <TextField label="Next follow-up date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <TextAreaField label="Note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
    </Modal>
  );
}

function VoidModal({ walkout, onClose, onDone }: { walkout: Walkout | null; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const voidIt = useVoidWalkout();
  const [reason, setReason] = useState("");
  useEffect(() => setReason(""), [walkout]);
  if (!walkout) return null;
  async function submit() {
    try {
      await voidIt.mutateAsync({ id: walkout!.id, reason });
      onDone();
      onClose();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not void"));
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`Void ${walkout.walkoutCode}`}
      description="The record stays in the audit trail but no longer counts."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" onClick={submit} disabled={voidIt.isPending || reason.trim().length < 3}>
            Void walkout
          </Button>
        </>
      }
    >
      <TextAreaField label="Reason (required)" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
    </Modal>
  );
}

function HistoryModal({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { data = [], isLoading } = useWalkoutHistory(id);
  return (
    <Modal open={id !== null} onClose={onClose} size="sm" title="Audit trail" footer={<Button onClick={onClose}>Close</Button>}>
      {isLoading ? (
        <p className="text-sm text-ink-500">Loading...</p>
      ) : (
        <ol className="space-y-2">
          {data.map((h) => (
            <li key={h.id} className="rounded-lg border border-brand-100 p-2.5 text-sm">
              <span className="font-semibold">{h.action.replace(/_/g, " ")}</span> by {h.userName}
              <div className="text-xs text-ink-500">{formatDateTime(h.createdAt)}</div>
            </li>
          ))}
        </ol>
      )}
    </Modal>
  );
}
