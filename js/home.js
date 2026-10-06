// Home / Discover page: hero + natural-language recommender + live RAWG collections.

import { getGames } from './api.js';
import { loadUserStateQuietly, mountChrome, renderEmptyState, renderGameCard, renderSkeleton, syncWishButtons } from './components.js';
import { PAGES } from './config.js';
import { mountRecommender } from './recommend.js';
import { esc, safeImg } from './utils.js';

mountChrome({ active: 'home' });
mountRecommender();

const SECTIONS = [
  { id: 'featured', preset: 'featured', params: { page_size: 5 }, layout: 'feature' },
  { id: 'trending', preset: 'trending', params: { page_size: 12 }, layout: 'rail', more: `${PAGES.explore}?ordering=-added` },
  { id: 'top-rated', preset: 'top-rated', params: { page_size: 12 }, layout: 'rail', more: `${PAGES.explore}?ordering=-rating&rating=85` },
  { id: 'new', preset: 'new', params: { page_size: 12 }, layout: 'rail', more: `${PAGES.explore}?ordering=-released` },
];

function showPortalGame(game) {
  const image = document.getElementById('portal-image');
  const caption = document.getElementById('portal-caption');
  const src = safeImg(game?.thumb || game?.image);
  if (!image || !src) return;
  // Preload first so the doorway fades to the artwork instead of flashing.
  const probe = new Image();
  probe.addEventListener('load', () => {
    image.setAttribute('href', src);
    requestAnimationFrame(() => image.classList.add('is-loaded'));
  });
  probe.src = src;
  if (caption) {
    caption.innerHTML = `Now showing<br /><a href="${PAGES.game}?id=${encodeURIComponent(game.id)}">${esc(game.name)}</a>`;
  }
}

async function loadSection(section) {
  const el = document.getElementById(`section-${section.id}`);
  if (!el) return;
  const body = el.querySelector('[data-body]');
  const render = (games) => {
    if (!games.length) {
      body.innerHTML = renderEmptyState({ title: 'Nothing to show right now', text: 'Check back in a moment.' });
      return;
    }
    const cards = games.map((g) => renderGameCard(g)).join('');
    // The mosaic needs a full set of five; with fewer games a scrolling row looks better than a gap.
    const mosaic = section.layout === 'feature' && games.length >= 5;
    body.innerHTML = mosaic ? `<div class="feature-grid">${cards}</div>` : `<div class="rail">${cards}</div>`;
    syncWishButtons(body);
  };

  try {
    const data = await getGames({ preset: section.preset, ...section.params });
    await loadUserStateQuietly();
    render(data.games);
    if (section.id === 'featured') showPortalGame(data.games.find((g) => g.image));
  } catch (err) {
    body.innerHTML = renderEmptyState({
      title: 'Could not load these games',
      text: err.message,
      error: true,
      actions: [{ label: 'Try again', id: `retry-${section.id}`, variant: 'secondary' }],
    });
    body.querySelector(`#retry-${section.id}`)?.addEventListener('click', () => {
      body.innerHTML = `<div class="${section.layout === 'feature' ? 'feature-grid' : 'rail'}">${renderSkeleton(section.layout === 'feature' ? 5 : 4)}</div>`;
      loadSection(section);
    });
  }
}

for (const section of SECTIONS) {
  const head = document.querySelector(`#section-${section.id} .section-head`);
  if (head && section.more) {
    head.insertAdjacentHTML('beforeend', `<a class="btn btn-secondary btn-sm" href="${section.more}">See all</a>`);
  }
  const body = document.querySelector(`#section-${section.id} [data-body]`);
  if (body) body.innerHTML = `<div class="${section.layout === 'feature' ? 'feature-grid' : 'rail'}">${renderSkeleton(section.layout === 'feature' ? 5 : 4)}</div>`;
  loadSection(section);
}
