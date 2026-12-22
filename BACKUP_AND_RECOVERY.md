# Backup and recovery

## PostgreSQL (DB EC2)

- Keep automated dumps of `ivory_lace`. Retain at least 7 days.
- Take a **manual dump** before every `prisma migrate deploy` on production.
- Restore onto a replacement database, update `DATABASE_URL` on the API host, `pm2 reload ivory-lace-api`.

On the **database** EC2 (connect locally; do not use the DB host's private IP from itself in `pg_hba`):

```bash
pg_dump -h 127.0.0.1 -U ivoryapp -d ivory_lace -Fc -f /tmp/ivory_lace_$(date +%F).dump
```

Restore (destructive — replacement database only):

```bash
pg_restore -h 127.0.0.1 -U ivoryapp -d ivory_lace --clean --if-exists /tmp/ivory_lace_YYYY-MM-DD.dump
```

`--clean` is destructive. Use it only on a replacement database.

Copy the dump off the instance (S3 or your admin machine). Never commit dump files.

## S3 documents

- Turn **versioning** on for `inventory-billing-prod-documents-2026`.
- Optional: lifecycle rule to expire noncurrent versions after 90 days.
- Metadata lives in PostgreSQL (`Document`). Restoring the database without S3 (or the reverse) leaves orphan files or dead rows. Restore both to the same point when possible.

Download a single object for support (authorized machine):

```bash
aws s3 cp s3://inventory-billing-prod-documents-2026/documents/shops/... ./file --region ap-south-2
```

## Application host

- Keep `backend/.env.production` in a secrets manager or encrypted volume, not only on the instance.
- After EC2 replacement: install Node 20, Nginx, PM2; copy env; `npm ci`; `npx prisma generate`; `npm run build`; publish `frontend/dist` to `/var/www/ivory-lace`; `pm2 start deploy/ecosystem.config.cjs`.
- `prisma`, `typescript`, and `ts-node` are devDependencies. Use full `npm ci` on the API host.

## Recovery order

1. Restore PostgreSQL (or confirm it is healthy): `curl /api/health` → `db: "up"`
2. Confirm instance role can `HeadBucket` the documents bucket (`s3` in health)
3. `pm2 reload ivory-lace-api`
4. Republish `/var/www/ivory-lace` if the SPA was also rolled back
