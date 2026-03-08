#!/usr/bin/env bash
set -euo pipefail

# Usage:
# ./deploy/aws/deploy-frontend-s3-cloudfront.sh <bucket-name> <cloudfront-distribution-id>

BUCKET_NAME="${1:-}"
DISTRIBUTION_ID="${2:-}"

if [[ -z "$BUCKET_NAME" ]]; then
  echo "Bucket name is required."
  exit 1
fi

# Resolve VITE_API_URL in this order:
# 1) already-exported env var
# 2) frontend/.env.aws
# 3) frontend/.env.production
if [[ -z "${VITE_API_URL:-}" ]]; then
  if [[ -f "frontend/.env.aws" ]]; then
    VITE_API_URL=$(awk -F= '/^VITE_API_URL=/{print $2}' frontend/.env.aws | tail -n1 | tr -d '\r')
  elif [[ -f "frontend/.env.production" ]]; then
    VITE_API_URL=$(awk -F= '/^VITE_API_URL=/{print $2}' frontend/.env.production | tail -n1 | tr -d '\r')
  fi
fi

if [[ -z "${VITE_API_URL:-}" ]]; then
  echo "VITE_API_URL is not set. Export it or add it to frontend/.env.aws."
  exit 1
fi

if [[ "${VITE_API_URL}" == "http://localhost:5001" || "${VITE_API_URL}" == "http://localhost:5001/" ]]; then
  echo "Refusing to build with localhost API URL for deployment."
  echo "Set VITE_API_URL to your deployed backend origin."
  exit 1
fi

echo "Using VITE_API_URL=${VITE_API_URL}"
echo "Building frontend..."
VITE_API_URL="${VITE_API_URL}" npm run build --workspace frontend

echo "Syncing frontend build to s3://${BUCKET_NAME}..."
aws s3 sync "frontend/dist" "s3://${BUCKET_NAME}" --delete

if [[ -n "$DISTRIBUTION_ID" ]]; then
  echo "Invalidating CloudFront cache for distribution ${DISTRIBUTION_ID}..."
  aws cloudfront create-invalidation --distribution-id "$DISTRIBUTION_ID" --paths "/*"
fi

echo "Frontend deployment completed."
