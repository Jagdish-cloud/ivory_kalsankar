import { Request, Response } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/prismaClient";
import { ApiError } from "@/middleware/errorHandler";
import { isSuperAdmin } from "@/middleware/auth";
import { formatEmployeeCode, parseEmployeeCode, DESIGNATION_LABEL } from "@/utils/employeeCode";
import { businessDayRange, parseDateOnly } from "@/utils/businessDate";
import {
  assertReportingManager,
  changeEmployeeStatus,
  createEmployee,
  deleteEmployee,
  employeeInclude,
  loadEmployee,
  photoUrlFor,
  syncEmployeeForUser,
  toEmployeeDto,
  transferEmployee,
} from "@/services/employees.service";

const designationSchema = z.enum(["MANAGER", "CASHIER", "SALESPERSON", "INVENTORY_STAFF", "OTHER"]);
const statusSchema = z.enum(["ACTIVE", "ON_LEAVE", "RESIGNED", "TERMINATED"]);
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

const createSchema = z.object({
  name: z.string().trim().min(2, "Name is required").max(100),
  mobile: z.string().trim().max(20).optional().nullable(),
  dateOfJoining: dateSchema,
  designation: designationSchema,
  department: z.string().trim().max(60).optional().nullable(),
  storeId: z.string().uuid(),
  managerId: z.string().uuid().optional().nullable(),
  photoDocumentId: z.string().uuid().optional().nullable(),
  userId: z.string().uuid().optional().nullable(),
});

const updateSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  mobile: z.string().trim().max(20).optional().nullable(),
  dateOfJoining: dateSchema.optional(),
  designation: designationSchema.optional(),
  department: z.string().trim().max(60).optional().nullable(),
  managerId: z.string().uuid().optional().nullable(),
  photoDocumentId: z.string().uuid().optional().nullable(),
});

/** Store whose employees the caller may see: managers are fixed to their own store; super admins may pick. */
function visibleStoreId(req: Request, requested?: string): string | undefined {
  if (isSuperAdmin(req)) return requested || undefined;
  return req.auth!.storeId;
}

function assertCanSee(req: Request, employeeStoreId: string) {
  if (!isSuperAdmin(req) && employeeStoreId !== req.auth!.storeId) throw new ApiError(403, "That employee belongs to another store");
}

async function actorName(req: Request) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.auth!.userId }, select: { name: true } });
  return user.name;
}

export async function list(req: Request, res: Response) {
  const query = z
    .object({
      storeId: z.string().uuid().optional(),
      designation: designationSchema.optional(),
      status: statusSchema.optional(),
      q: z.string().trim().optional(),
    })
    .parse(req.query);
  const storeId = visibleStoreId(req, query.storeId);
  const text = query.q?.trim();
  const code = text ? parseEmployeeCode(text) : null;
  const where: Prisma.EmployeeWhereInput = {
    ...(storeId ? { storeId } : {}),
    ...(query.designation ? { designation: query.designation } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(text
      ? {
          OR: [
            { name: { contains: text, mode: "insensitive" } },
            { mobile: { contains: text } },
            ...(code ? [{ employeeNo: code }] : []),
          ],
        }
      : {}),
  };
  const rows = await prisma.employee.findMany({ where, include: employeeInclude, orderBy: { employeeNo: "asc" }, take: 500 });
  res.json(rows.map((e) => toEmployeeDto(e)));
}

/** Active employees of the acting store - feeds the salesman dropdown at the billing counter. Open to every role. */
export async function options(req: Request, res: Response) {
  const rows = await prisma.employee.findMany({
    where: { storeId: req.auth!.storeId, status: "ACTIVE" },
    orderBy: { name: "asc" },
  });
  res.json(
    rows.map((e) => ({
      id: e.id,
      code: formatEmployeeCode(e.employeeNo),
      name: e.name,
      designation: e.designation,
      designationLabel: DESIGNATION_LABEL[e.designation],
    }))
  );
}

/** Resolve an ID-card scan (EMP-0007) at the billing counter. */
export async function lookup(req: Request, res: Response) {
  const { code } = z.object({ code: z.string().trim().min(1) }).parse(req.query);
  const no = parseEmployeeCode(code);
  if (!no) throw new ApiError(400, "That is not an employee ID card barcode");
  const e = await prisma.employee.findUnique({ where: { employeeNo: no }, include: { store: { select: { name: true, code: true } } } });
  if (!e) throw new ApiError(404, `No employee found for ${code.toUpperCase()}`);
  if (e.status !== "ACTIVE") throw new ApiError(400, `${e.name} is not active`);
  if (e.storeId !== req.auth!.storeId) throw new ApiError(400, `${e.name} belongs to ${e.store.name}, not this store`);
  res.json({ id: e.id, code: formatEmployeeCode(e.employeeNo), name: e.name, designation: e.designation, designationLabel: DESIGNATION_LABEL[e.designation] });
}

/** Active managers of a store - the "reports to" dropdown for salesmen. */
export async function managers(req: Request, res: Response) {
  const { storeId } = z.object({ storeId: z.string().uuid().optional() }).parse(req.query);
  const target = visibleStoreId(req, storeId) ?? req.auth!.storeId;
  // Manager logins created before the employee module have no employee record yet - create it now so they can be picked.
  const unlinked = await prisma.user.findMany({ where: { storeId: target, role: "MANAGER", isActive: true, employee: null }, select: { id: true, name: true, role: true, storeId: true } });
  for (const user of unlinked) await syncEmployeeForUser(user);
  const rows = await prisma.employee.findMany({ where: { storeId: target, designation: "MANAGER", status: "ACTIVE" }, orderBy: { name: "asc" } });
  res.json(rows.map((e) => ({ id: e.id, code: formatEmployeeCode(e.employeeNo), name: e.name })));
}

export async function getOne(req: Request, res: Response) {
  const employee = await loadEmployee(req.params.id as string);
  assertCanSee(req, employee.storeId);

  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);

  const [transfers, reports, recentAttendance, credits, photoUrl] = await Promise.all([
    prisma.employeeTransfer.findMany({
      where: { employeeId: employee.id },
      orderBy: { effectiveAt: "desc" },
      include: { fromStore: { select: { code: true, name: true } }, toStore: { select: { code: true, name: true } } },
    }),
    prisma.employee.findMany({ where: { managerId: employee.id }, include: employeeInclude, orderBy: { name: "asc" } }),
    prisma.attendance.findMany({ where: { employeeId: employee.id }, orderBy: { businessDate: "desc" }, take: 31 }),
    prisma.invoiceSalesperson.findMany({
      where: { employeeId: employee.id, invoice: { status: "COMPLETED", createdAt: { gte: monthStart } } },
      select: { sharePct: true, invoice: { select: { grandTotal: true } } },
    }),
    photoUrlFor(employee.photoDocumentId),
  ]);

  const creditedSales = credits.reduce((sum, c) => sum + (Number(c.invoice.grandTotal) * Number(c.sharePct)) / 100, 0);

  res.json({
    ...toEmployeeDto(employee, photoUrl),
    transfers: transfers.map((t) => ({
      id: t.id,
      from: t.fromStore,
      to: t.toStore,
      effectiveAt: t.effectiveAt,
      reason: t.reason,
      by: t.byUserName,
    })),
    reports: reports.map((r) => toEmployeeDto(r)),
    recentAttendance: recentAttendance.map((a) => ({
      id: a.id,
      date: a.businessDate.toISOString().slice(0, 10),
      clockIn: a.clockIn,
      clockOut: a.clockOut,
      source: a.source,
    })),
    thisMonth: { bills: credits.length, creditedSales: Math.round(creditedSales * 100) / 100 },
  });
}

export async function create(req: Request, res: Response) {
  const input = createSchema.parse(req.body);
  const employee = await createEmployee(input);
  res.status(201).json(toEmployeeDto(employee, await photoUrlFor(employee.photoDocumentId)));
}

export async function update(req: Request, res: Response) {
  const id = req.params.id as string;
  const input = updateSchema.parse(req.body);
  const existing = await loadEmployee(id);

  const designation = input.designation ?? existing.designation;
  const managerId = input.managerId !== undefined ? input.managerId : existing.managerId;
  if (designation === "SALESPERSON") {
    if (!managerId) throw new ApiError(400, "Choose the manager this salesman reports to");
    await assertReportingManager(prisma, managerId, existing.storeId);
    if (existing.userId) throw new ApiError(400, "An employee with an app login cannot be made a salesman");
  }
  // Login-linked staff keep a designation that matches their role.
  if (existing.userId && input.designation && input.designation !== existing.designation) {
    throw new ApiError(400, "Change the role from the Users page for employees with an app login");
  }

  const updated = await prisma.employee.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.mobile !== undefined ? { mobile: input.mobile || null } : {}),
      ...(input.dateOfJoining !== undefined ? { dateOfJoining: parseDateOnly(input.dateOfJoining) ?? existing.dateOfJoining } : {}),
      ...(input.designation !== undefined ? { designation: input.designation } : {}),
      ...(input.department !== undefined ? { department: input.department || null } : {}),
      ...(input.photoDocumentId !== undefined ? { photoDocumentId: input.photoDocumentId } : {}),
      managerId: designation === "SALESPERSON" ? managerId : (input.managerId !== undefined ? input.managerId : existing.managerId),
    },
    include: employeeInclude,
  });
  // Keep the login's display name in step with the employee record.
  if (updated.userId && input.name) await prisma.user.update({ where: { id: updated.userId }, data: { name: input.name } });
  res.json(toEmployeeDto(updated, await photoUrlFor(updated.photoDocumentId)));
}

export async function transfer(req: Request, res: Response) {
  const input = z
    .object({ toStoreId: z.string().uuid(), reason: z.string().trim().max(300).optional().nullable(), managerId: z.string().uuid().optional().nullable() })
    .parse(req.body);
  const updated = await transferEmployee({
    employeeId: req.params.id as string,
    toStoreId: input.toStoreId,
    reason: input.reason,
    managerId: input.managerId,
    byUser: { id: req.auth!.userId, name: await actorName(req) },
  });
  res.json(toEmployeeDto(updated, await photoUrlFor(updated.photoDocumentId)));
}

export async function setStatus(req: Request, res: Response) {
  const { status } = z.object({ status: statusSchema }).parse(req.body);
  const employee = await loadEmployee(req.params.id as string);
  if (employee.userId === req.auth!.userId && (status === "RESIGNED" || status === "TERMINATED")) {
    throw new ApiError(400, "You cannot end your own employment");
  }
  const updated = await changeEmployeeStatus({ employeeId: employee.id, status });
  res.json(toEmployeeDto(updated, await photoUrlFor(updated.photoDocumentId)));
}

/** Sales credited to each employee (their % share of every completed bill) over a date range. */
export async function performance(req: Request, res: Response) {
  const query = z.object({ from: dateSchema, to: dateSchema, storeId: z.string().uuid().optional() }).parse(req.query);
  const storeId = visibleStoreId(req, query.storeId);
  const start = businessDayRange(query.from).start;
  const end = businessDayRange(query.to).end;

  const rows = await prisma.invoiceSalesperson.findMany({
    where: {
      invoice: { status: "COMPLETED", createdAt: { gte: start, lt: end } },
      ...(storeId ? { storeId } : {}),
    },
    select: { employeeId: true, employeeCode: true, employeeName: true, storeId: true, sharePct: true, invoice: { select: { grandTotal: true, totalQuantity: true } } },
  });

  const map = new Map<string, { employeeId: string; code: string; name: string; bills: number; pieces: number; creditedSales: number }>();
  for (const r of rows) {
    const share = Number(r.sharePct) / 100;
    const entry = map.get(r.employeeId) ?? { employeeId: r.employeeId, code: r.employeeCode, name: r.employeeName, bills: 0, pieces: 0, creditedSales: 0 };
    entry.bills += 1;
    entry.pieces += r.invoice.totalQuantity * share;
    entry.creditedSales += Number(r.invoice.grandTotal) * share;
    map.set(r.employeeId, entry);
  }
  res.json(
    [...map.values()]
      .map((e) => ({ ...e, pieces: Math.round(e.pieces * 100) / 100, creditedSales: Math.round(e.creditedSales * 100) / 100 }))
      .sort((a, b) => b.creditedSales - a.creditedSales)
  );
}

export async function remove(req: Request, res: Response) {
  await deleteEmployee(req.params.id as string);
  res.status(204).send();
}