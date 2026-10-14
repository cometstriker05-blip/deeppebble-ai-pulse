/**
 * Verifies GEMINI_API_KEY + GEMINI_MODEL work: `npm run check:model`
 */

import 'dotenv/config';
import { loadConfig } from '../config.js';
import { GeminiAnalyzer } from '../ingest/analyzer.js';

const config = loadConfig(process.env, 'job');
if (!config.GEMINI_API_KEY) {
  console.error('GEMINI_API_KEY is not set.');
  process.exit(1);
}
const analyzer = new GeminiAnalyzer(config.GEMINI_API_KEY, config.GEMINI_MODEL, config.GEMINI_BACKEND);
const result = await analyzer.ping();
console.log(result.ok ? `OK: ${analyzer.name} responded (${result.detail ?? ''})` : `FAILED: ${analyzer.name}: ${result.detail}`);
process.exitCode = result.ok ? 0 : 1;
