import { Request, Response } from "express";
import { z } from "zod";
import { prisma } from "@/prismaClient";
import { isSuperAdmin } from "@/middleware/auth";
import { businessDateString } from "@/utils/businessDate";
import { createWalkout, listWalkouts, toWalkoutDto, updateFollowUp, updateWalkout, voidWalkout, walkoutHistory, type WalkoutActor } from "@/services/walkouts.service";

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const reasonSchema = z.enum([
  "PRICE_TOO_HIGH",
  "DESIGN_NOT_AVAILABLE",
  "COLOUR_NOT_AVAILABLE",
  "BUDGET_MISMATCH",
  "SIZE_OR_PRODUCT_UNAVAILABLE",
  "COMPARING_OTHER_SHOPS",
  "WILL_RETURN_LATER",
  "JUST_BROWSING",
  "UNHAPPY_WITH_SERVICE",
  "OTHER",
]);

async function actorOf(req: Request): Promise<WalkoutActor> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.auth!.userId }, select: { name: true } });
  return { userId: req.auth!.userId, userName: user.name, role: req.auth!.role, storeId: req.auth!.storeId };
}

const bodySchema = z.object({
  occurredAt: z.coerce.date().optional(),
  salespersonId: z.string().uuid("Pick the salesperson who attended the customer"),
  groupSize: z.coerce.number().int().min(1).max(50).default(1),
  productCategory: z.string().trim().max(80).nullable().optional(),
  budget: z.coerce.number().min(0).max(10_000_000).nullable().optional(),
  reasons: z.array(reasonSchema).min(1, "Pick at least one reason"),
  remarks: z.string().trim().max(500).nullable().optional(),
  customerName: z.string().trim().max(100).nullable().optional(),
  customerMobile: z.string().trim().max(20).nullable().optional(),
  followUpConsent: z.boolean().default(false),
  followUpRequired: z.boolean().default(false),
  followUpDate: dateSchema.nullable().optional(),
});

export async function create(req: Request, res: Response) {
  const row = await createWalkout(bodySchema.parse(req.body), await actorOf(req));
  res.status(201).json(toWalkoutDto(row));
}

export async function update(req: Request, res: Response) {
  const row = await updateWalkout(req.params.id as string, bodySchema.parse(req.body), await actorOf(req));
  res.json(toWalkoutDto(row));
}

export async function followUp(req: Request, res: Response) {
  const input = z
    .object({ status: z.enum(["PENDING", "CONTACTED", "CUSTOMER_RETURNED", "CLOSED"]), date: dateSchema.nullable().optional(), note: z.string().trim().max(300).nullable().optional() })
    .parse(req.body);
  const row = await updateFollowUp(req.params.id as string, input, await actorOf(req));
  res.json(toWalkoutDto(row));
}

export async function voidIt(req: Request, res: Response) {
  const { reason } = z.object({ reason: z.string().trim().min(3, "Give a reason for voiding").max(300) }).parse(req.body);
  const row = await voidWalkout(req.params.id as string, reason, await actorOf(req));
  res.json(toWalkoutDto(row));
}

export async function history(req: Request, res: Response) {
  res.json({ items: await walkoutHistory(req.params.id as string, await actorOf(req)) });
}

const listSchema = z.object({
  storeId: z.string().uuid().optional(),
  date: dateSchema.optional(),
  from: dateSchema.optional(),
  to: dateSchema.optional(),
  salespersonId: z.string().uuid().optional(),
  reason: reasonSchema.optional(),
  followUp: z.enum(["PENDING"]).optional(),
  includeVoided: z.enum(["1", "true"]).optional(),
  all: z.string().optional(),
});

/** Cashiers see only what they entered today; managers their branch; super admin the acting branch or all. */
export async function list(req: Request, res: Response) {
  const q = listSchema.parse(req.query);
  const today = businessDateString();
  let from = q.date ?? q.from;
  let to = q.date ?? q.to;
  let storeId: string | undefined;
  let enteredById: string | undefined;
  if (isSuperAdmin(req)) {
    storeId = q.all === "1" ? q.storeId : (q.storeId ?? req.auth!.storeId);
  } else {
    storeId = req.auth!.storeId;
    if (req.auth!.role === "CASHIER") {
      enteredById = req.auth!.userId;
      from = today;
      to = today;
    }
  }
  res.json(
    await listWalkouts({
      storeId,
      from,
      to,
      salespersonId: q.salespersonId,
      reason: q.reason,
      followUp: q.followUp,
      includeVoided: Boolean(q.includeVoided),
      enteredById,
    })
  );
}
