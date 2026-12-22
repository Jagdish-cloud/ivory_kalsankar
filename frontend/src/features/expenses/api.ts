import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/apiClient";
import type {
  Expense,
  ExpenseAuditEntry,
  ExpenseCategory,
  ExpenseFilters,
  ExpenseList,
  ExpensePayload,
  PettyCashSummary,
} from "@/types/expenses";

function params(filters: ExpenseFilters) {
  const { all, flaggedOnly, ...rest } = filters;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(rest)) if (v !== "" && v !== undefined && v !== null) out[k] = String(v);
  if (all) out.all = "1";
  if (flaggedOnly) out.flaggedOnly = "1";
  return out;
}

export function useExpenses(filters: ExpenseFilters) {
  return useQuery({
    queryKey: ["expenses", "list", filters],
    queryFn: async () => (await apiClient.get<ExpenseList>("/expenses", { params: params(filters) })).data,
  });
}

export function useExpenseCategories(includeInactive = false) {
  return useQuery({
    queryKey: ["expenses", "categories", includeInactive],
    queryFn: async () => (await apiClient.get<ExpenseCategory[]>("/expenses/categories", { params: includeInactive ? { all: 1 } : {} })).data,
  });
}

export function useExpenseSettings() {
  return useQuery({
    queryKey: ["expenses", "settings"],
    queryFn: async () => (await apiClient.get<{ managerLimit: number }>("/expenses/settings")).data,
  });
}

export function usePettyCash() {
  return useQuery({
    queryKey: ["expenses", "petty-cash"],
    queryFn: async () => (await apiClient.get<PettyCashSummary>("/expenses/petty-cash")).data,
  });
}

export function useExpenseHistory(id: string | null) {
  return useQuery({
    queryKey: ["expenses", "history", id],
    enabled: Boolean(id),
    queryFn: async () => (await apiClient.get<ExpenseAuditEntry[]>(`/expenses/${id}/history`)).data,
  });
}

function useInvalidate() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ["expenses"] });
}

export function useSaveExpense() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({ id, payload }: { id?: string; payload: Partial<ExpensePayload> }) =>
      id ? (await apiClient.patch<Expense>(`/expenses/${id}`, payload)).data : (await apiClient.post<Expense>("/expenses", payload)).data,
    onSuccess: invalidate,
  });
}

export function useDecideExpense() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({ id, decision, note }: { id: string; decision: "APPROVE" | "REJECT"; note?: string }) =>
      (await apiClient.post<Expense>(`/expenses/${id}/decision`, { decision, note: note || null })).data,
    onSuccess: invalidate,
  });
}

export function useReviewFlag() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (id: string) => (await apiClient.post<Expense>(`/expenses/${id}/review-flag`)).data,
    onSuccess: invalidate,
  });
}

export function useTopUpPettyCash() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (body: { amount: number; note?: string }) => (await apiClient.post<PettyCashSummary>("/expenses/petty-cash/topup", body)).data,
    onSuccess: invalidate,
  });
}

export function useAdjustPettyCash() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (body: { amount: number; note: string }) => (await apiClient.post<PettyCashSummary>("/expenses/petty-cash/adjust", body)).data,
    onSuccess: invalidate,
  });
}

export function useSaveExpenseCategory() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({ id, ...body }: { id?: string; name?: string; isActive?: boolean }) =>
      id ? (await apiClient.patch<ExpenseCategory>(`/expenses/categories/${id}`, body)).data : (await apiClient.post<ExpenseCategory>("/expenses/categories", body)).data,
    onSuccess: invalidate,
  });
}

export function useSetManagerLimit() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (managerLimit: number) => (await apiClient.put<{ managerLimit: number }>("/expenses/settings", { managerLimit })).data,
    onSuccess: invalidate,
  });
}

export async function uploadReceipt(file: File, storeId: string) {
  const form = new FormData();
  form.append("file", file);
  form.append("entityType", "EXPENSE");
  form.append("shopId", storeId);
  return (await apiClient.post<{ id: string }>("/documents/upload", form)).data;
}

export async function openReceipt(documentId: string) {
  const { url } = (await apiClient.get<{ url: string }>(`/documents/${documentId}/download`)).data;
  window.open(url, "_blank", "noopener");
}

export async function downloadExpenseExcel(filters: ExpenseFilters) {
  const res = await apiClient.get<Blob>("/expenses/export", { params: params(filters), responseType: "blob" });
  const url = URL.createObjectURL(res.data);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Deepakshi_Expenses_${filters.from ?? "all"}_to_${filters.to ?? new Date().toISOString().slice(0, 10)}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}
