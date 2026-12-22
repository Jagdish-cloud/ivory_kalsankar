-- Promotions belong to one brand; existing promotions stay with Ivory Lace.
ALTER TABLE "Promotion" ADD COLUMN IF NOT EXISTS "chain" "StoreChain" NOT NULL DEFAULT 'IVORY_LACE';
CREATE INDEX IF NOT EXISTS "Promotion_chain_idx" ON "Promotion"("chain");

-- Counter for SKUs created through Instant Add.
ALTER TABLE "AppSequence" ADD COLUMN IF NOT EXISTS "instantSeq" INTEGER NOT NULL DEFAULT 0;
