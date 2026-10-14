import crypto from 'node:crypto';
import type { CompanyId } from '../domain.js';

export interface RawArticle {
  key: string; // stable id derived from the canonical URL
  title: string;
  description: string;
  content: string;
  url: string;
  sourceId: string;
  sourceName: string;
  company: CompanyId;
  priority: number;
  publishedAt: Date;
  /** Source-specific popularity hint (e.g. paper upvotes); higher first. */
  rank?: number;
}

const TRACKING_PARAMS = /^(utm_\w+|ref|ref_src|source|fbclid|gclid|mc_cid|mc_eid|cmpid|guccounter)$/i;

/** Canonical form of a URL for identity/dedup purposes. */
export function canonicalUrl(raw: string): string {
  try {
    const u = new URL(raw.trim());
    u.hash = '';
    u.hostname = u.hostname.toLowerCase().replace(/^www\./, '');
    u.protocol = 'https:';
    for (const k of [...u.searchParams.keys()]) {
      if (TRACKING_PARAMS.test(k)) u.searchParams.delete(k);
    }
    u.searchParams.sort();
    if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/+$/, '');
    return u.toString();
  } catch {
    return raw.trim().toLowerCase();
  }
}

export function articleKey(url: string): string {
  return crypto.createHash('sha256').update(canonicalUrl(url)).digest('hex').slice(0, 32);
}

const ENTITIES: Record<string, string> = {
  '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&apos;': "'",
  '&nbsp;': ' ', '&#8217;': '’', '&#8216;': '‘', '&#8220;': '“', '&#8221;': '”',
  '&#8211;': '–', '&#8212;': '—', '&hellip;': '…', '&#8230;': '…',
};

export function cleanText(text: string | undefined | null): string {
  if (!text) return '';
  return text
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&[#a-z0-9]+;/gi, (m) => ENTITIES[m.toLowerCase()] ?? (/^&#(\d+);$/.test(m) ? String.fromCodePoint(Number(m.slice(2, -1))) : ' '))
    .replace(/\s+/g, ' ')
    .trim();
}
