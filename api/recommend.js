// POST /api/recommend   body: { "query": "a short story-driven game for the weekend" }
//
// Pipeline (see api/_lib/recommender.js):
//   Gemini preference extraction -> validated structure -> real RAWG candidates -> QUEST ranking -> explanations.
// If Gemini is unavailable, a deterministic keyword parser takes over so the feature never breaks.

import { allowMethods, ApiError, rateLimit, sendError, sendJson } from './_lib/http.js';
import { recommend } from './_lib/recommender.js';

export default async function handler(req, res) {
  if (!allowMethods(req, res, ['POST'])) return;
  try {
    rateLimit(req, { key: 'recommend', limit: 10 });

    let body = req.body;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch {
        throw new ApiError(400, 'bad_request', 'Request body must be valid JSON.');
      }
    }
    const query = typeof body?.query === 'string' ? body.query.replace(/\s+/g, ' ').trim() : '';
    if (query.length < 3) throw new ApiError(400, 'query_too_short', 'Tell us a little more about what you feel like playing.');
    if (query.length > 400) throw new ApiError(400, 'query_too_long', 'Please keep your request under 400 characters.');

    const result = await recommend(query);
    return sendJson(res, 200, result, 'no-store');
  } catch (err) {
    return sendError(res, err);
  }
}
