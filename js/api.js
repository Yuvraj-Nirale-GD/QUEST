// Client for QUEST's own serverless API (/api/*).
// The browser never talks to RAWG or Gemini directly; the server holds those API keys.

export class ApiClientError extends Error {
  constructor(message, { status = 0, code = 'error' } = {}) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
  }
}

async function request(url, { method = 'GET', body, timeout = 25000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  let response;
  try {
    response = await fetch(url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (err) {
    throw new ApiClientError(
      err?.name === 'AbortError'
        ? 'That took too long. Please try again.'
        : 'Could not reach QUEST. Check your connection and try again.',
      { code: 'network' },
    );
  } finally {
    clearTimeout(timer);
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    /* handled below */
  }

  if (!response.ok) {
    throw new ApiClientError(data?.error?.message || `Something went wrong (error ${response.status}).`, {
      status: response.status,
      code: data?.error?.code || 'error',
    });
  }
  if (data === null) {
    throw new ApiClientError('The server sent a response QUEST could not read. If you are running locally, make sure the API is running (npm run dev).', {
      code: 'bad_response',
    });
  }
  return data;
}

function toQuery(params) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) {
    if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
  }
  const s = q.toString();
  return s ? `?${s}` : '';
}

/** Browse / search games. See api/games.js for supported params. */
export const getGames = (params) => request(`/api/games${toQuery(params)}`);

/** Full details, screenshots and store links for one game. */
export const getGame = (id) => request(`/api/games/${encodeURIComponent(id)}`);

/** Look up many games by RAWG id (used by library and wishlist). */
export async function getGamesByIds(ids) {
  const unique = [...new Set(ids.map(Number))].filter(Boolean);
  if (!unique.length) return { games: [], missing: [] };
  const chunks = [];
  for (let i = 0; i < unique.length; i += 40) chunks.push(unique.slice(i, i + 40));
  const results = await Promise.all(chunks.map((c) => request(`/api/games${toQuery({ ids: c.join(',') })}`)));
  return {
    games: results.flatMap((r) => r.games),
    missing: results.flatMap((r) => r.missing),
  };
}

let metaPromise = null;
/** Genres and platforms for the filter dropdowns (cached for the page's lifetime). */
export function getFilterMeta() {
  if (!metaPromise) {
    metaPromise = request('/api/games?meta=1').catch((err) => {
      metaPromise = null;
      throw err;
    });
  }
  return metaPromise;
}

/** Natural-language recommendations. */
export const recommend = (query) => request('/api/recommend', { method: 'POST', body: { query }, timeout: 45000 });
