import { Request, Response } from "express";
import { z } from "zod";
import { prisma } from "@/prismaClient";
import { isSuperAdmin } from "@/middleware/auth";
import { ApiError } from "@/middleware/errorHandler";
import { businessDateString, parseDateOnly } from "@/utils/businessDate";
import { closeDay, closingReportUrl, closingStatus, previewClosing, resendClosingEmail, toClosingDto } from "@/services/eod.service";

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

export async function preview(req: Request, res: Response) {
  const ymd = dateSchema.optional().parse(req.query.date) ?? businessDateString();
  res.json(await previewClosing(req.auth!.storeId, ymd));
}

const closeSchema = z.object({
  date: dateSchema.optional(),
  countedCash: z.number().min(0).nullable().optional(),
  openingCash: z.number().min(0).nullable().optional(),
});

export async function close(req: Request, res: Response) {
  const body = closeSchema.parse(req.body);
  const ymd = body.date ?? businessDateString();
  // A manager may only re-open the recent past; head office can file any date.
  if (!isSuperAdmin(req)) {
    const days = (Date.parse(businessDateString()) - Date.parse(ymd)) / 86_400_000;
    if (days > 3) throw new ApiError(403, "Managers can close today or the last 3 days only");
  }
  // Opening cash is a head-office correction; managers always use the carried-forward figure.
  const openingCash = isSuperAdmin(req) ? body.openingCash : undefined;
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.auth!.userId }, select: { name: true } });
  const { closing, emailed } = await closeDay({
    storeId: req.auth!.storeId,
    ymd,
    countedCash: body.countedCash,
    openingCash,
    actor: { id: req.auth!.userId, name: user.name },
  });
  res.status(201).json({
    closing: toClosingDto(closing),
    email: emailed ? { sent: emailed.sent, reason: emailed.reason ?? null, recipients: emailed.recipients.length } : { sent: false, reason: "Email failed - see server logs", recipients: 0 },
  });
}

export async function history(req: Request, res: Response) {
  const q = z.object({ from: dateSchema.optional(), to: dateSchema.optional(), storeId: z.string().uuid().optional(), all: z.string().optional() }).parse(req.query);
  const where: Record<string, unknown> = {};
  if (isSuperAdmin(req)) {
    if (q.storeId) where.storeId = q.storeId;
    else if (q.all !== "1") where.storeId = req.auth!.storeId;
  } else {
    where.storeId = req.auth!.storeId;
  }
  const range: Record<string, Date> = {};
  const from = parseDateOnly(q.from);
  const to = parseDateOnly(q.to);
  if (from) range.gte = from;
  if (to) range.lte = to;
  if (from || to) where.businessDate = range;
  const rows = await prisma.dailyClosing.findMany({
    where,
    include: { store: { select: { name: true, code: true } } },
    orderBy: [{ businessDate: "desc" }, { version: "desc" }],
    take: 200,
  });
  res.json({ items: rows.map(toClosingDto) });
}

export async function status(req: Request, res: Response) {
  const ymd = dateSchema.optional().parse(req.query.date) ?? businessDateString();
  res.json({ date: ymd, items: await closingStatus(ymd) });
}

async function ownClosing(req: Request) {
  const closing = await prisma.dailyClosing.findUnique({ where: { id: String(req.params.id) } });
  if (!closing) throw new ApiError(404, "Closing not found");
  if (!isSuperAdmin(req) && closing.storeId !== req.auth!.storeId) throw new ApiError(403, "That closing belongs to another branch");
  return closing;
}

export async function reportUrl(req: Request, res: Response) {
  const closing = await ownClosing(req);
  res.json(await closingReportUrl(closing.id));
}

export async function resend(req: Request, res: Response) {
  const closing = await ownClosing(req);
  const result = await resendClosingEmail(closing.id);
  res.json({ sent: result.sent, reason: result.reason ?? null, recipients: result.recipients.length });
}
