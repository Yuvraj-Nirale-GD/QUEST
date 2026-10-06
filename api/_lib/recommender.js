// The full recommendation pipeline:
//   natural-language query -> preference extraction (Gemini, with fallback) -> RAWG candidate search
//   -> QUEST ranking engine -> top matches with a match % and honest, data-backed reasons.
// RAWG is always the source of truth for which games exist.

import { ApiError } from './http.js';
import { rawgFetch } from './rawg.js';
import { normalizeGameSummary } from './normalize.js';
import { extractPreferences, GENRES, MOOD_TERMS, DIFFICULTY_TERMS } from './prefs.js';
import { rankCandidates } from './ranking.js';

const MAX_RESULTS = 8;
const GOOD_MATCH = 0.35; // below this a game is only shown if there are too few better ones
const MIN_RESULTS = 5;
const MAX_QUERIES = 8;

const GENRE_LABELS = {
  'role-playing-games-rpg': 'RPG',
  'massively-multiplayer': 'Massively Multiplayer',
  'board-games': 'Board Games',
};
const prettify = (slug) =>
  GENRE_LABELS[slug] || slug.split('-').map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w)).join(' ');

const PLATFORM_LABELS = { pc: 'PC', playstation: 'PlayStation', xbox: 'Xbox', nintendo: 'Nintendo', ios: 'iOS', android: 'Android', mac: 'macOS', linux: 'Linux', web: 'Web' };

async function parentPlatformIds() {
  const data = await rawgFetch('/platforms/lists/parents', {}, { ttl: 86_400 });
  const map = {};
  for (const p of data.results || []) map[p.slug] = p.id;
  return map;
}

/** Resolve "something like X" to a real RAWG game (and its similar games, if the plan allows it). */
async function resolveReference(name) {
  try {
    const found = await rawgFetch('/games', { search: name, search_precise: 'false', page_size: 3 }, { ttl: 3600 });
    const first = (found.results || [])[0];
    if (!first) return null;
    const game = normalizeGameSummary(first);
    let similar = [];
    try {
      const suggested = await rawgFetch(`/games/${game.id}/suggested`, { page_size: 20 }, { ttl: 3600 });
      similar = (suggested.results || []).map(normalizeGameSummary);
    } catch {
      // "suggested" is optional; the tag-based path still works without it.
    }
    return { game, similar };
  } catch {
    return null;
  }
}

function describeUnderstood(prefs) {
  const chips = [];
  if (prefs.similarTo) chips.push({ kind: 'similar', label: `Like ${prefs.similarTo}` });
  for (const g of prefs.genres) chips.push({ kind: 'genre', label: prettify(g) });
  for (const t of prefs.tags) chips.push({ kind: 'tag', label: prettify(t) });
  for (const m of prefs.moods) chips.push({ kind: 'mood', label: prettify(m) });
  if (prefs.difficulty) chips.push({ kind: 'difficulty', label: prefs.difficulty === 'easy' ? 'Gentle difficulty' : prefs.difficulty === 'hard' ? 'Challenging' : 'Medium difficulty' });
  if (prefs.minPlaytimeHours !== null && prefs.maxPlaytimeHours !== null) chips.push({ kind: 'playtime', label: `${prefs.minPlaytimeHours} to ${prefs.maxPlaytimeHours} hours` });
  else if (prefs.maxPlaytimeHours !== null) chips.push({ kind: 'playtime', label: `Under ${prefs.maxPlaytimeHours} hours` });
  else if (prefs.minPlaytimeHours !== null) chips.push({ kind: 'playtime', label: `${prefs.minPlaytimeHours}+ hours` });
  for (const p of prefs.platforms) chips.push({ kind: 'platform', label: PLATFORM_LABELS[p] || p });
  if (prefs.minRating) chips.push({ kind: 'rating', label: `${prefs.minRating}+ stars` });
  if (prefs.search) chips.push({ kind: 'search', label: `"${prefs.search}"` });
  return chips;
}

/** Build a small, de-duplicated set of RAWG candidate queries. */
export function buildCandidateQueries(prefs, platformIds) {
  const platformParam = prefs.platforms.map((s) => platformIds[s]).filter(Boolean).join(',') || undefined;
  const base = { page_size: 40, parent_platforms: platformParam };
  const queries = [];
  const push = (label, params) => queries.push({ label, params: { ...base, ...params } });

  const genreParam = prefs.genres.length ? prefs.genres.join(',') : undefined;

  // Terms we can ask RAWG to filter by: explicit tags first, then the lead term of each mood/difficulty.
  const terms = [];
  for (const t of prefs.tags) terms.push(t);
  for (const m of prefs.moods) if (MOOD_TERMS[m]?.[0]) terms.push(MOOD_TERMS[m][0]);
  if (prefs.difficulty && DIFFICULTY_TERMS[prefs.difficulty]?.[0]) terms.push(DIFFICULTY_TERMS[prefs.difficulty][0]);
  const retrievalTerms = [...new Set(terms)].slice(0, 3);

  if (genreParam) {
    push('genres-popular', { genres: genreParam, ordering: '-added' });
    push('genres-rated', { genres: genreParam, ordering: '-rating', metacritic: '60,100' });
  }
  for (const term of retrievalTerms) {
    push(`tag-${term}`, { tags: term, ordering: '-added' });
    if (prefs.genres[0]) push(`tag-${term}-genre`, { tags: term, genres: prefs.genres[0], ordering: '-rating', metacritic: '55,100' });
  }
  if (prefs.search) push('search', { search: prefs.search, search_precise: 'false' });
  if (!queries.length) push('popular', { ordering: '-added', metacritic: '70,100' });

  // De-duplicate identical parameter sets, then cap to protect the RAWG quota.
  const seen = new Set();
  return queries
    .filter((q) => {
      const key = JSON.stringify(q.params);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, MAX_QUERIES);
}

export async function recommend(query) {
  const warnings = [];

  // 1) Preferences (Gemini or deterministic fallback; never throws)
  const extraction = await extractPreferences(query);
  const original = extraction.prefs;
  if (extraction.source === 'fallback') {
    warnings.push(
      extraction.warning === 'gemini_not_configured'
        ? 'The AI interpreter is not configured, so QUEST used its built-in keyword understanding.'
        : 'The AI interpreter was unavailable, so QUEST used its built-in keyword understanding.',
    );
  }

  // 2) Platform ids + optional reference game
  let platformIds = {};
  try {
    platformIds = await parentPlatformIds();
  } catch (err) {
    if (err instanceof ApiError && err.code === 'server_not_configured') throw err;
    // Platform filtering is optional; continue without it.
    warnings.push('Platform filtering was skipped because platform data could not be loaded.');
  }

  const effective = { ...original, genres: [...original.genres], tags: [...original.tags] };
  let reference = null;
  let similarGames = [];
  if (original.similarTo) {
    const resolved = await resolveReference(original.similarTo);
    if (resolved) {
      reference = resolved.game;
      similarGames = resolved.similar;
      // Enrich preferences from the real game's data
      if (!effective.genres.length) effective.genres = reference.genres.slice(0, 2).map((g) => g.slug);
      const extra = reference.tags.map((t) => t.slug).filter((s) => !effective.tags.includes(s)).slice(0, 5);
      effective.tags = [...effective.tags, ...extra].slice(0, 8);
    } else {
      warnings.push(`QUEST could not find "${original.similarTo}" in the game database, so it searched for the title text instead.`);
      effective.search = effective.search || original.similarTo;
      effective.similarTo = null;
    }
  }

  // 3) RAWG candidates
  const queries = buildCandidateQueries(effective, platformIds);
  const settled = await Promise.allSettled(queries.map((q) => rawgFetch('/games', q.params, { ttl: 600 })));

  const byId = new Map();
  const addCandidate = (game, from, extras = {}) => {
    const existing = byId.get(game.id);
    if (existing) {
      existing.from.add(from);
      Object.assign(existing, extras, { from: existing.from });
    } else byId.set(game.id, { game, from: new Set([from]), ...extras });
  };

  let rateLimited = null;
  let firstError = null;
  settled.forEach((r, i) => {
    if (r.status === 'fulfilled') {
      (r.value.results || []).forEach((raw, idx) => {
        const extras = queries[i].label === 'search' ? { searchRank: idx } : {};
        addCandidate(normalizeGameSummary(raw), queries[i].label.startsWith('search') ? 'search' : 'filter', extras);
      });
    } else {
      firstError = firstError || r.reason;
      if (r.reason?.code === 'rawg_rate_limited') rateLimited = r.reason;
    }
  });
  for (const g of similarGames) addCandidate(g, 'similar', { similar: true });

  if (byId.size === 0) {
    if (rateLimited) throw rateLimited;
    if (firstError && settled.every((r) => r.status === 'rejected')) throw firstError;
  }

  // Not enough variety? Broaden once with well-regarded popular games for the chosen platform(s).
  if (byId.size > 0 && byId.size < 10) {
    try {
      const platformParam = effective.platforms.map((s) => platformIds[s]).filter(Boolean).join(',') || undefined;
      const broad = await rawgFetch('/games', { page_size: 40, ordering: '-added', metacritic: '70,100', parent_platforms: platformParam }, { ttl: 600 });
      for (const raw of broad.results || []) addCandidate(normalizeGameSummary(raw), 'filter');
    } catch {
      /* optional */
    }
  }

  // 4) Rank
  const { ranked, weights } = rankCandidates(effective, [...byId.values()], { referenceGame: reference });
  let top = ranked.filter((r) => r.score >= GOOD_MATCH);
  if (top.length < MIN_RESULTS) top = ranked.filter((r) => r.score > 0.12).slice(0, MIN_RESULTS);
  top = top.slice(0, MAX_RESULTS);

  return {
    query,
    interpretation: {
      source: extraction.source,
      model: extraction.model || null,
      understood: describeUnderstood(effective.similarTo || original.similarTo ? { ...effective, similarTo: reference ? reference.name : effective.similarTo } : effective),
      preferences: original,
    },
    reference: reference ? { id: reference.id, name: reference.name } : null,
    scoring: { weights },
    candidateCount: byId.size,
    recommendations: top.map((r) => ({
      game: r.game,
      matchPercent: r.matchPercent,
      reasons: r.reasons,
      breakdown: r.breakdown,
    })),
    warnings,
  };
}

export const KNOWN_GENRES = GENRES;
