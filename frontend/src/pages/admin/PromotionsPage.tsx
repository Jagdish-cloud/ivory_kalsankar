import { useState } from "react";
import clsx from "clsx";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { TextField } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { extractErrorMessage } from "@/lib/apiClient";
import { formatMoney } from "@/lib/format";
import { CHAIN_LABELS, type StoreChain } from "@/lib/branding";
import {
  useAllPromotions,
  useDeletePromotion,
  useSavePromotion,
  useSetPromotionsMaster,
  type Promotion,
} from "@/features/promotions/api";

function Toggle({ on, onChange, disabled, label }: { on: boolean; onChange: (next: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={clsx("relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50", on ? "bg-emerald-500" : "bg-ink-300")}
    >
      <span className={clsx("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all", on ? "left-[22px]" : "left-0.5")} />
    </button>
  );
}

interface FormState {
  name: string;
  minPurchase: string;
  percent: string;
  maxDiscount: string;
}
const emptyForm: FormState = { name: "", minPurchase: "", percent: "", maxDiscount: "" };

export function PromotionsPage() {
  const toast = useToast();
  const [chain, setChain] = useState<StoreChain>("IVORY_LACE");
  const { data, isLoading, isError, error } = useAllPromotions(chain);
  const save = useSavePromotion();
  const remove = useDeletePromotion();
  const master = useSetPromotionsMaster();
  const [editing, setEditing] = useState<Promotion | "new" | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [deleting, setDeleting] = useState<Promotion | null>(null);

  const enabled = data?.enabled ?? true;
  const promotions = data?.promotions ?? [];

  function openNew() {
    setForm(emptyForm);
    setEditing("new");
  }
  function openEdit(p: Promotion) {
    setForm({ name: p.name, minPurchase: String(p.minPurchase), percent: String(p.percent), maxDiscount: String(p.maxDiscount) });
    setEditing(p);
  }

  const percent = Number(form.percent);
  const valid =
    form.name.trim().length >= 2 && form.minPurchase !== "" && Number(form.minPurchase) >= 0 && percent > 0 && percent <= 100 && Number(form.maxDiscount) > 0;

  async function submit() {
    try {
      await save.mutateAsync({
        id: editing && editing !== "new" ? editing.id : undefined,
        payload: { name: form.name.trim(), ...(editing === "new" ? { chain } : {}), minPurchase: Number(form.minPurchase), percent, maxDiscount: Number(form.maxDiscount) },
      });
      toast.success(editing === "new" ? "Promotion created" : "Promotion updated");
      setEditing(null);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not save the promotion"));
    }
  }

  async function toggleActive(p: Promotion, next: boolean) {
    try {
      await save.mutateAsync({ id: p.id, payload: { isActive: next } });
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not update the promotion"));
    }
  }

  async function toggleMaster(next: boolean) {
    try {
      await master.mutateAsync(next);
      toast.success(next ? "Promotions switched on for all stores" : "Promotions switched off for all stores");
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not change the setting"));
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    try {
      await remove.mutateAsync(deleting.id);
      toast.success("Promotion deleted");
      setDeleting(null);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not delete the promotion"));
    }
  }

  return (
    <div className="space-y-5">
      <Card className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-bold text-ink-900">Promotions per brand</h3>
          <p className="text-xs text-ink-500">
            When a bill reaches the minimum purchase, the best matching promotion is applied automatically as the bill&apos;s overall discount (percentage of the
            bill, capped at the maximum). Cashiers can edit or remove it. Each promotion belongs to one brand and never applies to the other.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className={clsx("text-xs font-semibold", enabled ? "text-emerald-600" : "text-ink-500")}>{enabled ? "All promotions ON" : "All promotions OFF"}</span>
          <Toggle on={enabled} onChange={toggleMaster} disabled={master.isPending} label="Switch all promotions on or off" />
        </div>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-brand-200 bg-white p-1" role="tablist" aria-label="Brand">
          {(Object.keys(CHAIN_LABELS) as StoreChain[]).map((c) => (
            <button
              key={c}
              type="button"
              role="tab"
              aria-selected={chain === c}
              onClick={() => setChain(c)}
              className={clsx(
                "rounded-lg px-4 py-1.5 text-sm font-semibold transition-colors",
                chain === c ? "bg-brand-500 text-white" : "text-ink-700 hover:bg-brand-50"
              )}
            >
              {CHAIN_LABELS[c]}
            </button>
          ))}
        </div>
        <Button onClick={openNew}>
          <Plus className="h-4 w-4" /> New {CHAIN_LABELS[chain]} promotion
        </Button>
      </div>

      <Card className="overflow-x-auto p-0">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-brand-100 bg-brand-50/60 text-xs font-semibold uppercase tracking-wide text-ink-500">
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3 text-right">Minimum purchase</th>
              <th className="px-4 py-3 text-right">Discount %</th>
              <th className="px-4 py-3 text-right">Maximum discount</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-ink-500">
                  Loading...
                </td>
              </tr>
            )}
            {isError && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-red-600">
                  {extractErrorMessage(error, "Could not load promotions")}
                </td>
              </tr>
            )}
            {!isLoading && !isError && promotions.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-ink-500">
                  No {CHAIN_LABELS[chain]} promotions yet.
                </td>
              </tr>
            )}
            {promotions.map((p) => (
              <tr key={p.id} className="border-b border-brand-50 last:border-0">
                <td className="px-4 py-3 font-semibold text-ink-900">{p.name}</td>
                <td className="px-4 py-3 text-right">{formatMoney(p.minPurchase)}</td>
                <td className="px-4 py-3 text-right">{p.percent}%</td>
                <td className="px-4 py-3 text-right">{formatMoney(p.maxDiscount)}</td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2">
                    <Toggle on={p.isActive} onChange={(next) => toggleActive(p, next)} disabled={save.isPending} label={`Turn ${p.name} on or off`} />
                    <Badge tone={p.isActive && enabled ? "success" : "neutral"}>{p.isActive ? (enabled ? "Running" : "On (paused)") : "Off"}</Badge>
                  </div>
                </td>
                <td className="px-4 py-3 text-right">
                  <Button size="sm" variant="ghost" onClick={() => openEdit(p)} aria-label="Edit promotion">
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setDeleting(p)} aria-label="Delete promotion">
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Modal
        open={editing !== null}
        onClose={() => setEditing(null)}
        locked={save.isPending}
        title={editing === "new" ? `New ${CHAIN_LABELS[chain]} promotion` : "Edit promotion"}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditing(null)} disabled={save.isPending}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={!valid || save.isPending}>
              {save.isPending ? "Saving..." : "Save promotion"}
            </Button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <TextField label="Promotion name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <TextField
            label="Minimum purchase value (₹)"
            required
            inputMode="decimal"
            value={form.minPurchase}
            hint="Bill value (after GST, before discount) needed to qualify"
            onChange={(e) => setForm({ ...form, minPurchase: e.target.value.replace(/[^\d.]/g, "") })}
          />
          <TextField
            label="Discount percentage"
            required
            inputMode="decimal"
            value={form.percent}
            onChange={(e) => setForm({ ...form, percent: e.target.value.replace(/[^\d.]/g, "") })}
            error={percent > 100 ? "Cannot exceed 100%" : undefined}
          />
          <TextField
            label="Maximum discount (₹)"
            required
            inputMode="decimal"
            value={form.maxDiscount}
            hint="The discount never goes above this amount"
            onChange={(e) => setForm({ ...form, maxDiscount: e.target.value.replace(/[^\d.]/g, "") })}
          />
        </div>
      </Modal>

      <Modal
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        size="sm"
        title="Delete promotion?"
        description="Bills that already used it keep their discount. Consider switching it off instead."
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleting(null)}>
              Keep
            </Button>
            <Button variant="danger" onClick={confirmDelete} disabled={remove.isPending}>
              Delete
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink-700">{deleting?.name}</p>
      </Modal>
    </div>
  );
}
