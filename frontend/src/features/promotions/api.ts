import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/apiClient";
import { useAuth } from "@/context/AuthContext";
import type { StoreChain } from "@/lib/branding";

export interface Promotion {
  id: string;
  name: string;
  chain: StoreChain;
  minPurchase: number;
  percent: number;
  maxDiscount: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PromotionPayload {
  name: string;
  /** Required when creating; a promotion cannot change brand afterwards. */
  chain?: StoreChain;
  minPurchase: number;
  percent: number;
  maxDiscount: number;
  isActive?: boolean;
}

interface PromotionsResponse {
  enabled: boolean;
  promotions: Promotion[];
}

/** Active promotions the billing counter may auto-apply (empty when the master switch is off). */
export function useActivePromotions() {
  const { user } = useAuth();
  return useQuery({
    // The server returns the working store's brand only, so the cache is keyed per store.
    queryKey: ["promotions", "active", user?.store.id ?? null],
    staleTime: 60_000,
    queryFn: async () => (await apiClient.get<PromotionsResponse>("/promotions/active")).data,
  });
}

/** Everything, for the super admin's management page. */
export function useAllPromotions(chain?: StoreChain) {
  return useQuery({
    queryKey: ["promotions", "all", chain ?? "every"],
    queryFn: async () => (await apiClient.get<PromotionsResponse>("/promotions", { params: chain ? { chain } : undefined })).data,
  });
}

function useInvalidatePromotions() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ["promotions"] });
}

export function useSavePromotion() {
  const invalidate = useInvalidatePromotions();
  return useMutation({
    mutationFn: async ({ id, payload }: { id?: string; payload: Partial<PromotionPayload> }) =>
      id ? (await apiClient.patch<Promotion>(`/promotions/${id}`, payload)).data : (await apiClient.post<Promotion>("/promotions", payload)).data,
    onSuccess: invalidate,
  });
}

export function useDeletePromotion() {
  const invalidate = useInvalidatePromotions();
  return useMutation({
    mutationFn: async (id: string) => {
      await apiClient.delete(`/promotions/${id}`);
    },
    onSuccess: invalidate,
  });
}

export function useSetPromotionsMaster() {
  const invalidate = useInvalidatePromotions();
  return useMutation({
    mutationFn: async (enabled: boolean) => (await apiClient.put<{ enabled: boolean }>("/promotions/master", { enabled })).data,
    onSuccess: invalidate,
  });
}
