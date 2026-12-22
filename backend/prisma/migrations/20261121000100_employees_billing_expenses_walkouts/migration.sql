-- Employees, attendance, promotions, invoice salespeople and price edits, expenses,
-- petty cash, daily closings and walkouts. Additive. Written so a retry after a
-- partial failure can succeed (Prisma migrate deploy has no automatic rollback).

DO $$ BEGIN
  CREATE TYPE "Designation" AS ENUM ('MANAGER', 'CASHIER', 'SALESPERSON', 'INVENTORY_STAFF', 'OTHER');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "EmployeeStatus" AS ENUM ('ACTIVE', 'ON_LEAVE', 'RESIGNED', 'TERMINATED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "AttendanceSource" AS ENUM ('SCAN', 'MANUAL');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "ExpensePaymentMethod" AS ENUM ('CASH', 'UPI', 'BANK_TRANSFER', 'PETTY_CASH');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "ExpenseApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "PettyCashEntryType" AS ENUM ('TOPUP', 'EXPENSE', 'ADJUSTMENT');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "WalkoutReason" AS ENUM ('PRICE_TOO_HIGH', 'DESIGN_NOT_AVAILABLE', 'COLOUR_NOT_AVAILABLE', 'BUDGET_MISMATCH', 'SIZE_OR_PRODUCT_UNAVAILABLE', 'COMPARING_OTHER_SHOPS', 'WILL_RETURN_LATER', 'JUST_BROWSING', 'UNHAPPY_WITH_SERVICE', 'OTHER');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "FollowUpStatus" AS ENUM ('PENDING', 'CONTACTED', 'CUSTOMER_RETURNED', 'CLOSED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "EmailRecipient" ADD COLUMN IF NOT EXISTS "receiveEod" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "Customer" ALTER COLUMN "isLoyaltyMember" SET DEFAULT true;

ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "cashierEmployeeCode" TEXT;
ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "overallDiscountAmount" DECIMAL(12,2) NOT NULL DEFAULT 0;
ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "overallDiscountType" "DiscountType";
ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "overallDiscountValue" DECIMAL(12,2) NOT NULL DEFAULT 0;
ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "promotionId" TEXT;
ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "promotionName" TEXT;
ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "promotionPct" DECIMAL(5,2);

ALTER TABLE "InvoiceItem" ADD COLUMN IF NOT EXISTS "categoryName" TEXT;
ALTER TABLE "CreditNoteItem" ADD COLUMN IF NOT EXISTS "categoryName" TEXT;

CREATE TABLE IF NOT EXISTS "Employee" (
    "id" TEXT NOT NULL,
    "employeeNo" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "mobile" TEXT,
    "dateOfJoining" DATE NOT NULL,
    "designation" "Designation" NOT NULL,
    "department" TEXT,
    "status" "EmployeeStatus" NOT NULL DEFAULT 'ACTIVE',
    "statusChangedAt" TIMESTAMP(3),
    "photoDocumentId" TEXT,
    "storeId" TEXT NOT NULL,
    "managerId" TEXT,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Employee_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "EmployeeTransfer" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "fromStoreId" TEXT NOT NULL,
    "toStoreId" TEXT NOT NULL,
    "effectiveAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reason" TEXT,
    "byUserId" TEXT NOT NULL,
    "byUserName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EmployeeTransfer_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Attendance" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "businessDate" DATE NOT NULL,
    "clockIn" TIMESTAMP(3),
    "clockOut" TIMESTAMP(3),
    "source" "AttendanceSource" NOT NULL DEFAULT 'SCAN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Attendance_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "AttendanceCorrection" (
    "id" TEXT NOT NULL,
    "attendanceId" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "oldValue" TEXT,
    "newValue" TEXT,
    "reason" TEXT NOT NULL,
    "changedById" TEXT NOT NULL,
    "changedByName" TEXT NOT NULL,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AttendanceCorrection_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "InvoiceSalesperson" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "employeeCode" TEXT NOT NULL,
    "employeeName" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "sharePct" DECIMAL(5,2) NOT NULL,
    CONSTRAINT "InvoiceSalesperson_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "SalesCreditChange" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "userName" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "before" JSONB NOT NULL,
    "after" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SalesCreditChange_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "InvoiceEdit" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "userName" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "oldTotal" DECIMAL(12,2) NOT NULL,
    "newTotal" DECIMAL(12,2) NOT NULL,
    "delta" DECIMAL(12,2) NOT NULL,
    "settlementMethod" "PaymentMethod",
    "before" JSONB NOT NULL,
    "after" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InvoiceEdit_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Promotion" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "minPurchase" DECIMAL(12,2) NOT NULL,
    "percent" DECIMAL(5,2) NOT NULL,
    "maxDiscount" DECIMAL(12,2) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Promotion_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ExpenseCategory" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "ExpenseCategory_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Expense" (
    "id" TEXT NOT NULL,
    "expenseNo" SERIAL NOT NULL,
    "storeId" TEXT NOT NULL,
    "businessDate" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "categoryId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "paymentMethod" "ExpensePaymentMethod" NOT NULL,
    "receiptDocumentId" TEXT,
    "noReceiptFlag" BOOLEAN NOT NULL DEFAULT false,
    "flagReviewedAt" TIMESTAMP(3),
    "recordedById" TEXT NOT NULL,
    "recordedByEmployeeId" TEXT,
    "approvalStatus" "ExpenseApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "approvalNote" TEXT,
    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ExpenseAudit" (
    "id" TEXT NOT NULL,
    "expenseId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "userName" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ExpenseAudit_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "PettyCashLedger" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "entryType" "PettyCashEntryType" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "balanceAfter" DECIMAL(12,2) NOT NULL,
    "expenseId" TEXT,
    "note" TEXT,
    "userId" TEXT NOT NULL,
    "userName" TEXT NOT NULL,
    "businessDate" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PettyCashLedger_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "DailyClosing" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "businessDate" DATE NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "isRevised" BOOLEAN NOT NULL DEFAULT false,
    "openingCash" DECIMAL(12,2) NOT NULL,
    "cashSales" DECIMAL(12,2) NOT NULL,
    "cashRefunds" DECIMAL(12,2) NOT NULL,
    "cashExpenses" DECIMAL(12,2) NOT NULL,
    "expectedCash" DECIMAL(12,2) NOT NULL,
    "countedCash" DECIMAL(12,2),
    "variance" DECIMAL(12,2),
    "pettyCashBalance" DECIMAL(12,2) NOT NULL,
    "expenseTotal" DECIMAL(12,2) NOT NULL,
    "expenseCount" INTEGER NOT NULL,
    "summary" JSONB NOT NULL,
    "expenseReportDocumentId" TEXT,
    "expenseReportFileName" TEXT,
    "closedById" TEXT NOT NULL,
    "closedByName" TEXT NOT NULL,
    "closedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "emailedAt" TIMESTAMP(3),
    "emailResult" TEXT,
    CONSTRAINT "DailyClosing_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Walkout" (
    "id" TEXT NOT NULL,
    "walkoutNo" SERIAL NOT NULL,
    "storeId" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "businessDate" DATE NOT NULL,
    "salespersonId" TEXT NOT NULL,
    "groupSize" INTEGER NOT NULL DEFAULT 1,
    "productCategory" TEXT,
    "budget" DECIMAL(12,2),
    "reasons" "WalkoutReason"[],
    "remarks" TEXT,
    "customerName" TEXT,
    "customerMobile" TEXT,
    "followUpConsent" BOOLEAN NOT NULL DEFAULT false,
    "followUpRequired" BOOLEAN NOT NULL DEFAULT false,
    "followUpDate" DATE,
    "followUpStatus" "FollowUpStatus",
    "enteredById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "voidedAt" TIMESTAMP(3),
    "voidedById" TEXT,
    "voidReason" TEXT,
    CONSTRAINT "Walkout_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "WalkoutAudit" (
    "id" TEXT NOT NULL,
    "walkoutId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "userName" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WalkoutAudit_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "Employee_employeeNo_key" ON "Employee"("employeeNo");
CREATE UNIQUE INDEX IF NOT EXISTS "Employee_userId_key" ON "Employee"("userId");
CREATE INDEX IF NOT EXISTS "Employee_storeId_status_idx" ON "Employee"("storeId", "status");
CREATE INDEX IF NOT EXISTS "Employee_designation_idx" ON "Employee"("designation");
CREATE INDEX IF NOT EXISTS "EmployeeTransfer_employeeId_effectiveAt_idx" ON "EmployeeTransfer"("employeeId", "effectiveAt");
CREATE INDEX IF NOT EXISTS "Attendance_storeId_businessDate_idx" ON "Attendance"("storeId", "businessDate");
CREATE UNIQUE INDEX IF NOT EXISTS "Attendance_employeeId_businessDate_key" ON "Attendance"("employeeId", "businessDate");
CREATE INDEX IF NOT EXISTS "AttendanceCorrection_attendanceId_idx" ON "AttendanceCorrection"("attendanceId");
CREATE INDEX IF NOT EXISTS "InvoiceSalesperson_employeeId_idx" ON "InvoiceSalesperson"("employeeId");
CREATE UNIQUE INDEX IF NOT EXISTS "InvoiceSalesperson_invoiceId_employeeId_key" ON "InvoiceSalesperson"("invoiceId", "employeeId");
CREATE INDEX IF NOT EXISTS "SalesCreditChange_invoiceId_idx" ON "SalesCreditChange"("invoiceId");
CREATE INDEX IF NOT EXISTS "InvoiceEdit_invoiceId_idx" ON "InvoiceEdit"("invoiceId");
CREATE INDEX IF NOT EXISTS "Promotion_isActive_idx" ON "Promotion"("isActive");
CREATE UNIQUE INDEX IF NOT EXISTS "ExpenseCategory_name_key" ON "ExpenseCategory"("name");
CREATE UNIQUE INDEX IF NOT EXISTS "Expense_expenseNo_key" ON "Expense"("expenseNo");
CREATE INDEX IF NOT EXISTS "Expense_storeId_businessDate_idx" ON "Expense"("storeId", "businessDate");
CREATE INDEX IF NOT EXISTS "Expense_approvalStatus_idx" ON "Expense"("approvalStatus");
CREATE INDEX IF NOT EXISTS "Expense_categoryId_idx" ON "Expense"("categoryId");
CREATE INDEX IF NOT EXISTS "ExpenseAudit_expenseId_idx" ON "ExpenseAudit"("expenseId");
CREATE INDEX IF NOT EXISTS "PettyCashLedger_storeId_createdAt_idx" ON "PettyCashLedger"("storeId", "createdAt");
CREATE INDEX IF NOT EXISTS "DailyClosing_businessDate_idx" ON "DailyClosing"("businessDate");
CREATE UNIQUE INDEX IF NOT EXISTS "DailyClosing_storeId_businessDate_version_key" ON "DailyClosing"("storeId", "businessDate", "version");
CREATE UNIQUE INDEX IF NOT EXISTS "Walkout_walkoutNo_key" ON "Walkout"("walkoutNo");
CREATE INDEX IF NOT EXISTS "Walkout_storeId_businessDate_idx" ON "Walkout"("storeId", "businessDate");
CREATE INDEX IF NOT EXISTS "Walkout_salespersonId_idx" ON "Walkout"("salespersonId");
CREATE INDEX IF NOT EXISTS "Walkout_followUpRequired_followUpStatus_idx" ON "Walkout"("followUpRequired", "followUpStatus");
CREATE INDEX IF NOT EXISTS "WalkoutAudit_walkoutId_idx" ON "WalkoutAudit"("walkoutId");

DO $$ BEGIN
  ALTER TABLE "Employee" ADD CONSTRAINT "Employee_photoDocumentId_fkey" FOREIGN KEY ("photoDocumentId") REFERENCES "Document"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "Employee" ADD CONSTRAINT "Employee_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "Employee" ADD CONSTRAINT "Employee_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "Employee" ADD CONSTRAINT "Employee_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "EmployeeTransfer" ADD CONSTRAINT "EmployeeTransfer_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "EmployeeTransfer" ADD CONSTRAINT "EmployeeTransfer_fromStoreId_fkey" FOREIGN KEY ("fromStoreId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "EmployeeTransfer" ADD CONSTRAINT "EmployeeTransfer_toStoreId_fkey" FOREIGN KEY ("toStoreId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "Attendance" ADD CONSTRAINT "Attendance_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "Attendance" ADD CONSTRAINT "Attendance_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "AttendanceCorrection" ADD CONSTRAINT "AttendanceCorrection_attendanceId_fkey" FOREIGN KEY ("attendanceId") REFERENCES "Attendance"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "InvoiceSalesperson" ADD CONSTRAINT "InvoiceSalesperson_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "InvoiceSalesperson" ADD CONSTRAINT "InvoiceSalesperson_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "SalesCreditChange" ADD CONSTRAINT "SalesCreditChange_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "InvoiceEdit" ADD CONSTRAINT "InvoiceEdit_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "Expense" ADD CONSTRAINT "Expense_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "Expense" ADD CONSTRAINT "Expense_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ExpenseCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "Expense" ADD CONSTRAINT "Expense_receiptDocumentId_fkey" FOREIGN KEY ("receiptDocumentId") REFERENCES "Document"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "Expense" ADD CONSTRAINT "Expense_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "Expense" ADD CONSTRAINT "Expense_recordedByEmployeeId_fkey" FOREIGN KEY ("recordedByEmployeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "Expense" ADD CONSTRAINT "Expense_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "ExpenseAudit" ADD CONSTRAINT "ExpenseAudit_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "PettyCashLedger" ADD CONSTRAINT "PettyCashLedger_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "DailyClosing" ADD CONSTRAINT "DailyClosing_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "DailyClosing" ADD CONSTRAINT "DailyClosing_expenseReportDocumentId_fkey" FOREIGN KEY ("expenseReportDocumentId") REFERENCES "Document"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "Walkout" ADD CONSTRAINT "Walkout_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "Walkout" ADD CONSTRAINT "Walkout_salespersonId_fkey" FOREIGN KEY ("salespersonId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "Walkout" ADD CONSTRAINT "Walkout_enteredById_fkey" FOREIGN KEY ("enteredById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "WalkoutAudit" ADD CONSTRAINT "WalkoutAudit_walkoutId_fkey" FOREIGN KEY ("walkoutId") REFERENCES "Walkout"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

UPDATE "InvoiceItem" ii
SET "categoryName" = COALESCE(sd."productCategory", sd."sareeCategory", c."name")
FROM "ProductVariant" pv
JOIN "Product" p ON p."id" = pv."productId"
LEFT JOIN "Category" c ON c."id" = p."categoryId"
LEFT JOIN "SareeDetail" sd ON sd."productId" = p."id"
WHERE ii."variantId" = pv."id" AND ii."categoryName" IS NULL;

UPDATE "CreditNoteItem" ci
SET "categoryName" = COALESCE(sd."productCategory", sd."sareeCategory", c."name")
FROM "ProductVariant" pv
JOIN "Product" p ON p."id" = pv."productId"
LEFT JOIN "Category" c ON c."id" = p."categoryId"
LEFT JOIN "SareeDetail" sd ON sd."productId" = p."id"
WHERE ci."variantId" = pv."id" AND ci."categoryName" IS NULL;

INSERT INTO "ExpenseCategory" ("id", "name", "sortOrder") VALUES
  (md5(random()::text || clock_timestamp()::text || 'a'), 'Staff Food', 1),
  (md5(random()::text || clock_timestamp()::text || 'b'), 'Cleaning', 2),
  (md5(random()::text || clock_timestamp()::text || 'c'), 'Electricity', 3),
  (md5(random()::text || clock_timestamp()::text || 'd'), 'Repairs', 4),
  (md5(random()::text || clock_timestamp()::text || 'e'), 'Transport', 5),
  (md5(random()::text || clock_timestamp()::text || 'f'), 'Miscellaneous', 6)
ON CONFLICT ("name") DO NOTHING;
