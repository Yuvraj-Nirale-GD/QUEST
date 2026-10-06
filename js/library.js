// Personal library dashboard: Playing / Want to Play / Completed, backed by Supabase.

import { getGamesByIds } from './api.js';
import { isLoggedIn } from './auth.js';
import { mountChrome, renderEmptyState, renderGameCard, renderLoginPrompt, renderMissingCard, renderNotConfigured, renderSkeleton } from './components.js';
import { PAGES, STATUSES } from './config.js';
import { isSupabaseConfigured } from './supabase.js';
import { fetchLibrary } from './store.js';
import { esc } from './utils.js';

const root = document.getElementById('library-root');
let items = [];
let games = new Map();
let missing = new Set();
let activeTab = 'playing';
let loadSeq = 0;

const EMPTY_COPY = {
  playing: { title: 'Nothing in progress', text: 'Start a game from your Want to Play list, or find something new.' },
  backlog: { title: 'Your Want to Play list is empty', text: 'Add games you plan to play. They will wait here for you.' },
  completed: { title: 'No completed games yet', text: 'When you finish a game, mark it as completed and it will show up here.' },
};

mountChrome({ active: 'library' }).then(() => load());
document.addEventListener('quest:auth', () => load());
document.addEventListener('quest:changed', (e) => {
  if (e.detail.type === 'library') load({ quiet: true });
});

async function load({ quiet = false } = {}) {
  const seq = ++loadSeq;
  if (!isSupabaseConfigured) {
    root.innerHTML = `<div class="container section">${renderNotConfigured()}</div>`;
    return;
  }
  if (!isLoggedIn()) {
    root.innerHTML = `<div class="container section">${renderLoginPrompt({
      title: 'Log in to see your library',
      text: 'Track what you are playing, what you want to play, and what you have finished.',
    })}</div>`;
    return;
  }

  if (!quiet) {
    root.innerHTML = `<div class="container section">
      <div class="stat-grid">${Array.from({ length: 4 }, () => `<div class="skeleton" style="height:84px;border-radius:16px" aria-hidden="true"></div>`).join('')}</div>
      <div class="grid">${renderSkeleton(6)}</div></div>`;
  }

  try {
    items = await fetchLibrary();
    if (seq !== loadSeq) return;
    if (items.length) {
      const result = await getGamesByIds(items.map((i) => i.game_id));
      if (seq !== loadSeq) return;
      games = new Map(result.games.map((g) => [g.id, g]));
      missing = new Set(result.missing.filter((m) => m.reason === 'not_found').map((m) => m.id));
      // Games that failed for a temporary reason (rate limit, timeout) are shown as unavailable for now.
      for (const m of result.missing) if (m.reason !== 'not_found') missing.add(m.id);
    } else {
      games = new Map();
      missing = new Set();
    }
    render();
  } catch (err) {
    if (seq !== loadSeq) return;
    root.innerHTML = `<div class="container section">${renderEmptyState({
      title: 'Could not load your library',
      text: err.message,
      error: true,
      actions: [{ label: 'Try again', id: 'retry-library', variant: 'primary' }],
    })}</div>`;
    root.querySelector('#retry-library')?.addEventListener('click', () => load());
  }
}

function countBy(status) {
  return items.filter((i) => i.status === status).length;
}

function render() {
  const stats = [
    { label: 'Games in Library', value: items.length },
    { label: 'Currently Playing', value: countBy('playing') },
    { label: 'Want to Play', value: countBy('backlog') },
    { label: 'Completed', value: countBy('completed') },
  ];

  const visible = items.filter((i) => i.status === activeTab);
  const cards = visible
    .map((i) => (games.has(i.game_id) ? renderGameCard(games.get(i.game_id), { mode: 'library', status: i.status }) : renderMissingCard(i.game_id, { mode: 'library', status: i.status })))
    .join('');
  const empty = EMPTY_COPY[activeTab];

  root.innerHTML = `
    <div class="container section">
      <div class="stat-grid">${stats.map((s) => `<div class="stat"><strong>${s.value}</strong><span>${esc(s.label)}</span></div>`).join('')}</div>
      <div class="tabs" role="tablist" aria-label="Library sections">
        ${STATUSES.map(
          (s) => `<button type="button" role="tab" class="tab" id="tab-${s.value}" aria-selected="${s.value === activeTab}" aria-controls="library-panel" tabindex="${s.value === activeTab ? 0 : -1}" data-tab="${s.value}">
            ${esc(s.label)}<span class="count">${countBy(s.value)}</span></button>`,
        ).join('')}
      </div>
      <div id="library-panel" role="tabpanel" aria-labelledby="tab-${activeTab}">
        ${
          visible.length
            ? `<div class="grid">${cards}</div>`
            : renderEmptyState({ ...empty, actions: [{ label: 'Explore games', href: PAGES.explore, variant: 'primary' }] })
        }
      </div>
    </div>`;

  const tabs = [...root.querySelectorAll('[role="tab"]')];
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => {
      activeTab = tab.dataset.tab;
      render();
      root.querySelector(`#tab-${activeTab}`).focus();
    });
    tab.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
      next.click();
    });
  });
}
