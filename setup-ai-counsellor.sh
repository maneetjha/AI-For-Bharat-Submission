#!/usr/bin/env bash
set -euo pipefail

# ====== CONFIG ======
REGION="us-east-1"
ACCOUNT_ID="055316373867"
DEPLOY_USER="macmaneetlocal"

FRONTEND_BUCKET="ai-counsellor-frontend-055316373867-prod"
DOCS_BUCKET="ai-counsellor-docs-055316373867-prod"
CHAT_TABLE="ai-counsellor-chat-memory-prod"
CACHE_TABLE="ai-counsellor-cache-prod"

ECS_TASK_ROLE="ai-counsellor-backend-task-role"
ECS_EXEC_ROLE="ecsTaskExecutionRole"
# ====================

echo "Using account: ${ACCOUNT_ID}, region: ${REGION}"

cat > /tmp/ai-counsellor-deploy-user-policy.json <<EOF
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "StsRead",
      "Effect": "Allow",
      "Action": ["sts:GetCallerIdentity"],
      "Resource": "*"
    },
    {
      "Sid": "S3CreateAndManage",
      "Effect": "Allow",
      "Action": [
        "s3:CreateBucket",
        "s3:HeadBucket",
        "s3:ListAllMyBuckets",
        "s3:GetBucketLocation",
        "s3:ListBucket",
        "s3:PutBucketPolicy",
        "s3:PutBucketCors",
        "s3:PutBucketWebsite",
        "s3:PutObject",
        "s3:GetObject",
        "s3:DeleteObject"
      ],
      "Resource": [
        "*",
        "arn:aws:s3:::${FRONTEND_BUCKET}",
        "arn:aws:s3:::${FRONTEND_BUCKET}/*",
        "arn:aws:s3:::${DOCS_BUCKET}",
        "arn:aws:s3:::${DOCS_BUCKET}/*"
      ]
    },
    {
      "Sid": "DynamoProvision",
      "Effect": "Allow",
      "Action": [
        "dynamodb:DescribeTable",
        "dynamodb:CreateTable",
        "dynamodb:UpdateTable",
        "dynamodb:TagResource"
      ],
      "Resource": [
        "arn:aws:dynamodb:${REGION}:${ACCOUNT_ID}:table/${CHAT_TABLE}",
        "arn:aws:dynamodb:${REGION}:${ACCOUNT_ID}:table/${CACHE_TABLE}"
      ]
    },
    {
      "Sid": "EcrPush",
      "Effect": "Allow",
      "Action": [
        "ecr:GetAuthorizationToken",
        "ecr:DescribeRepositories",
        "ecr:CreateRepository",
        "ecr:BatchCheckLayerAvailability",
        "ecr:InitiateLayerUpload",
        "ecr:UploadLayerPart",
        "ecr:CompleteLayerUpload",
        "ecr:PutImage"
      ],
      "Resource": "*"
    },
    {
      "Sid": "EcsDeployMigrate",
      "Effect": "Allow",
      "Action": [
        "ecs:RegisterTaskDefinition",
        "ecs:DeregisterTaskDefinition",
        "ecs:DescribeTaskDefinition",
        "ecs:UpdateService",
        "ecs:DescribeServices",
        "ecs:RunTask",
        "ecs:DescribeTasks"
      ],
      "Resource": "*"
    },
    {
      "Sid": "PassRoles",
      "Effect": "Allow",
      "Action": ["iam:PassRole"],
      "Resource": [
        "arn:aws:iam::${ACCOUNT_ID}:role/${ECS_EXEC_ROLE}",
        "arn:aws:iam::${ACCOUNT_ID}:role/${ECS_TASK_ROLE}"
      ]
    },
    {
      "Sid": "CloudFrontOps",
      "Effect": "Allow",
      "Action": [
        "cloudfront:CreateInvalidation",
        "cloudfront:GetDistribution",
        "cloudfront:GetInvalidation"
      ],
      "Resource": "*"
    }
  ]
}
EOF

cat > /tmp/ai-counsellor-ecs-task-role-policy.json <<EOF
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "BedrockRuntime",
      "Effect": "Allow",
      "Action": ["bedrock:Converse", "bedrock:ConverseStream"],
      "Resource": "*"
    },
    {
      "Sid": "DynamoRuntime",
      "Effect": "Allow",
      "Action": ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:DeleteItem"],
      "Resource": [
        "arn:aws:dynamodb:${REGION}:${ACCOUNT_ID}:table/${CHAT_TABLE}",
        "arn:aws:dynamodb:${REGION}:${ACCOUNT_ID}:table/${CACHE_TABLE}"
      ]
    },
    {
      "Sid": "S3DocsRuntime",
      "Effect": "Allow",
      "Action": ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"],
      "Resource": ["arn:aws:s3:::${DOCS_BUCKET}/*"]
    },
    {
      "Sid": "LogsRuntime",
      "Effect": "Allow",
      "Action": ["logs:CreateLogStream", "logs:PutLogEvents"],
      "Resource": "*"
    }
  ]
}
EOF

cat > /tmp/ai-counsellor-ecs-exec-inline-policy.json <<EOF
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "ReadSecrets",
      "Effect": "Allow",
      "Action": ["secretsmanager:GetSecretValue", "kms:Decrypt"],
      "Resource": "*"
    }
  ]
}
EOF

echo "Applying deploy user policy..."
aws iam put-user-policy \
  --user-name "${DEPLOY_USER}" \
  --policy-name "AICounsellorDeployAccess" \
  --policy-document file:///tmp/ai-counsellor-deploy-user-policy.json

echo "Applying ECS task role policy..."
aws iam put-role-policy \
  --role-name "${ECS_TASK_ROLE}" \
  --policy-name "AICounsellorBackendTaskRuntimeAccess" \
  --policy-document file:///tmp/ai-counsellor-ecs-task-role-policy.json

echo "Ensuring execution role has ECS managed policy..."
aws iam attach-role-policy \
  --role-name "${ECS_EXEC_ROLE}" \
  --policy-arn arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy || true

echo "Applying execution role secrets policy..."
aws iam put-role-policy \
  --role-name "${ECS_EXEC_ROLE}" \
  --policy-name "AICounsellorExecutionReadSecrets" \
  --policy-document file:///tmp/ai-counsellor-ecs-exec-inline-policy.json

echo "IAM setup done. Provisioning core resources..."
bash deploy/aws/provision-core-resources.sh \
  "${REGION}" \
  "${FRONTEND_BUCKET}" \
  "${DOCS_BUCKET}" \
  "${CHAT_TABLE}" \
  "${CACHE_TABLE}"

echo "Done."
