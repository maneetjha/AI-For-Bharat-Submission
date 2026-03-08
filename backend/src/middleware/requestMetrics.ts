import type { NextFunction, Request, Response } from 'express';

const SLOW_REQUEST_MS = Number(process.env.SLOW_REQUEST_MS || 1500);
const METRICS_ENABLED = process.env.ENABLE_REQUEST_METRICS === 'true';

/**
 * Logs latency, status code, and route metadata for baseline and p95 tracking.
 * This is intentionally transport-level and does not mutate route responses.
 */
export function requestMetrics(req: Request, res: Response, next: NextFunction): void {
  // Disabled by default to keep local/dev logs clean.
  if (!METRICS_ENABLED) {
    next();
    return;
  }

  const start = process.hrtime.bigint();
  const requestId = req.header('x-request-id') || cryptoRandomId();

  res.setHeader('x-request-id', requestId);

  res.on('finish', () => {
    const elapsedMs = Number(process.hrtime.bigint() - start) / 1_000_000;
    const rounded = Math.round(elapsedMs * 100) / 100;
    const base = {
      requestId,
      method: req.method,
      path: req.originalUrl || req.url,
      status: res.statusCode,
      latencyMs: rounded,
      userAgent: req.headers['user-agent'] || '',
    };

    if (res.statusCode >= 500) {
      console.error('[api-metric]', { ...base, level: 'error' });
      return;
    }
    if (res.statusCode >= 400 || elapsedMs >= SLOW_REQUEST_MS) {
      console.warn('[api-metric]', {
        ...base,
        level: elapsedMs >= SLOW_REQUEST_MS ? 'slow' : 'warn',
      });
      return;
    }
    console.log('[api-metric]', { ...base, level: 'ok' });
  });

  next();
}

function cryptoRandomId(): string {
  // Keep dependency-free request IDs for easy CloudWatch correlation.
  return Math.random().toString(36).slice(2, 10);
}
