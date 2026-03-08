import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { S3Client } from '@aws-sdk/client-s3';

const region = process.env.AWS_REGION || 'us-east-1';

let bedrockClient: BedrockRuntimeClient | null = null;
let dynamoDocClient: DynamoDBDocumentClient | null = null;
let s3Client: S3Client | null = null;

export function getBedrockRuntimeClient(): BedrockRuntimeClient {
  if (!bedrockClient) {
    bedrockClient = new BedrockRuntimeClient({ region });
  }
  return bedrockClient;
}

export function getDynamoDocumentClient(): DynamoDBDocumentClient {
  if (!dynamoDocClient) {
    const raw = new DynamoDBClient({ region });
    dynamoDocClient = DynamoDBDocumentClient.from(raw, {
      marshallOptions: { removeUndefinedValues: true },
    });
  }
  return dynamoDocClient;
}

export function getS3Client(): S3Client {
  if (!s3Client) {
    s3Client = new S3Client({ region });
  }
  return s3Client;
}
