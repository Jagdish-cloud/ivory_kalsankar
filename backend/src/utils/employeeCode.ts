/** Employee display code and barcode value: EMP-0001, EMP-0002, ... (the same text is printed on the ID card barcode). */
export function formatEmployeeCode(employeeNo: number): string {
  return `EMP-${String(employeeNo).padStart(4, "0")}`;
}

/** Inverse of `formatEmployeeCode` - returns null when the text is not an employee code. */
export function parseEmployeeCode(text: string): number | null {
  const match = /^emp\s*-?\s*(\d{1,})$/i.exec(text.trim());
  if (!match) return null;
  const no = Number(match[1]);
  return no > 0 ? no : null;
}

export const DESIGNATION_LABEL = {
  MANAGER: "Manager",
  CASHIER: "Cashier",
  SALESPERSON: "Salesman",
  INVENTORY_STAFF: "Inventory Staff",
  OTHER: "Other",
} as const;
