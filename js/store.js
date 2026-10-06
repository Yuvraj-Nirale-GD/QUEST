// User data in Supabase: library, wishlist, reviews, profile.
// Everything here runs as the logged-in user; Row Level Security enforces ownership on the server.
// RAWG game metadata is NOT stored: only the RAWG game id is saved, and details are fetched when shown.

import { NOT_CONFIGURED_MESSAGE, supabase } from './supabase.js';
import { getUser } from './auth.js';

/** Lightweight cache of the current user's wishlist ids and library statuses, used to paint buttons. */
const state = {
  loaded: false,
  loading: null,
  wishlist: new Set(),
  library: new Map(), // gameId -> status
};

function client() {
  if (!supabase) throw new Error(NOT_CONFIGURED_MESSAGE);
  return supabase;
}

function userId() {
  const user = getUser();
  if (!user) throw new Error('Log in to do that.');
  return user.id;
}

/** Plain-language message for a failed database call. */
export function dbError(error) {
  const msg = String(error?.message || '').toLowerCase();
  if (msg.includes('failed to fetch') || msg.includes('network')) return 'Could not reach the database. Check your connection and try again.';
  if (error?.code === '42P01' || msg.includes('does not exist') || msg.includes('schema cache')) {
    return 'The database tables are missing. Run supabase/schema.sql in the Supabase SQL Editor first.';
  }
  if (error?.code === '42501' || msg.includes('row-level security') || msg.includes('permission denied')) {
    return 'You do not have permission to do that. Try logging in again.';
  }
  if (msg.includes('jwt')) return 'Your session expired. Log in again.';
  return error?.message || 'Something went wrong while saving. Please try again.';
}

async function run(promise) {
  let result;
  try {
    result = await promise;
  } catch (err) {
    throw new Error(dbError(err));
  }
  if (result.error) throw new Error(dbError(result.error));
  return result.data;
}

// ---------------- cache ----------------

export function resetUserState() {
  state.loaded = false;
  state.loading = null;
  state.wishlist = new Set();
  state.library = new Map();
}

export async function ensureUserState(force = false) {
  if (!getUser() || !supabase) {
    resetUserState();
    return state;
  }
  if (state.loaded && !force) return state;
  if (!state.loading) {
    state.loading = (async () => {
      const [wish, lib] = await Promise.all([
        run(supabase.from('wishlists').select('game_id')),
        run(supabase.from('library_items').select('game_id,status')),
      ]);
      state.wishlist = new Set(wish.map((r) => r.game_id));
      state.library = new Map(lib.map((r) => [r.game_id, r.status]));
      state.loaded = true;
    })().finally(() => {
      state.loading = null;
    });
  }
  await state.loading;
  return state;
}

export const isWishlisted = (id) => state.wishlist.has(Number(id));
export const libraryStatus = (id) => state.library.get(Number(id)) || null;

// ---------------- wishlist ----------------

export async function fetchWishlist() {
  return run(client().from('wishlists').select('id,game_id,added_at').order('added_at', { ascending: false }));
}

export async function addToWishlist(gameId) {
  const id = Number(gameId);
  await run(client().from('wishlists').upsert({ user_id: userId(), game_id: id }, { onConflict: 'user_id,game_id', ignoreDuplicates: true }));
  state.wishlist.add(id);
}

export async function removeFromWishlist(gameId) {
  const id = Number(gameId);
  await run(client().from('wishlists').delete().eq('user_id', userId()).eq('game_id', id));
  state.wishlist.delete(id);
}

// ---------------- library ----------------

export async function fetchLibrary() {
  return run(client().from('library_items').select('id,game_id,status,added_at,updated_at').order('updated_at', { ascending: false }));
}

/** Add to the library, or change the status if it is already there. */
export async function setLibraryStatus(gameId, status) {
  const id = Number(gameId);
  await run(client().from('library_items').upsert({ user_id: userId(), game_id: id, status }, { onConflict: 'user_id,game_id' }));
  state.library.set(id, status);
}

export async function removeFromLibrary(gameId) {
  const id = Number(gameId);
  await run(client().from('library_items').delete().eq('user_id', userId()).eq('game_id', id));
  state.library.delete(id);
}

/** Move a wishlist game into the library as "Want to Play". */
export async function moveWishlistToLibrary(gameId) {
  await setLibraryStatus(gameId, 'backlog');
  await removeFromWishlist(gameId);
}

// ---------------- reviews ----------------

export async function fetchReviews(gameId, limit = 30) {
  return run(
    client()
      .from('reviews')
      .select('id,user_id,rating,review_text,created_at,updated_at,profiles(display_name)')
      .eq('game_id', Number(gameId))
      .order('created_at', { ascending: false })
      .limit(limit),
  );
}

export async function fetchReviewSummary(gameId) {
  const rows = await run(client().rpc('game_review_summary', { p_game_id: Number(gameId) }));
  const row = Array.isArray(rows) ? rows[0] : rows;
  return { average: row?.average_rating != null ? Number(row.average_rating) : null, count: Number(row?.review_count || 0) };
}

export async function saveReview(gameId, rating, text) {
  const reviewText = String(text || '').trim().slice(0, 2000);
  await run(
    client()
      .from('reviews')
      .upsert({ user_id: userId(), game_id: Number(gameId), rating: Number(rating), review_text: reviewText }, { onConflict: 'user_id,game_id' }),
  );
}

export async function deleteReview(gameId) {
  await run(client().from('reviews').delete().eq('user_id', userId()).eq('game_id', Number(gameId)));
}

// ---------------- profile ----------------

export async function fetchCounts() {
  const c = client();
  const count = async (query) => {
    const result = await query;
    if (result.error) throw new Error(dbError(result.error));
    return result.count || 0;
  };
  const [library, wishlist, completed, playing] = await Promise.all([
    count(c.from('library_items').select('id', { count: 'exact', head: true })),
    count(c.from('wishlists').select('id', { count: 'exact', head: true })),
    count(c.from('library_items').select('id', { count: 'exact', head: true }).eq('status', 'completed')),
    count(c.from('library_items').select('id', { count: 'exact', head: true }).eq('status', 'playing')),
  ]);
  return { library, wishlist, completed, playing };
}

export async function fetchProfile() {
  const rows = await run(client().from('profiles').select('display_name').eq('id', userId()).limit(1));
  return rows?.[0] || null;
}

export async function updateDisplayName(name) {
  const clean = String(name || '').replace(/\s+/g, ' ').trim();
  if (clean.length < 1 || clean.length > 40) throw new Error('Display name must be 1 to 40 characters.');
  await run(client().from('profiles').upsert({ id: userId(), display_name: clean }, { onConflict: 'id' }));
  return clean;
}
