import { Request, Response } from "express";
import { z } from "zod";
import { prisma } from "@/prismaClient";
import { ApiError } from "@/middleware/errorHandler";
import { isSuperAdmin } from "@/middleware/auth";
import { businessDateString } from "@/utils/businessDate";
import {
  attendanceCorrections,
  attendanceSummary,
  correctAttendance,
  dailyAttendance,
  scanAttendance,
} from "@/services/attendance.service";

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

export async function scan(req: Request, res: Response) {
  const { code } = z.object({ code: z.string().trim().min(1).max(40) }).parse(req.body);
  res.json(await scanAttendance({ code, storeId: req.auth!.storeId, anyStore: req.auth!.role === "SUPER_ADMIN" }));
}

export async function daily(req: Request, res: Response) {
  const { date, all } = z.object({ date: dateSchema.optional(), all: z.string().optional() }).parse(req.query);
  // Super admins can scan staff of any store, so their view covers every store when asked (all=1).
  const storeId = isSuperAdmin(req) && all === "1" ? undefined : req.auth!.storeId;
  res.json(await dailyAttendance(storeId, date ?? businessDateString()));
}

export async function correct(req: Request, res: Response) {
  const input = z
    .object({
      employeeId: z.string().uuid(),
      date: dateSchema,
      clockIn: z.string().nullable().optional(),
      clockOut: z.string().nullable().optional(),
      reason: z.string().trim().min(3, "Give a reason for the correction").max(300),
    })
    .parse(req.body);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.auth!.userId }, select: { name: true } });
  res.json(
    await correctAttendance({
      ...input,
      by: { id: req.auth!.userId, name: user.name },
      actingStoreId: req.auth!.storeId,
      isSuperAdmin: isSuperAdmin(req),
    })
  );
}

export async function corrections(req: Request, res: Response) {
  const attendance = await prisma.attendance.findUnique({ where: { id: req.params.id as string } });
  if (!attendance) throw new ApiError(404, "Attendance record not found");
  if (!isSuperAdmin(req) && attendance.storeId !== req.auth!.storeId) throw new ApiError(403, "That record belongs to another store");
  res.json(await attendanceCorrections(attendance.id));
}

export async function summary(req: Request, res: Response) {
  const query = z.object({ from: dateSchema, to: dateSchema, storeId: z.string().uuid().optional(), all: z.string().optional() }).parse(req.query);
  const storeId = isSuperAdmin(req) ? (query.all === "1" ? query.storeId : (query.storeId ?? req.auth!.storeId)) : req.auth!.storeId;
  res.json(await attendanceSummary({ storeId, from: query.from, to: query.to }));
}
