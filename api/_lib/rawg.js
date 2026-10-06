// Thin, safe wrapper around the RAWG REST API.
// The API key lives only in process.env on the server and is never returned to the browser.

import { ApiError } from './http.js';

const BASE = 'https://api.rawg.io/api';
const TIMEOUT_MS = 9000;

// Small in-memory cache (per warm instance) to be kind to RAWG's monthly quota.
const cache = new Map();
const MAX_CACHE = 300;

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (hit.expires < Date.now()) {
    cache.delete(key);
    return undefined;
  }
  return hit.value;
}

function cacheSet(key, value, ttlSeconds) {
  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value);
  cache.set(key, { value, expires: Date.now() + ttlSeconds * 1000 });
}

/**
 * GET a RAWG endpoint.
 * @param {string} path e.g. "/games" or "/games/3498"
 * @param {Record<string,string|number|undefined>} params query params (without key)
 * @param {{ttl?: number}} options cache lifetime in seconds
 */
export async function rawgFetch(path, params = {}, { ttl = 300 } = {}) {
  const key = process.env.RAWG_API_KEY;
  if (!key) {
    throw new ApiError(500, 'server_not_configured', 'RAWG_API_KEY is missing on the server. Add it to your environment variables.');
  }

  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  }
  const cacheKey = url.toString();
  const cached = cacheGet(cacheKey);
  if (cached) return cached;

  url.searchParams.set('key', key);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let response;
  try {
    response = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
  } catch (err) {
    if (err?.name === 'AbortError') throw new ApiError(504, 'rawg_timeout', 'The game database took too long to respond. Please try again.');
    throw new ApiError(502, 'rawg_unreachable', 'Could not reach the game database. Please try again shortly.');
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    if (response.status === 404) throw new ApiError(404, 'not_found', 'That game could not be found.');
    if (response.status === 429) {
      throw new ApiError(429, 'rawg_rate_limited', 'The game database is busy right now (rate limit reached). Please try again in a minute.', { retryAfter: 60 });
    }
    if (response.status === 401 || response.status === 403) {
      // Often means an invalid key, or an endpoint that is not part of the current RAWG plan.
      throw new ApiError(response.status === 401 ? 502 : 403, response.status === 401 ? 'rawg_unauthorized' : 'rawg_forbidden', 'RAWG rejected this request (check the API key or plan).');
    }
    throw new ApiError(502, 'rawg_error', `The game database returned an error (${response.status}).`);
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw new ApiError(502, 'rawg_bad_response', 'The game database sent an unreadable response.');
  }
  cacheSet(cacheKey, data, ttl);
  return data;
}
