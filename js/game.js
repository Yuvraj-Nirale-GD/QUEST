// Game details page.
// Order of content: game info -> why you might like it -> library/wishlist actions -> get the game -> reviews.

import { getGame } from './api.js';
import { isLoggedIn, onAuthChange } from './auth.js';
import {
  icons,
  loadUserStateQuietly,
  mountChrome,
  placeholderUrl,
  renderEmptyState,
  renderLoading,
  renderMetacritic,
  renderStars,
  renderToast,
  syncWishButtons,
} from './components.js';
import { PAGES, STATUSES, STATUS_LABEL } from './config.js';
import { readRememberedRecommendation } from './recommend.js';
import { isSupabaseConfigured, NOT_CONFIGURED_MESSAGE } from './supabase.js';
import * as store from './store.js';
import { getUser } from './auth.js';
import { esc, formatDate, formatDateTime, formatNumber, getParams, loginUrl, safeHref, safeImg } from './utils.js';

const root = document.getElementById('game-root');
const gameId = getParams().get('id') || '';

let data = null; // API payload for this game
let reviewState = { list: [], summary: { average: null, count: 0 }, error: '' };

mountChrome({ active: '' }).then(() => init());

// ---------------------------------------------------------------- bootstrap

async function init() {
  if (!/^\d{1,9}$/.test(gameId)) {
    return showNotFound('That link does not point to a game.', 'The game id is missing or not valid.');
  }
  root.innerHTML = `<div class="container section">${renderLoading('Loading game')}<div class="skeleton" style="height:320px;border-radius:16px;margin-top:12px"></div></div>`;
  try {
    data = await getGame(gameId);
  } catch (err) {
    if (err.status === 404) return showNotFound('Game not found', 'This game is not in the database, or it was removed.');
    root.innerHTML = `<div class="container section">${renderEmptyState({
      title: 'Could not load this game',
      text: err.message,
      error: true,
      actions: [
        { label: 'Try again', id: 'retry-game', variant: 'primary' },
        { label: 'Back to Explore', href: PAGES.explore, variant: 'secondary' },
      ],
    })}</div>`;
    root.querySelector('#retry-game')?.addEventListener('click', init);
    return;
  }

  await loadUserStateQuietly();
  document.title = `${data.game.name} | QUEST`;
  const desc = document.querySelector('meta[name="description"]');
  if (desc) desc.content = `${data.game.name}: ratings, playtime, platforms and where to get it on QUEST.`;

  render();
  loadReviews();
  onAuthChange(async () => {
    await loadUserStateQuietly();
    renderActions();
    renderReviews();
    syncWishButtons();
  });
}

function showNotFound(title, text) {
  document.title = 'Game not found | QUEST';
  root.innerHTML = `<div class="container section">${renderEmptyState({
    title,
    text,
    actions: [
      { label: 'Explore games', href: PAGES.explore, variant: 'primary' },
      { label: 'Back home', href: PAGES.home, variant: 'secondary' },
    ],
  })}</div>`;
}

// ---------------------------------------------------------------- main render

function render() {
  const { game } = data;
  const banner = safeImg(game.image) || safeImg(game.imageAlt);

  root.innerHTML = `
    <div class="game-banner">
      ${banner ? `<img src="${esc(banner)}" alt="${esc(game.name)} key art" decoding="async" />` : `<img src="${placeholderUrl}" alt="" />`}
    </div>
    <div class="container">
      <div class="game-layout">
        <section class="g-info" aria-labelledby="game-title">${renderInfo()}</section>
        <section class="g-why panel panel--soft" aria-labelledby="why-title">${renderWhy()}</section>
        <aside class="g-side" aria-label="Save and get this game">
          <div class="side-stack">
            <div class="panel" id="actions-panel"></div>
            <div class="panel" id="store-panel">${renderStores()}</div>
          </div>
        </aside>
        <section class="g-details" aria-label="About this game">${renderDetails()}</section>
        <section class="g-reviews panel" id="reviews" aria-labelledby="reviews-title">
          <h2 id="reviews-title">Reviews</h2>
          <div id="reviews-body">${renderLoading('Loading reviews')}</div>
        </section>
      </div>
    </div>
    <div class="lightbox" id="lightbox" role="dialog" aria-modal="true" aria-label="Screenshot viewer">
      <button type="button" class="icon-btn" id="lightbox-close" aria-label="Close screenshot">${icons.close}</button>
      <img id="lightbox-img" alt="" />
    </div>`;

  renderActions();
  wireDetails();
}

function renderInfo() {
  const { game } = data;
  const rating = game.rating
    ? `${renderStars(game.rating)} <strong>${esc(game.rating.toFixed(1))}</strong> <span class="muted">from ${esc(formatNumber(game.ratingsCount))} ratings on RAWG</span>`
    : `<span class="muted">Not rated yet</span>`;

  const facts = [
    ['Released', game.released ? formatDate(game.released) : game.tba ? 'To be announced' : 'Not announced'],
    ['Average playtime', game.playtime ? `About ${game.playtime} hours` : 'Not enough data'],
    ['Metacritic', game.metacritic ? renderMetacritic(game.metacritic) : 'No critic score'],
    game.developers.length ? ['Developer', esc(game.developers.slice(0, 2).join(', '))] : null,
    game.publishers.length ? ['Publisher', esc(game.publishers.slice(0, 2).join(', '))] : null,
    game.esrb ? ['Age rating', esc(game.esrb)] : null,
  ].filter(Boolean);

  return `
    <h1 class="game-title" id="game-title">${esc(game.name)}</h1>
    <div class="rating-line" style="display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px;margin-bottom:14px">${rating}</div>
    ${
      game.genres.length
        ? `<div class="chip-row" aria-label="Genres">${game.genres.map((g) => `<a class="chip" href="${PAGES.explore}?genre=${encodeURIComponent(g.slug)}">${esc(g.name)}</a>`).join('')}</div>`
        : ''
    }
    <dl class="fact-grid">
      ${facts.map(([k, v]) => `<div class="fact"><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join('')}
    </dl>
    ${
      game.platforms.length
        ? `<div><h2 style="font-size:1rem;margin-bottom:8px">Platforms</h2><div class="chip-row">${game.platforms.map((p) => `<span class="chip chip--plain">${esc(p.name)}</span>`).join('')}</div></div>`
        : ''
    }`;
}

function renderWhy() {
  const { game } = data;
  const remembered = readRememberedRecommendation(game.id);
  const points = [];

  if (remembered) {
    for (const r of remembered.reasons) points.push(r);
  } else {
    if (game.rating && game.rating >= 3.8 && game.ratingsCount >= 50) {
      points.push(`Rated ${game.rating.toFixed(1)} out of 5 by ${formatNumber(game.ratingsCount)} players on RAWG`);
    }
    if (game.metacritic && game.metacritic >= 70) points.push(`Critics gave it ${game.metacritic} on Metacritic`);
    if (game.playtime) {
      const length = game.playtime <= 8 ? 'a short game' : game.playtime <= 20 ? 'a mid-length game' : 'a long game';
      points.push(`Takes about ${game.playtime} hours on average, so it is ${length}`);
    }
    if (game.genres.length) points.push(`Genres: ${game.genres.map((g) => g.name).join(', ')}`);
  }
  const tags = game.tags.slice(0, 8);

  return `
    <h2 id="why-title">Why you might like it</h2>
    ${
      remembered
        ? `<p class="muted" style="margin-bottom:10px"><strong style="color:var(--color-primary-dark)">${esc(remembered.matchPercent)}% match</strong> for your request: "${esc(remembered.query)}"</p>`
        : `<p class="muted" style="margin-bottom:10px">What the data says about this game.</p>`
    }
    ${points.length ? `<ul class="why-list">${points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : `<p class="muted" style="margin:0">There is not much data about this game yet.</p>`}
    ${tags.length ? `<div class="chip-row" style="margin-top:14px" aria-label="Popular tags">${tags.map((t) => `<span class="chip chip--plain">${esc(t.name)}</span>`).join('')}</div>` : ''}`;
}

function renderDetails() {
  const { game, screenshots } = data;
  const paras = game.description || [];
  const long = paras.join(' ').length > 900;
  return `
    <div class="panel">
      <h2>About</h2>
      ${
        paras.length
          ? `<div class="description ${long ? 'is-collapsed' : ''}" id="description">${paras.map((p) => `<p>${esc(p)}</p>`).join('')}</div>
             ${long ? `<button type="button" class="btn btn-ghost btn-sm" id="desc-toggle" aria-expanded="false" aria-controls="description">Read more</button>` : ''}`
          : `<p class="muted" style="margin:0">No description is available for this game yet.</p>`
      }
    </div>
    ${
      screenshots.length
        ? `<div class="panel">
            <h2>Screenshots</h2>
            <div class="screenshots">
              ${screenshots
                .map(
                  (s, i) => `<button type="button" data-shot="${esc(s.url)}" aria-label="Open screenshot ${i + 1} of ${screenshots.length}">
                    <img src="${esc(safeImg(s.thumb) || safeImg(s.url))}" alt="${esc(game.name)} screenshot ${i + 1}" loading="lazy" decoding="async" /></button>`,
                )
                .join('')}
            </div>
          </div>`
        : ''
    }`;
}

function wireDetails() {
  const toggle = document.getElementById('desc-toggle');
  const desc = document.getElementById('description');
  toggle?.addEventListener('click', () => {
    const collapsed = desc.classList.toggle('is-collapsed');
    toggle.textContent = collapsed ? 'Read more' : 'Show less';
    toggle.setAttribute('aria-expanded', String(!collapsed));
  });

  const box = document.getElementById('lightbox');
  const img = document.getElementById('lightbox-img');
  const close = document.getElementById('lightbox-close');
  let opener = null;
  const closeBox = () => {
    box.classList.remove('is-open');
    img.removeAttribute('src');
    opener?.focus();
  };
  document.querySelector('.screenshots')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-shot]');
    if (!btn) return;
    opener = btn;
    img.src = btn.dataset.shot;
    img.alt = btn.querySelector('img')?.alt || 'Screenshot';
    box.classList.add('is-open');
    close.focus();
  });
  close.addEventListener('click', closeBox);
  box.addEventListener('click', (e) => {
    if (e.target === box) closeBox();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && box.classList.contains('is-open')) closeBox();
  });
}

// ---------------------------------------------------------------- library / wishlist actions

function renderActions() {
  const panel = document.getElementById('actions-panel');
  if (!panel) return;
  const { game } = data;

  if (!isSupabaseConfigured) {
    panel.innerHTML = `<h2>Your library</h2><p class="notice">${esc(NOT_CONFIGURED_MESSAGE)}</p>`;
    return;
  }
  if (!isLoggedIn()) {
    panel.innerHTML = `
      <h2>Save this game</h2>
      <p class="muted" style="font-size:.95rem">Log in to add it to your library or wishlist and track your progress.</p>
      <div class="action-stack">
        <a class="btn btn-primary btn-block" href="${loginUrl()}">Log in</a>
        <a class="btn btn-secondary btn-block" href="${PAGES.login}?mode=signup&next=${encodeURIComponent(window.location.pathname + window.location.search)}">Create an account</a>
      </div>`;
    return;
  }

  const status = store.libraryStatus(game.id);
  const pressed = store.isWishlisted(game.id);
  panel.innerHTML = `
    <h2>Your library</h2>
    <div class="action-stack">
      ${
        status
          ? `<div role="group" aria-label="Library status">
               <p class="muted" style="margin:0 0 4px;font-size:.9rem">In your library as <strong>${esc(STATUS_LABEL[status])}</strong></p>
               <div class="status-group">
                 ${STATUSES.map((s) => `<button type="button" class="btn btn-secondary btn-sm ${s.value === status ? 'is-active' : ''}" data-lib="set" data-status="${s.value}" aria-pressed="${s.value === status}">${esc(s.label)}</button>`).join('')}
               </div>
             </div>
             <button type="button" class="btn btn-ghost btn-sm" data-lib="remove">Remove from library</button>`
          : `<button type="button" class="btn btn-primary btn-lg btn-block" data-lib="add">${icons.plus}<span>Add to Library</span></button>`
      }
      <button type="button" class="btn btn-secondary btn-block" data-action="wish-toggle" data-id="${game.id}" data-name="${esc(game.name)}" aria-pressed="${pressed}">
        ${icons.heart}<span class="wish-label">${pressed ? 'On your wishlist' : 'Add to Wishlist'}</span>
      </button>
    </div>`;
  panel.querySelector('.wish-label').textContent = pressed ? 'On your wishlist' : 'Add to Wishlist';
}

document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-lib]');
  if (!btn || !data) return;
  const kind = btn.dataset.lib;
  btn.disabled = true;
  try {
    if (kind === 'remove') {
      await store.removeFromLibrary(data.game.id);
      renderToast('Removed from library', { type: 'info' });
    } else {
      const status = kind === 'add' ? 'backlog' : btn.dataset.status;
      await store.setLibraryStatus(data.game.id, status);
      renderToast(kind === 'add' ? 'Added to library as Want to Play' : status === 'completed' ? 'Game marked as completed' : `Moved to ${STATUS_LABEL[status]}`);
    }
    renderActions();
  } catch (err) {
    renderToast(err.message, { type: 'error' });
    btn.disabled = false;
  }
});

// ---------------------------------------------------------------- get the game

function storeInitial(name) {
  return esc(name.replace(/^(the|a)\s+/i, '').charAt(0).toUpperCase());
}

function renderStores() {
  const { storeLinks, officialWebsite } = data;
  const site = safeHref(officialWebsite);
  const websiteBtn = site
    ? `<a class="btn btn-secondary btn-block" style="margin-top:12px" href="${esc(site)}" target="_blank" rel="noopener noreferrer">Official website${icons.external}</a>`
    : '';
  let body = '';

  if (storeLinks.status === 'available') {
    body = `
      <p class="muted" style="margin:0;font-size:.95rem">Available on</p>
      <ul class="store-list">
        ${storeLinks.stores
          .map((s) => {
            const href = safeHref(s.url);
            if (!href) return '';
            return `<li><a class="store-link" href="${esc(href)}" target="_blank" rel="noopener noreferrer" aria-label="Get on ${esc(s.name)} (opens in a new tab)">
              <span class="store-icon" aria-hidden="true">${storeInitial(s.name)}</span>
              <span class="store-name">Get on ${esc(s.name)}</span>${icons.external.replace('<svg', '<svg class="ext"')}</a></li>`;
          })
          .join('')}
      </ul>`;
  } else if (storeLinks.status === 'unavailable') {
    body = `
      <p class="muted" style="margin:0;font-size:.95rem">This game is listed on these stores:</p>
      <ul class="store-list">
        ${storeLinks.listed.map((s) => `<li><span class="store-link store-link--listed"><span class="store-icon" aria-hidden="true">${storeInitial(s.name)}</span><span class="store-name">${esc(s.name)}</span></span></li>`).join('')}
      </ul>
      <p class="notice">Direct store links are not available for this game right now. Search for the title on the store${site ? ', or use the official website' : ''}.</p>`;
  } else {
    body = `<p class="notice" style="margin-top:0">No stores are listed for this game yet.${site ? ' The official website may say where to get it.' : ''}</p>`;
  }

  return `<h2>Get the game</h2>${body}${websiteBtn}`;
}

// ---------------------------------------------------------------- reviews

async function loadReviews() {
  if (!isSupabaseConfigured) {
    reviewState.error = NOT_CONFIGURED_MESSAGE;
    return renderReviews();
  }
  try {
    const [list, summary] = await Promise.all([store.fetchReviews(gameId), store.fetchReviewSummary(gameId)]);
    reviewState = { list, summary, error: '' };
  } catch (err) {
    reviewState = { list: [], summary: { average: null, count: 0 }, error: err.message };
  }
  renderReviews();
}

function myReview() {
  const user = getUser();
  return user ? reviewState.list.find((r) => r.user_id === user.id) : null;
}

function renderReviewItem(r, mine) {
  const name = r.profiles?.display_name || 'Player';
  return `
    <article class="review ${mine ? 'review--mine' : ''}" ${mine ? 'aria-label="Your review"' : ''}>
      <header>
        <span class="who">${esc(mine ? `${name} (you)` : name)}</span>
        ${renderStars(r.rating)}
        <time datetime="${esc(r.created_at)}">${esc(formatDateTime(r.created_at))}</time>
      </header>
      ${r.review_text ? `<p>${esc(r.review_text)}</p>` : '<p class="muted">Rated without a written review.</p>'}
    </article>`;
}

function renderReviewForm(existing) {
  const current = existing?.rating || 0;
  return `
    <form id="review-form" novalidate>
      <h3 style="margin-bottom:10px">${existing ? 'Edit your review' : 'Write a review'}</h3>
      <fieldset class="star-input" aria-describedby="review-rating-error">
        <legend>Your rating</legend>
        ${[1, 2, 3, 4, 5]
          .map(
            (n) => `<label title="${n} star${n > 1 ? 's' : ''}">
              <input class="visually-hidden" type="radio" name="rating" value="${n}" ${n === current ? 'checked' : ''} aria-label="${n} star${n > 1 ? 's' : ''}" />
              ${icons.star}
            </label>`,
          )
          .join('')}
      </fieldset>
      <p class="field-error" id="review-rating-error" role="alert"></p>
      <div class="field" style="margin-top:12px">
        <label for="review-text">Your thoughts (optional)</label>
        <textarea class="textarea" id="review-text" name="text" maxlength="2000" placeholder="What did you think of it?">${esc(existing?.review_text || '')}</textarea>
        <span class="field-hint" id="review-count">0 / 2000</span>
      </div>
      <div class="form-row">
        <button type="submit" class="btn btn-primary">${existing ? 'Update review' : 'Submit review'}</button>
        ${existing ? `<button type="button" class="btn btn-danger" id="review-delete">Delete review</button>` : ''}
      </div>
    </form>`;
}

function renderReviews() {
  const body = document.getElementById('reviews-body');
  if (!body) return;
  const { list, summary, error } = reviewState;
  const mine = myReview();
  const others = list.filter((r) => !mine || r.id !== mine.id);

  const summaryHtml = summary.count
    ? `<div class="review-summary"><strong>${esc(summary.average.toFixed(1))}</strong><div>${renderStars(summary.average)}<div class="muted" style="font-size:.9rem">${esc(formatNumber(summary.count))} QUEST review${summary.count === 1 ? '' : 's'}</div></div></div>`
    : `<p class="muted">No QUEST reviews yet. Be the first to share what you think.</p>`;

  let formHtml;
  if (!isSupabaseConfigured) formHtml = '';
  else if (!isLoggedIn()) {
    formHtml = `<div class="form-alert form-alert--info" style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;justify-content:space-between">
      <span>Log in to rate and review this game.</span>
      <a class="btn btn-primary btn-sm" href="${loginUrl()}">Log in</a></div>`;
  } else formHtml = renderReviewForm(mine);

  body.innerHTML = `
    ${error ? `<div class="form-alert form-alert--error" role="alert">${esc(error)}</div>` : summaryHtml}
    ${formHtml}
    <div style="margin-top:12px">
      ${mine ? renderReviewItem(mine, true) : ''}
      ${others.map((r) => renderReviewItem(r, false)).join('')}
    </div>`;
  wireReviewForm();
}

function wireReviewForm() {
  const form = document.getElementById('review-form');
  if (!form) return;
  const labels = [...form.querySelectorAll('.star-input label')];
  const text = form.querySelector('#review-text');
  const count = form.querySelector('#review-count');
  const errorEl = form.querySelector('#review-rating-error');

  const paint = (hover) => {
    const checked = Number(form.querySelector('input[name="rating"]:checked')?.value || 0);
    const level = hover || checked;
    labels.forEach((label, i) => label.classList.toggle('is-lit', i < level));
  };
  labels.forEach((label, i) => {
    label.addEventListener('mouseenter', () => paint(i + 1));
    label.addEventListener('mouseleave', () => paint(0));
  });
  form.addEventListener('change', () => {
    errorEl.textContent = '';
    paint(0);
  });
  const updateCount = () => (count.textContent = `${text.value.length} / 2000`);
  text.addEventListener('input', updateCount);
  updateCount();
  paint(0);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const rating = Number(form.querySelector('input[name="rating"]:checked')?.value || 0);
    if (!rating) {
      errorEl.textContent = 'Choose a star rating before you submit.';
      return;
    }
    const wasEditing = Boolean(myReview());
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    submit.innerHTML = '<span class="spinner" aria-hidden="true"></span><span>Saving</span>';
    try {
      await store.saveReview(gameId, rating, text.value);
      renderToast(wasEditing ? 'Review updated' : 'Review submitted');
      await loadReviews();
    } catch (err) {
      renderToast(err.message, { type: 'error' });
      submit.disabled = false;
      submit.textContent = wasEditing ? 'Update review' : 'Submit review';
    }
  });

  form.querySelector('#review-delete')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      await store.deleteReview(gameId);
      renderToast('Review deleted', { type: 'info' });
      await loadReviews();
    } catch (err) {
      renderToast(err.message, { type: 'error' });
      btn.disabled = false;
    }
  });
}

