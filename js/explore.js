// Explore page: search, filters, sorting and "load more" over live RAWG data.
// Filter state lives in the URL query string so results can be shared and the back button works.

import { getFilterMeta, getGames } from './api.js';
import { loadUserStateQuietly, mountChrome, renderEmptyState, renderGameCard, renderSkeleton, syncWishButtons } from './components.js';
import { debounce, esc, formatNumber, getParams } from './utils.js';

mountChrome({ active: 'explore' });

const form = document.getElementById('filters');
const grid = document.getElementById('results-grid');
const bar = document.getElementById('results-bar');
const moreWrap = document.getElementById('load-more');
const fields = {
  search: document.getElementById('f-search'),
  genre: document.getElementById('f-genre'),
  platform: document.getElementById('f-platform'),
  rating: document.getElementById('f-rating'),
  playtime: document.getElementById('f-playtime'),
  ordering: document.getElementById('f-ordering'),
};

const ORDER_OPTIONS = [
  { value: '', label: 'Best match' },
  { value: '-rating', label: 'Top rated by players' },
  { value: '-metacritic', label: 'Highest critic score' },
  { value: '-released', label: 'Newest first' },
  { value: 'released', label: 'Oldest first' },
  { value: 'name', label: 'Name, A to Z' },
];

const RATING_OPTIONS = [
  { value: '', label: 'Any score' },
  { value: '60', label: 'Metacritic 60+' },
  { value: '75', label: 'Metacritic 75+' },
  { value: '85', label: 'Metacritic 85+' },
];

const PLAYTIME_OPTIONS = [
  { value: '', label: 'Any length' },
  { value: 'short', label: 'Short (under 5 hrs)' },
  { value: 'medium', label: 'Medium (5 to 15 hrs)' },
  { value: 'long', label: 'Long (15 to 40 hrs)' },
  { value: 'epic', label: 'Epic (40+ hrs)' },
];

let page = 1;
let loaded = 0;
let requestId = 0;
let hasMore = false;
let totalCount = 0;

const optionsHtml = (list) => list.map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join('');

function initControls() {
  fields.rating.innerHTML = optionsHtml(RATING_OPTIONS);
  fields.playtime.innerHTML = optionsHtml(PLAYTIME_OPTIONS);
  fields.ordering.innerHTML = optionsHtml(ORDER_OPTIONS);
  fields.genre.innerHTML = '<option value="">All genres</option>';
  fields.platform.innerHTML = '<option value="">All platforms</option>';

  const params = getParams();
  fields.search.value = params.get('search') || '';
  setSelect(fields.rating, params.get('rating'));
  setSelect(fields.playtime, params.get('playtime'));
  setSelect(fields.ordering, params.get('ordering'));
}

function setSelect(select, value) {
  if (value && [...select.options].some((o) => o.value === value)) select.value = value;
}

async function loadFilterMeta() {
  const params = getParams();
  try {
    const meta = await getFilterMeta();
    fields.genre.innerHTML = `<option value="">All genres</option>${meta.genres.map((g) => `<option value="${esc(g.slug)}">${esc(g.name)}</option>`).join('')}`;
    fields.platform.innerHTML = `<option value="">All platforms</option>${meta.platforms.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}`;
    setSelect(fields.genre, params.get('genre'));
    setSelect(fields.platform, params.get('platform'));
  } catch {
    // Filters still work for search and sorting; only the dropdown lists are missing.
  }
}

function currentFilters() {
  return {
    search: fields.search.value.trim(),
    genre: fields.genre.value,
    platform: fields.platform.value,
    rating: fields.rating.value,
    playtime: fields.playtime.value,
    ordering: fields.ordering.value,
  };
}

function syncUrl(f) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v) q.set(k, v);
  const qs = q.toString();
  history.replaceState(null, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
}

function apiParams(f, pageNumber) {
  const params = { page: pageNumber, page_size: 24 };
  if (f.search) params.search = f.search;
  if (f.genre) params.genres = f.genre;
  if (f.platform) params.platforms = f.platform;
  if (f.rating) params.metacritic = `${f.rating},100`;
  if (f.playtime) params.playtime = f.playtime;
  if (f.ordering) params.ordering = f.ordering;
  return params;
}

function describe(f) {
  const bits = [];
  if (f.search) bits.push(`matching "${f.search}"`);
  if (f.genre) bits.push(`in ${fields.genre.selectedOptions[0]?.textContent || f.genre}`);
  if (f.platform) bits.push(`on ${fields.platform.selectedOptions[0]?.textContent || 'the chosen platform'}`);
  return bits.join(' ');
}

async function fetchResults({ reset }) {
  const my = ++requestId;
  const f = currentFilters();
  syncUrl(f);

  if (reset) {
    page = 1;
    loaded = 0;
    grid.innerHTML = renderSkeleton(8);
    moreWrap.innerHTML = '';
    bar.textContent = 'Searching games...';
  }
  grid.setAttribute('aria-busy', 'true');

  try {
    const collected = [];
    let data;
    let attempts = 0;
    // The playtime filter is applied after RAWG responds, so a page can come back thin. Keep going a few times.
    do {
      data = await getGames(apiParams(f, page));
      if (my !== requestId) return;
      collected.push(...data.games);
      hasMore = data.hasMore;
      totalCount = data.count;
      attempts += 1;
      if (hasMore) page += 1;
    } while (f.playtime && collected.length < 12 && hasMore && attempts < 4);

    await loadUserStateQuietly();
    if (my !== requestId) return;

    if (reset) grid.innerHTML = '';
    if (!collected.length && loaded === 0) {
      grid.innerHTML = `<div style="grid-column:1/-1">${renderEmptyState({
        title: 'No games found',
        text: 'Try a different search, or loosen a filter.',
        actions: [{ label: 'Clear filters', id: 'clear-filters', variant: 'secondary' }],
      })}</div>`;
      grid.querySelector('#clear-filters')?.addEventListener('click', clearFilters);
      bar.textContent = '';
      moreWrap.innerHTML = '';
      return;
    }

    grid.insertAdjacentHTML('beforeend', collected.map((g) => renderGameCard(g)).join(''));
    loaded += collected.length;
    syncWishButtons(grid);

    const what = describe(f);
    bar.textContent = f.playtime
      ? `Showing ${formatNumber(loaded)} games ${what}`.trim()
      : `${formatNumber(totalCount)} games ${what}`.trim() + (loaded < totalCount ? `, showing ${formatNumber(loaded)}` : '');

    moreWrap.innerHTML = hasMore ? `<button type="button" class="btn btn-secondary btn-lg" id="load-more-btn">Load more games</button>` : '';
    moreWrap.querySelector('#load-more-btn')?.addEventListener('click', onLoadMore);
  } catch (err) {
    if (my !== requestId) return;
    if (reset || !loaded) {
      grid.innerHTML = `<div style="grid-column:1/-1">${renderEmptyState({
        title: 'Could not load games',
        text: err.message,
        error: true,
        actions: [{ label: 'Try again', id: 'retry-results', variant: 'primary' }],
      })}</div>`;
      grid.querySelector('#retry-results')?.addEventListener('click', () => fetchResults({ reset: true }));
      bar.textContent = '';
      moreWrap.innerHTML = '';
    } else {
      moreWrap.innerHTML = `<div class="form-alert form-alert--error" role="alert">${esc(err.message)}</div><button type="button" class="btn btn-secondary" id="load-more-btn">Try again</button>`;
      moreWrap.style.flexDirection = 'column';
      moreWrap.style.alignItems = 'center';
      moreWrap.querySelector('#load-more-btn').addEventListener('click', onLoadMore);
    }
  } finally {
    if (my === requestId) grid.removeAttribute('aria-busy');
  }
}

async function onLoadMore(e) {
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner" aria-hidden="true"></span><span>Loading</span>';
  moreWrap.style.flexDirection = '';
  await fetchResults({ reset: false });
}

function clearFilters() {
  form.reset();
  fields.search.value = '';
  for (const key of ['genre', 'platform', 'rating', 'playtime', 'ordering']) fields[key].value = '';
  fetchResults({ reset: true });
}

initControls();
form.addEventListener('submit', (e) => {
  e.preventDefault();
  fetchResults({ reset: true });
});
form.addEventListener('reset', (e) => {
  e.preventDefault();
  clearFilters();
});
for (const key of ['genre', 'platform', 'rating', 'playtime', 'ordering']) {
  fields[key].addEventListener('change', () => fetchResults({ reset: true }));
}
fields.search.addEventListener('input', debounce(() => fetchResults({ reset: true }), 450));

// Load dropdown lists first (so URL-selected genre/platform are applied), then the first page.
loadFilterMeta().finally(() => fetchResults({ reset: true }));
