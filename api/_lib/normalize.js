// Turns raw RAWG payloads into the small, stable shapes the QUEST frontend uses.
// The frontend never needs to know how RAWG structures its responses.

const STORE_ORDER = [
  'steam',
  'epic-games',
  'playstation-store',
  'xbox-store',
  'nintendo',
  'gog',
  'apple-appstore',
  'google-play',
  'itch',
  'xbox360',
];

const STORE_LABELS = {
  steam: 'Steam',
  'epic-games': 'Epic Games',
  'playstation-store': 'PlayStation Store',
  'xbox-store': 'Xbox Store',
  xbox360: 'Xbox 360 Store',
  nintendo: 'Nintendo eShop',
  gog: 'GOG',
  'apple-appstore': 'App Store',
  'google-play': 'Google Play',
  itch: 'itch.io',
};

/**
 * Accept only plain http(s) URLs from trusted API data.
 * Rejects javascript:, data:, file:, URLs with embedded credentials, and absurdly long values.
 * http:// links are upgraded to https://.
 * @returns {string|null}
 */
export function safeExternalUrl(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  let url;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password) return null;
  if (!url.hostname.includes('.')) return null;
  if (url.protocol === 'http:') url.protocol = 'https:';
  return url.toString();
}

/** RAWG serves pre-cropped images: /media/crop/600/400/... Much lighter than originals for cards. */
export function resizedImage(url, width = 600, height = 400) {
  if (typeof url !== 'string') return null;
  const marker = 'https://media.rawg.io/media/';
  if (!url.startsWith(marker)) return url;
  const rest = url.slice(marker.length);
  if (rest.startsWith('crop/') || rest.startsWith('resize/')) return url;
  return `${marker}crop/${width}/${height}/${rest}`;
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function normalizeGameSummary(g) {
  const platformEntries = Array.isArray(g.platforms) ? g.platforms.map((p) => p.platform).filter(Boolean) : [];
  return {
    id: g.id,
    slug: g.slug || '',
    name: g.name || 'Untitled game',
    image: g.background_image || null,
    thumb: resizedImage(g.background_image, 600, 400),
    released: g.released || null,
    tba: Boolean(g.tba),
    rating: num(g.rating) && g.rating > 0 ? Math.round(g.rating * 100) / 100 : null,
    ratingsCount: num(g.ratings_count) || 0,
    metacritic: num(g.metacritic),
    playtime: num(g.playtime) && g.playtime > 0 ? g.playtime : null, // average hours, RAWG-reported
    genres: (g.genres || []).map((x) => ({ id: x.id, name: x.name, slug: x.slug })),
    tags: (g.tags || [])
      .filter((t) => !t.language || t.language === 'eng')
      .map((t) => ({ id: t.id, name: t.name, slug: t.slug })),
    platforms: platformEntries.map((p) => ({ id: p.id, name: p.name, slug: p.slug })),
    parentPlatforms: (g.parent_platforms || [])
      .map((p) => p.platform)
      .filter(Boolean)
      .map((p) => ({ id: p.id, name: p.name, slug: p.slug })),
    esrb: g.esrb_rating?.name || null,
  };
}

/** Split RAWG's plain-text description into paragraphs. */
function paragraphs(text) {
  if (typeof text !== 'string') return [];
  return text
    .split(/\n{1,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .slice(0, 12);
}

export function normalizeGameDetail(g) {
  const base = normalizeGameSummary(g);
  return {
    ...base,
    image: g.background_image || null,
    imageAlt: g.background_image_additional || null,
    description: paragraphs(g.description_raw),
    website: safeExternalUrl(g.website),
    developers: (g.developers || []).map((d) => d.name),
    publishers: (g.publishers || []).map((d) => d.name),
    redditUrl: safeExternalUrl(g.reddit_url),
    ageRatingNote: g.esrb_rating?.name || null,
    ratingBreakdown: (g.ratings || []).map((r) => ({ title: r.title, percent: r.percent, count: r.count })),
  };
}

export function normalizeScreenshots(payload) {
  const results = Array.isArray(payload?.results) ? payload.results : [];
  return results
    .map((s) => ({
      id: s.id,
      url: s.image,
      thumb: resizedImage(s.image, 640, 360),
      width: s.width,
      height: s.height,
    }))
    .filter((s) => typeof s.url === 'string')
    .slice(0, 12);
}

/** Stores RAWG lists for a game (names/domains only - no purchase URLs). Always available. */
export function normalizeListedStores(detail) {
  const seen = new Set();
  const out = [];
  for (const entry of detail?.stores || []) {
    const s = entry.store;
    if (!s || seen.has(s.slug)) continue;
    seen.add(s.slug);
    out.push({ name: STORE_LABELS[s.slug] || s.name, slug: s.slug, domain: s.domain || null });
  }
  return sortStores(out);
}

/**
 * Combine /games/{id}/stores (url per store_id) with the store names from the game detail.
 * Only entries with a valid, trusted URL are returned. Nothing is guessed or constructed.
 */
export function normalizeStoreLinks(storesPayload, detail) {
  const results = Array.isArray(storesPayload?.results) ? storesPayload.results : [];
  const byId = new Map();
  for (const entry of detail?.stores || []) {
    if (entry.store) byId.set(entry.store.id, entry.store);
  }
  const seen = new Set();
  const out = [];
  for (const r of results) {
    const info = byId.get(r.store_id);
    const url = safeExternalUrl(r.url);
    if (!info || !url || seen.has(info.slug)) continue;
    seen.add(info.slug);
    out.push({
      name: STORE_LABELS[info.slug] || info.name,
      slug: info.slug,
      url,
      domain: info.domain || new URL(url).hostname.replace(/^www\./, ''),
    });
  }
  return sortStores(out);
}

function sortStores(list) {
  const rank = (slug) => {
    const i = STORE_ORDER.indexOf(slug);
    return i === -1 ? 99 : i;
  };
  return [...list].sort((a, b) => rank(a.slug) - rank(b.slug) || a.name.localeCompare(b.name));
}
