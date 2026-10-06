// Natural-language recommender UI.
// Flow: the person describes what they want -> POST /api/recommend -> server uses Gemini to extract
// structured preferences, queries RAWG for real games, ranks them, and returns match % + reasons.

import { recommend } from './api.js';
import { loadUserStateQuietly, placeholderUrl, renderEmptyState, renderWishButton, syncWishButtons } from './components.js';
import { PAGES, SUGGESTED_PROMPTS } from './config.js';
import { esc, formatNumber, prefersReducedMotion, releaseYear, safeImg } from './utils.js';

const REC_KEY = 'quest:lastRecommendation';

const WEIGHT_LABELS = {
  genre: 'Genre',
  tags: 'Tags and mood',
  playtime: 'Playtime',
  platform: 'Platform',
  rating: 'Rating quality',
  relevance: 'Search relevance',
};

/** Remember the last recommendation so the game page can explain "why you might like it". */
function rememberRecommendation(result) {
  try {
    const items = {};
    for (const r of result.recommendations) {
      items[r.game.id] = { matchPercent: r.matchPercent, reasons: r.reasons };
    }
    sessionStorage.setItem(REC_KEY, JSON.stringify({ query: result.query, savedAt: Date.now(), items }));
  } catch {
    /* storage can be unavailable; the feature degrades gracefully */
  }
}

export function readRememberedRecommendation(gameId) {
  try {
    const data = JSON.parse(sessionStorage.getItem(REC_KEY) || 'null');
    if (!data || Date.now() - data.savedAt > 6 * 60 * 60 * 1000) return null;
    const item = data.items?.[gameId];
    return item ? { query: data.query, ...item } : null;
  } catch {
    return null;
  }
}

function renderUnderstood(interpretation) {
  const chips = interpretation.understood || [];
  if (!chips.length) return '';
  return `
    <div class="chip-row" aria-label="What QUEST picked up from your request">
      ${chips.map((c) => `<span class="chip">${esc(c.label)}</span>`).join('')}
    </div>`;
}

function renderBreakdown(breakdown) {
  const rows = Object.entries(breakdown || {});
  if (!rows.length) return '';
  return `
    <details>
      <summary>See how this score was worked out</summary>
      <div class="breakdown">
        ${rows
          .map(
            ([key, v]) => `
          <div class="breakdown-row">
            <span>${esc(WEIGHT_LABELS[key] || key)} (${v.weight}%)</span>
            <span class="bar" aria-hidden="true"><span style="width:${Math.max(0, Math.min(100, v.score))}%"></span></span>
            <span>${v.score}% fit</span>
          </div>`,
          )
          .join('')}
      </div>
    </details>`;
}

function renderRecCard(rec) {
  const g = rec.game;
  const img = safeImg(g.thumb || g.image) || placeholderUrl;
  const href = `${PAGES.game}?id=${encodeURIComponent(g.id)}`;
  const facts = [
    g.rating ? `${g.rating.toFixed(1)} out of 5 (${formatNumber(g.ratingsCount)} ratings)` : '',
    releaseYear(g),
    g.playtime ? `about ${g.playtime} hours to play` : '',
    g.metacritic ? `Metacritic ${g.metacritic}` : '',
  ].filter(Boolean);

  return `
    <article class="rec-card">
      <div class="rec-card__media"><img src="${esc(img)}" alt="${esc(g.name)} artwork" loading="lazy" decoding="async" /></div>
      <div class="rec-card__body">
        <div class="rec-card__head">
          <div>
            <h3><a href="${href}">${esc(g.name)}</a></h3>
            <p class="muted" style="margin:4px 0 0;font-size:.9rem">${esc(facts.join(', '))}</p>
          </div>
          <div class="match-score"><strong>${esc(rec.matchPercent)}%</strong><span>match</span></div>
        </div>
        ${g.genres.length ? `<div class="chip-row">${g.genres.slice(0, 4).map((x) => `<span class="chip chip--plain">${esc(x.name)}</span>`).join('')}</div>` : ''}
        ${
          rec.reasons.length
            ? `<p class="why-title">Why you'll like it</p><ul class="why-list">${rec.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>`
            : `<p class="muted" style="margin:0">A solid, well-reviewed pick for your request.</p>`
        }
        ${renderBreakdown(rec.breakdown)}
        <div class="rec-card__actions">
          <a class="btn btn-primary btn-sm" href="${href}">View details</a>
          ${renderWishButton(g, { variant: 'text' })}
        </div>
      </div>
    </article>`;
}

function renderResults(result) {
  const weights = result.scoring?.weights || {};
  const weightText = Object.entries(weights)
    .map(([k, v]) => `${(WEIGHT_LABELS[k] || k).toLowerCase()} ${v}%`)
    .join(', ');
  const via =
    result.interpretation.source === 'gemini'
      ? 'Your request was interpreted by Gemini'
      : 'Your request was interpreted by QUEST\'s built-in keyword understanding';

  if (!result.recommendations.length) {
    return `
      <div class="container section">
        ${renderEmptyState({
          title: 'No close matches yet',
          text: 'Try describing the mood, length or genre in a different way, or remove a platform or playtime limit.',
          actions: [{ label: 'Explore all games', href: PAGES.explore, variant: 'secondary' }],
        })}
      </div>`;
  }

  return `
    <div class="container section">
      <div class="rec-summary">
        <h2>Your matches</h2>
        ${renderUnderstood(result.interpretation)}
      </div>
      <p class="muted" style="font-size:.9rem">${esc(via)}, then matched against real games from RAWG. Scores weigh ${esc(weightText)}.</p>
      ${result.warnings.map((w) => `<div class="form-alert form-alert--info" role="status">${esc(w)}</div>`).join('')}
      <div class="rec-list">${result.recommendations.map(renderRecCard).join('')}</div>
    </div>`;
}

/**
 * Wire up the recommender box.
 * Expects: #rec-form, #rec-input, #rec-submit, #rec-count, #rec-suggestions, #rec-results
 */
export function mountRecommender() {
  const form = document.getElementById('rec-form');
  const input = document.getElementById('rec-input');
  const submit = document.getElementById('rec-submit');
  const count = document.getElementById('rec-count');
  const suggestions = document.getElementById('rec-suggestions');
  const results = document.getElementById('rec-results');
  if (!form || !input) return;
  const submitHtml = submit.innerHTML;

  suggestions.innerHTML = SUGGESTED_PROMPTS.map((p) => `<button type="button" class="suggestion">${esc(p)}</button>`).join('');
  suggestions.addEventListener('click', (e) => {
    const btn = e.target.closest('.suggestion');
    if (!btn) return;
    input.value = btn.textContent;
    updateCount();
    form.requestSubmit();
  });

  const updateCount = () => {
    count.textContent = `${input.value.length} / 400`;
  };
  input.addEventListener('input', updateCount);
  updateCount();

  // Enter submits; Shift+Enter adds a new line.
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      form.requestSubmit();
    }
  });

  let running = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (running) return;
    const query = input.value.replace(/\s+/g, ' ').trim();
    if (query.length < 3) {
      results.hidden = false;
      results.innerHTML = `<div class="container section">${renderEmptyState({
        title: 'Tell us a bit more',
        text: 'Describe what you feel like playing, for example "a cozy game I can finish in a weekend".',
        error: true,
      })}</div>`;
      input.focus();
      return;
    }

    running = true;
    submit.disabled = true;
    submit.innerHTML = `<span class="spinner" aria-hidden="true"></span><span>Finding games</span>`;
    results.hidden = false;
    results.setAttribute('aria-busy', 'true');
    results.innerHTML = `
      <div class="container section">
        <p class="muted" role="status">Reading your request and searching real games...</p>
        <div class="rec-list">${Array.from({ length: 3 }, () => `<div class="skeleton" style="height:190px;border-radius:16px" aria-hidden="true"></div>`).join('')}</div>
      </div>`;
    results.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });

    try {
      const data = await recommend(query);
      rememberRecommendation(data);
      await loadUserStateQuietly();
      results.innerHTML = renderResults(data);
      syncWishButtons(results);
    } catch (err) {
      results.innerHTML = `<div class="container section">${renderEmptyState({
        title: 'We could not find recommendations',
        text: err.message,
        error: true,
        actions: [{ label: 'Try again', id: 'rec-retry', variant: 'primary' }],
      })}</div>`;
      results.querySelector('#rec-retry')?.addEventListener('click', () => form.requestSubmit());
    } finally {
      running = false;
      submit.disabled = false;
      submit.innerHTML = submitHtml;
      results.removeAttribute('aria-busy');
    }
  });
}

