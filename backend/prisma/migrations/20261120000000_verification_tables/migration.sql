-- Physical verification (Kalsankar OS). These tables existed in schema.prisma and database/schema.sql
-- but were never created by a migration, so `prisma migrate deploy` left production without them.
-- Written with IF NOT EXISTS so it is safe on databases that already got them by hand.

CREATE TABLE IF NOT EXISTS "VerificationBatch" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "requestedCount" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    CONSTRAINT "VerificationBatch_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "VerificationBatch_storeId_completedAt_idx" ON "VerificationBatch"("storeId", "completedAt");

CREATE TABLE IF NOT EXISTS "VerificationLine" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "skuCode" TEXT NOT NULL,
    "styleName" TEXT NOT NULL,
    "colour" TEXT,
    "scannedAt" TIMESTAMP(3),
    "scannedById" TEXT,
    CONSTRAINT "VerificationLine_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "VerificationLine_batchId_variantId_key" ON "VerificationLine"("batchId", "variantId");
CREATE INDEX IF NOT EXISTS "VerificationLine_variantId_idx" ON "VerificationLine"("variantId");

DO $$ BEGIN
  ALTER TABLE "VerificationBatch" ADD CONSTRAINT "VerificationBatch_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "VerificationBatch" ADD CONSTRAINT "VerificationBatch_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "VerificationLine" ADD CONSTRAINT "VerificationLine_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "VerificationBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "VerificationLine" ADD CONSTRAINT "VerificationLine_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "VerificationLine" ADD CONSTRAINT "VerificationLine_scannedById_fkey" FOREIGN KEY ("scannedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;