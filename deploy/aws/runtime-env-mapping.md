# Runtime Environment Mapping (AWS Direct Cutover)

This file maps app runtime variables to their source for ECS Fargate and frontend CloudFront builds.

## Backend (ECS Task)

### Plain environment values (`containerDefinitions[].environment`)

- `NODE_ENV=production`
- `PORT=5001`
- `AWS_REGION=<region>`
- `FRONTEND_URL=https://<cloudfront-domain>`
- `BEDROCK_AI_SEARCH_FALLBACK_MODEL_ID=amazon.nova-lite-v1:0`
- `ENABLE_REQUEST_METRICS=false`
- `SESSION_DB_POOL_MAX=3`
- `SESSION_DB_IDLE_TIMEOUT_MS=10000`
- `SESSION_DB_CONN_TIMEOUT_MS=10000`
- `PRISMA_TRANSIENT_RETRY_ATTEMPTS=2`
- `PRISMA_TRANSIENT_RETRY_DELAY_MS=180`
- `DOCUMENT_UPLOAD_MAX_BYTES=8388608`

### Secrets Manager values (`containerDefinitions[].secrets`)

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
- `GMAIL_USER` (optional fallback mail transport)
- `GMAIL_APP_PASSWORD` (optional fallback mail transport)

## Frontend (build-time env)

Set during frontend build/deploy:

- `VITE_API_URL=https://<api-gateway-domain>`

This drives:
- `API_BASE = ${VITE_API_URL}/api`
- `API_ORIGIN = ${VITE_API_URL}`

## Feature-Specific knobs (optional but recommended)

- `CHAT_MAX_OUTPUT_TOKENS`
- `COUNSELLOR_MAX_OUTPUT_TOKENS`
- `ONBOARDING_MAX_OUTPUT_TOKENS`
- `STRATEGY_MAX_OUTPUT_TOKENS`
- `DISCOVER_MAX_OUTPUT_TOKENS`
- `SEARCH_MAX_OUTPUT_TOKENS`
- `CHAT_HISTORY_SUMMARY_THRESHOLD`
- `CHAT_MAX_RECENT_HISTORY`
- `AI_SEARCH_LIVE_WEB_MODE` (`smart|always|off`)
- `SLOW_REQUEST_MS`
