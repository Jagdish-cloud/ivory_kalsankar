import { Prisma } from "@prisma/client";
import { prisma } from "@/prismaClient";
import { ApiError } from "@/middleware/errorHandler";
import { businessDateString, businessDateValue, dateOnlyString, parseDateOnly } from "@/utils/businessDate";
import { DESIGNATION_LABEL, formatEmployeeCode, parseEmployeeCode } from "@/utils/employeeCode";

/** A second scan inside this window is treated as an accidental double scan and ignored. */
const DUPLICATE_WINDOW_MS = 2 * 60 * 1000;

export type ScanAction = "CLOCK_IN" | "CLOCK_OUT" | "DUPLICATE" | "ALREADY_CLOSED";

function hoursBetween(a: Date | null, b: Date | null) {
  if (!a || !b) return null;
  return Math.max(0, Math.round(((b.getTime() - a.getTime()) / 36e5) * 100) / 100);
}

function attendanceDto(row: {
  id: string;
  clockIn: Date | null;
  clockOut: Date | null;
  source: "SCAN" | "MANUAL";
  businessDate: Date;
}) {
  return {
    id: row.id,
    businessDate: dateOnlyString(row.businessDate),
    clockIn: row.clockIn,
    clockOut: row.clockOut,
    hours: hoursBetween(row.clockIn, row.clockOut),
    source: row.source,
  };
}

/**
 * First scan of the day = clock in, next = clock out. The scanner station belongs to one store; staff of other
 * stores must be transferred first so attendance is always booked to the right branch.
 */
export async function scanAttendance(args: { code: string; storeId: string; anyStore?: boolean }) {
  const no = parseEmployeeCode(args.code);
  if (!no) throw new ApiError(400, "That is not an employee ID card barcode");
  const employee = await prisma.employee.findUnique({ where: { employeeNo: no }, include: { store: { select: { name: true, code: true } } } });
  if (!employee) throw new ApiError(404, `No employee found for ${args.code.trim().toUpperCase()}`);
  if (employee.status !== "ACTIVE") throw new ApiError(400, `${employee.name} is not active (${employee.status.replace("_", " ").toLowerCase()})`);
  // Head office (super admin) can scan anyone: the day is booked to the scanned employee's own branch.
  if (!args.anyStore && employee.storeId !== args.storeId) {
    throw new ApiError(400, `${employee.name} belongs to ${employee.store.name} (${employee.store.code}), not this store`);
  }

  const businessDate = businessDateValue();
  const now = new Date();

  const person = {
    id: employee.id,
    code: formatEmployeeCode(employee.employeeNo),
    name: employee.name,
    designationLabel: DESIGNATION_LABEL[employee.designation],
    storeId: employee.storeId,
    storeName: employee.store.name,
    storeCode: employee.store.code,
  };

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const existing = await prisma.attendance.findUnique({ where: { employeeId_businessDate: { employeeId: employee.id, businessDate } } });

    if (!existing) {
      try {
        const row = await prisma.attendance.create({
          data: { employeeId: employee.id, storeId: employee.storeId, businessDate, clockIn: now, source: "SCAN" },
        });
        return { action: "CLOCK_IN" as ScanAction, employee: person, attendance: attendanceDto(row) };
      } catch (err) {
        // Two scanners hit the same person at once - retry as a second scan.
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue;
        throw err;
      }
    }

    const last = existing.clockOut ?? existing.clockIn ?? existing.createdAt;
    if (now.getTime() - last.getTime() < DUPLICATE_WINDOW_MS) {
      return { action: "DUPLICATE" as ScanAction, employee: person, attendance: attendanceDto(existing) };
    }
    if (existing.clockOut) {
      return { action: "ALREADY_CLOSED" as ScanAction, employee: person, attendance: attendanceDto(existing) };
    }
    const updated = await prisma.attendance.update({ where: { id: existing.id }, data: { clockOut: now } });
    return { action: "CLOCK_OUT" as ScanAction, employee: person, attendance: attendanceDto(updated) };
  }
  throw new ApiError(409, "Could not record the scan, please scan again");
}

export type DayStatus = "PRESENT" | "CLOCKED_IN" | "ABSENT" | "ON_LEAVE";

/** Everyone who should be at the store on `date`, with what they actually did. Super admins are never listed. */
export async function dailyAttendance(storeId: string | undefined, ymd: string) {
  const businessDate = parseDateOnly(ymd);
  if (!businessDate) throw new ApiError(400, "Use a date like 2026-12-31");

  // `storeId` undefined = every store (head office view).
  const storeFilter = storeId ? { storeId } : {};
  const [rows, roster] = await Promise.all([
    prisma.attendance.findMany({ where: { ...storeFilter, businessDate }, include: { employee: true, corrections: { select: { id: true } } } }),
    prisma.employee.findMany({
      where: { ...storeFilter, status: { in: ["ACTIVE", "ON_LEAVE"] }, dateOfJoining: { lte: businessDate } },
      orderBy: { employeeNo: "asc" },
    }),
  ]);

  const byEmployee = new Map(rows.map((r) => [r.employeeId, r]));
  const items = roster.map((e) => {
    const row = byEmployee.get(e.id);
    let status: DayStatus = "ABSENT";
    if (e.status === "ON_LEAVE" && !row) status = "ON_LEAVE";
    else if (row?.clockOut) status = "PRESENT";
    else if (row?.clockIn) status = "CLOCKED_IN";
    return {
      employeeId: e.id,
      code: formatEmployeeCode(e.employeeNo),
      name: e.name,
      designationLabel: DESIGNATION_LABEL[e.designation],
      status,
      attendance: row ? { ...attendanceDto(row), corrected: row.corrections.length > 0 } : null,
    };
  });
  // Someone who scanned here and has since been transferred or has left still counts for the day.
  for (const row of rows) {
    if (roster.some((e) => e.id === row.employeeId)) continue;
    items.push({
      employeeId: row.employeeId,
      code: formatEmployeeCode(row.employee.employeeNo),
      name: row.employee.name,
      designationLabel: DESIGNATION_LABEL[row.employee.designation],
      status: row.clockOut ? "PRESENT" : "CLOCKED_IN",
      attendance: { ...attendanceDto(row), corrected: row.corrections.length > 0 },
    });
  }

  return {
    date: ymd,
    today: businessDateString(),
    summary: {
      total: items.length,
      present: items.filter((i) => i.status === "PRESENT").length,
      clockedIn: items.filter((i) => i.status === "CLOCKED_IN").length,
      absent: items.filter((i) => i.status === "ABSENT").length,
      onLeave: items.filter((i) => i.status === "ON_LEAVE").length,
    },
    items,
  };
}

/** Manager / super admin fix: create or edit a day's punches. Every changed field is written to the audit table. */
export async function correctAttendance(args: {
  employeeId: string;
  date: string;
  clockIn?: string | null;
  clockOut?: string | null;
  reason: string;
  by: { id: string; name: string };
  actingStoreId: string;
  isSuperAdmin: boolean;
}) {
  const employee = await prisma.employee.findUnique({ where: { id: args.employeeId } });
  if (!employee) throw new ApiError(404, "Employee not found");
  if (!args.isSuperAdmin && employee.storeId !== args.actingStoreId) throw new ApiError(403, "You can only correct attendance for your own store");
  const businessDate = parseDateOnly(args.date);
  if (!businessDate) throw new ApiError(400, "Use a date like 2026-12-31");

  const parse = (v: string | null | undefined) => {
    if (v === undefined) return undefined;
    if (v === null || v === "") return null;
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) throw new ApiError(400, "Invalid time");
    return d;
  };
  const clockIn = parse(args.clockIn);
  const clockOut = parse(args.clockOut);

  return prisma.$transaction(async (tx) => {
    const existing = await tx.attendance.findUnique({ where: { employeeId_businessDate: { employeeId: employee.id, businessDate } } });
    const nextIn = clockIn === undefined ? (existing?.clockIn ?? null) : clockIn;
    const nextOut = clockOut === undefined ? (existing?.clockOut ?? null) : clockOut;
    if (nextOut && !nextIn) throw new ApiError(400, "A clock-out needs a clock-in");
    if (nextIn && nextOut && nextOut <= nextIn) throw new ApiError(400, "Clock-out must be after clock-in");

    const row = existing
      ? await tx.attendance.update({ where: { id: existing.id }, data: { clockIn: nextIn, clockOut: nextOut, source: "MANUAL" } })
      : await tx.attendance.create({ data: { employeeId: employee.id, storeId: employee.storeId, businessDate, clockIn: nextIn, clockOut: nextOut, source: "MANUAL" } });

    const changes: { field: string; oldValue: string | null; newValue: string | null }[] = [];
    const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
    if (iso(existing?.clockIn) !== iso(nextIn)) changes.push({ field: "clockIn", oldValue: iso(existing?.clockIn), newValue: iso(nextIn) });
    if (iso(existing?.clockOut) !== iso(nextOut)) changes.push({ field: "clockOut", oldValue: iso(existing?.clockOut), newValue: iso(nextOut) });
    if (changes.length === 0) throw new ApiError(400, "Nothing changed");

    await tx.attendanceCorrection.createMany({
      data: changes.map((c) => ({ attendanceId: row.id, ...c, reason: args.reason, changedById: args.by.id, changedByName: args.by.name })),
    });
    return attendanceDto(row);
  });
}

export async function attendanceCorrections(attendanceId: string) {
  return prisma.attendanceCorrection.findMany({ where: { attendanceId }, orderBy: { changedAt: "desc" } });
}

/** Days present and hours worked per employee over a date range. */
export async function attendanceSummary(args: { storeId?: string; from: string; to: string }) {
  const from = parseDateOnly(args.from);
  const to = parseDateOnly(args.to);
  if (!from || !to || to < from) throw new ApiError(400, "Choose a valid date range");
  const rows = await prisma.attendance.findMany({
    where: { businessDate: { gte: from, lte: to }, ...(args.storeId ? { storeId: args.storeId } : {}) },
    include: { employee: true, store: { select: { code: true, name: true } } },
  });
  const map = new Map<string, { employeeId: string; code: string; name: string; designationLabel: string; storeCode: string; days: number; hours: number; openDays: number }>();
  for (const r of rows) {
    const key = `${r.employeeId}`;
    const entry =
      map.get(key) ??
      { employeeId: r.employeeId, code: formatEmployeeCode(r.employee.employeeNo), name: r.employee.name, designationLabel: DESIGNATION_LABEL[r.employee.designation], storeCode: r.store.code, days: 0, hours: 0, openDays: 0 };
    entry.days += 1;
    const h = hoursBetween(r.clockIn, r.clockOut);
    if (h === null) entry.openDays += 1;
    else entry.hours += h;
    map.set(key, entry);
  }
  return [...map.values()].map((e) => ({ ...e, hours: Math.round(e.hours * 100) / 100 })).sort((a, b) => a.code.localeCompare(b.code));
}
