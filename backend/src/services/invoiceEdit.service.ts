import { PaymentMethod } from "@prisma/client";
import { prisma } from "@/prismaClient";
import { ApiError } from "@/middleware/errorHandler";
import { num, round2 } from "@/utils/money";
import { loyaltyPointsFor, loyaltyRatePct } from "@/utils/loyalty";
import { MAX_BILL_AMOUNT, priceChunk } from "@/services/billing.service";

const SETTLEMENT_METHODS: PaymentMethod[] = ["CASH", "UPI", "CARD"];

export interface PriceEditInput {
  invoiceId: string;
  items: { itemId: string; unitPrice: number }[];
  reason: string;
  /** How the difference was settled with the customer - required when the bill total changes. */
  settlementMethod?: PaymentMethod | null;
  actor: { userId: string; userName: string; role: "SUPER_ADMIN" | "MANAGER" | "CASHIER"; storeId: string };
}

/**
 * Kalsankar OS only: a manager / super admin corrects item prices on a finished, paid invoice.
 * Lines, GST, round-off and total are recomputed exactly like checkout does; the money difference is recorded as a signed
 * payment adjustment and the whole change is written to the audit table (before / after, who, why).
 */
export async function editInvoicePrices(input: PriceEditInput) {
  if (input.actor.role === "CASHIER") throw new ApiError(403, "Only a manager or super admin can change invoice prices");
  if (input.items.length === 0) throw new ApiError(400, "Enter at least one new price");

  return prisma.$transaction(
    async (tx) => {
      const invoice = await tx.invoice.findUnique({
        where: { id: input.invoiceId },
        include: { items: true, store: true, customer: true, _count: { select: { creditNotes: true } } },
      });
      const { actor } = input;
      if (!invoice || (actor.role !== "SUPER_ADMIN" && invoice.storeId !== actor.storeId && invoice.billedAtStoreId !== actor.storeId)) {
        throw new ApiError(404, "Invoice not found");
      }
      if (invoice.store.chain !== "KALSANKAR_OS") throw new ApiError(400, "Invoice prices can only be edited for Kalsankar OS");
      if (invoice.status !== "COMPLETED") throw new ApiError(409, "A cancelled invoice cannot be edited");
      if (invoice._count.creditNotes > 0) throw new ApiError(409, "This invoice already has a credit note (return/exchange) and can no longer be edited");
      if (invoice.exchangeId) throw new ApiError(409, "Replacement bills of an exchange cannot be edited");

      const wanted = new Map(input.items.map((i) => [i.itemId, i.unitPrice]));
      for (const [itemId, price] of wanted) {
        if (!invoice.items.some((it) => it.id === itemId)) throw new ApiError(400, "An item does not belong to this invoice");
        if (!(price > 0)) throw new ApiError(400, "Prices must be above zero");
        if (price > 10_000_000) throw new ApiError(400, "That price is too large");
      }

      let changed = false;
      const recalculated = invoice.items.map((item) => {
        const newUnit = wanted.has(item.id) ? round2(wanted.get(item.id)!) : num(item.unitPrice);
        if (Math.abs(newUnit - num(item.unitPrice)) > 0.0001) changed = true;
        const priced = priceChunk(
          { unitPrice: newUnit, gstRate: num(item.gstRate), quantity: item.quantity, discountType: item.discountType, discountValue: num(item.discountValue) },
          item.quantity,
          0,
          true
        );
        return { item, newUnit, priced };
      });
      if (!changed) throw new ApiError(400, "No price was changed");

      const sum = (pick: (r: (typeof recalculated)[number]) => number) => round2(recalculated.reduce((s, r) => s + pick(r), 0));
      const subtotal = sum((r) => r.priced.gross);
      const discountTotal = sum((r) => r.priced.discountAmount);
      const taxable = sum((r) => r.priced.taxable);
      const gst = sum((r) => r.priced.gstAmount);
      const net = sum((r) => r.priced.lineTotal);
      const grandTotal = Math.round(net);
      const cgst = round2(gst / 2);
      const oldTotal = num(invoice.grandTotal);
      const delta = round2(grandTotal - oldTotal);

      if (grandTotal <= 0) throw new ApiError(400, "The bill total must be above zero");
      if (grandTotal > MAX_BILL_AMOUNT) throw new ApiError(400, `A single invoice cannot exceed ₹${MAX_BILL_AMOUNT.toLocaleString("en-IN")}`);
      if (delta !== 0 && !(input.settlementMethod && SETTLEMENT_METHODS.includes(input.settlementMethod))) {
        throw new ApiError(400, `The total changes by ₹${Math.abs(delta).toFixed(2)}. Choose how it was ${delta > 0 ? "collected" : "refunded"} (cash, UPI or card).`);
      }

      const before = {
        subtotal: num(invoice.subtotal),
        discountTotal: num(invoice.discountTotal),
        grandTotal: oldTotal,
        items: invoice.items.map((i) => ({ itemId: i.id, sku: i.skuCode, unitPrice: num(i.unitPrice), lineTotal: num(i.lineTotal) })),
      };
      const after = {
        subtotal,
        discountTotal,
        grandTotal,
        items: recalculated.map((r) => ({ itemId: r.item.id, sku: r.item.skuCode, unitPrice: r.newUnit, lineTotal: r.priced.lineTotal })),
      };

      for (const r of recalculated) {
        await tx.invoiceItem.update({
          where: { id: r.item.id },
          data: {
            unitPrice: r.newUnit,
            discountAmount: r.priced.discountAmount,
            discountPct: r.priced.discountPct,
            taxableAmount: r.priced.taxable,
            gstAmount: r.priced.gstAmount,
            lineTotal: r.priced.lineTotal,
          },
        });
      }

      // Loyalty points follow the new total (same tier rule as checkout, on the whole sale).
      let pointsDelta = 0;
      let newPoints = invoice.loyaltyPointsEarned;
      if (invoice.customer?.isLoyaltyMember && invoice.loyaltyPointsEarned >= 0) {
        const siblings = invoice.checkoutGroupId
          ? await tx.invoice.findMany({ where: { checkoutGroupId: invoice.checkoutGroupId, status: "COMPLETED", id: { not: invoice.id } }, select: { grandTotal: true } })
          : [];
        const saleTotal = round2(grandTotal + siblings.reduce((s, i) => s + num(i.grandTotal), 0));
        newPoints = loyaltyPointsFor(grandTotal, loyaltyRatePct(saleTotal));
        pointsDelta = newPoints - invoice.loyaltyPointsEarned;
      }

      if (delta !== 0) {
        await tx.invoicePayment.create({
          data: { invoiceId: invoice.id, method: input.settlementMethod!, amount: delta, reference: `Price edit: ${input.reason.slice(0, 80)}` },
        });
      }

      await tx.invoice.update({
        where: { id: invoice.id },
        data: {
          subtotal,
          discountTotal,
          taxableAmount: taxable,
          cgst,
          sgst: round2(gst - cgst),
          roundOff: round2(grandTotal - net),
          grandTotal,
          amountPaid: round2(num(invoice.amountPaid) + delta),
          loyaltyPointsEarned: newPoints,
          ...(num(invoice.overallDiscountAmount) > 0 ? { overallDiscountAmount: discountTotal } : {}),
        },
      });

      if (pointsDelta !== 0 && invoice.customerId) {
        const customer = await tx.customer.findUniqueOrThrow({ where: { id: invoice.customerId } });
        await tx.customer.update({
          where: { id: customer.id },
          data: { loyaltyPoints: Math.max(0, customer.loyaltyPoints + pointsDelta) },
        });
      }

      await tx.invoiceEdit.create({
        data: {
          invoiceId: invoice.id,
          userId: actor.userId,
          userName: actor.userName,
          reason: input.reason,
          oldTotal,
          newTotal: grandTotal,
          delta,
          settlementMethod: delta !== 0 ? input.settlementMethod! : null,
          before,
          after,
        },
      });

      return invoice.id;
    },
    { timeout: 20_000 }
  );
}
