#!/usr/bin/env bash
set -euo pipefail

# Provision baseline AWS resources for direct cutover.
#
# Usage:
#   ./deploy/aws/provision-core-resources.sh \
#     <region> <frontend-bucket> <docs-bucket> <chat-memory-table> <cache-table>

REGION="${1:-}"
FRONTEND_BUCKET="${2:-}"
DOCS_BUCKET="${3:-}"
CHAT_MEMORY_TABLE="${4:-}"
CACHE_TABLE="${5:-}"

if [[ -z "${REGION}" || -z "${FRONTEND_BUCKET}" || -z "${DOCS_BUCKET}" || -z "${CHAT_MEMORY_TABLE}" || -z "${CACHE_TABLE}" ]]; then
  echo "Usage: $0 <region> <frontend-bucket> <docs-bucket> <chat-memory-table> <cache-table>"
  exit 1
fi

echo "Using AWS region: ${REGION}"

create_bucket() {
  local bucket="$1"
  if aws s3api head-bucket --bucket "${bucket}" 2>/dev/null; then
    echo "S3 bucket exists: ${bucket}"
    return
  fi

  if [[ "${REGION}" == "us-east-1" ]]; then
    aws s3api create-bucket --bucket "${bucket}" >/dev/null
  else
    aws s3api create-bucket \
      --bucket "${bucket}" \
      --create-bucket-configuration LocationConstraint="${REGION}" >/dev/null
  fi
  echo "Created S3 bucket: ${bucket}"
}

create_table_if_missing() {
  local table="$1"
  local key="$2"
  if aws dynamodb describe-table --table-name "${table}" --region "${REGION}" >/dev/null 2>&1; then
    echo "DynamoDB table exists: ${table}"
    return
  fi

  aws dynamodb create-table \
    --table-name "${table}" \
    --attribute-definitions "AttributeName=${key},AttributeType=S" \
    --key-schema "AttributeName=${key},KeyType=HASH" \
    --billing-mode PAY_PER_REQUEST \
    --region "${REGION}" >/dev/null
  echo "Created DynamoDB table: ${table}"
}

echo "Provisioning S3 buckets..."
create_bucket "${FRONTEND_BUCKET}"
create_bucket "${DOCS_BUCKET}"

echo "Provisioning DynamoDB tables..."
create_table_if_missing "${CHAT_MEMORY_TABLE}" "sessionId"
create_table_if_missing "${CACHE_TABLE}" "cacheKey"

echo "Core AWS resources are ready."
