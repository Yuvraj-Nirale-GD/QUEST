// GET /api/games
//   ?search=zelda
//   &genres=action,indie          (RAWG genre slugs)
//   &platforms=4,187              (RAWG platform ids)
//   &ordering=-rating             (whitelisted)
//   &metacritic=80,100
//   &playtime=short|medium|long|epic
//   &preset=featured|trending|top-rated|new
//   &page=1&page_size=24
//   &ids=3498,4200                (batch lookup for library / wishlist)
//   &meta=1                       (genres + platforms for filter dropdowns)

import { allowMethods, ApiError, qs, rateLimit, sendError, sendJson } from './_lib/http.js';
import { rawgFetch } from './_lib/rawg.js';
import { normalizeGameSummary } from './_lib/normalize.js';

const ORDERINGS = new Set([
  'relevance',
  'name',
  '-name',
  'released',
  '-released',
  'added',
  '-added',
  'rating',
  '-rating',
  'metacritic',
  '-metacritic',
]);

const PLAYTIME_BUCKETS = {
  short: [1, 5],
  medium: [5, 15],
  long: [15, 40],
  epic: [40, Infinity],
};

const SLUG_RE = /^[a-z0-9-]{1,40}$/;
const DATE_RANGE_RE = /^\d{4}-\d{2}-\d{2},\d{4}-\d{2}-\d{2}$/;
const METACRITIC_RE = /^\d{1,3},\d{1,3}$/;

const isoDate = (d) => d.toISOString().slice(0, 10);
const daysAgo = (n) => new Date(Date.now() - n * 86_400_000);

function presetParams(preset) {
  const today = new Date();
  switch (preset) {
    case 'featured':
      return { ordering: '-added', metacritic: '80,100', dates: `${isoDate(daysAgo(365 * 3))},${isoDate(today)}` };
    case 'trending':
      return { ordering: '-added', dates: `${isoDate(daysAgo(365))},${isoDate(today)}` };
    case 'top-rated':
      return { ordering: '-rating', metacritic: '85,100' };
    case 'new':
      return { ordering: '-released', dates: `${isoDate(daysAgo(120))},${isoDate(today)}` };
    default:
      throw new ApiError(400, 'bad_request', 'Unknown preset.');
  }
}

function csvOf(value, test, label, max = 5) {
  if (!value) return undefined;
  const parts = value.split(',').map((s) => s.trim()).filter(Boolean);
  if (!parts.length || parts.length > max || !parts.every(test)) {
    throw new ApiError(400, 'bad_request', `Invalid ${label} filter.`);
  }
  return parts.join(',');
}

export default async function handler(req, res) {
  if (!allowMethods(req, res, ['GET'])) return;
  try {
    rateLimit(req, { key: 'games', limit: 120 });

    // ---- Filter dropdown data ----
    if (qs(req, 'meta')) {
      const [genres, platforms] = await Promise.all([
        rawgFetch('/genres', {}, { ttl: 86_400 }),
        rawgFetch('/platforms/lists/parents', {}, { ttl: 86_400 }),
      ]);
      return sendJson(
        res,
        200,
        {
          genres: (genres.results || []).map((g) => ({ id: g.id, name: g.name, slug: g.slug })),
          platforms: (platforms.results || []).map((p) => ({ id: p.id, name: p.name, slug: p.slug })),
        },
        'public, s-maxage=86400, stale-while-revalidate=604800',
      );
    }

    // ---- Batch lookup by id (library / wishlist) ----
    const idsRaw = qs(req, 'ids');
    if (idsRaw) {
      const ids = [...new Set(idsRaw.split(',').map((s) => s.trim()))];
      if (ids.length > 40 || !ids.every((s) => /^\d{1,9}$/.test(s))) {
        throw new ApiError(400, 'bad_request', 'ids must be up to 40 numeric game ids.');
      }
      const settled = await Promise.allSettled(ids.map((id) => rawgFetch(`/games/${id}`, {}, { ttl: 1800 })));
      const games = [];
      const missing = [];
      let rateLimited = false;
      settled.forEach((r, i) => {
        if (r.status === 'fulfilled') games.push(normalizeGameSummary(r.value));
        else {
          if (r.reason?.code === 'rawg_rate_limited') rateLimited = true;
          missing.push({ id: Number(ids[i]), reason: r.reason?.code || 'error' });
        }
      });
      if (!games.length && rateLimited) {
        throw new ApiError(429, 'rawg_rate_limited', 'The game database is busy right now. Please try again in a minute.', { retryAfter: 60 });
      }
      return sendJson(res, 200, { games, missing }, 'public, s-maxage=600, stale-while-revalidate=3600');
    }

    // ---- Search / browse ----
    const params = {};
    const preset = qs(req, 'preset');
    if (preset) Object.assign(params, presetParams(preset));

    const search = qs(req, 'search');
    if (search) {
      if (search.length > 100) throw new ApiError(400, 'bad_request', 'Search text is too long (100 characters max).');
      params.search = search;
      params.search_precise = 'false';
    }

    const genres = csvOf(qs(req, 'genres') || qs(req, 'genre'), (s) => SLUG_RE.test(s), 'genre');
    if (genres) params.genres = genres;

    // Filter dropdown uses RAWG *parent* platforms (PC, PlayStation, Xbox, Nintendo...).
    const platforms = csvOf(qs(req, 'platforms') || qs(req, 'platform'), (s) => /^\d{1,4}$/.test(s), 'platform');
    if (platforms) params.parent_platforms = platforms;

    const ordering = qs(req, 'ordering');
    if (ordering) {
      if (!ORDERINGS.has(ordering)) throw new ApiError(400, 'bad_request', 'Unsupported sort order.');
      if (ordering !== 'relevance') params.ordering = ordering;
      else delete params.ordering;
    }

    const metacritic = qs(req, 'metacritic');
    if (metacritic) {
      if (!METACRITIC_RE.test(metacritic)) throw new ApiError(400, 'bad_request', 'Invalid critic score filter.');
      params.metacritic = metacritic;
    }

    const dates = qs(req, 'dates');
    if (dates) {
      if (!DATE_RANGE_RE.test(dates)) throw new ApiError(400, 'bad_request', 'dates must look like YYYY-MM-DD,YYYY-MM-DD.');
      params.dates = dates;
    }

    const playtime = qs(req, 'playtime');
    if (playtime && !PLAYTIME_BUCKETS[playtime]) throw new ApiError(400, 'bad_request', 'Unknown playtime filter.');

    const page = Math.min(Math.max(parseInt(qs(req, 'page'), 10) || 1, 1), 100);
    const pageSize = Math.min(Math.max(parseInt(qs(req, 'page_size'), 10) || 24, 1), 40);
    params.page = page;
    params.page_size = playtime ? 40 : pageSize; // fetch a full page when we need to filter afterwards
    if (!params.search && !params.ordering && !preset) params.ordering = '-added';

    const data = await rawgFetch('/games', params, { ttl: 600 });
    let games = (data.results || []).map(normalizeGameSummary);

    if (playtime) {
      // RAWG has no playtime filter, so we filter the fetched page on RAWG's average playtime.
      const [min, max] = PLAYTIME_BUCKETS[playtime];
      games = games.filter((g) => g.playtime !== null && g.playtime >= min && g.playtime < max);
    }

    return sendJson(
      res,
      200,
      {
        games,
        page,
        count: data.count ?? games.length,
        hasMore: Boolean(data.next),
        playtimeFiltered: Boolean(playtime),
      },
      'public, s-maxage=300, stale-while-revalidate=1800',
    );
  } catch (err) {
    return sendError(res, err);
  }
}
