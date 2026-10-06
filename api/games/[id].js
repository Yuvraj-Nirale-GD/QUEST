// GET /api/games/:id
// Returns normalized game details, screenshots and store links in a single response.
//
// Store links come from RAWG's  GET /games/{id}/stores  endpoint.
// RAWG documents this as a paid "where to buy" feature, so on the free plan it may be refused.
// This handler therefore ALWAYS succeeds as long as the game exists and reports one of:
//   storeLinks.status = "available"    -> real store URLs returned by RAWG
//   storeLinks.status = "unavailable"  -> RAWG refused/omitted URLs; listed stores (names only) are returned
//   storeLinks.status = "none"         -> RAWG knows of no stores for this game
// URLs are never guessed or constructed.

import { allowMethods, ApiError, qs, rateLimit, sendError, sendJson } from '../_lib/http.js';
import { rawgFetch } from '../_lib/rawg.js';
import {
  normalizeGameDetail,
  normalizeListedStores,
  normalizeScreenshots,
  normalizeStoreLinks,
} from '../_lib/normalize.js';

export default async function handler(req, res) {
  if (!allowMethods(req, res, ['GET'])) return;
  try {
    rateLimit(req, { key: 'game-detail', limit: 90 });

    const id = qs(req, 'id');
    if (!/^\d{1,9}$/.test(id)) throw new ApiError(400, 'invalid_id', 'That is not a valid game id.');

    const [detailR, shotsR, storesR] = await Promise.allSettled([
      rawgFetch(`/games/${id}`, {}, { ttl: 1800 }),
      rawgFetch(`/games/${id}/screenshots`, { page_size: 12 }, { ttl: 3600 }),
      rawgFetch(`/games/${id}/stores`, {}, { ttl: 3600 }),
    ]);

    if (detailR.status === 'rejected') throw detailR.reason;
    const raw = detailR.value;
    const game = normalizeGameDetail(raw);
    const screenshots = shotsR.status === 'fulfilled' ? normalizeScreenshots(shotsR.value) : [];

    const listedStores = normalizeListedStores(raw);
    let links = [];
    let status = 'none';
    let reason = null;

    if (storesR.status === 'fulfilled') {
      links = normalizeStoreLinks(storesR.value, raw);
      if (links.length) status = 'available';
      else if (listedStores.length) {
        status = 'unavailable';
        reason = 'no_urls_returned';
      }
    } else {
      reason = storesR.reason?.code || 'error';
      if (listedStores.length) status = 'unavailable';
    }

    return sendJson(
      res,
      200,
      {
        game,
        screenshots,
        storeLinks: {
          status,
          reason,
          stores: links, // [{ name, slug, url, domain }]
          listed: listedStores, // [{ name, slug, domain }] names only, never linked
        },
        officialWebsite: game.website,
      },
      'public, s-maxage=600, stale-while-revalidate=3600',
    );
  } catch (err) {
    return sendError(res, err);
  }
}
