import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/apiClient";

export interface DayFigures {
  date: string;
  sales: { invoices: number; pieces: number; total: number; discount: number; byMethod: { method: string; amount: number }[] };
  returns: { creditNotes: number; creditTotal: number; refunds: { method: string; amount: number }[]; cashRefunds: number };
  expenses: {
    total: number;
    count: number;
    pendingCount: number;
    noReceiptCount: number;
    cashTotal: number;
    byCategory: { name: string; amount: number; count: number }[];
  };
  cash: { cashSales: number; cashRefunds: number; cashExpenses: number; pettyCashBalance: number };
  attendance: { absent: string[]; notClockedOut: string[]; onLeave: string[]; present: number; total: number };
  walkouts: { count: number; people: number; byReason: { reason: string; count: number }[]; followUpsPending: number };
}

export interface ClosingPreview {
  figures: DayFigures;
  openingCash: number;
  expectedCash: number;
  lastVersion: number;
  lastClosedAt: string | null;
}

export interface Closing {
  id: string;
  storeId: string;
  store?: { name: string; code: string };
  businessDate: string;
  version: number;
  isRevised: boolean;
  openingCash: number;
  cashSales: number;
  cashRefunds: number;
  cashExpenses: number;
  expectedCash: number;
  countedCash: number | null;
  variance: number | null;
  pettyCashBalance: number;
  expenseTotal: number;
  expenseCount: number;
  hasReport: boolean;
  reportFileName: string | null;
  closedByName: string;
  closedAt: string;
  emailedAt: string | null;
  emailResult: string | null;
}

export interface CloseResult {
  closing: Closing;
  email: { sent: boolean; reason: string | null; recipients: number };
}

export interface StoreClosingStatus {
  store: { id: string; name: string; code: string; chain: string };
  closing: Closing | null;
}

export function useClosingPreview(date: string) {
  return useQuery({
    queryKey: ["closing", "preview", date],
    queryFn: async () => (await apiClient.get<ClosingPreview>("/closing/preview", { params: { date } })).data,
  });
}

export function useClosingHistory(params: { from?: string; to?: string; all?: boolean }) {
  return useQuery({
    queryKey: ["closing", "history", params],
    queryFn: async () => {
      const { all, ...rest } = params;
      return (await apiClient.get<{ items: Closing[] }>("/closing/history", { params: { ...rest, ...(all ? { all: 1 } : {}) } })).data.items;
    },
  });
}

export function useClosingStatus(date: string, enabled: boolean) {
  return useQuery({
    queryKey: ["closing", "status", date],
    enabled,
    queryFn: async () => (await apiClient.get<{ date: string; items: StoreClosingStatus[] }>("/closing/status", { params: { date } })).data.items,
  });
}

export function useCloseDay() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: { date: string; countedCash: number | null; openingCash?: number | null }) => (await apiClient.post<CloseResult>("/closing/close", body)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["closing"] }),
  });
}

export function useResendClosing() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => (await apiClient.post<{ sent: boolean; reason: string | null; recipients: number }>(`/closing/${id}/resend`)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["closing"] }),
  });
}

export async function openClosingReport(id: string) {
  const { url } = (await apiClient.get<{ url: string }>(`/closing/${id}/report-url`)).data;
  window.open(url, "_blank", "noopener");
}
