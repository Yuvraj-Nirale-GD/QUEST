// Offline self-test for the backend logic. Run with:  npm test
// Uses a fake RAWG/Gemini (scripts/mock-network.mjs) so no API keys or network are needed.

import assert from 'node:assert/strict';
import { installMockNetwork } from './mock-network.mjs';

process.env.RAWG_API_KEY = 'test-key';
process.env.GEMINI_API_KEY = 'test-key';

const net = installMockNetwork({ stores: 'paid', gemini: 'ok' });

const { fallbackParse, validatePrefs, prefsAreEmpty } = await import('../api/_lib/prefs.js');
const { safeExternalUrl, normalizeStoreLinks, normalizeGameSummary } = await import('../api/_lib/normalize.js');
const { rankCandidates } = await import('../api/_lib/ranking.js');
const gamesHandler = (await import('../api/games.js')).default;
const detailHandler = (await import('../api/games/[id].js')).default;
const recommendHandler = (await import('../api/recommend.js')).default;

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  ok   ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL ${name}\n       ${err.message}`);
  }
}

function call(handler, { method = 'GET', query = {}, body, ip = '10.0.0.' + Math.floor(Math.random() * 250) } = {}) {
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      headers: {},
      setHeader(k, v) {
        this.headers[k.toLowerCase()] = v;
      },
      getHeader(k) {
        return this.headers[k.toLowerCase()];
      },
      end(payload) {
        try {
          resolve({ status: this.statusCode, headers: this.headers, json: payload ? JSON.parse(payload) : null });
        } catch (e) {
          reject(e);
        }
      },
    };
    const req = { method, query, body, headers: { 'x-forwarded-for': ip }, socket: {} };
    Promise.resolve(handler(req, res)).catch(reject);
  });
}

// ------------------------------------------------------------------ fallback parser
console.log('\nFallback preference parser');
await test('weekend + story request', () => {
  const p = fallbackParse('I want a short story-driven game that I can finish over a weekend.');
  assert.equal(p.maxPlaytimeHours, 12);
  assert.ok(p.tags.includes('story-rich'));
});
await test('relaxing, beautiful, exploration, not too difficult', () => {
  const p = fallbackParse('I want something relaxing with beautiful visuals and exploration, but not too difficult.');
  assert.ok(p.moods.includes('relaxing'));
  assert.ok(p.moods.includes('beautiful'));
  assert.ok(p.tags.includes('exploration'));
  assert.equal(p.difficulty, 'easy');
});
await test('dark psychological, ~10 hours', () => {
  const p = fallbackParse('I want a dark psychological game with a strong story and around 10 hours of playtime.');
  assert.ok(p.moods.includes('dark') && p.moods.includes('psychological'));
  assert.ok(p.tags.includes('psychological-horror') && p.tags.includes('story-rich'));
  assert.equal(p.minPlaytimeHours, 7);
  assert.equal(p.maxPlaytimeHours, 13);
});
await test('"something like X but shorter"', () => {
  const p = fallbackParse('I want something like Red Dead Redemption 2 but shorter.');
  assert.equal(p.similarTo, 'Red Dead Redemption 2');
  assert.equal(p.maxPlaytimeHours, 8);
});
await test('under N hours, multiplayer, horror, PlayStation', () => {
  const p = fallbackParse('under 10 hours multiplayer horror on PlayStation');
  assert.equal(p.maxPlaytimeHours, 10);
  assert.ok(p.tags.includes('multiplayer') && p.tags.includes('horror'));
  assert.deepEqual(p.platforms, ['playstation']);
});
await test('genres and platforms: RPG, strategy, indie, open world, Nintendo, Xbox, PC', () => {
  const p = fallbackParse('open world RPG or strategy, indie, on PC, Xbox or Nintendo Switch');
  for (const g of ['role-playing-games-rpg', 'strategy', 'indie']) assert.ok(p.genres.includes(g), g);
  assert.ok(p.tags.includes('open-world'));
  for (const pl of ['pc', 'xbox', 'nintendo']) assert.ok(p.platforms.includes(pl), pl);
});
await test('difficult / long / casual', () => {
  assert.equal(fallbackParse('a difficult long game').difficulty, 'hard');
  assert.equal(fallbackParse('a difficult long game').minPlaytimeHours, 30);
  assert.ok(fallbackParse('casual').genres.includes('casual'));
});
await test('unrecognised text becomes a title search (never empty)', () => {
  const p = fallbackParse('zelda breath');
  assert.ok(!prefsAreEmpty(p));
  assert.equal(p.search, 'zelda breath');
});

// ------------------------------------------------------------------ validation
console.log('\nPreference validation');
await test('drops unknown genres/platforms/moods and clamps numbers', () => {
  const p = validatePrefs({
    genres: ['hacking', 'RPG', 'Action'],
    platforms: ['PC', 'toaster'],
    moods: ['relaxing', 'sparkly'],
    minPlaytimeHours: 20,
    maxPlaytimeHours: 5,
    minRating: 99,
    difficulty: 'nightmare',
    search: '<script>alert(1)</script> zelda',
  });
  assert.deepEqual(p.genres, ['role-playing-games-rpg', 'action']);
  assert.deepEqual(p.platforms, ['pc']);
  assert.deepEqual(p.moods, ['relaxing']);
  assert.equal(p.minPlaytimeHours, 5);
  assert.equal(p.maxPlaytimeHours, 20);
  assert.equal(p.minRating, 5);
  assert.equal(p.difficulty, null);
  assert.ok(!/[<>]/.test(p.search));
});
await test('garbage input is safe', () => {
  for (const bad of [null, undefined, 'x', 42, [], { genres: 'nope', tags: { a: 1 } }]) {
    const p = validatePrefs(bad);
    assert.ok(Array.isArray(p.genres) && Array.isArray(p.tags));
  }
});

// ------------------------------------------------------------------ store link safety
console.log('\nStore URL safety');
await test('safeExternalUrl blocks unsafe schemes and upgrades http', () => {
  assert.equal(safeExternalUrl('javascript:alert(1)'), null);
  assert.equal(safeExternalUrl('data:text/html,hi'), null);
  assert.equal(safeExternalUrl('file:///etc/passwd'), null);
  assert.equal(safeExternalUrl('ftp://example.com/x'), null);
  assert.equal(safeExternalUrl('https://user:pw@example.com/'), null);
  assert.equal(safeExternalUrl('not a url'), null);
  assert.equal(safeExternalUrl('http://store.example.com/game'), 'https://store.example.com/game');
  assert.equal(safeExternalUrl('https://store.steampowered.com/app/1/'), 'https://store.steampowered.com/app/1/');
});
await test('normalizeStoreLinks only returns verified entries', () => {
  const detail = { stores: [{ store: { id: 1, name: 'Steam', slug: 'steam', domain: 'store.steampowered.com' } }, { store: { id: 11, name: 'Epic Games', slug: 'epic-games', domain: 'epicgames.com' } }] };
  const payload = { results: [{ store_id: 1, url: 'https://store.steampowered.com/app/9' }, { store_id: 11, url: 'javascript:alert(1)' }, { store_id: 99, url: 'https://unknown.example.com/' }] };
  const out = normalizeStoreLinks(payload, detail);
  assert.equal(out.length, 1);
  assert.equal(out[0].slug, 'steam');
  assert.equal(out[0].url, 'https://store.steampowered.com/app/9');
});

// ------------------------------------------------------------------ ranking
console.log('\nRanking engine');
await test('ranks matching games first and only cites real data', async () => {
  const detailRes = await call(gamesHandler, { query: { genres: 'adventure', page_size: '40' } });
  const games = detailRes.json.games;
  const prefs = validatePrefs({ genres: ['adventure'], tags: ['story-rich', 'exploration'], moods: ['immersive'], maxPlaytimeHours: 12 });
  const { ranked } = rankCandidates(prefs, games.map((game) => ({ game, from: new Set(['filter']) })));
  assert.ok(ranked.length > 0);
  const top = ranked[0];
  assert.ok(top.matchPercent >= 50 && top.matchPercent <= 98, `top match ${top.matchPercent}`);
  for (let i = 1; i < ranked.length; i++) assert.ok(ranked[i - 1].score >= ranked[i].score);
  for (const r of ranked.slice(0, 5)) {
    const labels = [...r.game.tags.map((t) => t.name.toLowerCase()), ...r.game.genres.map((g) => g.name.toLowerCase())].join(' ');
    for (const reason of r.reasons.filter((x) => x.startsWith('Tagged '))) {
      for (const t of reason.replace('Tagged ', '').split(', ')) assert.ok(labels.includes(t.toLowerCase()), `"${t}" not in game data of ${r.game.name}`);
    }
    if (r.reasons.some((x) => x.startsWith('Averages about'))) assert.ok(r.game.playtime !== null);
  }
});
await test('scores never exceed 98%', () => {
  const game = normalizeGameSummary({ id: 1, name: 'X', genres: [{ id: 3, name: 'Adventure', slug: 'adventure' }], tags: [], parent_platforms: [], rating: 5, ratings_count: 100000, metacritic: 100, playtime: 6 });
  const { ranked } = rankCandidates(validatePrefs({ genres: ['adventure'] }), [{ game, from: new Set() }]);
  assert.ok(ranked[0].matchPercent <= 98);
});

// ------------------------------------------------------------------ /api/games
console.log('\nGET /api/games');
await test('featured preset returns normalized games', async () => {
  const r = await call(gamesHandler, { query: { preset: 'featured', page_size: '5' } });
  assert.equal(r.status, 200);
  assert.ok(r.json.games.length > 0 && r.json.games.length <= 5);
  const g = r.json.games[0];
  for (const k of ['id', 'name', 'thumb', 'rating', 'genres', 'parentPlatforms']) assert.ok(k in g, k);
  assert.ok(!JSON.stringify(r.json).includes('test-key'), 'API key leaked');
});
await test('search + genre + ordering + pagination', async () => {
  const r = await call(gamesHandler, { query: { genres: 'adventure', ordering: '-rating', page: '1', page_size: '3' } });
  assert.equal(r.status, 200);
  assert.equal(r.json.games.length, 3);
  assert.ok(r.json.games[0].rating >= r.json.games[1].rating);
  assert.equal(r.json.hasMore, true);
});
await test('playtime filter', async () => {
  const r = await call(gamesHandler, { query: { playtime: 'short' } });
  assert.equal(r.status, 200);
  for (const g of r.json.games) assert.ok(g.playtime >= 1 && g.playtime < 5);
});
await test('batch ids with a missing game', async () => {
  const r = await call(gamesHandler, { query: { ids: '1001,1002,999999' } });
  assert.equal(r.status, 200);
  assert.equal(r.json.games.length, 2);
  assert.equal(r.json.missing[0].id, 999999);
});
await test('filter metadata', async () => {
  const r = await call(gamesHandler, { query: { meta: '1' } });
  assert.ok(r.json.genres.length > 3 && r.json.platforms.length > 3);
});
await test('rejects bad input (400) and wrong method (405)', async () => {
  assert.equal((await call(gamesHandler, { query: { ordering: 'DROP TABLE' } })).status, 400);
  assert.equal((await call(gamesHandler, { query: { genres: 'a b!' } })).status, 400);
  assert.equal((await call(gamesHandler, { query: { ids: '1,abc' } })).status, 400);
  assert.equal((await call(gamesHandler, { query: { search: 'x'.repeat(200) } })).status, 400);
  assert.equal((await call(gamesHandler, { method: 'POST' })).status, 405);
});

// ------------------------------------------------------------------ /api/games/:id
console.log('\nGET /api/games/:id');
await test('details + screenshots + verified store links', async () => {
  const r = await call(detailHandler, { query: { id: '1001' } });
  assert.equal(r.status, 200);
  assert.equal(r.json.game.name, 'Lanternfall');
  assert.ok(r.json.screenshots.length > 0);
  assert.equal(r.json.storeLinks.status, 'available');
  for (const s of r.json.storeLinks.stores) {
    assert.ok(s.url.startsWith('https://'));
    assert.ok(s.name && s.slug && s.domain);
  }
  assert.ok(Array.isArray(r.json.game.description));
});
await test('unsafe store URL from upstream is dropped', async () => {
  const r = await call(detailHandler, { query: { id: '1004' } }); // Steam + Epic(javascript:)
  const slugs = r.json.storeLinks.stores.map((s) => s.slug);
  assert.deepEqual(slugs, ['steam']);
});
await test('official website is validated', async () => {
  const bad = await call(detailHandler, { query: { id: '1001' } }); // mock site is javascript: -> must be dropped
  assert.equal(bad.json.officialWebsite, null);
  const upgraded = await call(detailHandler, { query: { id: '1002' } }); // mock site is http:// -> upgraded
  assert.equal(upgraded.json.officialWebsite, 'https://example.com/1002');
  const ok = await call(detailHandler, { query: { id: '1003' } }); // https:// stays as is
  assert.ok(ok.json.officialWebsite.startsWith('https://'));
});
await test('invalid id -> 400, unknown id -> 404', async () => {
  assert.equal((await call(detailHandler, { query: { id: 'abc' } })).status, 400);
  assert.equal((await call(detailHandler, { query: { id: '1; DROP' } })).status, 400);
  assert.equal((await call(detailHandler, { query: { id: '999999' } })).status, 404);
});
await test('plan without store URLs degrades gracefully (still 200)', async () => {
  net.restore();
  installMockNetwork({ stores: 'forbidden' });
  // New game id so the in-memory cache does not mask the change.
  const r = await call(detailHandler, { query: { id: '1007' } });
  assert.equal(r.status, 200);
  assert.equal(r.json.storeLinks.status, 'unavailable');
  assert.equal(r.json.storeLinks.stores.length, 0);
  assert.ok(r.json.storeLinks.listed.length > 0);
  assert.equal(r.json.game.name, 'Brushwork');
});

// ------------------------------------------------------------------ /api/recommend
console.log('\nPOST /api/recommend');
net.restore();
installMockNetwork({ stores: 'paid', gemini: 'ok' });
await test('Gemini path returns ranked real games with reasons', async () => {
  const r = await call(recommendHandler, { method: 'POST', body: { query: 'a story-driven adventure under 12 hours' } });
  assert.equal(r.status, 200);
  assert.equal(r.json.interpretation.source, 'gemini');
  assert.ok(r.json.recommendations.length > 0);
  const ids = new Set();
  for (const rec of r.json.recommendations) {
    assert.ok(rec.game.id >= 1001, 'must be a real RAWG record');
    assert.ok(rec.matchPercent > 0 && rec.matchPercent <= 98);
    assert.ok(Array.isArray(rec.reasons));
    assert.ok(!ids.has(rec.game.id), 'duplicate recommendation');
    ids.add(rec.game.id);
  }
  assert.ok(r.json.recommendations[0].matchPercent >= r.json.recommendations.at(-1).matchPercent);
  assert.ok(r.json.scoring.weights.genre);
});
await test('Gemini failure falls back to the keyword parser', async () => {
  net.restore();
  installMockNetwork({ gemini: 'fail' });
  const r = await call(recommendHandler, { method: 'POST', body: { query: 'a relaxing cute casual game on Nintendo' } });
  assert.equal(r.status, 200);
  assert.equal(r.json.interpretation.source, 'fallback');
  assert.ok(r.json.recommendations.length > 0);
  assert.ok(r.json.warnings.length > 0);
});
await test('missing GEMINI_API_KEY also falls back', async () => {
  const saved = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  const r = await call(recommendHandler, { method: 'POST', body: { query: 'something like Lanternfall but shorter' } });
  process.env.GEMINI_API_KEY = saved;
  assert.equal(r.status, 200);
  assert.equal(r.json.interpretation.source, 'fallback');
  assert.equal(r.json.reference.name, 'Lanternfall');
  assert.ok(r.json.recommendations.every((x) => x.game.id !== r.json.reference.id), 'reference game must be excluded');
});
await test('Gemini returning garbage falls back', async () => {
  net.restore();
  installMockNetwork({ geminiResponder: () => ({ genres: ['not-real'], tags: [], moods: ['nope'], platforms: ['toaster'] }) });
  const r = await call(recommendHandler, { method: 'POST', body: { query: 'horror game for PC' } });
  assert.equal(r.status, 200);
  assert.equal(r.json.interpretation.source, 'fallback');
});
await test('input validation and method checks', async () => {
  assert.equal((await call(recommendHandler, { method: 'POST', body: { query: 'hi' } })).status, 400);
  assert.equal((await call(recommendHandler, { method: 'POST', body: { query: 'x'.repeat(401) } })).status, 400);
  assert.equal((await call(recommendHandler, { method: 'POST', body: '{bad json' })).status, 400);
  assert.equal((await call(recommendHandler, { method: 'POST', body: {} })).status, 400);
  assert.equal((await call(recommendHandler, { method: 'GET' })).status, 405);
});
await test('rate limiting (429) kicks in', async () => {
  let last;
  for (let i = 0; i < 12; i++) last = await call(recommendHandler, { method: 'POST', body: { query: 'cozy game please' }, ip: '203.0.113.9' });
  assert.equal(last.status, 429);
  assert.ok(last.headers['retry-after']);
});
await test('missing RAWG key gives a clear 500, not a crash', async () => {
  const saved = process.env.RAWG_API_KEY;
  delete process.env.RAWG_API_KEY;
  const r = await call(gamesHandler, { query: { preset: 'new' } });
  process.env.RAWG_API_KEY = saved;
  assert.equal(r.status, 500);
  assert.equal(r.json.error.code, 'server_not_configured');
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
