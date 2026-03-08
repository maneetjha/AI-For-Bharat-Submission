# Direct Cutover Runbook

This runbook is for fast-switching traffic from old hosting to AWS.

## 1. Pre-cutover gate (must pass)

- ECS backend deployment completed and service stable.
- `GET /api/health` returns:
  - `status: ok`
  - `awsS3DocsEnabled: true`
  - `awsDynamoEnabled: true`
- Prisma migrations applied to fresh RDS.
- Critical secrets present in Secrets Manager and loaded by ECS task.

## 2. Execute cutover

1. Build/deploy frontend to S3 + CloudFront.
2. Set frontend `VITE_API_URL` to API Gateway domain.
3. Invalidate CloudFront distribution.
4. Confirm live traffic reaches AWS backend.

## 3. Immediate smoke tests

- Auth login/signup and Google OAuth redirect path.
- Shortlist lock/unlock.
- Strategy generation and refresh.
- Application Hub:
  - workspace load
  - SOP save + PDF save
  - Resume save + PDF save
  - Checklist save
- Documents vault:
  - upload, list, rename, retag, download, delete

## 4. Rollback trigger rules

Rollback immediately if any of these occurs for >5 minutes:

- API 5xx sustained spike.
- Login/auth callbacks consistently fail.
- Strategy/Application Hub unusable for most requests.
- Document vault upload/download failures are widespread.

Rollback action:

1. Revert frontend API endpoint to previous backend.
2. Invalidate CloudFront.
3. Re-deploy previous backend task revision if needed.
