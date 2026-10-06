// Small helpers shared by every serverless function so responses stay consistent.

export class ApiError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export function sendJson(res, status, data, cache) {
  if (cache) res.setHeader('Cache-Control', cache);
  else res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.statusCode = status;
  res.end(JSON.stringify(data));
}

export function sendError(res, err) {
  if (err instanceof ApiError) {
    const headers = err.extra?.retryAfter ? { 'Retry-After': String(err.extra.retryAfter) } : {};
    for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
    return sendJson(res, err.status, { error: { code: err.code, message: err.message } });
  }
  console.error('[api] unexpected error:', err);
  return sendJson(res, 500, { error: { code: 'internal', message: 'Something went wrong on our side. Please try again.' } });
}

export function allowMethods(req, res, methods) {
  if (methods.includes(req.method)) return true;
  res.setHeader('Allow', methods.join(', '));
  sendJson(res, 405, { error: { code: 'method_not_allowed', message: `Use ${methods.join(' or ')} for this endpoint.` } });
  return false;
}

/** Read one query-string value as a trimmed string (Vercel may give arrays). */
export function qs(req, key) {
  const raw = req.query?.[key];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === 'string' ? value.trim() : '';
}

// ---- Tiny in-memory rate limiter (per warm serverless instance) ----
const buckets = new Map();
export function rateLimit(req, { key = 'default', limit = 20, windowMs = 60_000 } = {}) {
  const fwd = req.headers?.['x-forwarded-for'];
  const ip = (Array.isArray(fwd) ? fwd[0] : fwd || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
  const id = `${key}:${ip}`;
  const now = Date.now();
  const entry = buckets.get(id);
  if (!entry || entry.reset < now) {
    buckets.set(id, { count: 1, reset: now + windowMs });
  } else {
    entry.count += 1;
    if (entry.count > limit) {
      throw new ApiError(429, 'too_many_requests', 'You are going a little fast. Please wait a moment and try again.', {
        retryAfter: Math.ceil((entry.reset - now) / 1000),
      });
    }
  }
  if (buckets.size > 2000) {
    for (const [k, v] of buckets) if (v.reset < now) buckets.delete(k);
  }
}
