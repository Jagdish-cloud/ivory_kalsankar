export type WalkoutReason =
  | "PRICE_TOO_HIGH"
  | "DESIGN_NOT_AVAILABLE"
  | "COLOUR_NOT_AVAILABLE"
  | "BUDGET_MISMATCH"
  | "SIZE_OR_PRODUCT_UNAVAILABLE"
  | "COMPARING_OTHER_SHOPS"
  | "WILL_RETURN_LATER"
  | "JUST_BROWSING"
  | "UNHAPPY_WITH_SERVICE"
  | "OTHER";

export type FollowUpStatus = "PENDING" | "CONTACTED" | "CUSTOMER_RETURNED" | "CLOSED";

export const walkoutReasonLabels: Record<WalkoutReason, string> = {
  PRICE_TOO_HIGH: "Price too high",
  DESIGN_NOT_AVAILABLE: "Design not available",
  COLOUR_NOT_AVAILABLE: "Colour not available",
  BUDGET_MISMATCH: "Budget mismatch",
  SIZE_OR_PRODUCT_UNAVAILABLE: "Size / product unavailable",
  COMPARING_OTHER_SHOPS: "Comparing other shops",
  WILL_RETURN_LATER: "Will return later",
  JUST_BROWSING: "Just browsing",
  UNHAPPY_WITH_SERVICE: "Unhappy with service",
  OTHER: "Other",
};

export const followUpLabels: Record<FollowUpStatus, string> = {
  PENDING: "Pending",
  CONTACTED: "Contacted",
  CUSTOMER_RETURNED: "Customer returned",
  CLOSED: "Closed",
};

export interface Walkout {
  id: string;
  walkoutNo: number;
  walkoutCode: string;
  storeId: string;
  storeName: string;
  occurredAt: string;
  businessDate: string;
  salesperson: { id: string; name: string; code: string };
  groupSize: number;
  productCategory: string | null;
  budget: number | null;
  reasons: WalkoutReason[];
  reasonLabels: string[];
  remarks: string | null;
  customerName: string | null;
  customerMobile: string | null;
  followUpConsent: boolean;
  followUpRequired: boolean;
  followUpDate: string | null;
  followUpStatus: FollowUpStatus | null;
  enteredById: string;
  enteredByName: string;
  createdAt: string;
  voided: boolean;
  voidedAt: string | null;
  voidReason: string | null;
}

export interface WalkoutList {
  items: Walkout[];
  summary: {
    records: number;
    people: number;
    followUpsPending: number;
    byReason: { reason: WalkoutReason; label: string; count: number }[];
    bySalesperson: { name: string; code: string; records: number; people: number }[];
  };
}

export interface WalkoutPayload {
  occurredAt?: string;
  salespersonId: string;
  groupSize: number;
  productCategory: string | null;
  budget: number | null;
  reasons: WalkoutReason[];
  remarks: string | null;
  customerName: string | null;
  customerMobile: string | null;
  followUpConsent: boolean;
  followUpRequired: boolean;
  followUpDate: string | null;
}

export interface WalkoutAuditEntry {
  id: string;
  action: string;
  userName: string;
  createdAt: string;
}
