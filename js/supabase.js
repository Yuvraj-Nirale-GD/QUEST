// Supabase browser client.
// Uses ONLY the publishable (anon) key. Row Level Security in supabase/schema.sql protects the data.
// The secret / service-role key must never be placed in any VITE_ variable.

import { createClient } from '@supabase/supabase-js';
import { SUPABASE_KEY, SUPABASE_URL } from './config.js';

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_KEY);

export const supabase = isSupabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export const NOT_CONFIGURED_MESSAGE =
  'Accounts are not set up on this copy of QUEST yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to your environment, then restart.';
