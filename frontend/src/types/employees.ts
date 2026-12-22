import type { StoreChain } from "@/lib/branding";

export type Designation = "MANAGER" | "CASHIER" | "SALESPERSON" | "INVENTORY_STAFF" | "OTHER";
export type EmployeeStatus = "ACTIVE" | "ON_LEAVE" | "RESIGNED" | "TERMINATED";

export const designationLabels: Record<Designation, string> = {
  MANAGER: "Manager",
  CASHIER: "Cashier",
  SALESPERSON: "Salesman",
  INVENTORY_STAFF: "Inventory Staff",
  OTHER: "Other",
};

export const statusLabels: Record<EmployeeStatus, string> = {
  ACTIVE: "Active",
  ON_LEAVE: "On leave",
  RESIGNED: "Resigned",
  TERMINATED: "Terminated",
};

export interface Employee {
  id: string;
  employeeNo: number;
  /** EMP-0001 - also the barcode value on the ID card. */
  code: string;
  name: string;
  mobile: string | null;
  dateOfJoining: string;
  designation: Designation;
  designationLabel: string;
  department: string | null;
  status: EmployeeStatus;
  statusChangedAt: string | null;
  photoDocumentId: string | null;
  photoUrl: string | null;
  store: { id: string; name: string; code: string; chain: StoreChain };
  manager: { id: string; code: string; name: string } | null;
  userId: string | null;
  login: { email: string; isActive: boolean; role: string } | null;
}

export interface EmployeeProfile extends Employee {
  transfers: {
    id: string;
    from: { code: string; name: string };
    to: { code: string; name: string };
    effectiveAt: string;
    reason: string | null;
    by: string;
  }[];
  reports: Employee[];
  recentAttendance: { id: string; date: string; clockIn: string | null; clockOut: string | null; source: "SCAN" | "MANUAL" }[];
  thisMonth: { bills: number; creditedSales: number };
}

export interface EmployeeOption {
  id: string;
  code: string;
  name: string;
  designation: Designation;
  designationLabel: string;
}

export interface EmployeePayload {
  name: string;
  mobile?: string | null;
  dateOfJoining: string;
  designation: Designation;
  department?: string | null;
  storeId: string;
  managerId?: string | null;
  photoDocumentId?: string | null;
  userId?: string | null;
}

export type ScanAction = "CLOCK_IN" | "CLOCK_OUT" | "DUPLICATE" | "ALREADY_CLOSED";
export type DayStatus = "PRESENT" | "CLOCKED_IN" | "ABSENT" | "ON_LEAVE";

export interface AttendanceRecord {
  id: string;
  businessDate: string;
  clockIn: string | null;
  clockOut: string | null;
  hours: number | null;
  source: "SCAN" | "MANUAL";
  corrected?: boolean;
}

export interface ScanResult {
  action: ScanAction;
  employee: { id: string; code: string; name: string; designationLabel: string; storeId?: string; storeName?: string; storeCode?: string };
  attendance: AttendanceRecord;
}

export interface DailyAttendance {
  date: string;
  today: string;
  summary: { total: number; present: number; clockedIn: number; absent: number; onLeave: number };
  items: {
    employeeId: string;
    code: string;
    name: string;
    designationLabel: string;
    status: DayStatus;
    attendance: AttendanceRecord | null;
  }[];
}

export interface AttendanceSummaryRow {
  employeeId: string;
  code: string;
  name: string;
  designationLabel: string;
  storeCode: string;
  days: number;
  hours: number;
  openDays: number;
}

export interface PerformanceRow {
  employeeId: string;
  code: string;
  name: string;
  bills: number;
  pieces: number;
  creditedSales: number;
}
