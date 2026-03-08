# Post-Cutover Hardening Checklist

## CloudWatch monitoring (first 24 hours)

- ECS service:
  - running task count stable
  - restart/crash loops absent
- ALB/API:
  - 5xx error rate
  - p95 latency on `/api/chat`, `/api/universities/ai-search`, `/api/strategy/*`
- RDS:
  - CPU
  - active connections
  - freeable memory
  - storage/IO spikes

## Database error watchlist

Look for:

- `P2024` (connection pool timeout)
- `P2028` (transaction context invalid)
- `server has closed the connection`

If present:

1. Increase ECS task count before increasing DB pool.
2. Keep `SESSION_DB_POOL_MAX` low (default 3).
3. Tune:
   - `PRISMA_TRANSIENT_RETRY_ATTEMPTS`
   - `PRISMA_TRANSIENT_RETRY_DELAY_MS`
4. Validate no long-running transactions in application routes.

## Storage/cache verification

- S3-backed document operations succeed end-to-end.
- DynamoDB-backed cache/memory writes are visible in table metrics.
- No persistent fallback to local document storage paths in production logs.

## Stability exit criteria

- 24h without critical auth failure.
- 24h without sustained API 5xx spikes.
- Application Hub and Documents Vault success rate acceptable in user testing.
