/**
 * Admin auth: password login → short-lived HMAC-signed bearer token.
 * No database sessions needed; rotating ADMIN_SESSION_SECRET logs everyone out.
 */

import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

const TOKEN_TTL_MS = 12 * 3_600_000;

export function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb) && a.length === b.length;
}

const b64url = (buf: Buffer | string) => Buffer.from(buf).toString('base64url');

export function issueToken(secret: string, now = Date.now()): { token: string; expiresAt: string } {
  const exp = now + TOKEN_TTL_MS;
  const payload = b64url(JSON.stringify({ sub: 'admin', exp, n: crypto.randomBytes(8).toString('hex') }));
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return { token: `${payload}.${sig}`, expiresAt: new Date(exp).toISOString() };
}

export function verifyToken(secret: string, token: string, now = Date.now()): boolean {
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return false;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  if (!safeEqual(sig, expected)) return false;
  try {
    const { sub, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return sub === 'admin' && typeof exp === 'number' && exp > now;
  } catch {
    return false;
  }
}

export function bearer(req: Request): string | undefined {
  const h = req.headers.authorization;
  return h?.startsWith('Bearer ') ? h.slice(7).trim() : undefined;
}

export function requireAdmin(secret: string | undefined) {
  return (req: Request, res: Response, next: NextFunction) => {
    const token = bearer(req);
    if (!secret || !token || !verifyToken(secret, token)) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    next();
  };
}
