import { Designation, EmployeeStatus, Prisma } from "@prisma/client";
import { prisma } from "@/prismaClient";
import { ApiError } from "@/middleware/errorHandler";
import { DESIGNATION_LABEL, formatEmployeeCode } from "@/utils/employeeCode";
import { businessDateValue, dateOnlyString, parseDateOnly } from "@/utils/businessDate";
import { resolveStoredImageUrl } from "@/services/documents.service";

export const employeeInclude = {
  store: { select: { id: true, name: true, code: true, chain: true } },
  manager: { select: { id: true, employeeNo: true, name: true } },
  user: { select: { id: true, email: true, isActive: true, role: true } },
} satisfies Prisma.EmployeeInclude;

export type EmployeeWithRelations = Prisma.EmployeeGetPayload<{ include: typeof employeeInclude }>;

export function toEmployeeDto(e: EmployeeWithRelations, photoUrl?: string | null) {
  return {
    id: e.id,
    employeeNo: e.employeeNo,
    code: formatEmployeeCode(e.employeeNo),
    name: e.name,
    mobile: e.mobile,
    dateOfJoining: dateOnlyString(e.dateOfJoining),
    designation: e.designation,
    designationLabel: DESIGNATION_LABEL[e.designation],
    department: e.department,
    status: e.status,
    statusChangedAt: e.statusChangedAt,
    photoDocumentId: e.photoDocumentId,
    photoUrl: photoUrl ?? null,
    store: e.store,
    manager: e.manager ? { id: e.manager.id, code: formatEmployeeCode(e.manager.employeeNo), name: e.manager.name } : null,
    userId: e.userId,
    login: e.user ? { email: e.user.email, isActive: e.user.isActive, role: e.user.role } : null,
  };
}

/** A manager designation is required for salesmen to report to; the manager must be active and in the same store. */
export async function assertReportingManager(tx: Prisma.TransactionClient | typeof prisma, managerId: string, storeId: string) {
  const manager = await tx.employee.findUnique({ where: { id: managerId } });
  if (!manager || manager.designation !== "MANAGER") throw new ApiError(400, "The reporting manager must be an employee with the Manager designation");
  if (manager.status !== "ACTIVE") throw new ApiError(400, "The reporting manager is not active");
  if (manager.storeId !== storeId) throw new ApiError(400, "The reporting manager must belong to the same store");
}

export async function photoUrlFor(documentId: string | null) {
  if (!documentId) return null;
  try {
    return (await resolveStoredImageUrl({ url: "", documentId })) || null;
  } catch {
    return null;
  }
}

export async function loadEmployee(id: string) {
  const employee = await prisma.employee.findUnique({ where: { id }, include: employeeInclude });
  if (!employee) throw new ApiError(404, "Employee not found");
  return employee;
}

export interface EmployeeCreateInput {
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

export async function createEmployee(input: EmployeeCreateInput) {
  const store = await prisma.store.findFirst({ where: { id: input.storeId, isActive: true } });
  if (!store) throw new ApiError(400, "Store not found");

  if (input.designation === "SALESPERSON") {
    if (!input.managerId) throw new ApiError(400, "Choose the manager this salesman reports to");
    await assertReportingManager(prisma, input.managerId, input.storeId);
    if (input.userId) throw new ApiError(400, "A salesman does not have an app login");
  }
  if (input.userId) {
    const user = await prisma.user.findUnique({ where: { id: input.userId }, include: { employee: true } });
    if (!user) throw new ApiError(400, "User not found");
    if (user.employee) throw new ApiError(409, "That user is already linked to an employee");
  }

  const created = await prisma.employee.create({
    data: {
      name: input.name,
      mobile: input.mobile || null,
      dateOfJoining: parseDateOnly(input.dateOfJoining) ?? businessDateValue(),
      designation: input.designation,
      department: input.department || null,
      storeId: input.storeId,
      managerId: input.designation === "SALESPERSON" ? input.managerId! : (input.managerId ?? null),
      photoDocumentId: input.photoDocumentId ?? null,
      userId: input.userId ?? null,
    },
    include: employeeInclude,
  });
  return created;
}

export async function transferEmployee(args: {
  employeeId: string;
  toStoreId: string;
  reason?: string | null;
  managerId?: string | null;
  byUser: { id: string; name: string };
}) {
  const employee = await loadEmployee(args.employeeId);
  if (employee.storeId === args.toStoreId) throw new ApiError(400, "The employee already belongs to that store");
  const target = await prisma.store.findFirst({ where: { id: args.toStoreId, isActive: true } });
  if (!target) throw new ApiError(400, "Destination store not found");
  if (employee.designation === "SALESPERSON") {
    if (!args.managerId) throw new ApiError(400, "Choose the new reporting manager in the destination store");
    await assertReportingManager(prisma, args.managerId, args.toStoreId);
  }

  await prisma.$transaction(async (tx) => {
    await tx.employeeTransfer.create({
      data: {
        employeeId: employee.id,
        fromStoreId: employee.storeId,
        toStoreId: args.toStoreId,
        reason: args.reason?.trim() || null,
        byUserId: args.byUser.id,
        byUserName: args.byUser.name,
      },
    });
    await tx.employee.update({
      where: { id: employee.id },
      data: { storeId: args.toStoreId, managerId: employee.designation === "SALESPERSON" ? args.managerId! : null },
    });
    // Salesmen who reported to a transferring manager need a new one.
    if (employee.designation === "MANAGER") {
      await tx.employee.updateMany({ where: { managerId: employee.id }, data: { managerId: null } });
    }
    // The login follows the person so they act in their new branch.
    if (employee.userId) {
      await tx.user.update({ where: { id: employee.userId }, data: { storeId: args.toStoreId } });
    }
  });
  return loadEmployee(employee.id);
}

export async function changeEmployeeStatus(args: { employeeId: string; status: EmployeeStatus }) {
  const employee = await loadEmployee(args.employeeId);
  if (employee.status === args.status) return employee;
  await prisma.$transaction(async (tx) => {
    await tx.employee.update({ where: { id: employee.id }, data: { status: args.status, statusChangedAt: new Date() } });
    if (employee.userId) {
      if (args.status === "RESIGNED" || args.status === "TERMINATED") {
        // Leavers lose access straight away - the auth middleware re-checks isActive on every request.
        await tx.user.update({ where: { id: employee.userId }, data: { isActive: false } });
      } else if (args.status === "ACTIVE" && employee.user && !employee.user.isActive) {
        await tx.user.update({ where: { id: employee.userId }, data: { isActive: true } });
      }
    }
  });
  return loadEmployee(employee.id);
}

/** Creates (or re-links) the Employee row for a freshly created / updated app login. */
export async function syncEmployeeForUser(user: { id: string; name: string; role: "SUPER_ADMIN" | "MANAGER" | "CASHIER"; storeId: string | null }) {
  const existing = await prisma.employee.findUnique({ where: { userId: user.id } });
  if (user.role === "SUPER_ADMIN" || !user.storeId) return existing;
  const designation: Designation = user.role === "MANAGER" ? "MANAGER" : "CASHIER";
  if (!existing) {
    return prisma.employee.create({
      data: { name: user.name, dateOfJoining: businessDateValue(), designation, storeId: user.storeId, userId: user.id },
    });
  }
  const data: Prisma.EmployeeUpdateInput = {};
  if (existing.name !== user.name) data.name = user.name;
  if (existing.storeId !== user.storeId) {
    await prisma.employeeTransfer.create({
      data: { employeeId: existing.id, fromStoreId: existing.storeId, toStoreId: user.storeId, reason: "Store changed on the user account", byUserId: user.id, byUserName: "System" },
    });
    data.store = { connect: { id: user.storeId } };
    data.manager = { disconnect: true };
  }
  if (existing.designation !== designation && (existing.designation === "MANAGER" || existing.designation === "CASHIER")) data.designation = designation;
  if (Object.keys(data).length === 0) return existing;
  return prisma.employee.update({ where: { id: existing.id }, data });
}

/**
 * Permanently removes an employee record. Only allowed for a record that never did anything: no app login, no
 * attendance, no bill credits, no walkouts and nobody reporting to them. Otherwise mark them Resigned/Terminated,
 * which keeps the history.
 */
export async function deleteEmployee(id: string) {
  const employee = await prisma.employee.findUnique({
    where: { id },
    include: { _count: { select: { attendance: true, salesCredits: true, walkouts: true, reports: true } } },
  });
  if (!employee) throw new ApiError(404, "Employee not found");
  if (employee.userId) throw new ApiError(409, "This employee has an app login - remove or disable the user on the Users page instead");
  const c = employee._count;
  const used = [c.attendance && "attendance", c.salesCredits && "bill credits", c.walkouts && "walkout records"].filter(Boolean);
  if (used.length) throw new ApiError(409, `Cannot delete - ${employee.name} already has ${used.join(" and ")}. Set the status to Resigned or Terminated to keep the history.`);
  if (c.reports) throw new ApiError(409, "Cannot delete - other employees report to this manager. Move them to another manager first.");
  await prisma.employee.delete({ where: { id } });
  return { id, name: employee.name };
}