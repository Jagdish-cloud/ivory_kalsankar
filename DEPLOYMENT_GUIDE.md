# Deployment guide

This is the runbook for the live stack:

- Public site: `https://houseofkalsankar.com` (Let’s Encrypt on Nginx)
- App host: EC2 API server, project at `/home/ec2-user/ivory_kalsankar`
- SPA files: `/var/www/ivory-lace`
- API: PM2 `ivory-lace-api`, cwd `backend`, port `4100`
- Database: PostgreSQL on the private DB EC2 (`10.0.143.204`)
- Documents: private S3 bucket in `ap-south-2`, EC2 instance role (no access keys)

CloudFront is not used. Nginx serves the SPA and proxies `/api/` to `127.0.0.1:4100`.

Do not run these against AWS from a developer laptop. SSH to the API EC2.

## 0. Before you touch the server

On your laptop, commit and push the release. The EC2 copy is updated with `git pull`. Uncommitted local files never reach production.

```bash
git status
git add -A
git commit -m "Release employees, attendance, promotions, expenses, close-day, walkouts, instant add"
git push origin main
```

Do not commit `.env`, `.env.production`, or `backend/.env`.

## 1. Backup the database

On the **database** EC2 (PostgreSQL), as a user that can read the DB:

```bash
pg_dump -h 127.0.0.1 -U ivoryapp -d ivory_lace -Fc -f /tmp/ivory_lace_$(date +%F).dump
ls -lh /tmp/ivory_lace_*.dump
```

Keep that file until the new release is confirmed. Details: [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md).

## 2. Pull the code on the API EC2

```bash
cd /home/ec2-user/ivory_kalsankar
git fetch origin
git status
git pull origin main
```

If `git pull` refuses because of local edits, stop and inspect `git status`. Do not `reset --hard` unless you intend to discard server-only file changes. Never overwrite `backend/.env.production`.

## 3. Backend install, migrate, backfill, build

Prisma CLI does **not** load `.env.production` by itself. Use the npm script, which does.

```bash
cd /home/ec2-user/ivory_kalsankar/backend
npm ci
NODE_ENV=production npm run prisma:migrate:deploy
npx prisma generate
NODE_ENV=production npm run backfill:employees
npm run build
```

`npm ci` (full, including devDependencies) is required because `prisma`, `typescript`, and `ts-node` are devDependencies. Do not use `npm ci --omit=dev` on this host.

Confirm the pending migrations applied:

```bash
NODE_ENV=production npx prisma migrate status
```

Expected: database is up to date. The new migrations are:

- `20261120000000_verification_tables`
- `20261121000000_document_entity_types`
- `20261121000100_employees_billing_expenses_walkouts`
- `20261222000000_promotion_chain_instant_add`

They are additive. If migrate fails, do **not** drop tables. Fix the error and re-run `NODE_ENV=production npm run prisma:migrate:deploy`. The SQL is written so a retry can succeed after a partial failure.

`backfill:employees` creates an EMP code for every existing MANAGER / CASHIER login that has none. Safe to re-run.

Do **not** run `prisma migrate dev`, `prisma db push`, or `prisma db seed` on production.

Details: [DATABASE_MIGRATION.md](DATABASE_MIGRATION.md).

## 4. Production env (only if a value is missing)

```bash
cd /home/ec2-user/ivory_kalsankar/backend
# Inspect names only — do not paste secrets into chat
grep -E '^(NODE_ENV|PORT|CORS_ORIGIN|APP_PUBLIC_URL|AWS_REGION|S3_BUCKET|EOD_CRON|CRON_TZ)=' .env.production
```

Required live values:

| Name | Live value |
|---|---|
| `NODE_ENV` | `production` |
| `CORS_ORIGIN` | `https://houseofkalsankar.com` |
| `APP_PUBLIC_URL` | `https://houseofkalsankar.com` |
| `AWS_REGION` | `ap-south-2` |
| `S3_BUCKET` | `inventory-billing-prod-documents-2026` |
| `DATABASE_URL` | host `10.0.143.204`, user `ivoryapp`, `sslmode=disable`, `connection_limit=10` |
| `EOD_CRON` | `30 22 * * *` (optional; this is the default) |
| `CRON_TZ` | `Asia/Kolkata` |

If `www.houseofkalsankar.com` is also used, set:

```
CORS_ORIGIN="https://houseofkalsankar.com,https://www.houseofkalsankar.com"
```

See [ENVIRONMENT_VARIABLES.md](ENVIRONMENT_VARIABLES.md). Never commit the filled file.

## 5. Reload the API

From the repository root:

```bash
cd /home/ec2-user/ivory_kalsankar
mkdir -p logs
pm2 reload ivory-lace-api
```

If the process is not running yet:

```bash
pm2 start deploy/ecosystem.config.cjs
pm2 save
```

If reload hangs:

```bash
pm2 restart ivory-lace-api
```

Logs:

```bash
pm2 logs ivory-lace-api --lines 80
```

## 6. Frontend publish

On the API EC2:

```bash
cd /home/ec2-user/ivory_kalsankar/frontend
# VITE_API_BASE_URL must stay /api
grep VITE_API_BASE_URL .env.production
npm ci
npm run build
sudo mkdir -p /var/www/ivory-lace
sudo rsync -a --delete dist/ /var/www/ivory-lace/
```

Hard-refresh the browser after publish (`Ctrl+F5`). Hashed `/assets` files change on every build.

## 7. Nginx

The live config must keep:

- `proxy_pass http://127.0.0.1:4100` for `/api/`
- SPA `try_files $uri $uri/ /index.html`
- `Permissions-Policy: camera=(self)` so barcode / SKU camera works on HTTPS

Example: `deploy/nginx.conf.example`. After Certbot, the 443 server is the one browsers use. Test and reload:

```bash
sudo nginx -t && sudo systemctl reload nginx
```

## 8. Health check

```bash
curl -sS http://127.0.0.1:4100/api/health
curl -sS https://houseofkalsankar.com/api/health
```

Expected JSON:

```json
{ "status": "ok", "db": "up", "s3": "ok", "uptime": 12, "timestamp": "..." }
```

- HTTP **200** if the database is up (`status` may be `degraded` if S3 fails).
- HTTP **503** if PostgreSQL is down (`db: "down"`).

If `db` is `down`, from the API EC2 check that Postgres on the DB host accepts TCP 5432:

```bash
timeout 5 bash -c 'cat < /dev/null > /dev/tcp/10.0.143.204/5432' && echo "DB port open"
```

Then confirm `DATABASE_URL` in `backend/.env.production` points at `10.0.143.204`, not the old RDS hostname.

## 9. After deploy — click through

1. Sign in at `https://houseofkalsankar.com`
2. Inventory, billing, returns, transfers still work
3. Instant Add (`/inventory/instant-add`) creates a SKU
4. Employees list and ID scan on the bill
5. Attendance scan
6. Promotions apply on a bill for the current brand
7. Record an expense; Close Day preview
8. Walkout register
9. Camera on Add SKU / Instant Add / barcode (HTTPS + allow camera)
10. Super admin: Settings > Email recipients — tick **Day-end report**
11. Super admin: Promotions, Expenses > Categories & limit (manager approval limit, default 5000)

Expense report Excel files go to S3. If S3 is unavailable the day still closes and the email still goes out.

Automatic end-of-day close runs at 10:30 pm `Asia/Kolkata` for any branch not closed manually. PM2 cluster mode runs the scheduler on instance `0` only.

## 10. Restart and recovery

| Event | Action |
|---|---|
| API process crash | PM2 restarts automatically |
| Deploy new backend | `npm run build` then `pm2 reload ivory-lace-api` |
| Database unreachable | Fix SG / Postgres listen / `DATABASE_URL`; if health stays 503, `pm2 reload ivory-lace-api` |
| Host reboot | `pm2 startup` + `pm2 save` bring the process back |
| Bad release | Restore the dump from step 1, restore previous `backend/dist` and `/var/www/ivory-lace`, then `pm2 reload` |

Graceful shutdown: SIGINT/SIGTERM stop the cron, close HTTP, disconnect Prisma (about 10 seconds).
