/**
 * API origin for backend. In production, set VITE_API_URL at build time.
 * If missing, fallback to current page origin (never hardcode localhost).
 */
const resolvedOrigin =
  (import.meta.env.VITE_API_URL || window.location.origin)
    .replace(/\/api\/?$/, '')
    .replace(/\/+$/, '');

/** Origin (no /api) for OAuth redirects and PDF URLs */
export const API_ORIGIN = resolvedOrigin;

/** API base path for REST calls */
export const API_BASE = `${resolvedOrigin}/api`;
