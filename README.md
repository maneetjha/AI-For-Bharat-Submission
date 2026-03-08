# AI Counsellor - AWS AI for Bharat Hackathon

AI Counsellor is an AI-powered study-abroad counselling platform built for the AWS AI for Bharat Hackathon.  
It helps students move from profile setup to shortlist, strategy, documents, and submission readiness with a guided AI workflow.

## Hackathon Scope and Problem

Students planning higher studies abroad face:
- fragmented guidance across many websites and videos
- no unified profile readiness tracking
- weak personalization in university discovery
- poor execution support for application docs and deadlines

AI Counsellor solves this with:
- AI onboarding + counsellor assistance
- recommendation and strategy generation
- application workspace with tasks and documents
- production-ready AWS deployment path

## Core Features

- Secure auth flows (email/password, OTP verification, Google OAuth)
- AI onboarding chat to collect structured student profile data
- Dashboard profile strength + actionable todos
- University discovery (curated, filtered, AI-assisted)
- Shortlist lock/unlock flow and application workspace
- AI-generated strategy and SOP support
- Resume/document upload and retrieval support
- Chat memory + caching for better latency and cost control

## Architecture Overview

- `frontend/`: React + TypeScript single page application (Vite)
- `backend/`: Node.js + Express + TypeScript API
- `backend/prisma/`: Prisma schema and SQL migrations
- `deploy/aws/`: AWS infra/runbook scripts for cutover and deployment

High-level flow:
1. User interacts with React frontend.
2. Frontend calls Express APIs.
3. Backend reads/writes PostgreSQL via Prisma.
4. AI flows use Amazon Bedrock models.
5. Documents are stored in S3.
6. Chat memory and cache are persisted in DynamoDB.

## AWS Services Used (with implementation details)

### 1) Amazon ECS Fargate (Backend Runtime)

- Backend container is built from `backend/Dockerfile`.
- Task definition template: `deploy/aws/ecs-task-definition.json`.
- Deployment script: `deploy/aws/deploy-backend-ecs-direct.sh`.
- Runtime includes:
  - `awsvpc` networking
  - CloudWatch logs (`/ecs/ai-counsellor-backend`)
  - secret injection from AWS Secrets Manager
  - configurable CPU/memory per task

### 2) Amazon ECR (Container Registry)

- Backend images are built and pushed before ECS rollout.
- Script automates:
  - ECR login
  - docker build/tag/push
  - task definition registration
  - ECS service update and stability wait

### 3) Amazon S3 + CloudFront (Frontend + Documents)

- Frontend static assets are deployed to S3 and served through CloudFront.
- Documents bucket is separately provisioned for app uploads/downloads.
- Provisioning helper: `deploy/aws/provision-core-resources.sh`.

### 4) Amazon API Gateway (Public API Edge)

- HTTP API routes `/api/{proxy+}` to backend ALB/ECS integration.
- Handles CORS and throttling for sensitive/expensive routes (chat/search).

### 5) Amazon RDS PostgreSQL (Transactional Data)

- Primary app state: users, profiles, recommendations, tasks, strategies, chat records.
- ORM: Prisma (`backend/prisma/schema.prisma`).
- Migration path:
  - dev migrations via `npm run prisma:migrate`
  - deploy migrations via `npm run deploy:migrate --workspace backend`

### 6) Amazon Bedrock (AI Reasoning)

- AI model calls through AWS SDK Bedrock runtime clients.
- Used for:
  - counsellor chat
  - recommendation generation
  - strategy generation
  - AI search synthesis
- Model IDs are runtime-configurable via Secrets Manager and env variables.

### 7) Amazon DynamoDB (Memory + Cache Layer)

- Two tables provisioned for:
  - chat memory/session context
  - AI cache key/value storage
- Provision script supports PAY_PER_REQUEST capacity.

### 8) AWS Secrets Manager (Secure Configuration)

- Secrets injected directly in ECS task definition.
- Includes DB URL, auth secrets, Bedrock model IDs, OAuth creds, mail provider keys.
- Prevents hardcoding secrets in repository or images.

### 9) Amazon CloudWatch (Observability)

- Container logs stream to CloudWatch Logs.
- Alarm baseline documented in `deploy/aws/cloudwatch-alarms.md`:
  - API 5xx
  - p95 latency for heavy endpoints
  - ECS restarts
  - RDS CPU/connections

## Technical Stack

### Frontend
- React 19
- TypeScript
- Vite
- React Router
- Tailwind CSS

### Backend
- Node.js + Express
- TypeScript
- Prisma ORM
- PostgreSQL
- JWT + Passport (Google OAuth)
- Express Session + Postgres store
- Multer (document uploads)
- PDFKit (PDF generation)

### AI and Integrations
- AWS SDK v3 (`@aws-sdk/client-bedrock-runtime`, `@aws-sdk/client-s3`, `@aws-sdk/client-dynamodb`)
- SendGrid / Gmail SMTP fallback for email workflows

## Repository Structure

```text
project-root/
  frontend/
    src/
  backend/
    src/
    prisma/
  deploy/
    aws/
```

## Local Development

### Prerequisites
- Node.js 18+ (recommended latest LTS)
- npm 9+
- PostgreSQL
- AWS account with Bedrock access (for AI features)

### Install

```bash
npm run install:all
```

### Environment

- Backend env: `backend/.env`
- Frontend env: `frontend/.env` with `VITE_API_URL`
- AWS baseline examples:
  - `backend/.env.aws.example`
  - `frontend/.env.aws.example`
  - `deploy/aws/runtime-env-mapping.md`

### Run

```bash
npm run dev
```

- Frontend: `http://localhost:5173`
- Backend: `http://localhost:5001`
- Health check: `GET /api/health`

## Deployment Assets

Use scripts and runbooks under `deploy/aws/`:
- `provision-core-resources.sh`
- `deploy-backend-ecs-direct.sh`
- `deploy-frontend-s3-cloudfront.sh`
- `run-rds-migrations.sh`
- `demo-runbook.md`
- `direct-cutover-runbook.md`
- `post-cutover-hardening.md`

## Notes for Submission

This repository is prepared for hackathon submission with:
- AWS-native deployment and service integrations
- AI-enabled counselling workflows using Bedrock
- secure secret management and observability baseline
- reproducible scripts for provisioning, deployment, and cutover
