# IAM + Secrets Checklist

## Secrets Manager (ECS task `secrets`)
Store and reference these secret keys:

- `DATABASE_URL`
- `JWT_SECRET`
- `SESSION_SECRET`
- `BEDROCK_MODEL_ID`
- `BEDROCK_FALLBACK_MODEL_ID`
- `BEDROCK_AI_SEARCH_MODEL_ID`
- `BEDROCK_DISCOVER_MODEL_ID`
- `S3_DOCS_BUCKET`
- `DYNAMODB_CHAT_MEMORY_TABLE`
- `DYNAMODB_CACHE_TABLE`
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `GOOGLE_CALLBACK_URL`
- `SENDGRID_API_KEY`
- `SENDGRID_FROM`
- `SENDGRID_REPLY_TO`
- `GMAIL_USER` (optional fallback mail sender)
- `GMAIL_APP_PASSWORD` (optional fallback mail sender)

## ECS non-secret environment values
Set these as plain ECS environment values (not Secrets Manager):

- `NODE_ENV=production`
- `PORT=5001`
- `AWS_REGION=<region>`
- `FRONTEND_URL=https://<cloudfront-domain>`
- `ENABLE_REQUEST_METRICS=false`
- `DOCUMENT_UPLOAD_MAX_BYTES=8388608`
- `SESSION_DB_POOL_MAX=3`
- `SESSION_DB_IDLE_TIMEOUT_MS=10000`
- `SESSION_DB_CONN_TIMEOUT_MS=10000`
- `PRISMA_TRANSIENT_RETRY_ATTEMPTS=2`
- `PRISMA_TRANSIENT_RETRY_DELAY_MS=180`

## ECS Task Role (minimum required)
- `bedrock:Converse`
- `bedrock:ConverseStream`
- `dynamodb:GetItem`
- `dynamodb:PutItem`
- `dynamodb:DeleteItem`
- `s3:PutObject`
- `s3:GetObject`
- `s3:DeleteObject`
- `secretsmanager:GetSecretValue`
- `logs:CreateLogStream`
- `logs:PutLogEvents`

Scope these permissions to exact resource ARNs for production.
