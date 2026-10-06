// QUEST ranking engine: deterministic, transparent, and only uses data RAWG actually returned.
//
// Base weights (they add up to 100):
//   genre 25 | tags & mood 25 | playtime 20 | platform 10 | rating quality 10 | search relevance 10
// Criteria the person did not ask about are left out and the remaining weights are rescaled,
// so a request like "something relaxing" is not unfairly capped by genre/platform criteria it never mentioned.
// Rating quality always counts.

import { DIFFICULTY_TERMS, MOOD_TERMS } from './prefs.js';

export const BASE_WEIGHTS = {
  genre: 25,
  tags: 25,
  playtime: 20,
  platform: 10,
  rating: 10,
  relevance: 10,
};

const STOP = new Set('a an the and or of in on for to with game games play something like but not too very'.split(' '));

const tokens = (s) =>
  String(s || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

const unique = (arr) => [...new Set(arr)];

/** Does a requested term (e.g. "horror") match any of the game's actual tags/genres? Returns the matching real label. */
function findTermInGame(term, labels) {
  const termTokens = tokens(term);
  if (!termTokens.length) return null;
  for (const label of labels) {
    const set = new Set(tokens(label.slug).concat(tokens(label.name)));
    if (termTokens.every((t) => set.has(t))) return label.name;
  }
  return null;
}

function gameLabels(game) {
  return [
    ...game.tags.map((t) => ({ slug: t.slug, name: t.name })),
    ...game.genres.map((g) => ({ slug: g.slug, name: g.name })),
  ];
}

const fmtHours = (h) => `${h} hour${h === 1 ? '' : 's'}`;

/**
 * Bayesian-smoothed star rating so a 5.0 from three voters does not beat a 4.5 from thousands.
 * Returns 0..1.
 */
function ratingQuality(game, minRating) {
  const prior = 3.7;
  const priorWeight = 30;
  const r = game.rating ?? 0;
  const n = game.ratingsCount ?? 0;
  const smoothed = (r * n + prior * priorWeight) / (n + priorWeight);
  let q = Math.min(Math.max((smoothed - 2.8) / 1.9, 0), 1);
  if (game.metacritic) q = 0.6 * q + 0.4 * Math.min(Math.max((game.metacritic - 55) / 40, 0), 1);
  if (minRating && game.rating !== null && game.rating < minRating) q *= 0.5;
  return q;
}

function playtimeScore(game, prefs) {
  const { minPlaytimeHours: min, maxPlaytimeHours: max } = prefs;
  const pt = game.playtime;
  if (pt === null) return { score: 0.35, known: false }; // unknown: neither rewarded nor excluded
  let score = 1;
  if (max !== null && pt > max) score = Math.max(0, 1 - (pt - max) / Math.max(max, 4));
  if (min !== null && pt < min) score = Math.min(score, Math.max(0, 1 - (min - pt) / Math.max(min, 4)));
  return { score, known: true };
}

/**
 * @param {object} prefs validated preferences
 * @param {Array<{game: object, from: Set<string>, searchRank?: number, similar?: boolean}>} candidates
 * @param {{referenceGame?: object|null, platformNames?: Record<string,string>}} context
 */
export function rankCandidates(prefs, candidates, context = {}) {
  const ref = context.referenceGame || null;
  const refTagSlugs = ref ? new Set(ref.tags.map((t) => t.slug)) : new Set();

  const moodTerms = prefs.moods.map((m) => ({ mood: m, terms: MOOD_TERMS[m] || [] }));
  const difficultyTerms = prefs.difficulty ? DIFFICULTY_TERMS[prefs.difficulty] || [] : [];

  const active = {
    genre: prefs.genres.length > 0,
    tags: prefs.tags.length > 0 || prefs.moods.length > 0 || difficultyTerms.length > 0,
    playtime: prefs.minPlaytimeHours !== null || prefs.maxPlaytimeHours !== null,
    platform: prefs.platforms.length > 0,
    rating: true,
    relevance: Boolean(prefs.search || prefs.similarTo),
  };
  const weights = {};
  let total = 0;
  for (const k of Object.keys(BASE_WEIGHTS)) {
    if (active[k]) {
      weights[k] = BASE_WEIGHTS[k];
      total += BASE_WEIGHTS[k];
    }
  }
  const searchTokens = unique(tokens(prefs.search)).filter((t) => !STOP.has(t));

  const ranked = [];
  for (const cand of candidates) {
    const game = cand.game;
    if (ref && game.id === ref.id) continue; // never recommend the reference game itself
    if (prefs.maxPlaytimeHours !== null && game.playtime !== null && game.playtime > prefs.maxPlaytimeHours * 2.5) continue;

    const labels = gameLabels(game);
    const reasons = [];
    const parts = {};

    // Genre
    if (active.genre) {
      const matched = prefs.genres
        .map((slug) => game.genres.find((g) => g.slug === slug))
        .filter(Boolean);
      parts.genre = matched.length ? 0.6 + 0.4 * (matched.length / prefs.genres.length) : 0;
      if (matched.length) reasons.push(`Genre match: ${matched.map((g) => g.name).join(', ')}`);
    }

    // Tags + mood + difficulty
    if (active.tags) {
      let hits = 0;
      const shown = [];
      for (const term of prefs.tags) {
        const label = findTermInGame(term, labels);
        if (label) {
          hits += 1;
          shown.push(label);
        }
      }
      for (const { mood, terms } of moodTerms) {
        const found = terms.map((t) => findTermInGame(t, labels)).filter(Boolean);
        if (found.length) {
          hits += Math.min(1, found.length / 2);
          reasons.push(`Fits a ${mood} mood (tagged ${unique(found).slice(0, 2).join(', ')})`);
        }
      }
      if (difficultyTerms.length) {
        const found = difficultyTerms.map((t) => findTermInGame(t, labels)).filter(Boolean);
        if (found.length) {
          hits += 1;
          reasons.push(`Matches your difficulty preference (tagged ${unique(found).slice(0, 2).join(', ')})`);
        }
      }
      if (shown.length) reasons.push(`Tagged ${unique(shown).slice(0, 4).join(', ')}`);
      const asked = prefs.tags.length + prefs.moods.length + (difficultyTerms.length ? 1 : 0);
      parts.tags = Math.min(1, hits / Math.min(asked, 3));
    }

    // Playtime
    if (active.playtime) {
      const { score, known } = playtimeScore(game, prefs);
      parts.playtime = score;
      if (known && score >= 0.85) {
        const range =
          prefs.maxPlaytimeHours !== null && prefs.minPlaytimeHours !== null
            ? `${prefs.minPlaytimeHours} to ${prefs.maxPlaytimeHours} hours`
            : prefs.maxPlaytimeHours !== null
              ? `under ${fmtHours(prefs.maxPlaytimeHours)}`
              : `${fmtHours(prefs.minPlaytimeHours)} or more`;
        reasons.push(`Averages about ${fmtHours(game.playtime)} to play, which fits ${range}`);
      }
    }

    // Platform
    if (active.platform) {
      const have = prefs.platforms.filter((slug) => game.parentPlatforms.some((p) => p.slug === slug));
      parts.platform = have.length ? 1 : 0;
      if (have.length) {
        const names = have.map((slug) => game.parentPlatforms.find((p) => p.slug === slug)?.name || slug);
        reasons.push(`Available on ${names.join(', ')}`);
      }
    }

    // Rating quality (always)
    parts.rating = ratingQuality(game, prefs.minRating);
    if (game.metacritic && game.metacritic >= 75) reasons.push(`Metacritic score of ${game.metacritic}`);
    if (game.rating && game.rating >= 4 && game.ratingsCount >= 50) {
      reasons.push(`Highly rated: ${game.rating.toFixed(1)} out of 5 from ${game.ratingsCount.toLocaleString('en-US')} RAWG ratings`);
    }

    // Search / similarity relevance
    if (active.relevance) {
      let rel = 0;
      if (searchTokens.length) {
        const haystack = new Set(tokens(game.name).concat(...game.tags.map((t) => tokens(t.name)), ...game.genres.map((g) => tokens(g.name))));
        const overlap = searchTokens.filter((t) => haystack.has(t)).length / searchTokens.length;
        const rank = cand.from.has('search') && typeof cand.searchRank === 'number' ? Math.max(0, 1 - cand.searchRank / 30) : 0;
        rel = Math.max(rel, 0.6 * overlap + 0.4 * rank);
        if (overlap > 0) reasons.push(`Matches your search for "${prefs.search}"`);
      }
      if (prefs.similarTo) {
        const shared = game.tags.filter((t) => refTagSlugs.has(t.slug)).length;
        const sharedRatio = refTagSlugs.size ? Math.min(1, shared / Math.min(refTagSlugs.size, 8)) : 0;
        const sim = (cand.similar ? 0.7 : 0) + 0.3 * sharedRatio;
        rel = Math.max(rel, sim);
        if (cand.similar) reasons.push(`Listed by RAWG as similar to ${ref?.name || prefs.similarTo}`);
        else if (shared >= 3) reasons.push(`Shares ${shared} tags with ${ref?.name || prefs.similarTo}`);
      }
      parts.relevance = Math.min(1, rel);
    }

    let score = 0;
    for (const k of Object.keys(weights)) score += (weights[k] / total) * (parts[k] ?? 0);

    ranked.push({
      game,
      score,
      matchPercent: Math.min(98, Math.round(score * 100)),
      reasons: unique(reasons).slice(0, 6),
      breakdown: Object.fromEntries(
        Object.keys(weights).map((k) => [k, { weight: Math.round((weights[k] / total) * 100), score: Math.round((parts[k] ?? 0) * 100) }]),
      ),
    });
  }

  ranked.sort((a, b) => b.score - a.score || (b.game.ratingsCount || 0) - (a.game.ratingsCount || 0));
  return { ranked, weights: Object.fromEntries(Object.keys(weights).map((k) => [k, Math.round((weights[k] / total) * 100)])) };
}
