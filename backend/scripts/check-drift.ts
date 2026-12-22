/**
 * Fails (exit code 2) when prisma/schema.prisma needs tables/columns that no migration creates.
 * This is exactly what broke Physical Verification in production: `prisma migrate deploy` only runs migration files.
 *
 * Needs a scratch database: set SHADOW_DATABASE_URL (it is wiped and rebuilt from the migrations).
 *   npm run prisma:drift
 */
import "dotenv/config";
import { spawnSync } from "child_process";

const shadow = process.env.SHADOW_DATABASE_URL;
if (!shadow) {
  console.error("Set SHADOW_DATABASE_URL to an empty scratch PostgreSQL database first.");
  process.exit(1);
}

const result = spawnSync(
  "npx",
  [
    "prisma",
    "migrate",
    "diff",
    "--from-migrations",
    "prisma/migrations",
    "--to-schema-datamodel",
    "prisma/schema.prisma",
    "--shadow-database-url",
    shadow,
    "--exit-code",
  ],
  { stdio: "inherit", shell: true }
);

if (result.status === 0) console.log("No drift: migrations match schema.prisma.");
else if (result.status === 2) console.error("\nDRIFT: add a migration for the changes listed above.");
process.exit(result.status ?? 1);
