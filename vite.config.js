import { defineConfig, loadEnv } from 'vite';
import { resolve, join } from 'node:path';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const root = import.meta.dirname;

/**
 * Local dev helper.
 * On Vercel, files in /api become serverless functions automatically.
 * Locally, this plugin runs the very same handler files behind `npm run dev`,
 * so you do not need the Vercel CLI just to try the project.
 * (You can still use `npm run dev:full` for the real Vercel runtime.)
 */
function localApi(env) {
  // Server-only secrets are loaded for the API handlers, never bundled into the browser.
  for (const key of ['RAWG_API_KEY', 'GEMINI_API_KEY', 'GEMINI_MODEL']) {
    if (env[key] && !process.env[key]) process.env[key] = env[key];
  }

  function resolveHandler(pathname) {
    const parts = pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean);
    if (!parts.length || parts.some((p) => p.startsWith('_') || p.includes('..'))) return null;
    const direct = join(root, 'api', ...parts) + '.js';
    if (existsSync(direct)) return { file: direct, query: {} };
    if (parts.length >= 2) {
      const dir = join(root, 'api', ...parts.slice(0, -1));
      const dynamic = join(dir, '[id].js');
      if (existsSync(dynamic)) return { file: dynamic, query: { id: parts[parts.length - 1] } };
    }
    return null;
  }

  async function readBody(req) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 1_000_000) throw new Error('Body too large');
      chunks.push(chunk);
    }
    const raw = Buffer.concat(chunks).toString('utf8');
    if (!raw) return undefined;
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }

  return {
    name: 'quest-local-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url || !req.url.startsWith('/api/')) return next();
        const url = new URL(req.url, 'http://localhost');
        const match = resolveHandler(url.pathname);
        if (!match) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: { code: 'not_found', message: 'Unknown API route.' } }));
          return;
        }
        try {
          const mtime = statSync(match.file).mtimeMs;
          const mod = await import(`${pathToFileURL(match.file).href}?t=${mtime}`);
          const query = { ...match.query };
          for (const [k, v] of url.searchParams) query[k] = v;
          req.query = query;
          if (req.method !== 'GET' && req.method !== 'HEAD') req.body = await readBody(req);

          // Minimal Vercel-style response helpers
          res.status = (code) => {
            res.statusCode = code;
            return res;
          };
          res.json = (data) => {
            if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify(data));
            return res;
          };
          await mod.default(req, res);
        } catch (err) {
          console.error('[local api]', err);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
          }
          res.end(JSON.stringify({ error: { code: 'internal', message: 'Local API handler crashed.' } }));
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, root, '');
  return {
    plugins: [localApi(env)],
    // Only VITE_* variables are exposed to browser code.
    envPrefix: 'VITE_',
    publicDir: 'public',
    build: {
      outDir: 'dist',
      rollupOptions: {
        input: {
          index: resolve(root, 'index.html'),
          explore: resolve(root, 'pages/explore.html'),
          game: resolve(root, 'pages/game.html'),
          library: resolve(root, 'pages/library.html'),
          wishlist: resolve(root, 'pages/wishlist.html'),
          login: resolve(root, 'pages/login.html'),
          profile: resolve(root, 'pages/profile.html'),
        },
      },
    },
  };
});
