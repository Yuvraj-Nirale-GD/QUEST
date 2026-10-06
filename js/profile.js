// Profile page: account email, display name, counts and logout.

import { displayNameFor, getUser, isLoggedIn, signOut } from './auth.js';
import { mountChrome, renderEmptyState, renderLoginPrompt, renderNotConfigured, renderToast } from './components.js';
import { PAGES } from './config.js';
import { isSupabaseConfigured } from './supabase.js';
import { fetchCounts, fetchProfile, updateDisplayName } from './store.js';
import { esc } from './utils.js';

const root = document.getElementById('profile-root');

mountChrome({ active: '' }).then(() => load());
document.addEventListener('quest:auth', () => load());

async function load() {
  if (!isSupabaseConfigured) {
    root.innerHTML = `<div class="container section">${renderNotConfigured()}</div>`;
    return;
  }
  if (!isLoggedIn()) {
    root.innerHTML = `<div class="container section">${renderLoginPrompt({ title: 'Log in to see your profile', text: 'Your account, stats and settings live here.' })}</div>`;
    return;
  }

  const user = getUser();
  root.innerHTML = `<div class="container section"><div class="skeleton" style="height:140px;border-radius:16px" aria-hidden="true"></div></div>`;

  try {
    const [counts, profile] = await Promise.all([fetchCounts(), fetchProfile()]);
    const name = profile?.display_name || displayNameFor(user);
    root.innerHTML = `
      <div class="container section">
        <div class="panel" style="display:flex;gap:18px;align-items:center;flex-wrap:wrap">
          <span class="avatar" style="width:64px;height:64px;font-size:1.5rem" aria-hidden="true">${esc(name.charAt(0).toUpperCase())}</span>
          <div style="min-width:0;flex:1">
            <h2 style="margin:0" id="profile-name">${esc(name)}</h2>
            <p class="muted" style="margin:0;overflow-wrap:anywhere">${esc(user.email)}</p>
          </div>
          <button type="button" class="btn btn-secondary" id="logout">Log out</button>
        </div>

        <div class="stat-grid" style="margin-top:24px">
          <a class="stat" href="${PAGES.library}" style="text-decoration:none"><strong>${counts.library}</strong><span>Games in library</span></a>
          <a class="stat" href="${PAGES.wishlist}" style="text-decoration:none"><strong>${counts.wishlist}</strong><span>On wishlist</span></a>
          <a class="stat" href="${PAGES.library}" style="text-decoration:none"><strong>${counts.playing}</strong><span>Playing now</span></a>
          <a class="stat" href="${PAGES.library}" style="text-decoration:none"><strong>${counts.completed}</strong><span>Completed</span></a>
        </div>

        <form class="panel" id="name-form" novalidate style="max-width:520px">
          <h2>Display name</h2>
          <p class="muted" style="font-size:.92rem">Shown next to your reviews.</p>
          <div class="field">
            <label for="display-name">Name</label>
            <input class="input" id="display-name" maxlength="40" value="${esc(name)}" autocomplete="nickname" />
            <span class="field-error" id="name-error" role="alert"></span>
          </div>
          <button class="btn btn-primary" type="submit">Save name</button>
        </form>
      </div>`;

    root.querySelector('#logout').addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      try {
        await signOut();
        renderToast('Logged out', { type: 'info' });
        setTimeout(() => window.location.assign(PAGES.home), 400);
      } catch (err) {
        renderToast(err.message, { type: 'error' });
        e.currentTarget.disabled = false;
      }
    });

    root.querySelector('#name-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = e.currentTarget.querySelector('button');
      const err = root.querySelector('#name-error');
      err.textContent = '';
      btn.disabled = true;
      try {
        const saved = await updateDisplayName(root.querySelector('#display-name').value);
        root.querySelector('#profile-name').textContent = saved;
        renderToast('Display name saved');
      } catch (error) {
        err.textContent = error.message;
      } finally {
        btn.disabled = false;
      }
    });
  } catch (err) {
    root.innerHTML = `<div class="container section">${renderEmptyState({
      title: 'Could not load your profile',
      text: err.message,
      error: true,
      actions: [{ label: 'Try again', id: 'retry-profile', variant: 'primary' }],
    })}</div>`;
    root.querySelector('#retry-profile')?.addEventListener('click', load);
  }
}
