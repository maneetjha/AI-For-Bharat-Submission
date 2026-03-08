# Performance Tuning Checklist

## App-level knobs
- `CHAT_MAX_OUTPUT_TOKENS` (default `1400`)
- `SEARCH_MAX_OUTPUT_TOKENS` (default `900`)
- `CHAT_HISTORY_SUMMARY_THRESHOLD` (default `6`)
- `CHAT_MAX_RECENT_HISTORY` (default `4`)
- `ONBOARDING_MAX_OUTPUT_TOKENS` (default `1200`)
- `DISCOVER_MAX_OUTPUT_TOKENS` (default `1600`)
- `STRATEGY_MAX_OUTPUT_TOKENS` (default `1800`)

## ECS autoscaling recommendations
- Min tasks: `2`
- Max tasks: `8` (increase before finals/demo traffic)
- Target tracking:
  - CPU target: `55%`
  - Memory target: `65%`
  - ALB request count per target: `250`
- Scale-out cooldown: `60s`
- Scale-in cooldown: `180s`

## API throttling
- API Gateway route limits:
  - `/api/chat`: burst `20`, rate `10 rps`
  - `/api/chat/stream`: burst `10`, rate `5 rps`

## Cache
- `PromptResponseCache` TTL: `300s`
- `ChatSessionMemory` TTL: `3600s`

## Validation targets
- p50 chat first token < `1.8s`
- p95 full reply < `7s`
- error rate < `1%` under expected concurrent load
