# RDS Migration Checklist (PostgreSQL)

## Goal
Use AWS RDS PostgreSQL as system-of-record for Prisma with a direct cutover path.

## Steps (fresh start)
1. Provision `RDS PostgreSQL` instance.
2. Allow ECS task security group to connect to RDS port `5432`.
3. Create `DATABASE_URL` secret in Secrets Manager:
   - `postgresql://<user>:<password>@<host>:5432/<db>?schema=public`
4. Run Prisma migrations against RDS:
   - Local: `npm run deploy:migrate --workspace backend`
   - ECS one-off task: `./deploy/aws/run-rds-migrations.sh <cluster> <task-definition-arn> <subnet-ids-csv> <sg-ids-csv> <region>`
5. Validate with:
   - `GET /api/health`
   - login + dashboard + chat + strategy flows
6. Cut over ECS service env to RDS `DATABASE_URL`.
7. Keep old DB credentials available for rollback window.

## Optional data copy
If you need data migration from current DB:
- Use `pg_dump` from source and `psql` restore to RDS.
- Verify row counts for: `User`, `Profile`, `ChatMessage`, `UniversityRecommendation`, `ApplicationTask`.

## Rollback
- Keep prior `DATABASE_URL` secret version.
- Re-deploy ECS task revision with previous secret if critical issue appears.
