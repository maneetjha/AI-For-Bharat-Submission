import { GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { createHash } from 'crypto';
import { getDynamoDocumentClient } from './awsClients.js';

const cacheTable = process.env.DYNAMODB_CACHE_TABLE || '';
const memoryTable = process.env.DYNAMODB_CHAT_MEMORY_TABLE || '';

type CacheRecord<T> = {
  pk: string;
  data: T;
  expiresAt: number;
};

const isEnabled = () => Boolean(cacheTable || memoryTable);

export function dynamoEnabled(): boolean {
  return isEnabled();
}

export function hashKey(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

export async function getCachedJson<T>(key: string): Promise<T | null> {
  if (!cacheTable) return null;
  try {
    const client = getDynamoDocumentClient();
    const out = await client.send(new GetCommand({
      TableName: cacheTable,
      Key: { pk: key },
      ConsistentRead: false,
    }));
    const item = out.Item as CacheRecord<T> | undefined;
    if (!item || !item.data) return null;
    if (item.expiresAt && item.expiresAt < Math.floor(Date.now() / 1000)) return null;
    return item.data;
  } catch (error) {
    console.warn('Dynamo cache read failed:', (error as Error).message);
    return null;
  }
}

export async function setCachedJson<T>(key: string, data: T, ttlSeconds: number): Promise<void> {
  if (!cacheTable) return;
  try {
    const client = getDynamoDocumentClient();
    await client.send(new PutCommand({
      TableName: cacheTable,
      Item: {
        pk: key,
        data,
        expiresAt: Math.floor(Date.now() / 1000) + ttlSeconds,
      },
    }));
  } catch (error) {
    console.warn('Dynamo cache write failed:', (error as Error).message);
  }
}

export async function getSessionMemory<T>(userId: string): Promise<T | null> {
  if (!memoryTable) return null;
  try {
    const client = getDynamoDocumentClient();
    const out = await client.send(new GetCommand({
      TableName: memoryTable,
      Key: { pk: `user#${userId}` },
    }));
    const item = out.Item as CacheRecord<T> | undefined;
    if (!item?.data) return null;
    if (item.expiresAt && item.expiresAt < Math.floor(Date.now() / 1000)) return null;
    return item.data;
  } catch (error) {
    console.warn('Dynamo session read failed:', (error as Error).message);
    return null;
  }
}

export async function setSessionMemory<T>(userId: string, data: T, ttlSeconds: number): Promise<void> {
  if (!memoryTable) return;
  try {
    const client = getDynamoDocumentClient();
    await client.send(new PutCommand({
      TableName: memoryTable,
      Item: {
        pk: `user#${userId}`,
        data,
        expiresAt: Math.floor(Date.now() / 1000) + ttlSeconds,
      },
    }));
  } catch (error) {
    console.warn('Dynamo session write failed:', (error as Error).message);
  }
}
