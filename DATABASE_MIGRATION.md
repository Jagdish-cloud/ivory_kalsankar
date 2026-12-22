# Database migrations

Prisma migrations in `backend/prisma/migrations` are the **source of truth**. `database/schema.sql` is a local reference dump and may lag.

Production database: PostgreSQL 16 on the private DB EC2 (`10.0.143.204`), database `ivory_lace`, user `ivoryapp`.

## New / empty database (local or production)

```bash
cd backend
npx prisma migrate deploy
npx prisma generate
```

On production, Prisma CLI does not load `.env.production` unless you use the wrapper:

```bash
cd backend
NODE_ENV=production npm run prisma:migrate:deploy
npx prisma generate
```

Optional demo data (local only):

```bash
npm run prisma:seed
```

## Existing local database created from `schema.sql`

If `_prisma_migrations` is missing, baseline then deploy:

```bash
cd backend
npx prisma migrate resolve --applied 20260823195623_init
npx prisma migrate resolve --applied 20260824031444_loosen_lookup_fks
npx prisma migrate resolve --applied 20261014000000_customers_billing
npx prisma migrate resolve --applied 20261025000000_multistore_returns
npx prisma migrate resolve --applied 20261029000000_store_chains
npx prisma migrate resolve --applied 20261103000000_saree_lookups_transfers
npx prisma migrate resolve --applied 20261108120000_documents
npx prisma migrate deploy
```

Only mark a migration applied if its SQL is **already** in the database. If a migration was never applied, skip `resolve` and let `deploy` run it.

## Production

Take a `pg_dump` first (see [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md)).

```bash
cd /home/ec2-user/ivory_kalsankar/backend
NODE_ENV=production npm run prisma:migrate:deploy
npx prisma generate
NODE_ENV=production npm run backfill:employees
```

- `20261108200000_prod_indexes_app_settings` is additive: `AppSetting` table + indexes. It does not drop data.
- `20261111000000_supplier_and_cost_price` is additive: `Supplier` table + saree supplier/cost columns.
- `20261115000000_product_category` is additive: nullable `SareeDetail.productCategory`.
- `20261120000000_verification_tables` creates the physical-verification tables. **If the Physical Verification page shows "database has not been updated", this migration has not been applied on that machine** — run migrate deploy there.
- `20261121000000_document_entity_types` adds `EMPLOYEE_PHOTO` and `EXPENSE_REPORT`.
- `20261121000100_employees_billing_expenses_walkouts` adds employees, attendance, promotions, invoice salespeople and price edits, expenses, petty cash, daily closings and walkouts. It also seeds the expense categories and back-fills category names. It is additive.
- `20261222000000_promotion_chain_instant_add` adds `Promotion.chain` (existing rows stay Ivory Lace) and `AppSequence.instantSeq`.
- After migrating a database that already has users, run `npm run backfill:employees` once so every MANAGER / CASHIER login gets an EMP code (safe to re-run).
- The employee / promotion migrations use `IF NOT EXISTS` / duplicate-object guards so a failed `migrate deploy` can be retried.
- To check that migrations and `schema.prisma` agree, set `SHADOW_DATABASE_URL` to an empty scratch database and run `npm run prisma:drift`.
- Do not run `prisma migrate dev` or `prisma db push` on production.
- Do not run seed on production.

## Rollback policy

Prisma does not auto-rollback. To undo:

1. Restore the previous `pg_dump`, or
2. Write a new forward migration (preferred) rather than editing old SQL.

Index-only failures can be retried after `DROP INDEX IF EXISTS ...` on the failed index; do not drop business tables.

If a **new** migration failed before it was recorded in `_prisma_migrations`, fix the cause and re-run `npm run prisma:migrate:deploy`. Do not `migrate resolve --applied` unless the SQL actually completed.

## Connection pooling

Append to `DATABASE_URL` on production:

```
&connection_limit=10&pool_timeout=20&sslmode=disable
```

Use `sslmode=disable` for private EC2 Postgres. Use `sslmode=require` only if you are on RDS with SSL required.

Two PM2 cluster workers × 10 connections ≈ 20. Stay well below Postgres `max_connections`.
