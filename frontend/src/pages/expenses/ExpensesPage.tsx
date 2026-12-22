import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, Download, FileText, History, Paperclip, Pencil, Plus, Settings2, Wallet, X } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { SelectField, TextAreaField, TextField } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/context/AuthContext";
import {
  downloadExpenseExcel,
  openReceipt,
  uploadReceipt,
  useAdjustPettyCash,
  useDecideExpense,
  useExpenseCategories,
  useExpenseHistory,
  useExpenseSettings,
  useExpenses,
  usePettyCash,
  useReviewFlag,
  useSaveExpense,
  useSaveExpenseCategory,
  useSetManagerLimit,
  useTopUpPettyCash,
} from "@/features/expenses/api";
import { useStoreOptions } from "@/features/stores/api";
import { extractErrorMessage } from "@/lib/apiClient";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import { paymentMethodLabels, type ApprovalStatus, type Expense, type PaymentMethod } from "@/types/expenses";

const today = () => new Date().toISOString().slice(0, 10);
const statusTone = (s: ApprovalStatus) => (s === "APPROVED" ? "success" : s === "PENDING" ? "warning" : "danger");
const selectClass = "rounded-lg border border-brand-200 bg-white px-3 py-2 text-sm";

export function ExpensesPage() {
  const { user } = useAuth();
  const toast = useToast();
  const isAdmin = user?.role === "SUPER_ADMIN";
  const { data: stores = [] } = useStoreOptions();
  const { data: categories = [] } = useExpenseCategories();
  const { data: settings } = useExpenseSettings();

  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [allBranches, setAllBranches] = useState(false);
  const [storeId, setStoreId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [status, setStatus] = useState<ApprovalStatus | "">("");
  const [method, setMethod] = useState<PaymentMethod | "">("");
  const [flaggedOnly, setFlaggedOnly] = useState(false);

  const filters = { from, to, categoryId, status, paymentMethod: method, flaggedOnly, all: isAdmin && allBranches, storeId: isAdmin && allBranches ? storeId || undefined : undefined };
  const { data, isLoading, isError, error } = useExpenses(filters);

  const [editing, setEditing] = useState<Expense | "new" | null>(null);
  const [deciding, setDeciding] = useState<{ expense: Expense; decision: "APPROVE" | "REJECT" } | null>(null);
  const [historyId, setHistoryId] = useState<string | null>(null);
  const [manage, setManage] = useState(false);
  const [exporting, setExporting] = useState(false);
  const reviewFlag = useReviewFlag();

  const items = data?.items ?? [];
  const limit = settings?.managerLimit ?? 5000;

  function canDecide(e: Expense) {
    if (e.approvalStatus !== "PENDING") return false;
    if (isAdmin) return true;
    return e.amount <= limit && e.recordedBy !== user?.name;
  }
  function canEdit(e: Expense) {
    if (e.approvalStatus === "REJECTED") return false;
    if (e.approvalStatus === "APPROVED") return isAdmin;
    return true;
  }

  async function exportExcel() {
    setExporting(true);
    try {
      await downloadExpenseExcel(filters);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not export"));
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-3">
        <TextField label="From" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
        <TextField label="To" type="date" value={to} min={from} max={today()} onChange={(e) => setTo(e.target.value)} />
        <SelectField label="Category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} placeholder="All categories">
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </SelectField>
        <SelectField label="Status" value={status} onChange={(e) => setStatus(e.target.value as ApprovalStatus | "")} placeholder="Any status">
          <option value="PENDING">Pending</option>
          <option value="APPROVED">Approved</option>
          <option value="REJECTED">Rejected</option>
        </SelectField>
        <SelectField label="Payment" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod | "")} placeholder="Any method">
          {(Object.keys(paymentMethodLabels) as PaymentMethod[]).map((m) => (
            <option key={m} value={m}>
              {paymentMethodLabels[m]}
            </option>
          ))}
        </SelectField>
        <label className="mb-2 flex items-center gap-2 text-sm text-ink-700">
          <input type="checkbox" checked={flaggedOnly} onChange={(e) => setFlaggedOnly(e.target.checked)} /> No-receipt only
        </label>
        {isAdmin && (
          <>
            <label className="mb-2 flex items-center gap-2 text-sm text-ink-700">
              <input type="checkbox" checked={allBranches} onChange={(e) => setAllBranches(e.target.checked)} /> All branches
            </label>
            {allBranches && (
              <SelectField label="Branch" value={storeId} onChange={(e) => setStoreId(e.target.value)} placeholder="Every branch">
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.code})
                  </option>
                ))}
              </SelectField>
            )}
          </>
        )}
        <div className="ml-auto flex gap-2">
          <Button variant="secondary" onClick={exportExcel} disabled={exporting}>
            <Download className="h-4 w-4" /> {exporting ? "Preparing..." : "Excel"}
          </Button>
          {isAdmin && (
            <Button variant="secondary" onClick={() => setManage(true)}>
              <Settings2 className="h-4 w-4" /> Categories & limit
            </Button>
          )}
          <Button onClick={() => setEditing("new")}>
            <Plus className="h-4 w-4" /> Record expense
          </Button>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <div className="text-xs font-semibold uppercase text-ink-500">Approved</div>
          <div className="mt-1 text-xl font-bold text-ink-900">{formatMoney(data?.totals.approved ?? 0)}</div>
        </Card>
        <Card>
          <div className="text-xs font-semibold uppercase text-ink-500">Awaiting approval ({data?.totals.pendingCount ?? 0})</div>
          <div className="mt-1 text-xl font-bold text-amber-600">{formatMoney(data?.totals.pending ?? 0)}</div>
        </Card>
        <Card>
          <div className="text-xs font-semibold uppercase text-ink-500">Rejected (not counted)</div>
          <div className="mt-1 text-xl font-bold text-ink-500">{formatMoney(data?.totals.rejected ?? 0)}</div>
        </Card>
        {!allBranches && <PettyCashCard isAdmin={isAdmin} />}
      </div>

      <Card className="overflow-x-auto p-0">
        {isLoading ? (
          <div className="p-6 text-sm text-ink-500">Loading expenses...</div>
        ) : isError ? (
          <div className="p-6 text-sm text-red-600">{extractErrorMessage(error, "Could not load expenses")}</div>
        ) : items.length === 0 ? (
          <div className="p-6 text-sm text-ink-500">Nil expenses for this selection.</div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-brand-100 text-xs font-semibold uppercase tracking-wide text-ink-500">
                <th className="px-4 py-3">Expense</th>
                <th className="px-3 py-3">Date</th>
                {allBranches && <th className="px-3 py-3">Branch</th>}
                <th className="px-3 py-3">Category</th>
                <th className="px-3 py-3">Description</th>
                <th className="px-3 py-3 text-right">Amount</th>
                <th className="px-3 py-3">Payment</th>
                <th className="px-3 py-3">Receipt</th>
                <th className="px-3 py-3">By</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3" />
              </tr>
            </thead>
            <tbody>
              {items.map((e) => (
                <tr key={e.id} className="border-b border-brand-50 align-top last:border-0">
                  <td className="px-4 py-3 font-mono text-xs">{e.code}</td>
                  <td className="px-3 py-3">{formatDate(e.businessDate)}</td>
                  {allBranches && <td className="px-3 py-3">{e.store.name}</td>}
                  <td className="px-3 py-3">{e.category.name}</td>
                  <td className="max-w-[220px] px-3 py-3">{e.description}</td>
                  <td className="px-3 py-3 text-right font-semibold tabular-nums">{formatMoney(e.amount)}</td>
                  <td className="px-3 py-3">{paymentMethodLabels[e.paymentMethod]}</td>
                  <td className="px-3 py-3">
                    {e.receiptDocumentId ? (
                      <button onClick={() => openReceipt(e.receiptDocumentId!).catch((err) => toast.error(extractErrorMessage(err, "Could not open the receipt")))} className="inline-flex items-center gap-1 text-brand-600 hover:underline">
                        <FileText className="h-4 w-4" /> View
                      </button>
                    ) : (
                      <div className="space-y-1">
                        <Badge tone={e.flagReviewedAt ? "neutral" : "danger"}>
                          <AlertTriangle className="mr-1 h-3 w-3" />
                          {e.flagReviewedAt ? "No receipt (reviewed)" : "No receipt"}
                        </Badge>
                        {isAdmin && !e.flagReviewedAt && (
                          <button className="block text-xs text-brand-600 hover:underline" onClick={() => reviewFlag.mutate(e.id)}>
                            Mark reviewed
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-3">{e.recordedBy}</td>
                  <td className="px-3 py-3">
                    <Badge tone={statusTone(e.approvalStatus)}>{e.approvalStatus.charAt(0) + e.approvalStatus.slice(1).toLowerCase()}</Badge>
                    {e.approvedBy && <div className="mt-1 text-xs text-ink-500">by {e.approvedBy}</div>}
                    {e.approvalNote && <div className="mt-1 max-w-[160px] text-xs text-ink-500">{e.approvalNote}</div>}
                    {e.approvalStatus === "PENDING" && !isAdmin && e.amount > limit && <div className="mt-1 text-xs text-amber-600">Needs super admin</div>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-right">
                    {canDecide(e) && (
                      <>
                        <Button size="sm" variant="ghost" onClick={() => setDeciding({ expense: e, decision: "APPROVE" })} aria-label="Approve">
                          <Check className="h-4 w-4 text-emerald-600" />
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setDeciding({ expense: e, decision: "REJECT" })} aria-label="Reject">
                          <X className="h-4 w-4 text-red-600" />
                        </Button>
                      </>
                    )}
                    {canEdit(e) && (
                      <Button size="sm" variant="ghost" onClick={() => setEditing(e)} aria-label="Edit">
                        <Pencil className="h-4 w-4" />
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => setHistoryId(e.id)} aria-label="History">
                      <History className="h-4 w-4" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <ExpenseFormModal expense={editing === "new" ? null : editing} open={editing !== null} onClose={() => setEditing(null)} />
      <DecisionModal state={deciding} onClose={() => setDeciding(null)} />
      <HistoryModal id={historyId} onClose={() => setHistoryId(null)} />
      {isAdmin && <ManageModal open={manage} onClose={() => setManage(false)} />}
    </div>
  );
}

// ---------------------------------------------------------------- petty cash

function PettyCashCard({ isAdmin }: { isAdmin: boolean }) {
  const toast = useToast();
  const { data } = usePettyCash();
  const topUp = useTopUpPettyCash();
  const adjust = useAdjustPettyCash();
  const [mode, setMode] = useState<"topup" | "adjust" | "ledger" | null>(null);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");

  function close() {
    setMode(null);
    setAmount("");
    setNote("");
  }
  async function submit() {
    const value = Number(amount);
    try {
      if (mode === "topup") await topUp.mutateAsync({ amount: value, note: note || undefined });
      else await adjust.mutateAsync({ amount: value, note });
      toast.success("Petty cash updated");
      close();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not update petty cash"));
    }
  }

  return (
    <Card>
      <div className="flex items-center justify-between">
        <div className="text-xs font-semibold uppercase text-ink-500">Petty cash balance</div>
        <Wallet className="h-4 w-4 text-brand-500" />
      </div>
      <div className={`mt-1 text-xl font-bold ${(data?.balance ?? 0) < 0 ? "text-red-600" : "text-ink-900"}`}>{formatMoney(data?.balance ?? 0)}</div>
      <div className="mt-2 flex flex-wrap gap-1">
        <Button size="sm" variant="secondary" onClick={() => setMode("topup")}>
          Top up
        </Button>
        {isAdmin && (
          <Button size="sm" variant="secondary" onClick={() => setMode("adjust")}>
            Adjust
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => setMode("ledger")}>
          Ledger
        </Button>
      </div>

      <Modal
        open={mode === "topup" || mode === "adjust"}
        onClose={close}
        size="sm"
        title={mode === "topup" ? "Top up petty cash" : "Adjust petty cash"}
        description={mode === "adjust" ? "Use a negative amount to reduce the balance, e.g. after a physical count." : undefined}
        footer={
          <>
            <Button variant="secondary" onClick={close}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={!Number(amount) || (mode === "adjust" && note.trim().length < 3) || topUp.isPending || adjust.isPending}>
              Save
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <TextField label="Amount" type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <TextField label={mode === "adjust" ? "Reason" : "Note (optional)"} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </Modal>

      <Modal open={mode === "ledger"} onClose={close} size="lg" title="Petty cash ledger" footer={<Button onClick={close}>Close</Button>}>
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-brand-100 text-xs uppercase text-ink-500">
              <th className="py-2">When</th>
              <th className="py-2">Type</th>
              <th className="py-2">Note</th>
              <th className="py-2 text-right">Amount</th>
              <th className="py-2 text-right">Balance</th>
            </tr>
          </thead>
          <tbody>
            {data?.entries.map((e) => (
              <tr key={e.id} className="border-b border-brand-50">
                <td className="py-2">{formatDateTime(e.createdAt)}</td>
                <td className="py-2">{e.type.charAt(0) + e.type.slice(1).toLowerCase()}</td>
                <td className="py-2">
                  {e.note ?? "-"} <span className="text-xs text-ink-500">({e.userName})</span>
                </td>
                <td className={`py-2 text-right tabular-nums ${e.amount < 0 ? "text-red-600" : "text-emerald-600"}`}>{formatMoney(e.amount)}</td>
                <td className="py-2 text-right tabular-nums">{formatMoney(e.balanceAfter)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {data?.entries.length === 0 && <p className="py-4 text-sm text-ink-500">No petty cash movements yet.</p>}
      </Modal>
    </Card>
  );
}

// ---------------------------------------------------------------- record / edit

function ExpenseFormModal({ expense, open, onClose }: { expense: Expense | null; open: boolean; onClose: () => void }) {
  const toast = useToast();
  const { user } = useAuth();
  const { data: categories = [] } = useExpenseCategories();
  const save = useSaveExpense();
  const fileRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState({ categoryId: "", description: "", amount: "", paymentMethod: "CASH" as PaymentMethod, businessDate: today() });
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const saveCategory = useSaveExpenseCategory();
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategory, setNewCategory] = useState("");

  async function addCategory() {
    try {
      const created = await saveCategory.mutateAsync({ name: newCategory.trim() });
      setForm((f) => ({ ...f, categoryId: created.id }));
      setNewCategory("");
      setAddingCategory(false);
      toast.success("Category added");
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not add the category"));
    }
  }

  useEffect(() => {
    if (!open) return;
    setFile(null);
    setAddingCategory(false);
    setNewCategory("");
    setForm(
      expense
        ? { categoryId: expense.category.id, description: expense.description, amount: String(expense.amount), paymentMethod: expense.paymentMethod, businessDate: expense.businessDate }
        : { categoryId: "", description: "", amount: "", paymentMethod: "CASH", businessDate: today() }
    );
  }, [open, expense]);

  const valid = !!form.categoryId && form.description.trim().length >= 2 && Number(form.amount) > 0;
  const hasReceipt = Boolean(file) || Boolean(expense?.receiptDocumentId);

  async function submit() {
    setBusy(true);
    try {
      let receiptDocumentId: string | undefined;
      if (file) receiptDocumentId = (await uploadReceipt(file, user!.store.id)).id;
      const payload = {
        categoryId: form.categoryId,
        description: form.description.trim(),
        amount: Number(form.amount),
        paymentMethod: form.paymentMethod,
        businessDate: form.businessDate,
        ...(receiptDocumentId ? { receiptDocumentId } : {}),
      };
      const saved = await save.mutateAsync({ id: expense?.id, payload });
      toast.success(saved.approvalStatus === "PENDING" ? "Saved - waiting for approval" : "Expense saved");
      onClose();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not save the expense"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      locked={busy}
      title={expense ? `Edit ${expense.code}` : "Record expense"}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!valid || busy}>
            {busy ? "Saving..." : "Save expense"}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <SelectField label="Category" required value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })} placeholder="Select category">
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SelectField>
          {addingCategory ? (
            <div className="mt-2 flex items-end gap-2">
              <TextField label="New category" value={newCategory} autoFocus onChange={(e) => setNewCategory(e.target.value)} />
              <Button disabled={newCategory.trim().length < 2 || saveCategory.isPending} onClick={addCategory}>
                Add
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  setAddingCategory(false);
                  setNewCategory("");
                }}
              >
                Cancel
              </Button>
            </div>
          ) : (
            <button type="button" className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline" onClick={() => setAddingCategory(true)}>
              <Plus className="h-3.5 w-3.5" /> Add new category
            </button>
          )}
        </div>
        <TextField label="Amount" required type="number" min="0" step="0.01" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
        <SelectField label="Paid by" required value={form.paymentMethod} onChange={(e) => setForm({ ...form, paymentMethod: e.target.value as PaymentMethod })}>
          {(Object.keys(paymentMethodLabels) as PaymentMethod[]).map((m) => (
            <option key={m} value={m}>
              {paymentMethodLabels[m]}
            </option>
          ))}
        </SelectField>
        <TextField label="Date" type="date" max={today()} value={form.businessDate} onChange={(e) => setForm({ ...form, businessDate: e.target.value })} />
        <div className="sm:col-span-2">
          <TextAreaField label="Description" required rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </div>
        <div className="sm:col-span-2">
          <span className="mb-1.5 block text-xs font-semibold text-ink-700">Receipt</span>
          <input ref={fileRef} type="file" accept="image/*,application/pdf" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <div className="flex items-center gap-3">
            <Button variant="secondary" onClick={() => fileRef.current?.click()}>
              <Paperclip className="h-4 w-4" /> {file ? "Change file" : expense?.receiptDocumentId ? "Replace receipt" : "Attach receipt"}
            </Button>
            <span className="text-sm text-ink-500">{file ? file.name : expense?.receiptDocumentId ? "Receipt on file" : ""}</span>
          </div>
          {!hasReceipt && (
            <p className="mt-2 flex items-center gap-1 text-xs text-amber-600">
              <AlertTriangle className="h-3.5 w-3.5" /> Without a receipt this expense is flagged for head office.
            </p>
          )}
        </div>
      </div>
    </Modal>
  );
}

function DecisionModal({ state, onClose }: { state: { expense: Expense; decision: "APPROVE" | "REJECT" } | null; onClose: () => void }) {
  const toast = useToast();
  const decide = useDecideExpense();
  const [note, setNote] = useState("");
  useEffect(() => setNote(""), [state]);
  if (!state) return null;
  const reject = state.decision === "REJECT";
  async function submit() {
    try {
      await decide.mutateAsync({ id: state!.expense.id, decision: state!.decision, note });
      toast.success(reject ? "Expense rejected" : "Expense approved");
      onClose();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not save the decision"));
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`${reject ? "Reject" : "Approve"} ${state.expense.code}`}
      description={`${state.expense.category.name} - ${formatMoney(state.expense.amount)} - ${state.expense.description}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={reject ? "danger" : "primary"} onClick={submit} disabled={decide.isPending || (reject && note.trim().length < 3)}>
            {reject ? "Reject" : "Approve"}
          </Button>
        </>
      }
    >
      <TextAreaField label={reject ? "Reason (required)" : "Note (optional)"} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
    </Modal>
  );
}

function HistoryModal({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { data = [], isLoading } = useExpenseHistory(id);
  return (
    <Modal open={id !== null} onClose={onClose} title="Audit trail" footer={<Button onClick={onClose}>Close</Button>}>
      {isLoading ? (
        <p className="text-sm text-ink-500">Loading...</p>
      ) : (
        <ol className="space-y-3">
          {data.map((h) => (
            <li key={h.id} className="rounded-lg border border-brand-100 p-3 text-sm">
              <div className="flex justify-between">
                <span className="font-semibold">{h.action.replace(/_/g, " ")}</span>
                <span className="text-xs text-ink-500">{formatDateTime(h.createdAt)}</span>
              </div>
              <div className="text-xs text-ink-500">by {h.userName}</div>
              {h.note && <div className="mt-1">{h.note}</div>}
              {h.before && h.after && (
                <ul className="mt-2 space-y-0.5 text-xs text-ink-700">
                  {Object.keys(h.after)
                    .filter((k) => JSON.stringify(h.before![k]) !== JSON.stringify(h.after![k]))
                    .map((k) => (
                      <li key={k}>
                        {k}: <span className="text-ink-500 line-through">{String(h.before![k] ?? "-")}</span> {String(h.after![k] ?? "-")}
                      </li>
                    ))}
                </ul>
              )}
            </li>
          ))}
        </ol>
      )}
    </Modal>
  );
}

function ManageModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const { data: categories = [] } = useExpenseCategories(true);
  const { data: settings } = useExpenseSettings();
  const saveCategory = useSaveExpenseCategory();
  const setLimit = useSetManagerLimit();
  const [name, setName] = useState("");
  const [limit, setLimitValue] = useState("");
  useEffect(() => {
    if (settings) setLimitValue(String(settings.managerLimit));
  }, [settings, open]);

  async function run(promise: Promise<unknown>, ok: string) {
    try {
      await promise;
      toast.success(ok);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not save"));
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Expense categories & approval limit" footer={<Button onClick={onClose}>Done</Button>}>
      <div className="space-y-5">
        <div>
          <h4 className="text-sm font-semibold">Manager approval limit</h4>
          <p className="text-xs text-ink-500">Managers can approve (and their own entries auto-approve) up to this amount. Anything above waits for you. Cashier entries always need approval.</p>
          <div className="mt-2 flex items-end gap-2">
            <TextField label="Limit" type="number" min="0" value={limit} onChange={(e) => setLimitValue(e.target.value)} />
            <Button disabled={setLimit.isPending || limit === "" || Number(limit) === settings?.managerLimit} onClick={() => run(setLimit.mutateAsync(Number(limit)), "Limit updated")}>
              Save
            </Button>
          </div>
        </div>
        <div>
          <h4 className="text-sm font-semibold">Categories</h4>
          <div className="mt-2 flex items-end gap-2">
            <TextField label="New category" value={name} onChange={(e) => setName(e.target.value)} />
            <Button
              disabled={name.trim().length < 2 || saveCategory.isPending}
              onClick={() => run(saveCategory.mutateAsync({ name: name.trim() }), "Category added").then(() => setName(""))}
            >
              Add
            </Button>
          </div>
          <ul className="mt-3 divide-y divide-brand-50 rounded-lg border border-brand-100">
            {categories.map((c) => (
              <li key={c.id} className="flex items-center justify-between px-3 py-2 text-sm">
                <span className={c.isActive ? "" : "text-ink-400 line-through"}>{c.name}</span>
                <Button size="sm" variant="ghost" onClick={() => run(saveCategory.mutateAsync({ id: c.id, isActive: !c.isActive }), c.isActive ? "Category hidden" : "Category restored")}>
                  {c.isActive ? "Hide" : "Restore"}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Modal>
  );
}
