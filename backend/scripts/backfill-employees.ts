/**
 * Creates an Employee record (permanent EMP-000N code) for every existing MANAGER / CASHIER login that has none.
 * Super admins are not employees (they are excluded from attendance). Safe to run repeatedly.
 *   npm run backfill:employees
 */
import fs from "fs";
import path from "path";
import dotenv from "dotenv";
import { PrismaClient } from "@prisma/client";

const nodeEnv = process.env.NODE_ENV ?? "development";
const envSpecific = path.join(process.cwd(), `.env.${nodeEnv}`);
if (fs.existsSync(envSpecific)) dotenv.config({ path: envSpecific });
dotenv.config({ path: path.join(process.cwd(), ".env") });
const envProduction = path.join(process.cwd(), ".env.production");
if (!process.env.DATABASE_URL && fs.existsSync(envProduction)) {
  dotenv.config({ path: envProduction });
}
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is missing. Set it, or run from backend/ with .env.production / .env present.");
  process.exit(1);
}

const prisma = new PrismaClient();

async function main() {
  const users = await prisma.user.findMany({
    where: { role: { in: ["MANAGER", "CASHIER"] }, storeId: { not: null }, employee: null },
    orderBy: { createdAt: "asc" },
  });
  let created = 0;
  for (const user of users) {
    await prisma.employee.create({
      data: {
        name: user.name,
        dateOfJoining: user.createdAt,
        designation: user.role === "MANAGER" ? "MANAGER" : "CASHIER",
        storeId: user.storeId!,
        status: user.isActive ? "ACTIVE" : "RESIGNED",
        userId: user.id,
      },
    });
    created += 1;
  }
  console.log(`Employees created: ${created} (of ${users.length} logins without one)`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
