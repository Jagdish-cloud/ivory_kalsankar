export type PaymentMethod = "CASH" | "UPI" | "BANK_TRANSFER" | "PETTY_CASH";
export type ApprovalStatus = "PENDING" | "APPROVED" | "REJECTED";

export const paymentMethodLabels: Record<PaymentMethod, string> = {
  CASH: "Cash",
  UPI: "UPI",
  BANK_TRANSFER: "Bank transfer",
  PETTY_CASH: "Petty cash",
};

export interface ExpenseCategory {
  id: string;
  name: string;
  isActive: boolean;
  sortOrder: number;
}

export interface Expense {
  id: string;
  expenseNo: number;
  code: string;
  store: { id: string; name: string; code: string };
  businessDate: string;
  createdAt: string;
  category: { id: string; name: string };
  description: string;
  amount: number;
  paymentMethod: PaymentMethod;
  receiptDocumentId: string | null;
  noReceiptFlag: boolean;
  flagReviewedAt: string | null;
  recordedBy: string;
  approvalStatus: ApprovalStatus;
  approvedBy: string | null;
  approvedAt: string | null;
  approvalNote: string | null;
}

export interface ExpenseList {
  items: Expense[];
  totals: { approved: number; pending: number; rejected: number; pendingCount: number };
}

export interface ExpensePayload {
  categoryId: string;
  description: string;
  amount: number;
  paymentMethod: PaymentMethod;
  businessDate?: string;
  receiptDocumentId?: string | null;
}

export interface ExpenseFilters {
  storeId?: string;
  all?: boolean;
  from?: string;
  to?: string;
  categoryId?: string;
  status?: ApprovalStatus | "";
  paymentMethod?: PaymentMethod | "";
  flaggedOnly?: boolean;
}

export interface PettyCashEntry {
  id: string;
  type: "TOPUP" | "EXPENSE" | "ADJUSTMENT";
  amount: number;
  balanceAfter: number;
  note: string | null;
  userName: string;
  businessDate: string;
  createdAt: string;
  expenseId: string | null;
}

export interface PettyCashSummary {
  balance: number;
  entries: PettyCashEntry[];
}

export interface ExpenseAuditEntry {
  id: string;
  action: string;
  userName: string;
  note: string | null;
  createdAt: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}
