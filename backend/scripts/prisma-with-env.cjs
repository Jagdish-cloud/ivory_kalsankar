/**
 * Prisma CLI reads backend/.env only. The API loads .env.{NODE_ENV} first.
 * This wrapper uses the same order, then runs the Prisma CLI.
 *
 *   NODE_ENV=production node scripts/prisma-with-env.cjs migrate deploy
 *   npm run prisma:migrate:deploy
 */
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const dotenv = require("dotenv");

const cwd = process.cwd();
const nodeEnv = process.env.NODE_ENV;
const envSpecific = nodeEnv ? path.join(cwd, `.env.${nodeEnv}`) : null;
const envProduction = path.join(cwd, ".env.production");
const envFallback = path.join(cwd, ".env");

if (envSpecific && fs.existsSync(envSpecific)) {
  dotenv.config({ path: envSpecific });
}
if (fs.existsSync(envFallback)) {
  dotenv.config({ path: envFallback });
}
if (!process.env.DATABASE_URL && fs.existsSync(envProduction)) {
  dotenv.config({ path: envProduction });
}

if (!process.env.DATABASE_URL) {
  console.error(
    "DATABASE_URL is missing. Put it in backend/.env.production or backend/.env, then retry."
  );
  process.exit(1);
}

const args = process.argv.slice(2);
if (args.length === 0) {
  console.error("Usage: node scripts/prisma-with-env.cjs <prisma args>");
  process.exit(1);
}

const result = spawnSync("npx", ["prisma", ...args], {
  stdio: "inherit",
  env: process.env,
  shell: true,
});
process.exit(result.status ?? 1);
