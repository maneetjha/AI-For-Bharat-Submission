#!/usr/bin/env bash
set -euo pipefail

# Direct backend deployment for ECS Fargate cutover.
#
# Usage:
#   ./deploy/aws/deploy-backend-ecs-direct.sh \
#     <aws-region> <account-id> <cluster-name> <service-name> [image-tag]
#
# Example:
#   ./deploy/aws/deploy-backend-ecs-direct.sh us-east-1 123456789012 ai-counsellor-cluster ai-counsellor-backend v1

AWS_REGION="${1:-}"
ACCOUNT_ID="${2:-}"
CLUSTER_NAME="${3:-}"
SERVICE_NAME="${4:-}"
IMAGE_TAG="${5:-latest}"

if [[ -z "${AWS_REGION}" || -z "${ACCOUNT_ID}" || -z "${CLUSTER_NAME}" || -z "${SERVICE_NAME}" ]]; then
  echo "Usage: $0 <aws-region> <account-id> <cluster-name> <service-name> [image-tag]"
  exit 1
fi

ECR_REPO="ai-counsellor-backend"
ECR_URI="${ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/${ECR_REPO}"
IMAGE_URI="${ECR_URI}:${IMAGE_TAG}"
export IMAGE_URI
TASK_DEF_TEMPLATE="deploy/aws/ecs-task-definition.json"
TASK_DEF_RENDERED="/tmp/ai-counsellor-ecs-task-definition.rendered.json"

echo "1) Logging into ECR..."
aws ecr get-login-password --region "${AWS_REGION}" | docker login --username AWS --password-stdin "${ECR_URI}"

echo "2) Building backend image..."
docker build -t "${ECR_REPO}:${IMAGE_TAG}" ./backend
docker tag "${ECR_REPO}:${IMAGE_TAG}" "${IMAGE_URI}"

echo "3) Pushing image to ECR..."
docker push "${IMAGE_URI}"

echo "4) Rendering ECS task definition..."
sed \
  -e "s#<ACCOUNT_ID>#${ACCOUNT_ID}#g" \
  -e "s#<REGION>#${AWS_REGION}#g" \
  "${TASK_DEF_TEMPLATE}" > "${TASK_DEF_RENDERED}"

echo "5) Updating image tag in rendered task definition..."
python3 - <<'PY'
import json, os
path = "/tmp/ai-counsellor-ecs-task-definition.rendered.json"
image = os.environ["IMAGE_URI"]
with open(path, "r", encoding="utf-8") as f:
    data = json.load(f)
data["containerDefinitions"][0]["image"] = image
with open(path, "w", encoding="utf-8") as f:
    json.dump(data, f, indent=2)
PY

echo "6) Registering ECS task definition..."
TASK_DEF_ARN=$(aws ecs register-task-definition \
  --cli-input-json "file://${TASK_DEF_RENDERED}" \
  --query "taskDefinition.taskDefinitionArn" \
  --output text)

echo "Registered task definition: ${TASK_DEF_ARN}"

echo "7) Triggering ECS service rollout..."
aws ecs update-service \
  --cluster "${CLUSTER_NAME}" \
  --service "${SERVICE_NAME}" \
  --task-definition "${TASK_DEF_ARN}" \
  --force-new-deployment >/dev/null

echo "8) Waiting for service stability..."
aws ecs wait services-stable --cluster "${CLUSTER_NAME}" --services "${SERVICE_NAME}"

echo "Backend deployment completed."
echo "Next: run migration one-off task (see deploy/aws/rds-migration-checklist.md)."
