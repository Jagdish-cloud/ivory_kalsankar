# AWS configuration

Nothing in this repository creates AWS resources. Use this as a checklist for the live stack.

Region: **ap-south-2** (Hyderabad).

Live hostname: `https://houseofkalsankar.com` (Let’s Encrypt on Nginx). CloudFront is not in the live path.

## Network

- VPC with a public subnet (API EC2) and a private subnet (PostgreSQL EC2).
- Security groups:
  - **Internet → API EC2:** TCP 80 and 443.
  - **API EC2 → DB EC2:** TCP 5432 from the API security group only.
  - **DB EC2:** no public Postgres.
- API EC2: Amazon Linux 2023, Node.js 20, Nginx, PM2 (`npm i -g pm2`). Project path: `/home/ec2-user/ivory_kalsankar`.
- DB EC2: PostgreSQL 16. App role `ivoryapp`. From the API host, `DATABASE_URL` uses the private IP `10.0.143.204` and `sslmode=disable`.

`DATABASE_URL` example (placeholder values):

```
postgresql://ivoryapp:PASSWORD@10.0.143.204:5432/ivory_lace?schema=public&connection_limit=10&pool_timeout=20&sslmode=disable
```

`max_connections`: leave headroom. Two PM2 instances × `connection_limit=10` ≈ 20 app connections, plus migrations and admin.

## S3 — documents (private)

- Bucket: `inventory-billing-prod-documents-2026`
- Region: `ap-south-2`
- Block all public access: **on**
- Versioning: **on**
- Default encryption: SSE-S3 (AES-256) or SSE-KMS
- Attach `deploy/iam-s3-policy.json.example` to the **EC2 instance role**
- Do not put `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` on the instance

The SDK uses the default provider chain (instance role on EC2, `aws configure` locally). The API detects the bucket region if `AWS_REGION` is wrong, but the env file should still say `ap-south-2`.

## Frontend hosting

Nginx on the API EC2 serves `/var/www/ivory-lace` and proxies `/api/` to `127.0.0.1:4100`. SPA fallback is `try_files $uri $uri/ /index.html`. Example: `deploy/nginx.conf.example`.

`APP_PUBLIC_URL` and `CORS_ORIGIN` must be `https://houseofkalsankar.com`. Invoice QR codes use `APP_PUBLIC_URL`. Camera capture requires HTTPS.

## IAM role (EC2)

Minimum:

- The S3 document policy in `deploy/iam-s3-policy.json.example`
- Optional: `cloudwatch:PutLogEvents` if you use the CloudWatch agent

No console users need application AWS keys.

## CloudWatch

PM2 writes JSON logs to stdout and `logs/api-*.log`. Install the CloudWatch agent (or pipe journald) with a log group such as `/ivory-lace/api`. The app does not call CloudWatch APIs directly.

## SMTP

The app still uses SMTP (Gmail App Password or another provider). AWS SES is not wired in. Keep `SMTP_*` on the EC2 env file.
