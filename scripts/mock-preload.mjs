// TEST-ONLY. Run the dev server fully offline against the fake RAWG/Gemini:
//   RAWG_API_KEY=test GEMINI_API_KEY=test node --import ./scripts/mock-preload.mjs node_modules/vite/bin/vite.js
import { installMockNetwork } from './mock-network.mjs';

installMockNetwork();
console.log('[mock] RAWG and Gemini are faked for this process (test only).');
