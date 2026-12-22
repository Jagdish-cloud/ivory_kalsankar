-- New document kinds: employee photos and generated expense reports.
ALTER TYPE "DocumentEntityType" ADD VALUE IF NOT EXISTS 'EMPLOYEE_PHOTO';
ALTER TYPE "DocumentEntityType" ADD VALUE IF NOT EXISTS 'EXPENSE_REPORT';
