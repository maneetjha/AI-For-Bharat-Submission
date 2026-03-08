#!/usr/bin/env bash
set -euo pipefail

# Run Prisma migrations on ECS using current service task definition.
#
# Usage:
#   ./deploy/aws/run-rds-migrations.sh <cluster-name> <task-definition-arn> <subnet-ids-csv> <security-group-ids-csv> <region>
#
# Example:
#   ./deploy/aws/run-rds-migrations.sh ai-counsellor-cluster arn:aws:ecs:... subnet-1,subnet-2 sg-1 us-east-1

CLUSTER="${1:-}"
TASK_DEFINITION="${2:-}"
SUBNETS_CSV="${3:-}"
SECURITY_GROUPS_CSV="${4:-}"
REGION="${5:-us-east-1}"

if [[ -z "${CLUSTER}" || -z "${TASK_DEFINITION}" || -z "${SUBNETS_CSV}" || -z "${SECURITY_GROUPS_CSV}" ]]; then
  echo "Usage: $0 <cluster-name> <task-definition-arn> <subnet-ids-csv> <security-group-ids-csv> <region>"
  exit 1
fi

IFS=',' read -r -a SUBNETS <<< "${SUBNETS_CSV}"
IFS=',' read -r -a SEC_GROUPS <<< "${SECURITY_GROUPS_CSV}"

SUBNET_JSON=$(printf '"%s",' "${SUBNETS[@]}")
SUBNET_JSON="[${SUBNET_JSON%,}]"
SG_JSON=$(printf '"%s",' "${SEC_GROUPS[@]}")
SG_JSON="[${SG_JSON%,}]"

echo "Running Prisma migrate deploy task on ECS..."
TASK_ARN=$(aws ecs run-task \
  --region "${REGION}" \
  --cluster "${CLUSTER}" \
  --launch-type FARGATE \
  --task-definition "${TASK_DEFINITION}" \
  --network-configuration "{\"awsvpcConfiguration\":{\"subnets\":${SUBNET_JSON},\"securityGroups\":${SG_JSON},\"assignPublicIp\":\"DISABLED\"}}" \
  --overrides '{"containerOverrides":[{"name":"backend","command":["sh","-lc","cd backend && npm run deploy:migrate"]}]}' \
  --query 'tasks[0].taskArn' \
  --output text)

if [[ -z "${TASK_ARN}" || "${TASK_ARN}" == "None" ]]; then
  echo "Failed to start migration task."
  exit 1
fi

echo "Migration task started: ${TASK_ARN}"
echo "Waiting for task to stop..."
aws ecs wait tasks-stopped --region "${REGION}" --cluster "${CLUSTER}" --tasks "${TASK_ARN}"

EXIT_CODE=$(aws ecs describe-tasks \
  --region "${REGION}" \
  --cluster "${CLUSTER}" \
  --tasks "${TASK_ARN}" \
  --query 'tasks[0].containers[0].exitCode' \
  --output text)

if [[ "${EXIT_CODE}" != "0" ]]; then
  echo "Migration task failed with exit code ${EXIT_CODE}."
  exit 1
fi

echo "Migrations applied successfully."
