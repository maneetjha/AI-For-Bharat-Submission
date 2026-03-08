import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { getS3Client } from './awsClients.js';

const bucket = process.env.S3_DOCS_BUCKET || '';

export function s3DocsEnabled(): boolean {
  return Boolean(bucket);
}

export async function putPdfObject(key: string, body: Buffer): Promise<void> {
  if (!bucket) throw new Error('S3_DOCS_BUCKET is not configured');
  const client = getS3Client();
  await client.send(new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    Body: body,
    ContentType: 'application/pdf',
  }));
}

export async function putObject(key: string, body: Buffer, contentType = 'application/octet-stream'): Promise<void> {
  if (!bucket) throw new Error('S3_DOCS_BUCKET is not configured');
  const client = getS3Client();
  await client.send(new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    Body: body,
    ContentType: contentType,
  }));
}

export async function getPdfObject(key: string): Promise<Uint8Array> {
  if (!bucket) throw new Error('S3_DOCS_BUCKET is not configured');
  const client = getS3Client();
  const out = await client.send(new GetObjectCommand({
    Bucket: bucket,
    Key: key,
  }));
  if (!out.Body) throw new Error('PDF object body is empty');
  return Buffer.from(await out.Body.transformToByteArray());
}

export async function getObject(key: string): Promise<Uint8Array> {
  if (!bucket) throw new Error('S3_DOCS_BUCKET is not configured');
  const client = getS3Client();
  const out = await client.send(new GetObjectCommand({
    Bucket: bucket,
    Key: key,
  }));
  if (!out.Body) throw new Error('Object body is empty');
  return Buffer.from(await out.Body.transformToByteArray());
}

export async function getSignedPdfUrl(key: string, expiresInSeconds = 900): Promise<string> {
  if (!bucket) throw new Error('S3_DOCS_BUCKET is not configured');
  const client = getS3Client();
  return getSignedUrl(client, new GetObjectCommand({
    Bucket: bucket,
    Key: key,
  }), { expiresIn: expiresInSeconds });
}

export async function getSignedObjectUrl(key: string, expiresInSeconds = 900): Promise<string> {
  if (!bucket) throw new Error('S3_DOCS_BUCKET is not configured');
  const client = getS3Client();
  return getSignedUrl(client, new GetObjectCommand({
    Bucket: bucket,
    Key: key,
  }), { expiresIn: expiresInSeconds });
}

export async function deleteObject(key: string): Promise<void> {
  if (!bucket) throw new Error('S3_DOCS_BUCKET is not configured');
  const client = getS3Client();
  await client.send(new DeleteObjectCommand({
    Bucket: bucket,
    Key: key,
  }));
}
