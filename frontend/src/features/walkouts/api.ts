import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/apiClient";
import type { FollowUpStatus, Walkout, WalkoutAuditEntry, WalkoutList, WalkoutPayload } from "@/types/walkouts";

export interface WalkoutFilters {
  date?: string;
  from?: string;
  to?: string;
  all?: boolean;
  storeId?: string;
  salespersonId?: string;
  reason?: string;
  followUp?: "PENDING" | "";
  includeVoided?: boolean;
}

export function useWalkouts(filters: WalkoutFilters) {
  return useQuery({
    queryKey: ["walkouts", "list", filters],
    queryFn: async () => {
      const { all, includeVoided, ...rest } = filters;
      const params: Record<string, string> = {};
      for (const [k, v] of Object.entries(rest)) if (v) params[k] = String(v);
      if (all) params.all = "1";
      if (includeVoided) params.includeVoided = "1";
      return (await apiClient.get<WalkoutList>("/walkouts", { params })).data;
    },
  });
}

export function useWalkoutHistory(id: string | null) {
  return useQuery({
    queryKey: ["walkouts", "history", id],
    enabled: Boolean(id),
    queryFn: async () => (await apiClient.get<{ items: WalkoutAuditEntry[] }>(`/walkouts/${id}/history`)).data.items,
  });
}

function useInvalidate() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ["walkouts"] });
}

export function useSaveWalkout() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({ id, payload }: { id?: string; payload: WalkoutPayload }) =>
      id ? (await apiClient.patch<Walkout>(`/walkouts/${id}`, payload)).data : (await apiClient.post<Walkout>("/walkouts", payload)).data,
    onSuccess: invalidate,
  });
}

export function useUpdateFollowUp() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({ id, ...body }: { id: string; status: FollowUpStatus; date?: string | null; note?: string }) =>
      (await apiClient.post<Walkout>(`/walkouts/${id}/follow-up`, body)).data,
    onSuccess: invalidate,
  });
}

export function useVoidWalkout() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) => (await apiClient.post<Walkout>(`/walkouts/${id}/void`, { reason })).data,
    onSuccess: invalidate,
  });
}
