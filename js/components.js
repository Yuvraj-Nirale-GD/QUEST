// Reusable UI building blocks. Each render* function returns an HTML string (all dynamic values escaped)
// or, for toasts, creates a DOM element. mountChrome() wires up the header, footer and global actions.

import markUrl from '../assets/quest-mark.png';
import wordmarkUrl from '../assets/quest-wordmark.png';
import logoUrl from '../assets/quest-logo.png';
import placeholderUrl from '../assets/placeholder-game.svg';

import { PAGES, RAWG_URL, STATUSES, STATUS_LABEL } from './config.js';
import { displayNameFor, getUser, initAuth, onAuthChange } from './auth.js';
import { isSupabaseConfigured, NOT_CONFIGURED_MESSAGE } from './supabase.js';
import * as store from './store.js';
import { esc, formatNumber, loginUrl, releaseYear, safeImg } from './utils.js';

export { placeholderUrl, markUrl, logoUrl, wordmarkUrl };

// ---------------------------------------------------------------- icons

const svg = (body, extra = '') =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false" ${extra}>${body}</svg>`;

export const icons = {
  search: svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
  menu: svg('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  close: svg('<path d="M6 6l12 12M18 6 6 18"/>'),
  heart: svg('<path d="M20.8 5.6a5.2 5.2 0 0 0-7.4 0L12 7l-1.4-1.4a5.2 5.2 0 0 0-7.4 7.4L12 21.8l8.8-8.8a5.2 5.2 0 0 0 0-7.4Z"/>'),
  external: svg('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  check: svg('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
  spark: svg('<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z"/>'),
  trash: svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12M9 7V4h6v3"/>'),
  star: `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9L12 2.5Z"/></svg>`,
  arrow: svg('<path d="M5 12h14M13 6l6 6-6 6"/>'),
};

// ---------------------------------------------------------------- toast

function toastRegion() {
  let region = document.getElementById('toast-region');
  if (!region) {
    region = document.createElement('div');
    region.id = 'toast-region';
    region.className = 'toast-region';
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    document.body.appendChild(region);
  }
  return region;
}

/** Show a toast. type: success | error | info. Optional action: { label, href }. */
export function renderToast(message, { type = 'success', duration = 3800, action } = {}) {
  const el = document.createElement('div');
  el.className = `toast toast--${type}`;
  const text = document.createElement('span');
  text.textContent = message;
  el.appendChild(text);
  if (action?.href) {
    const link = document.createElement('a');
    link.href = action.href;
    link.textContent = action.label;
    link.style.cssText = 'color:#fff;font-weight:600;margin-left:auto;white-space:nowrap';
    el.appendChild(link);
  }
  const region = toastRegion();
  region.appendChild(el);
  const remove = () => {
    el.classList.add('is-leaving');
    setTimeout(() => el.remove(), 220);
  };
  setTimeout(remove, type === 'error' ? Math.max(duration, 5200) : duration);
  while (region.children.length > 3) region.firstElementChild.remove();
  return el;
}
export const toast = renderToast;

// ---------------------------------------------------------------- states

export function renderSkeleton(count = 8) {
  const card = `
    <div class="skeleton-card" aria-hidden="true">
      <div class="skeleton sk-media"></div>
      <div class="sk-body">
        <div class="skeleton sk-line w-70"></div>
        <div class="skeleton sk-line w-90"></div>
        <div class="skeleton sk-line w-40"></div>
      </div>
    </div>`;
  return Array.from({ length: count }, () => card).join('');
}

export function renderLoading(text = 'Loading') {
  return `<div class="loading-inline" role="status"><span class="spinner" aria-hidden="true"></span><span>${esc(text)}</span></div>`;
}

/** actions: [{ label, href?, id?, variant? }] */
export function renderEmptyState({ title, text = '', actions = [], error = false }) {
  const buttons = actions
    .map((a) =>
      a.href
        ? `<a class="btn btn-${a.variant || 'primary'}" href="${esc(a.href)}">${esc(a.label)}</a>`
        : `<button type="button" class="btn btn-${a.variant || 'primary'}" ${a.id ? `id="${esc(a.id)}"` : ''}>${esc(a.label)}</button>`,
    )
    .join('');
  return `
    <div class="empty ${error ? 'empty--error' : ''}" ${error ? 'role="alert"' : ''}>
      <img src="${markUrl}" alt="" width="56" height="56" />
      <h3>${esc(title)}</h3>
      ${text ? `<p>${esc(text)}</p>` : ''}
      <div>${buttons}</div>
    </div>`;
}

export function renderNotConfigured() {
  return renderEmptyState({
    title: 'Accounts are not connected yet',
    text: NOT_CONFIGURED_MESSAGE,
    error: true,
  });
}

export function renderLoginPrompt({ title, text }) {
  return renderEmptyState({
    title,
    text,
    actions: [
      { label: 'Log in', href: loginUrl(), variant: 'primary' },
      { label: 'Create an account', href: `${PAGES.login}?mode=signup&next=${encodeURIComponent(window.location.pathname + window.location.search)}`, variant: 'secondary' },
    ],
  });
}

// ---------------------------------------------------------------- game pieces

export function renderStars(value, { max = 5 } = {}) {
  const full = Math.round(value || 0);
  return `<span class="stars" role="img" aria-label="${esc((value || 0).toFixed(1))} out of ${max} stars">${Array.from({ length: max }, (_, i) =>
    `<span style="${i < full ? '' : 'opacity:.25'}">${icons.star}</span>`,
  ).join('')}</span>`;
}

export function renderRating(game) {
  if (!game.rating) return `<span class="muted">Not rated yet</span>`;
  return `<span class="rating" title="Average player rating on RAWG">${icons.star}${esc(game.rating.toFixed(1))}<small>(${esc(formatNumber(game.ratingsCount))})</small></span>`;
}

export function renderMetacritic(score) {
  if (!score) return '';
  const tier = score >= 75 ? '' : score >= 50 ? 'metacritic--mid' : 'metacritic--low';
  return `<span class="metacritic ${tier}" title="Metacritic score">${esc(score)}</span>`;
}

const wishLabel = (name, pressed) => `${pressed ? 'Remove' : 'Add'} ${name} ${pressed ? 'from' : 'to'} wishlist`;

export function renderWishButton(game, { withLabel = false, variant = 'icon' } = {}) {
  const pressed = store.isWishlisted(game.id);
  const name = esc(game.name);
  if (variant === 'text') {
    return `<button type="button" class="btn btn-secondary btn-sm" data-action="wish-toggle" data-id="${game.id}" data-name="${name}" aria-pressed="${pressed}">
      ${icons.heart}<span class="wish-label">${pressed ? 'On your wishlist' : 'Add to wishlist'}</span></button>`;
  }
  return `<button type="button" class="wish-btn" data-action="wish-toggle" data-id="${game.id}" data-name="${name}" aria-pressed="${pressed}" aria-label="${wishLabel(name, pressed)}" title="${pressed ? 'On your wishlist' : 'Add to wishlist'}">${icons.heart}${withLabel ? '<span class="visually-hidden">Wishlist</span>' : ''}</button>`;
}

/**
 * Game card.
 * mode: 'browse' (heart button) | 'library' (status select + remove) | 'wishlist' (move + remove) | 'plain'
 */
export function renderGameCard(game, { mode = 'browse', status = null, matchPercent = null } = {}) {
  const name = esc(game.name);
  const img = safeImg(game.thumb || game.image) || placeholderUrl;
  const href = `${PAGES.game}?id=${encodeURIComponent(game.id)}`;
  const genres = (game.genres || []).slice(0, 3).map((g) => g.name).join(', ');
  const platforms = (game.parentPlatforms || []).slice(0, 4).map((p) => p.name).join(', ');
  const meta = [
    renderRating(game),
    `<span>${esc(releaseYear(game))}</span>`,
    game.playtime ? `<span title="Average time to play, from RAWG">~${esc(game.playtime)} hrs</span>` : '',
    renderMetacritic(game.metacritic),
  ]
    .filter(Boolean)
    .join('');

  let actions = '';
  if (mode === 'library') {
    actions = `
      <div class="game-card__actions">
        <label class="visually-hidden" for="status-${game.id}">Status for ${name}</label>
        <select class="select" id="status-${game.id}" data-action="library-status" data-id="${game.id}">
          ${STATUSES.map((s) => `<option value="${s.value}" ${s.value === status ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}
        </select>
        <button type="button" class="btn btn-danger btn-sm" data-action="library-remove" data-id="${game.id}" aria-label="Remove ${name} from library">Remove</button>
      </div>`;
  } else if (mode === 'wishlist') {
    actions = `
      <div class="game-card__actions">
        <button type="button" class="btn btn-primary btn-sm" data-action="wishlist-to-library" data-id="${game.id}">Move to library</button>
        <button type="button" class="btn btn-secondary btn-sm" data-action="wishlist-remove" data-id="${game.id}" aria-label="Remove ${name} from wishlist">Remove</button>
      </div>`;
  }

  return `
    <article class="game-card" data-game-id="${game.id}">
      <div class="game-card__media">
        <img src="${esc(img)}" alt="${name} artwork" loading="lazy" decoding="async" width="600" height="400" />
        ${mode === 'browse' ? renderWishButton(game) : ''}
        ${matchPercent !== null ? `<span class="match-badge">${esc(matchPercent)}% match</span>` : ''}
      </div>
      <div class="game-card__body">
        <h3 class="game-card__title"><a href="${href}">${name}</a></h3>
        <div class="game-card__meta">${meta}</div>
        ${genres ? `<div class="game-card__genres">${esc(genres)}</div>` : ''}
        ${platforms ? `<div class="game-card__platforms">${esc(platforms)}</div>` : ''}
        ${actions}
      </div>
    </article>`;
}

/** Card for a saved game that RAWG no longer returns. */
export function renderMissingCard(id, { mode, status }) {
  const game = { id, name: `Game #${id} (unavailable)`, thumb: null, image: null, genres: [], parentPlatforms: [], rating: null, ratingsCount: 0, released: null, tba: false };
  return renderGameCard(game, { mode, status }).replace(/<span>Unreleased<\/span>/, '<span>No longer in the game database</span>');
}

// ---------------------------------------------------------------- chrome

const NAV = [
  { key: 'home', label: 'Discover', href: PAGES.home },
  { key: 'explore', label: 'Explore', href: PAGES.explore },
  { key: 'library', label: 'Library', href: PAGES.library },
  { key: 'wishlist', label: 'Wishlist', href: PAGES.wishlist },
];

export function renderNavbar(active) {
  return `
    <a class="skip-link" href="#main">Skip to content</a>
    <div class="container nav-inner">
      <a class="brand" href="${PAGES.home}" aria-label="QUEST home">
        <img class="brand-mark" src="${markUrl}" alt="" width="38" height="38" />
        <img class="brand-word" src="${wordmarkUrl}" alt="QUEST" width="100" height="15" />
      </a>
      <nav id="primary-nav" class="nav-links" aria-label="Primary">
        ${NAV.map((n) => `<a href="${n.href}" ${n.key === active ? 'aria-current="page"' : ''}>${n.label}</a>`).join('')}
      </nav>
      <div class="nav-actions">
        <button type="button" class="icon-btn" id="search-toggle" aria-label="Search games" aria-expanded="false" aria-controls="search-drawer">${icons.search}</button>
        <div id="nav-auth"></div>
        <button type="button" class="icon-btn nav-toggle" id="nav-toggle" aria-label="Open menu" aria-expanded="false" aria-controls="primary-nav">${icons.menu}</button>
      </div>
    </div>
    <div class="search-drawer" id="search-drawer" inert>
      <div class="container">
        <form role="search" id="nav-search-form" action="${PAGES.explore}" method="get">
          <label class="visually-hidden" for="nav-search">Search games</label>
          <input class="input" id="nav-search" name="search" type="search" placeholder="Search for a game" maxlength="100" autocomplete="off" />
          <button class="btn btn-primary" type="submit">Search</button>
        </form>
      </div>
    </div>`;
}

export function renderNavAuth(user) {
  if (!user) {
    return `<a class="btn btn-primary btn-sm" href="${loginUrl()}">Log in</a>`;
  }
  const name = displayNameFor(user);
  return `<a class="user-chip" href="${PAGES.profile}" aria-label="Your profile (${esc(name)})">
    <span class="avatar" aria-hidden="true">${esc(name.charAt(0).toUpperCase())}</span><span>${esc(name)}</span></a>`;
}

export function renderFooter() {
  return `
    <div class="container">
      <div class="footer-grid">
        <div class="footer-brand">
          <img src="${logoUrl}" alt="QUEST: find your next adventure" width="120" height="118" />
          <p>A portal into your next gaming experience. Describe what you feel like playing and QUEST finds real games that fit.</p>
        </div>
        <div class="footer-col">
          <h4>Browse</h4>
          <ul>
            <li><a href="${PAGES.home}">Discover</a></li>
            <li><a href="${PAGES.explore}">Explore all games</a></li>
            <li><a href="${PAGES.explore}?ordering=-rating">Top rated</a></li>
          </ul>
        </div>
        <div class="footer-col">
          <h4>Your space</h4>
          <ul>
            <li><a href="${PAGES.library}">Library</a></li>
            <li><a href="${PAGES.wishlist}">Wishlist</a></li>
            <li><a href="${PAGES.profile}">Profile</a></li>
          </ul>
        </div>
      </div>
      <div class="footer-bottom">
        <span>&copy; ${new Date().getFullYear()} QUEST. Built as a Website Development practical.</span>
        <span>Game data and images from <a href="${RAWG_URL}" target="_blank" rel="noopener noreferrer">RAWG</a>.</span>
      </div>
    </div>`;
}

let globalsInstalled = false;

/** Render header + footer, set up navigation behaviour, and start auth. Returns the current user (or null). */
export async function mountChrome({ active = '' } = {}) {
  const header = document.getElementById('site-header');
  const footer = document.getElementById('site-footer');
  if (header) {
    header.innerHTML = renderNavbar(active);
    wireHeader(header);
  }
  if (footer) footer.innerHTML = renderFooter();

  const user = await initAuth();
  paintAuthSlot();
  if (user) {
    store.ensureUserState().then(syncWishButtons).catch(() => {});
  }

  if (!globalsInstalled) {
    globalsInstalled = true;
    installGlobalActions();
    onAuthChange(async (u) => {
      paintAuthSlot();
      if (u) {
        try {
          await store.ensureUserState(true);
        } catch {
          /* non-fatal */
        }
      } else {
        store.resetUserState();
      }
      syncWishButtons();
      document.dispatchEvent(new CustomEvent('quest:auth', { detail: { user: u } }));
    });
  }
  return user;
}

function paintAuthSlot() {
  const slot = document.getElementById('nav-auth');
  if (slot) slot.innerHTML = renderNavAuth(getUser());
}

function wireHeader(header) {
  const navToggle = header.querySelector('#nav-toggle');
  const nav = header.querySelector('#primary-nav');
  const searchToggle = header.querySelector('#search-toggle');
  const drawer = header.querySelector('#search-drawer');
  const searchInput = header.querySelector('#nav-search');

  const setNav = (open) => {
    nav.classList.toggle('is-open', open);
    navToggle.setAttribute('aria-expanded', String(open));
    navToggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    navToggle.innerHTML = open ? icons.close : icons.menu;
  };
  const setSearch = (open) => {
    drawer.classList.toggle('is-open', open);
    if (open) drawer.removeAttribute('inert');
    else drawer.setAttribute('inert', '');
    searchToggle.setAttribute('aria-expanded', String(open));
    if (open) setTimeout(() => searchInput.focus(), 60);
  };

  navToggle.addEventListener('click', () => setNav(!nav.classList.contains('is-open')));
  searchToggle.addEventListener('click', () => setSearch(!drawer.classList.contains('is-open')));
  header.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      setNav(false);
      if (drawer.classList.contains('is-open')) {
        setSearch(false);
        searchToggle.focus();
      }
    }
  });
  // composedPath() is captured at dispatch time, so it still works after a handler swaps the clicked icon out.
  document.addEventListener('click', (e) => {
    if (!e.composedPath().includes(header)) setNav(false);
  });
  header.querySelector('#nav-search-form').addEventListener('submit', (e) => {
    if (!searchInput.value.trim()) e.preventDefault();
  });
}

// ---------------------------------------------------------------- global actions

function notify(message, type = 'error') {
  renderToast(message, { type });
}

export function promptLogin(message = 'Log in to save games to your account.') {
  renderToast(message, { type: 'info', action: { label: 'Log in', href: loginUrl() } });
}

/** Re-paint every wishlist button on the page from the cached user state. */
export function syncWishButtons(root = document) {
  root.querySelectorAll('[data-action="wish-toggle"]').forEach((btn) => {
    const pressed = store.isWishlisted(btn.dataset.id);
    btn.setAttribute('aria-pressed', String(pressed));
    const label = btn.querySelector('.wish-label');
    if (label) label.textContent = pressed ? 'On your wishlist' : 'Add to wishlist';
    else {
      btn.setAttribute('aria-label', wishLabel(btn.dataset.name || 'game', pressed));
      btn.title = pressed ? 'On your wishlist' : 'Add to wishlist';
    }
  });
}

function emitChange(type, gameId) {
  document.dispatchEvent(new CustomEvent('quest:changed', { detail: { type, gameId: Number(gameId) } }));
}

async function guarded(button, task) {
  if (button) button.disabled = true;
  try {
    await task();
  } catch (err) {
    notify(err.message || 'Something went wrong. Please try again.');
  } finally {
    if (button) button.disabled = false;
  }
}

function installGlobalActions() {
  // Broken artwork falls back to the QUEST placeholder.
  document.addEventListener(
    'error',
    (e) => {
      const el = e.target;
      if (el?.tagName === 'IMG' && !el.dataset.fallback && !el.src.endsWith('.svg') && !el.closest('.brand, .footer-brand, .empty')) {
        el.dataset.fallback = '1';
        el.src = placeholderUrl;
      }
    },
    true,
  );

  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const { action, id } = btn.dataset;

    if (action === 'wish-toggle') {
      if (!isSupabaseConfigured) return notify(NOT_CONFIGURED_MESSAGE);
      if (!getUser()) return promptLogin('Log in to build your wishlist.');
      await guarded(btn, async () => {
        await store.ensureUserState();
        if (store.isWishlisted(id)) {
          await store.removeFromWishlist(id);
          renderToast('Removed from wishlist', { type: 'info' });
        } else {
          await store.addToWishlist(id);
          renderToast('Added to wishlist');
        }
        syncWishButtons();
        emitChange('wishlist', id);
      });
    } else if (action === 'library-remove') {
      await guarded(btn, async () => {
        await store.removeFromLibrary(id);
        renderToast('Removed from library', { type: 'info' });
        emitChange('library', id);
      });
    } else if (action === 'wishlist-remove') {
      await guarded(btn, async () => {
        await store.removeFromWishlist(id);
        renderToast('Removed from wishlist', { type: 'info' });
        emitChange('wishlist', id);
      });
    } else if (action === 'wishlist-to-library') {
      await guarded(btn, async () => {
        await store.moveWishlistToLibrary(id);
        renderToast('Added to library as Want to Play');
        emitChange('wishlist', id);
      });
    }
  });

  document.addEventListener('change', async (e) => {
    const select = e.target.closest('select[data-action="library-status"]');
    if (!select) return;
    const status = select.value;
    await guarded(select, async () => {
      await store.setLibraryStatus(select.dataset.id, status);
      renderToast(status === 'completed' ? 'Game marked as completed' : `Moved to ${STATUS_LABEL[status]}`);
      emitChange('library', select.dataset.id);
    });
  });
}

/** Helper for pages: load the user's saved state without ever throwing. */
export async function loadUserStateQuietly() {
  try {
    await store.ensureUserState();
  } catch {
    /* buttons simply render in their default state */
  }
}
