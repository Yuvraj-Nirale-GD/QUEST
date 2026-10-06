// Browser-side configuration.
// Only browser-safe values live here. RAWG and Gemini keys are NEVER used in the browser:
// those calls go through the serverless functions in /api.

export const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').trim();
export const SUPABASE_KEY = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

export const STATUSES = [
  { value: 'playing', label: 'Playing' },
  { value: 'backlog', label: 'Want to Play' },
  { value: 'completed', label: 'Completed' },
];

export const STATUS_LABEL = Object.fromEntries(STATUSES.map((s) => [s.value, s.label]));

export const PAGES = {
  home: '/',
  explore: '/pages/explore.html',
  game: '/pages/game.html',
  library: '/pages/library.html',
  wishlist: '/pages/wishlist.html',
  login: '/pages/login.html',
  profile: '/pages/profile.html',
};

export const RAWG_URL = 'https://rawg.io';

export const SUGGESTED_PROMPTS = [
  'Something short and emotional',
  'A relaxing open-world adventure',
  'A difficult game with amazing combat',
  'Something I can finish this weekend',
];
