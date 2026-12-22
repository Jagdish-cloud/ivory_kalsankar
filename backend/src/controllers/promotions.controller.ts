import { Request, Response } from "express";
import { z } from "zod";
import { Promotion, StoreChain } from "@prisma/client";
import { prisma } from "@/prismaClient";
import { ApiError } from "@/middleware/errorHandler";
import { promotionsEnabled } from "@/services/billing.service";
import { storeChainOf } from "@/utils/storeChain";

const money = z.coerce.number().finite().min(0).max(10_000_000);

const promotionSchema = z.object({
  name: z.string().trim().min(2, "Give the promotion a name").max(80),
  chain: z.nativeEnum(StoreChain),
  minPurchase: money,
  percent: z.coerce.number().finite().gt(0, "Percentage must be above 0").max(100, "Percentage cannot exceed 100"),
  maxDiscount: z.coerce.number().finite().gt(0, "Maximum discount must be above 0").max(10_000_000),
  isActive: z.boolean().optional(),
});

function toDto(p: Promotion) {
  return {
    id: p.id,
    name: p.name,
    chain: p.chain,
    minPurchase: Number(p.minPurchase),
    percent: Number(p.percent),
    maxDiscount: Number(p.maxDiscount),
    isActive: p.isActive,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

/** Full list (with the master switch) for the super admin's Promotions page. Optional `?chain=` narrows to one brand. */
export async function list(req: Request, res: Response) {
  const chain = z.nativeEnum(StoreChain).optional().parse(req.query.chain || undefined);
  const [rows, enabled] = await Promise.all([
    prisma.promotion.findMany({ where: chain ? { chain } : undefined, orderBy: [{ isActive: "desc" }, { createdAt: "desc" }] }),
    promotionsEnabled(prisma),
  ]);
  res.json({ enabled, promotions: rows.map(toDto) });
}

/** What the billing counter may auto-apply: only the working store's brand, and nothing when the master switch is off. Open to every role. */
export async function active(req: Request, res: Response) {
  const enabled = await promotionsEnabled(prisma);
  if (!enabled) return res.json({ enabled: false, promotions: [] });
  const chain = await storeChainOf(req.auth!.storeId);
  const rows = await prisma.promotion.findMany({ where: { isActive: true, chain }, orderBy: { createdAt: "desc" } });
  res.json({ enabled: true, promotions: rows.map(toDto) });
}

export async function create(req: Request, res: Response) {
  const input = promotionSchema.parse(req.body);
  const created = await prisma.promotion.create({
    data: { ...input, isActive: input.isActive ?? true, createdById: req.auth!.userId },
  });
  res.status(201).json(toDto(created));
}

export async function update(req: Request, res: Response) {
  // A promotion stays with its brand; moving it to another brand is not allowed.
  const input = promotionSchema.omit({ chain: true }).partial().parse(req.body);
  const id = req.params.id as string;
  if (!(await prisma.promotion.findUnique({ where: { id } }))) throw new ApiError(404, "Promotion not found");
  const updated = await prisma.promotion.update({ where: { id }, data: input });
  res.json(toDto(updated));
}

export async function remove(req: Request, res: Response) {
  const id = req.params.id as string;
  if (!(await prisma.promotion.findUnique({ where: { id } }))) throw new ApiError(404, "Promotion not found");
  // Bills keep their own snapshot of the promotion name/percent, so deleting is safe.
  await prisma.promotion.delete({ where: { id } });
  res.status(204).send();
}

/** Global ON/OFF for all promotions in both apps. */
export async function setMaster(req: Request, res: Response) {
  const { enabled } = z.object({ enabled: z.boolean() }).parse(req.body);
  await prisma.appSetting.upsert({
    where: { key: "promotions.enabled" },
    update: { value: String(enabled) },
    create: { key: "promotions.enabled", value: String(enabled) },
  });
  res.json({ enabled });
}
