import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { SelectField, TextField } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { SalespersonPanel, salesTotal } from "@/features/billing/SalespersonPanel";
import { useUpdateInvoicePrices, useUpdateInvoiceSalespeople } from "@/features/billing/api";
import { extractErrorMessage } from "@/lib/apiClient";
import { formatMoney } from "@/lib/format";
import type { Invoice, PaymentMethod, SalespersonShare } from "@/types/billing";

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Same GST-inclusive maths as the server, only to preview the new total. */
function previewTotal(invoice: Invoice, prices: Record<string, string>) {
  let net = 0;
  for (const item of invoice.items) {
    const raw = prices[item.id];
    const unit = raw !== undefined && raw !== "" ? Number(raw) : item.unitPrice;
    const gross = round2(unit * item.quantity);
    const discount =
      item.discountType === "PERCENT" ? round2((gross * item.discountValue) / 100) : Math.min(gross, item.discountValue);
    net += round2(gross - Math.min(gross, discount));
  }
  return Math.round(net);
}

export function PriceEditModal({ invoice, onClose }: { invoice: Invoice; onClose: () => void }) {
  const toast = useToast();
  const update = useUpdateInvoicePrices();
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [method, setMethod] = useState<"CASH" | "UPI" | "CARD">("CASH");

  const changed = invoice.items.filter((i) => prices[i.id] !== undefined && prices[i.id] !== "" && Number(prices[i.id]) !== i.unitPrice);
  const newTotal = previewTotal(invoice, prices);
  const delta = round2(newTotal - invoice.totals.grandTotal);
  const valid = changed.length > 0 && reason.trim().length >= 3 && changed.every((i) => Number(prices[i.id]) > 0);

  async function submit() {
    try {
      await update.mutateAsync({
        id: invoice.id,
        items: changed.map((i) => ({ itemId: i.id, unitPrice: Number(prices[i.id]) })),
        reason: reason.trim(),
        settlementMethod: delta !== 0 ? method : null,
      });
      toast.success("Invoice prices updated");
      onClose();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not update the prices"));
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      locked={update.isPending}
      size="lg"
      title={`Edit prices - ${invoice.invoiceNumber}`}
      description="Prices include GST. Totals, GST and loyalty points are recalculated and the change is recorded with your name and reason."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={update.isPending}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!valid || update.isPending}>
            {update.isPending ? "Saving..." : "Save new prices"}
          </Button>
        </>
      }
    >
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="text-xs text-ink-500">
            <th className="py-1">Item</th>
            <th className="text-right">Qty</th>
            <th className="text-right">Current price</th>
            <th className="w-36 text-right">New price</th>
          </tr>
        </thead>
        <tbody>
          {invoice.items.map((i) => (
            <tr key={i.id} className="border-t border-brand-50">
              <td className="py-2">
                <div className="font-medium text-ink-900">{i.styleName}</div>
                <div className="text-xs text-ink-500">{i.skuCode}</div>
              </td>
              <td className="text-right">{i.quantity}</td>
              <td className="text-right">{formatMoney(i.unitPrice)}</td>
              <td className="text-right">
                <input
                  value={prices[i.id] ?? ""}
                  inputMode="decimal"
                  placeholder={String(i.unitPrice)}
                  aria-label={`New price for ${i.skuCode}`}
                  onChange={(e) => setPrices({ ...prices, [i.id]: e.target.value.replace(/[^\d.]/g, "") })}
                  className="w-32 rounded-lg border border-brand-200 px-2 py-1.5 text-right text-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <TextField label="Reason" required value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
        </div>
        <div className="rounded-xl bg-brand-50/60 p-3 text-sm sm:col-span-2">
          <div className="flex justify-between">
            <span className="text-ink-500">Current total</span>
            <span>{formatMoney(invoice.totals.grandTotal)}</span>
          </div>
          <div className="flex justify-between font-semibold">
            <span>New total (approx.)</span>
            <span>{formatMoney(newTotal)}</span>
          </div>
          {changed.length > 0 && delta !== 0 && (
            <div className={`mt-1 flex justify-between ${delta > 0 ? "text-amber-700" : "text-emerald-700"}`}>
              <span>{delta > 0 ? "Customer pays extra" : "Refund to customer"}</span>
              <span className="font-semibold">{formatMoney(Math.abs(delta))}</span>
            </div>
          )}
        </div>
        {changed.length > 0 && delta !== 0 && (
          <SelectField
            label={delta > 0 ? "Extra amount collected by" : "Refund paid by"}
            value={method}
            onChange={(e) => setMethod(e.target.value as "CASH" | "UPI" | "CARD")}
          >
            <option value="CASH">Cash</option>
            <option value="UPI">UPI</option>
            <option value="CARD">Card</option>
          </SelectField>
        )}
      </div>
    </Modal>
  );
}

export function SalespersonEditModal({ invoice, onClose }: { invoice: Invoice; onClose: () => void }) {
  const toast = useToast();
  const update = useUpdateInvoiceSalespeople();
  const [people, setPeople] = useState<SalespersonShare[]>(invoice.salespeople);
  const [reason, setReason] = useState("");
  const shares = people.length === 1 ? [{ ...people[0], sharePct: 100 }] : people;
  const valid = reason.trim().length >= 3 && (people.length <= 1 || salesTotal(people) === 100);

  async function submit() {
    try {
      await update.mutateAsync({
        id: invoice.id,
        salespeople: shares.map((p) => ({ employeeId: p.employeeId, sharePct: p.sharePct })),
        reason: reason.trim(),
      });
      toast.success("Sales credit updated");
      onClose();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not update the salespeople"));
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      locked={update.isPending}
      title={`Change salesperson - ${invoice.invoiceNumber}`}
      description={invoice.splitCount > 1 ? "This sale was split over several invoices; the change applies to all of them." : "The change is logged with the old and new split."}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={update.isPending}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!valid || update.isPending}>
            {update.isPending ? "Saving..." : "Save"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <SalespersonPanel salespeople={people} onChange={setPeople} />
        <TextField label="Reason" required value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
      </div>
    </Modal>
  );
}

export type { PaymentMethod };
