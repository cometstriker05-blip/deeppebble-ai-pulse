import { articleKey, type RawArticle } from '../src/ingest/article.js';
import type { NewsSource } from '../src/sources.js';
import { loadConfig } from '../src/config.js';

export function article(over: Partial<RawArticle> & { title: string }): RawArticle {
  const url = over.url ?? `https://example.com/${encodeURIComponent(over.title)}`;
  return {
    key: articleKey(url),
    description: '',
    content: '',
    url,
    sourceId: 'src',
    sourceName: 'Source',
    company: 'openai',
    priority: 1,
    publishedAt: new Date(),
    ...over,
  };
}

export function source(over: Partial<NewsSource> & { id: string }): NewsSource {
  return {
    name: over.id,
    company: 'openai',
    url: `https://feeds.test/${over.id}.xml`,
    kind: 'rss',
    priority: 1,
    aiFocused: true,
    maxItems: 10,
    enabled: true,
    ...over,
  };
}

export function rss(items: { title: string; link: string; date?: Date; description?: string }[]): string {
  return `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>${items
    .map(
      (i) => `<item><title><![CDATA[${i.title}]]></title><link>${i.link}</link>
        <pubDate>${(i.date ?? new Date()).toUTCString()}</pubDate>
        <description><![CDATA[${i.description ?? 'An AI model update.'}]]></description></item>`
    )
    .join('')}</channel></rss>`;
}

/** fetch stand-in serving fixed bodies per URL. */
export function fakeFetch(bodies: Record<string, string | number>) {
  return async (url: string | URL | Request) => {
    const b = bodies[String(url)];
    if (b === undefined) return new Response('not found', { status: 404 });
    if (typeof b === 'number') return new Response('err', { status: b });
    return new Response(b, { status: 200 });
  };
}

export const testConfig = (env: Record<string, string> = {}) =>
  loadConfig({
    NODE_ENV: 'test',
    STORE: 'memory',
    ADMIN_PASSWORD: 'correct-horse-battery',
    ADMIN_SESSION_SECRET: 'x'.repeat(40),
    CRON_SECRET: 'cron-secret-cron-secret-123',
    ALLOWED_ORIGINS: 'https://deeppebbletech.in',
    ...env,
  });
