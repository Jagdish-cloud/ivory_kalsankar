import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/apiClient";
import type {
  AttendanceSummaryRow,
  DailyAttendance,
  Designation,
  Employee,
  EmployeeOption,
  EmployeePayload,
  EmployeeProfile,
  EmployeeStatus,
  PerformanceRow,
  ScanResult,
} from "@/types/employees";

export interface EmployeeFilters {
  storeId?: string;
  designation?: Designation | "";
  status?: EmployeeStatus | "";
  q?: string;
}

export function useEmployees(filters: EmployeeFilters) {
  return useQuery({
    queryKey: ["employees", "list", filters],
    queryFn: async () => (await apiClient.get<Employee[]>("/employees", { params: clean(filters) })).data,
  });
}

function clean<T extends object>(obj: T) {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== "" && v !== undefined && v !== null));
}

export function useEmployee(id: string | undefined) {
  return useQuery({
    queryKey: ["employees", "one", id],
    enabled: Boolean(id),
    queryFn: async () => (await apiClient.get<EmployeeProfile>(`/employees/${id}`)).data,
  });
}

/** Active employees of the acting store (billing counter salesman picker). */
export function useEmployeeOptions() {
  return useQuery({
    queryKey: ["employees", "options"],
    staleTime: 60_000,
    queryFn: async () => (await apiClient.get<EmployeeOption[]>("/employees/options")).data,
  });
}

export async function lookupEmployee(code: string) {
  return (await apiClient.get<EmployeeOption>("/employees/lookup", { params: { code } })).data;
}

export function useStoreManagers(storeId: string | undefined) {
  return useQuery({
    queryKey: ["employees", "managers", storeId],
    enabled: Boolean(storeId),
    queryFn: async () => (await apiClient.get<{ id: string; code: string; name: string }[]>("/employees/managers", { params: { storeId } })).data,
  });
}

function useInvalidateEmployees() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ["employees"] });
}

export function useSaveEmployee() {
  const invalidate = useInvalidateEmployees();
  return useMutation({
    mutationFn: async ({ id, payload }: { id?: string; payload: Partial<EmployeePayload> }) =>
      id ? (await apiClient.patch<Employee>(`/employees/${id}`, payload)).data : (await apiClient.post<Employee>("/employees", payload)).data,
    onSuccess: invalidate,
  });
}

export function useTransferEmployee() {
  const invalidate = useInvalidateEmployees();
  return useMutation({
    mutationFn: async ({ id, ...body }: { id: string; toStoreId: string; reason?: string; managerId?: string | null }) =>
      (await apiClient.post<Employee>(`/employees/${id}/transfer`, body)).data,
    onSuccess: invalidate,
  });
}

export function useDeleteEmployee() {
  const invalidate = useInvalidateEmployees();
  return useMutation({
    mutationFn: async (id: string) => {
      await apiClient.delete(`/employees/${id}`);
    },
    onSuccess: invalidate,
  });
}

export function useSetEmployeeStatus() {
  const invalidate = useInvalidateEmployees();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: EmployeeStatus }) =>
      (await apiClient.post<Employee>(`/employees/${id}/status`, { status })).data,
    onSuccess: () => {
      invalidate();
      queryClient.invalidateQueries({ queryKey: ["users"] });
    },
  });
}

export function useEmployeePerformance(from: string, to: string, storeId?: string) {
  return useQuery({
    queryKey: ["employees", "performance", from, to, storeId],
    queryFn: async () => (await apiClient.get<PerformanceRow[]>("/employees/performance", { params: clean({ from, to, storeId }) })).data,
  });
}

/** Uploads a profile photo and returns the document id to store on the employee. */
export async function uploadEmployeePhoto(file: File, storeId: string) {
  const form = new FormData();
  form.append("file", file);
  form.append("entityType", "EMPLOYEE_PHOTO");
  form.append("shopId", storeId);
  const res = await apiClient.post<{ id: string; url?: string }>("/documents/upload", form);
  return res.data;
}

// ------------------------------------------------------------------ attendance

export function useScanAttendance() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (code: string) => (await apiClient.post<ScanResult>("/attendance/scan", { code })).data,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["attendance"] }),
  });
}

/** `allStores` (super admin) lists every store, so a scan of another store's employee shows up straight away. */
export function useDailyAttendance(date: string, allStores = false) {
  return useQuery({
    queryKey: ["attendance", "daily", date, allStores],
    refetchInterval: 60_000,
    queryFn: async () => (await apiClient.get<DailyAttendance>("/attendance/daily", { params: { date, ...(allStores ? { all: "1" } : {}) } })).data,
  });
}

export function useAttendanceSummary(from: string, to: string, allStores = false) {
  return useQuery({
    queryKey: ["attendance", "summary", from, to, allStores],
    queryFn: async () =>
      (await apiClient.get<AttendanceSummaryRow[]>("/attendance/summary", { params: { from, to, ...(allStores ? { all: "1" } : {}) } })).data,
  });
}

export function useCorrectAttendance() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: { employeeId: string; date: string; clockIn?: string | null; clockOut?: string | null; reason: string }) =>
      (await apiClient.post("/attendance/correct", body)).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["attendance"] });
      queryClient.invalidateQueries({ queryKey: ["employees"] });
    },
  });
}
