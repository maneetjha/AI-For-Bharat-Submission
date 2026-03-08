# DynamoDB Tables (Chat Performance Layer)

## `ChatSessionMemory`
- Partition key: `pk` (string) - format: `user#<userId>`
- TTL attribute: `expiresAt` (number, epoch seconds)
- Value payload: `data` (map, condensed memory/session fields)

## `PromptResponseCache`
- Partition key: `pk` (string) - SHA256 hash from prompt/profile key
- TTL attribute: `expiresAt` (number, epoch seconds)
- Value payload: `data` (map/list, cached API response)

## Environment variables
- `DYNAMODB_CHAT_MEMORY_TABLE=ChatSessionMemory`
- `DYNAMODB_CACHE_TABLE=PromptResponseCache`
- `AWS_REGION=<your-region>`

## Why both tables
- Session memory accelerates repeat chat turns with low-latency context fetches.
- Prompt cache avoids repeated expensive LLM calls for identical queries.
