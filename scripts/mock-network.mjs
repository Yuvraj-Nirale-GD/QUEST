// TEST-ONLY helper. Not used by the app at runtime.
//
// Replaces global fetch for api.rawg.io and generativelanguage.googleapis.com with a small in-memory fake
// so the real serverless handlers (api/*.js) can be exercised offline, without API keys.
// Everything else (including Supabase calls) passes through to the real fetch.

const GENRES = [
  { id: 4, name: 'Action', slug: 'action' },
  { id: 51, name: 'Indie', slug: 'indie' },
  { id: 3, name: 'Adventure', slug: 'adventure' },
  { id: 5, name: 'RPG', slug: 'role-playing-games-rpg' },
  { id: 10, name: 'Strategy', slug: 'strategy' },
  { id: 2, name: 'Shooter', slug: 'shooter' },
  { id: 40, name: 'Casual', slug: 'casual' },
  { id: 14, name: 'Simulation', slug: 'simulation' },
  { id: 7, name: 'Puzzle', slug: 'puzzle' },
  { id: 83, name: 'Platformer', slug: 'platformer' },
];
const G = Object.fromEntries(GENRES.map((g) => [g.slug, g]));

const PARENTS = [
  { id: 1, name: 'PC', slug: 'pc' },
  { id: 2, name: 'PlayStation', slug: 'playstation' },
  { id: 3, name: 'Xbox', slug: 'xbox' },
  { id: 7, name: 'Nintendo', slug: 'nintendo' },
  { id: 4, name: 'iOS', slug: 'ios' },
  { id: 8, name: 'Android', slug: 'android' },
];
const P = Object.fromEntries(PARENTS.map((p) => [p.slug, p]));

const STORES = {
  steam: { id: 1, name: 'Steam', slug: 'steam', domain: 'store.steampowered.com' },
  epic: { id: 11, name: 'Epic Games', slug: 'epic-games', domain: 'epicgames.com' },
  psn: { id: 3, name: 'PlayStation Store', slug: 'playstation-store', domain: 'store.playstation.com' },
  nin: { id: 6, name: 'Nintendo Store', slug: 'nintendo', domain: 'nintendo.com' },
};

let tagId = 100;
const tagCache = new Map();
const tag = (slug) => {
  if (!tagCache.has(slug)) {
    tagCache.set(slug, { id: tagId++, name: slug.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()), slug, language: 'eng' });
  }
  return tagCache.get(slug);
};

// [id, name, genres, tags, playtime, rating, ratingsCount, metacritic, released, platforms, stores]
const SEED = [
  [1001, 'Lanternfall', ['adventure', 'indie'], ['story-rich', 'atmospheric', 'exploration', 'singleplayer', 'emotional', 'beautiful'], 6, 4.4, 5200, 88, '2023-05-10', ['pc', 'playstation', 'nintendo'], ['steam', 'psn', 'nin']],
  [1002, 'Hollow Parish', ['adventure', 'action'], ['psychological-horror', 'horror', 'dark', 'story-rich', 'atmospheric', 'singleplayer'], 10, 4.2, 8000, 84, '2021-10-29', ['pc', 'playstation', 'xbox'], ['steam', 'psn']],
  [1003, 'Quiet Orchard', ['simulation', 'casual', 'indie'], ['relaxing', 'cute', 'colorful', 'singleplayer'], 40, 4.3, 9000, 80, '2020-03-20', ['pc', 'nintendo', 'ios'], ['steam', 'nin']],
  [1004, 'Ironbound Duel', ['action'], ['difficult', 'souls-like', 'fast-paced', 'dark'], 30, 4.1, 12000, 86, '2022-02-25', ['pc', 'playstation', 'xbox'], ['steam', 'epic']],
  [1005, 'Starlit Tactics', ['strategy'], ['turn-based', 'tactical', 'sci-fi'], 55, 4.0, 3000, 82, '2019-08-01', ['pc'], ['steam', 'epic']],
  [1006, 'Dusty Frontier', ['action', 'adventure'], ['open-world', 'story-rich', 'singleplayer', 'atmospheric', 'cinematic', 'beautiful'], 45, 4.7, 20000, 97, '2018-10-26', ['pc', 'playstation', 'xbox'], ['steam', 'psn']],
  [1007, 'Brushwork', ['puzzle', 'casual'], ['relaxing', 'cute', 'colorful', 'singleplayer'], 3, 4.0, 900, 74, '2022-06-01', ['pc', 'nintendo', 'ios', 'android'], ['steam']],
  [1008, 'Last Signal', ['shooter'], ['multiplayer', 'pvp', 'fast-paced'], 100, 3.9, 30000, 79, '2020-09-04', ['pc', 'playstation', 'xbox'], ['steam', 'epic']],
  [1009, 'Moss & Mirror', ['adventure', 'puzzle', 'indie'], ['atmospheric', 'beautiful', 'exploration', 'relaxing', 'singleplayer'], 5, 4.3, 2100, 85, '2024-04-12', ['pc', 'playstation', 'nintendo'], ['steam', 'psn', 'nin']],
  [1010, 'Carrion Court', ['role-playing-games-rpg'], ['fantasy', 'story-rich', 'choices-matter', 'difficult', 'singleplayer'], 70, 4.6, 15000, 94, '2023-08-03', ['pc', 'playstation', 'xbox'], ['steam', 'psn']],
];

const GENRE_LIST = ['action', 'adventure', 'indie', 'role-playing-games-rpg', 'strategy', 'shooter', 'casual', 'simulation', 'puzzle', 'platformer'];
const TAG_LIST = ['singleplayer', 'multiplayer', 'atmospheric', 'story-rich', 'exploration', 'fantasy', 'sci-fi', 'relaxing', 'difficult', 'open-world', 'fast-paced', 'co-op', 'horror', 'cute'];
const NAME_A = ['Ember', 'Glass', 'Northern', 'Velvet', 'Rusted', 'Silent', 'Golden', 'Hollow', 'Paper', 'Neon', 'Salt', 'Crimson'];
const NAME_B = ['Harbor', 'Circuit', 'Orchard', 'Kingdom', 'Signal', 'Garden', 'Tide', 'Citadel', 'Rail', 'Echo', 'Meadow', 'Vault'];

function filler(i) {
  const id = 1011 + i;
  const g1 = GENRE_LIST[i % GENRE_LIST.length];
  const g2 = GENRE_LIST[(i * 3 + 1) % GENRE_LIST.length];
  const tags = [TAG_LIST[i % TAG_LIST.length], TAG_LIST[(i * 5 + 2) % TAG_LIST.length], TAG_LIST[(i * 7 + 3) % TAG_LIST.length]];
  const plats = ['pc', ...(i % 2 ? ['playstation'] : []), ...(i % 3 === 0 ? ['xbox'] : []), ...(i % 4 === 0 ? ['nintendo'] : [])];
  const month = String((i % 12) + 1).padStart(2, '0');
  return [id, `${NAME_A[i % 12]} ${NAME_B[(i * 5) % 12]}`, [...new Set([g1, g2])], [...new Set(tags)], 2 + ((i * 7) % 60), 3 + ((i * 13) % 20) / 10, 50 + i * 137, i % 5 === 0 ? null : 60 + ((i * 3) % 38), `${2015 + (i % 11)}-${month}-15`, plats, ['steam']];
}
for (let i = 0; i < 50; i++) SEED.push(filler(i));

const GAMES = SEED.map(([id, name, genres, tags, playtime, rating, ratingsCount, metacritic, released, platforms, stores]) => ({
  id,
  slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
  name,
  released,
  tba: false,
  background_image: `https://media.rawg.io/media/games/mock/${id}.jpg`,
  background_image_additional: `https://media.rawg.io/media/games/mock/${id}-b.jpg`,
  rating: Math.round(rating * 100) / 100,
  ratings_count: ratingsCount,
  metacritic,
  playtime,
  added: ratingsCount * 3,
  genres: genres.map((s) => G[s]),
  tags: tags.map(tag),
  platforms: platforms.map((s) => ({ platform: { id: P[s].id + 100, name: P[s].name === 'PC' ? 'PC' : `${P[s].name} 5`, slug: `${s}-x` } })),
  parent_platforms: platforms.map((s) => ({ platform: P[s] })),
  esrb_rating: { id: 4, name: 'Mature', slug: 'mature' },
  description_raw: `${name} is a mock game used for offline testing.\n\nIt has several paragraphs so the description toggle can be exercised. `.repeat(8),
  website: id % 3 === 0 ? 'http://example.com/' + id : id % 3 === 1 ? 'https://example.org/' + id : 'javascript:alert(1)',
  developers: [{ name: 'Mock Studio' }],
  publishers: [{ name: 'Mock Publishing' }],
  reddit_url: '',
  ratings: [],
  stores: stores.map((s) => ({ store: STORES[s] })),
}));

const byId = new Map(GAMES.map((g) => [g.id, g]));

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function listGames(params) {
  let list = [...GAMES];
  const genres = params.get('genres');
  if (genres) {
    const wanted = genres.split(',');
    list = list.filter((g) => g.genres.some((x) => wanted.includes(x.slug)));
  }
  const tags = params.get('tags');
  if (tags) list = list.filter((g) => g.tags.some((t) => tags.split(',').includes(t.slug)));
  const parents = params.get('parent_platforms');
  if (parents) {
    const ids = parents.split(',').map(Number);
    list = list.filter((g) => g.parent_platforms.some((p) => ids.includes(p.platform.id)));
  }
  const search = params.get('search');
  if (search) {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    list = list.filter((g) => words.some((w) => g.name.toLowerCase().includes(w)));
  }
  const meta = params.get('metacritic');
  if (meta) {
    const [lo, hi] = meta.split(',').map(Number);
    list = list.filter((g) => g.metacritic !== null && g.metacritic >= lo && g.metacritic <= hi);
  }
  const dates = params.get('dates');
  if (dates) {
    const [from, to] = dates.split(',');
    list = list.filter((g) => g.released >= from && g.released <= to);
  }
  const ordering = params.get('ordering');
  if (ordering) {
    const key = ordering.replace('-', '');
    const dir = ordering.startsWith('-') ? -1 : 1;
    const field = { added: 'added', rating: 'rating', released: 'released', name: 'name', metacritic: 'metacritic' }[key];
    list.sort((a, b) => (a[field] > b[field] ? 1 : a[field] < b[field] ? -1 : 0) * dir);
  }
  const pageSize = Math.min(Number(params.get('page_size')) || 20, 40);
  const page = Number(params.get('page')) || 1;
  const slice = list.slice((page - 1) * pageSize, page * pageSize);
  // The real RAWG list view omits description and store details.
  const results = slice.map(({ description_raw, stores, website, developers, publishers, ...rest }) => rest);
  return { count: list.length, next: page * pageSize < list.length ? 'next' : null, previous: null, results };
}

export function installMockNetwork({ stores = process.env.MOCK_STORES || 'paid', gemini = process.env.MOCK_GEMINI || 'ok', geminiResponder } = {}) {
  const realFetch = globalThis.fetch;
  const log = { rawg: 0, gemini: 0 };

  globalThis.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url ?? input.toString());

    if (url.hostname === 'api.rawg.io') {
      log.rawg += 1;
      if (!url.searchParams.get('key')) return json({ detail: 'Invalid API key' }, 401);
      const path = url.pathname.replace(/^\/api/, '');
      if (path === '/genres') return json({ count: GENRES.length, results: GENRES });
      if (path === '/platforms/lists/parents') return json({ count: PARENTS.length, results: PARENTS });
      if (path === '/games') return json(listGames(url.searchParams));

      let m = path.match(/^\/games\/(\d+)$/);
      if (m) {
        const g = byId.get(Number(m[1]));
        return g ? json(g) : json({ detail: 'Not found.' }, 404);
      }
      m = path.match(/^\/games\/(\d+)\/screenshots$/);
      if (m) {
        if (!byId.has(Number(m[1]))) return json({ detail: 'Not found.' }, 404);
        const shots = Array.from({ length: 4 }, (_, i) => ({ id: i + 1, image: `https://media.rawg.io/media/screenshots/mock/${m[1]}-${i}.jpg`, width: 1920, height: 1080 }));
        return json({ count: 4, results: shots });
      }
      m = path.match(/^\/games\/(\d+)\/stores$/);
      if (m) {
        const g = byId.get(Number(m[1]));
        if (!g) return json({ detail: 'Not found.' }, 404);
        if (stores === 'forbidden') return json({ detail: 'This endpoint is not available on your plan.' }, 403);
        if (stores === 'empty') return json({ count: 0, results: [] });
        const results = g.stores.map((s, i) => ({
          id: i + 1,
          game_id: g.id,
          store_id: s.store.id,
          // One deliberately unsafe URL to prove the server filters it out.
          url: s.store.slug === 'epic-games' ? 'javascript:alert(1)' : `https://${s.store.domain}/mock/${g.id}`,
        }));
        return json({ count: results.length, results });
      }
      m = path.match(/^\/games\/(\d+)\/suggested$/);
      if (m) {
        const g = byId.get(Number(m[1]));
        if (!g) return json({ detail: 'Not found.' }, 404);
        const similar = GAMES.filter((x) => x.id !== g.id && x.genres.some((gg) => g.genres.some((h) => h.slug === gg.slug))).slice(0, 12);
        return json({ count: similar.length, results: similar });
      }
      return json({ detail: 'Not found.' }, 404);
    }

    if (url.hostname === 'generativelanguage.googleapis.com') {
      log.gemini += 1;
      if (gemini === 'fail') return json({ error: { code: 500, message: 'Mock Gemini outage', status: 'INTERNAL' } }, 500);
      let prompt = '';
      try {
        const body = JSON.parse(init?.body || '{}');
        prompt = body.contents?.[0]?.parts?.[0]?.text || '';
      } catch {
        /* ignore */
      }
      const reply = geminiResponder ? geminiResponder(prompt) : { search: '', similarTo: null, genres: ['adventure'], tags: ['story-rich', 'atmospheric'], moods: ['immersive'], platforms: [], minPlaytimeHours: null, maxPlaytimeHours: 12, minRating: 4, difficulty: null };
      return json({ candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(reply) }] }, finishReason: 'STOP', index: 0 }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 10, totalTokenCount: 20 } });
    }

    return realFetch(input, init);
  };
  return { log, restore: () => (globalThis.fetch = realFetch) };
}

export const MOCK_GAME_COUNT = GAMES.length;
