# Hackathon Demo Runbook

## Scenario 1: Guided onboarding + AI counselling
1. Login/signup.
2. Fill onboarding via AI prompts.
3. Ask counsellor for university guidance.
4. Show fast streamed response and suggested actions.

## Scenario 2: Discover + AI search + shortlist
1. Open Discover page.
2. Run AI search query.
3. Add a recommendation to shortlist.
4. Show that state persists in backend.

## Scenario 3: Strategy workspace + SOP export
1. Lock a university.
2. Generate strategy/tasks.
3. Draft SOP with AI.
4. Save SOP as PDF and open via API (S3-backed storage if configured).

## Monitoring slide (proof of production readiness)
- CloudWatch logs screenshot
- Alarm configuration screenshot
- ECS service overview screenshot
- Bedrock model invocation evidence (app logs/metrics)

## Fallback plan
- If Bedrock throttle/latency spikes: use fallback model ID.
- If S3 read fails: local fallback remains available for SOP endpoint.
