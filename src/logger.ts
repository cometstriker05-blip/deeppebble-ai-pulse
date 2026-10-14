/**
 * Minimal structured logger. One line per event; never pass secrets in.
 * Production emits JSON (easy to search in Render logs); dev emits readable text.
 */

type Level = 'debug' | 'info' | 'warn' | 'error';

const json = process.env.NODE_ENV === 'production';
const quiet = process.env.NODE_ENV === 'test';

function errDetail(err: unknown): string | undefined {
  if (err === undefined || err === null) return undefined;
  if (err instanceof Error) return err.message;
  if (typeof err === 'object' && 'message' in err) return String((err as { message: unknown }).message);
  return String(err);
}

function emit(level: Level, msg: string, fields?: Record<string, unknown>, err?: unknown) {
  if (quiet && level !== 'error') return;
  const detail = errDetail(err);
  const out = level === 'error' || level === 'warn' ? console.error : console.log;
  if (json) {
    out(JSON.stringify({ ts: new Date().toISOString(), level, msg, ...fields, ...(detail ? { err: detail } : {}) }));
  } else {
    const extra = fields && Object.keys(fields).length ? ' ' + JSON.stringify(fields) : '';
    out(`[${new Date().toISOString()}] ${level.toUpperCase()} ${msg}${extra}${detail ? ' :: ' + detail : ''}`);
  }
}

export const log = {
  debug: (msg: string, fields?: Record<string, unknown>) => {
    if (process.env.LOG_LEVEL === 'debug') emit('debug', msg, fields);
  },
  info: (msg: string, fields?: Record<string, unknown>) => emit('info', msg, fields),
  warn: (msg: string, fields?: Record<string, unknown>, err?: unknown) => emit('warn', msg, fields, err),
  error: (msg: string, err?: unknown, fields?: Record<string, unknown>) => emit('error', msg, fields, err),
};
