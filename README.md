# QUEST: Personalised Video Game Discovery & Library Platform

**Find Your Next Adventure.** QUEST is a game discovery site where you describe what you feel like playing in plain English, and it finds real games that fit. You can then save games to a personal library, keep a wishlist, write reviews, and jump straight to the store where you can buy or play the game.

Built for a Website Development practical with a Vite + vanilla JavaScript front end, Vercel serverless functions, Supabase (database and login), the RAWG game database and the Google Gemini API.

## What it does

- **Natural-language recommender.** Type "something short and emotional" or "something like Red Dead Redemption 2 but shorter". Gemini turns the sentence into structured preferences (genre, mood, playtime, platform and so on). QUEST then searches the RAWG database, ranks real games with a transparent scoring system, and explains why each game matched. Gemini never invents game names.
- **Works even when Gemini is down.** A built-in keyword parser produces the same structure, so recommendations never break.
- **Explore.** Search, filter by genre, platform, rating and playtime, sort, and load more. Filters live in the URL so results can be shared.
- **Game pages.** Artwork, ratings, Metacritic, playtime, platforms, tags, screenshots, "Why you might like it", library and wishlist actions, **Get the game** store links, and reviews.
- **Library and wishlist.** Playing, Want to Play, Completed. Everything is saved in Supabase and protected by Row Level Security.
- **Accounts.** Email and password sign up, login and logout through Supabase Auth.
- **Light mode only**, responsive from 320px to wide desktops, keyboard friendly, respects reduced motion.

## Tech stack

| Part | Technology |
| --- | --- |
| Front end | Vite, HTML, CSS, vanilla JavaScript (ES modules) |
| Back end | Vercel serverless functions (Node.js) in `/api` |
| Database and auth | Supabase PostgreSQL and Supabase Auth |
| Game data | RAWG API (called only from the server) |
| AI | Google Gemini through the official `@google/genai` SDK |
| Hosting | Vercel |

## Project structure

```
QUEST/
  index.html                 Home / Discover
  pages/                     explore, game, library, wishlist, login, profile
  css/                       main.css (design system), responsive.css
  js/                        one module per page plus shared modules
    api.js                   calls QUEST's own /api routes
    auth.js, supabase.js     Supabase Auth and client
    store.js                 library, wishlist, reviews, profile queries
    components.js            cards, navbar, footer, toasts, skeletons, empty states
    recommend.js             recommender UI
  api/                       Vercel serverless functions
    games.js                 browse, search, filters, batch lookup
    games/[id].js            game details, screenshots, store links
    recommend.js             natural-language recommendations
    _lib/                    RAWG client, normalisers, Gemini prompt, ranking engine
  supabase/schema.sql        tables, indexes, triggers and RLS policies
  assets/                    logo, compact mark, wordmark, placeholder art
  scripts/                   syntax check, self-test, offline mocks
```

## Setup

You need Node.js 20 or newer.

### 1. Get the code and install

```bash
cd QUEST
npm install
```

### 2. Create your environment file

```bash
cp .env.example .env
```

Then fill in the values below. Never commit `.env`.

### 3. RAWG API key

1. Create a free account at https://rawg.io/apidocs and copy your key.
2. Put it in `.env` as `RAWG_API_KEY`.

### 4. Gemini API key

1. Create a key in Google AI Studio (https://aistudio.google.com/apikey).
2. Put it in `.env` as `GEMINI_API_KEY`.
3. Optional: set `GEMINI_MODEL` to use another model. The default is `gemini-3.5-flash-lite`, with `gemini-3.1-flash-lite` as an automatic backup.

### 5. Supabase project

1. Create a project at https://supabase.com.
2. Open **Project Settings, API** and copy the **Project URL** and the **publishable key** (the legacy `anon` key also works).
3. Put them in `.env`:
   ```
   VITE_SUPABASE_URL=https://xxxx.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   ```
   Use only the publishable key here. The secret or service-role key must never go in a `VITE_` variable.

### 6. Create the database tables

Open **SQL Editor, New query** in Supabase, paste the whole of `supabase/schema.sql`, and press **Run**. It is safe to run more than once. It creates `profiles`, `library_items`, `wishlists` and `reviews`, turns on Row Level Security for all of them, and adds the policies.

### 7. Check the Auth settings

In Supabase, **Authentication, Providers, Email** has a **Confirm email** switch. When it is on, new users must click a link in an email before they can log in (QUEST shows a message telling them so). For a classroom demo you may prefer to switch it off. Under **Authentication, URL Configuration**, add your site URL (`http://localhost:5173` while developing and your Vercel URL after deploying).

### 8. Run it

```bash
npm run dev
```

Open http://localhost:5173. The same `/api` functions that run on Vercel are served locally by a small Vite plugin, so you do not need the Vercel CLI. If you want the real Vercel runtime, use `npm run dev:full`.

### 9. Build

```bash
npm run build      # output goes to dist/
npm run preview    # serve the built site locally
```

### 10. Deploy to Vercel

1. Push the project to a Git repository and import it in Vercel (or run `npx vercel`).
2. Framework preset: **Vite**. Build command `npm run build`, output directory `dist` (already set in `vercel.json`).
3. Add these **Environment Variables** in Vercel, Project Settings:

| Variable | Used by | Required |
| --- | --- | --- |
| `RAWG_API_KEY` | server only | yes |
| `GEMINI_API_KEY` | server only | yes (the recommender falls back to keywords without it) |
| `VITE_SUPABASE_URL` | browser | yes |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | browser | yes |
| `GEMINI_MODEL` | server only | no |

4. Deploy, then add the Vercel URL to Supabase **Authentication, URL Configuration**.

`VITE_` variables are baked in at build time, so redeploy after changing them.

## How the recommender works

```
Natural-language request
  -> Gemini extracts structured preferences (schema-validated JSON)
  -> QUEST validates every field against closed vocabularies
  -> RAWG candidate search (real game records only)
  -> QUEST ranking engine
  -> Top matches with a match percentage and reasons
```

Scoring weights (they are rescaled to leave out anything you did not ask for):

| Signal | Weight |
| --- | --- |
| Genre match | 25% |
| Tags and mood | 25% |
| Playtime fit | 20% |
| Platform | 10% |
| Rating quality (smoothed, so 5 stars from 3 voters does not win) | 10% |
| Search relevance, or similarity to a named game | 10% |

Every "why you'll like it" line is generated from fields RAWG actually returned for that game. If RAWG has no playtime for a game, QUEST does not claim it fits your playtime. The "See how this score was worked out" panel on each result shows the breakdown.

## Where to buy: store links

The game page asks RAWG for the game's store listing (`GET /games/{id}/stores`) on the server, validates every URL (http or https only, no credentials, no `javascript:` or `data:`), and returns a normalised list. Links are never guessed or constructed.

RAWG documents "where to buy" links as part of its paid plans, so QUEST handles both cases:

- **RAWG returns store URLs:** you get "Get on Steam", "Get on Epic Games" and so on, opening in a new tab with `rel="noopener noreferrer"`.
- **RAWG does not return URLs for your plan:** the page still works. It shows the stores RAWG lists for the game as plain labels, says that direct links are unavailable, and offers an **Official website** button when RAWG provides a valid one.

## Security notes

- RAWG and Gemini keys exist only in server environment variables and are never sent to the browser.
- The browser only holds the Supabase publishable key. Row Level Security makes sure people can only read and change their own library and wishlist, and only edit their own reviews.
- The API validates every input (ids, ordering, filters, text length) and has a simple per-instance rate limiter.
- All dynamic text is HTML-escaped before it is rendered, including reviews.
- Post-login redirects only accept same-site paths.

## RAWG attribution and usage

Game data and images come from RAWG, and the footer links back to https://rawg.io on every page, as their terms require. At the time of writing, RAWG's free plan is for non-commercial projects. Check their current terms before using QUEST commercially.

## Testing

```bash
npm run check    # parses every JavaScript file
npm test         # 32 backend checks, run offline against a fake RAWG and Gemini
npm run build    # production build
```

`npm test` runs the real API handlers against `scripts/mock-network.mjs`, a small fake of RAWG and Gemini used only for testing. It covers the fallback parser, validation, ranking, store URL safety, error codes, rate limiting and the Gemini failure path. To click through the whole site without any keys, run:

```bash
RAWG_API_KEY=test GEMINI_API_KEY=test node --import ./scripts/mock-preload.mjs node_modules/vite/bin/vite.js
```

The mock is test tooling only and is not used by the app in normal operation.

## Troubleshooting

- **"RAWG_API_KEY is missing on the server"**: add it to `.env` and restart `npm run dev`.
- **"The database tables are missing"**: run `supabase/schema.sql` in the SQL Editor.
- **Accounts are not set up message**: the two `VITE_SUPABASE_*` variables are empty. Restart the dev server after editing `.env`.
- **Cannot log in after signing up**: email confirmation is probably on. Click the link in the email, or switch it off in Supabase.
- **Recommendations say the AI interpreter was unavailable**: the Gemini key is missing, wrong or out of quota. QUEST still works using keyword understanding.
- **The playtime filter shows fewer games**: RAWG cannot filter by playtime, so QUEST filters each page of results itself. Use Load more to keep going.
