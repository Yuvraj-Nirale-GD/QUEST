// Wishlist page, backed by Supabase.

import { getGamesByIds } from './api.js';
import { isLoggedIn } from './auth.js';
import { mountChrome, renderEmptyState, renderGameCard, renderLoginPrompt, renderMissingCard, renderNotConfigured, renderSkeleton } from './components.js';
import { PAGES } from './config.js';
import { isSupabaseConfigured } from './supabase.js';
import { fetchWishlist } from './store.js';

const root = document.getElementById('wishlist-root');
let loadSeq = 0;

mountChrome({ active: 'wishlist' }).then(() => load());
document.addEventListener('quest:auth', () => load());
document.addEventListener('quest:changed', (e) => {
  if (e.detail.type === 'wishlist') load({ quiet: true });
});

async function load({ quiet = false } = {}) {
  const seq = ++loadSeq;
  if (!isSupabaseConfigured) {
    root.innerHTML = `<div class="container section">${renderNotConfigured()}</div>`;
    return;
  }
  if (!isLoggedIn()) {
    root.innerHTML = `<div class="container section">${renderLoginPrompt({
      title: 'Log in to see your wishlist',
      text: 'Save games you are interested in and come back to them later.',
    })}</div>`;
    return;
  }
  if (!quiet) root.innerHTML = `<div class="container section"><div class="grid">${renderSkeleton(6)}</div></div>`;

  try {
    const rows = await fetchWishlist();
    if (seq !== loadSeq) return;
    if (!rows.length) {
      root.innerHTML = `<div class="container section">${renderEmptyState({
        title: 'Your wishlist is empty',
        text: 'Tap the heart on any game to save it here.',
        actions: [{ label: 'Explore games', href: PAGES.explore, variant: 'primary' }],
      })}</div>`;
      return;
    }
    const result = await getGamesByIds(rows.map((r) => r.game_id));
    if (seq !== loadSeq) return;
    const byId = new Map(result.games.map((g) => [g.id, g]));
    const cards = rows.map((r) => (byId.has(r.game_id) ? renderGameCard(byId.get(r.game_id), { mode: 'wishlist' }) : renderMissingCard(r.game_id, { mode: 'wishlist' }))).join('');
    root.innerHTML = `
      <div class="container section">
        <p class="muted" id="wishlist-count" role="status" style="margin-bottom:16px">${rows.length} game${rows.length === 1 ? '' : 's'} on your wishlist</p>
        <div class="grid">${cards}</div>
      </div>`;
  } catch (err) {
    if (seq !== loadSeq) return;
    root.innerHTML = `<div class="container section">${renderEmptyState({
      title: 'Could not load your wishlist',
      text: err.message,
      error: true,
      actions: [{ label: 'Try again', id: 'retry-wishlist', variant: 'primary' }],
    })}</div>`;
    root.querySelector('#retry-wishlist')?.addEventListener('click', () => load());
  }
}
