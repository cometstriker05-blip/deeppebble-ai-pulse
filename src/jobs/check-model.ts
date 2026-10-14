/**
 * Verifies GEMINI_API_KEY + GEMINI_MODEL work: `npm run check:model`
 */

import 'dotenv/config';
import { GeminiAnalyzer } from '../ingest/analyzer.js';

const key = process.env.GEMINI_API_KEY;
const model = process.env.GEMINI_MODEL || 'gemini-flash-latest';
if (!key) {
  console.error('GEMINI_API_KEY is not set.');
  process.exit(1);
}
const result = await new GeminiAnalyzer(key, model).ping();
console.log(result.ok ? `OK: ${model} responded (${result.detail ?? ''})` : `FAILED: ${model}: ${result.detail}`);
process.exitCode = result.ok ? 0 : 1;
