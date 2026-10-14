/**
 * AI Pulse — Logger
 * Safe logging utility — never logs secrets.
 */

export function log(message: string): void {
  const ts = new Date().toISOString();
  console.log(`[${ts}] ${message}`);
}

export function logError(message: string, err?: unknown): void {
  const ts = new Date().toISOString();
  const detail =
    err instanceof Error ? err.message : String(err ?? '');
  console.error(`[${ts}] ERROR: ${message}${detail ? ' — ' + detail : ''}`);
}
