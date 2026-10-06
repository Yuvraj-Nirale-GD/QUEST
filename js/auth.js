// Authentication via Supabase Auth (email + password).
// Passwords are never stored or handled by QUEST; Supabase does all of that.

import { NOT_CONFIGURED_MESSAGE, isSupabaseConfigured, supabase } from './supabase.js';

let currentUser = null;
let readyPromise = null;
const listeners = new Set();

/** Load the persisted session once and start listening for changes. Safe to call many times. */
export function initAuth() {
  if (readyPromise) return readyPromise;
  readyPromise = (async () => {
    if (!supabase) return null;
    try {
      const { data } = await supabase.auth.getSession();
      currentUser = data?.session?.user ?? null;
    } catch {
      currentUser = null;
    }
    let lastId = currentUser?.id ?? null;
    supabase.auth.onAuthStateChange((event, session) => {
      currentUser = session?.user ?? null;
      // Only tell the app when the person actually logs in or out (not on token refresh / tab focus).
      const id = currentUser?.id ?? null;
      if (id === lastId) return;
      lastId = id;
      // Deferred so listeners can safely call Supabase without deadlocking the auth callback.
      setTimeout(() => listeners.forEach((fn) => fn(currentUser, event)), 0);
    });
    return currentUser;
  })();
  return readyPromise;
}

export const getUser = () => currentUser;
export const isLoggedIn = () => Boolean(currentUser);

export function onAuthChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function displayNameFor(user) {
  if (!user?.email) return 'Player';
  return user.email.split('@')[0];
}

/** Turn Supabase errors into plain-language messages. */
export function friendlyAuthError(error) {
  const raw = String(error?.message || '');
  const code = error?.code || '';
  const msg = raw.toLowerCase();

  if (code === 'invalid_credentials' || msg.includes('invalid login credentials')) {
    return 'That email and password do not match. Check them and try again.';
  }
  if (code === 'email_not_confirmed' || msg.includes('email not confirmed')) {
    return 'Confirm your email first. We sent you a link when you signed up.';
  }
  if (code === 'user_already_exists' || msg.includes('already registered')) {
    return 'An account with this email already exists. Log in instead.';
  }
  if (code === 'weak_password' || msg.includes('password should be') || msg.includes('weak')) {
    return 'That password is too weak. Use at least 8 characters with letters and numbers.';
  }
  if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit' || error?.status === 429 || msg.includes('rate limit')) {
    return 'Too many attempts. Wait a minute and try again.';
  }
  if (code === 'email_address_invalid' || msg.includes('invalid email')) {
    return 'That email address does not look right.';
  }
  if (code === 'signup_disabled' || msg.includes('signups not allowed')) {
    return 'New sign-ups are turned off for this project.';
  }
  if (msg.includes('failed to fetch') || msg.includes('networkerror') || msg.includes('network request failed')) {
    return 'Could not reach the account service. Check your connection and try again.';
  }
  return raw ? `Something went wrong: ${raw}` : 'Something went wrong. Please try again.';
}

function requireClient() {
  if (!supabase || !isSupabaseConfigured) throw new Error(NOT_CONFIGURED_MESSAGE);
}

export async function signUp(email, password) {
  requireClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: `${window.location.origin}/pages/login.html` },
  });
  if (error) throw new Error(friendlyAuthError(error));
  // Supabase hides "already registered" for confirmed emails by returning a user with no identities.
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    throw new Error('An account with this email already exists. Log in instead.');
  }
  return { user: data.user, needsConfirmation: !data.session };
}

export async function signIn(email, password) {
  requireClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new Error(friendlyAuthError(error));
  return data.user;
}

export async function signOut() {
  requireClient();
  const { error } = await supabase.auth.signOut();
  if (error) throw new Error(friendlyAuthError(error));
}
