# API Contracts Baseline (Migration Freeze)

This file freezes the externally visible response envelope for the highest-traffic APIs before AWS migration. During migration, keep these shapes backward-compatible.

## `GET /api/health`
- `200`: `{ status: string, message: string, googleRedirectUri?: string }`

## `POST /api/chat`
Request:
- `{ message: string, history?: Array<{ role: "user"|"assistant"|"model", content: string }>, persona?: string }`

Response:
- `200`: `{ reply: string, thoughtProcess?: string, followUp?: string, followUpPrompt?: string, groundingMetadata?: unknown, suggestedActions: object, shortlistNeedsConfirmation?: Array<object> }`
- `401`: `{ message: "Unauthorized" }`
- `403`: `{ message: string, redirectTo?: string }`
- `429`: `{ message: string }`
- `500`: `{ message: string, error?: string }`

## `POST /api/chat/stream`
Response is SSE:
- `event: token` -> `{ text: string }`
- `event: done` -> `{ reply: string, thoughtProcess?: string, followUp?: string, followUpPrompt?: string, groundingMetadata?: unknown, suggestedActions?: object }`
- `event: error` -> `{ message: string }`

## `GET /api/universities/recommended`
- `200`: `{ universities: Array<object> }`
- `401|404|500`: `{ message: string, error?: string }`

## `POST /api/universities/ai-search`
Request:
- `{ query: string }`
Response:
- `200`: `{ universities: Array<object>, citations?: object }`
- `401|500`: `{ message: string }`

## `GET /api/strategy/:universityId/strategy`
- `200`: `{ strategy: string, requiredDocuments: Array<string>, timeline: Array<object>, aiGuidance: object, cached: boolean }`
- `401|403|500`: `{ message: string }`

## `POST /api/strategy/sop/save-pdf`
Request:
- `{ draft: string, universityName?: string, universityId?: string }`
Response:
- `200`: `{ success: true, viewUrl: string }`
- `400|401|500`: `{ message: string, error?: string }`

## Non-breaking rule during migration
- Keep top-level keys stable for all routes above.
- Additive fields are allowed; destructive removals/renames are not.
- Preserve status code semantics where currently used by frontend.
