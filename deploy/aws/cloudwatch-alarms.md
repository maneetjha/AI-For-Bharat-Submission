# CloudWatch Alarms Setup

Create these alarms before demo day:

## API health
- `Api5xxHigh`
  - Metric: API Gateway `5XXError`
  - Threshold: `>= 5` in `5 minutes`
- `ApiLatencyP95High`
  - Metric: API Gateway `Latency` p95
  - Threshold: `>= 6000 ms` in `5 minutes`

## ECS health
- `EcsCpuHigh`
  - Metric: ECS service `CPUUtilization`
  - Threshold: `>= 75%` for `10 minutes`
- `EcsMemoryHigh`
  - Metric: ECS service `MemoryUtilization`
  - Threshold: `>= 80%` for `10 minutes`

## Bedrock and app errors
- Log metric filter on `/ecs/ai-counsellor-backend`:
  - Pattern: `"Chat error:" OR "[Chat stream] Error:" OR "Error generating"`
- Alarm: `AppErrorsHigh`
  - Threshold: `>= 10` in `5 minutes`

## RDS health
- `RdsCpuHigh`
  - Threshold: `>= 80%` for `10 minutes`
- `RdsConnectionsHigh`
  - Threshold: use 70% of max connection capacity
