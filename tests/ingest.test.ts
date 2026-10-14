import { describe, expect, it } from 'vitest';
import { canonicalUrl, cleanText } from '../src/ingest/article.js';
import { isLikelyAI, keywordFilter } from '../src/ingest/filter.js';
import { deduplicate, jaccard, titleTokens } from '../src/ingest/dedup.js';
import { fetchAllSources, parseHfDailyPapers } from '../src/ingest/fetcher.js';
import { article, fakeFetch, rss, source } from './helpers.js';

describe('canonicalUrl', () => {
  it('strips tracking params, fragments, www and trailing slash', () => {
    expect(canonicalUrl('http://www.Example.com/post/?utm_source=x&id=2#top')).toBe('https://example.com/post?id=2');
  });
  it('keeps meaningful query params', () => {
    expect(canonicalUrl('https://x.com/a?p=1')).toBe('https://x.com/a?p=1');
  });
});

describe('cleanText', () => {
  it('removes tags, scripts and decodes entities', () => {
    expect(cleanText('<p>AI &amp; ML<script>bad()</script> &#8217;s&nbsp;news</p>')).toBe('AI & ML ’s news');
  });
});

describe('keyword filter', () => {
  it('detects AI stories', () => {
    expect(isLikelyAI({ title: 'OpenAI ships GPT-6', description: '', content: '' })).toBe(true);
    expect(isLikelyAI({ title: 'New AI chips announced', description: '', content: '' })).toBe(true);
  });
  it('rejects non-AI stories and does not match "ai" inside words', () => {
    expect(isLikelyAI({ title: 'Quarterly earnings for the airline sector', description: 'Maintain fair prices', content: '' })).toBe(false);
  });
  it('lets AI-focused sources through untouched', () => {
    const a = article({ title: 'Company picnic photos', sourceId: 'focused' });
    expect(keywordFilter([a], new Set(['focused']))).toHaveLength(1);
    expect(keywordFilter([a], new Set())).toHaveLength(0);
  });
});

describe('dedup', () => {
  it('tokenises without stopwords', () => {
    expect([...titleTokens('Introducing the new Gemini 4 model')]).toEqual(['gemini', 'model']);
    expect(jaccard(new Set(['a']), new Set())).toBe(0);
  });

  it('keeps the official source when titles nearly match', () => {
    const press = article({ title: 'OpenAI releases GPT-6 reasoning model to developers', priority: 2, company: 'industry', url: 'https://tc.com/1' });
    const official = article({ title: 'OpenAI releases GPT-6 reasoning model for developers', priority: 1, url: 'https://openai.com/1' });
    const { kept, duplicates } = deduplicate([press, official]);
    expect(kept.map((k) => k.url)).toEqual(['https://openai.com/1']);
    expect(duplicates).toHaveLength(1);
  });

  it('drops candidates matching recently stored stories', () => {
    const a = article({ title: 'NVIDIA unveils Rubin Ultra inference GPU platform' });
    const { kept } = deduplicate([a], [{ titles: ['NVIDIA unveils Rubin Ultra inference GPU platform today'], company: 'nvidia', publishedAt: new Date() }]);
    expect(kept).toHaveLength(0);
  });

  it('keeps genuinely different stories', () => {
    const { kept } = deduplicate([
      article({ title: 'Anthropic expands enterprise admin controls', company: 'anthropic' }),
      article({ title: 'Meta releases open weight vision model', company: 'meta' }),
    ]);
    expect(kept).toHaveLength(2);
  });

  it('removes exact URL duplicates', () => {
    const a = article({ title: 'Same', url: 'https://x.com/a' });
    const b = article({ title: 'Totally different words here', url: 'https://x.com/a/' });
    expect(deduplicate([a, { ...b, key: a.key }]).kept).toHaveLength(1);
  });
});

describe('fetcher', () => {
  it('parses RSS, applies age window and per-source cap, isolates failures', async () => {
    const now = new Date();
    const old = new Date(now.getTime() - 72 * 3_600_000);
    const s1 = source({ id: 'a', maxItems: 2 });
    const s2 = source({ id: 'b' });
    const fetchFn = fakeFetch({
      [s1.url]: rss([
        { title: 'One', link: 'https://a.com/1', date: now },
        { title: 'Two', link: 'https://a.com/2', date: now },
        { title: 'Three', link: 'https://a.com/3', date: now },
        { title: 'Old', link: 'https://a.com/old', date: old },
      ]),
      [s2.url]: 500,
    });
    const r = await fetchAllSources([s1, s2], { maxAgeHours: 48, fetchFn: fetchFn as never });
    expect(r.articles).toHaveLength(2);
    expect(r.sources.find((s) => s.sourceId === 'b')).toMatchObject({ ok: false, error: 'HTTP 500' });
  });

  it('parses Hugging Face daily papers ranked by upvotes', () => {
    const body = JSON.stringify([
      { paper: { id: '2610.1', title: 'Low', summary: 'Summary', upvotes: 2 }, submittedOnDailyAt: new Date().toISOString() },
      { paper: { id: '2610.2', title: 'High', summary: 'Summary', upvotes: 40 }, submittedOnDailyAt: new Date().toISOString() },
    ]);
    const out = parseHfDailyPapers(source({ id: 'hf', kind: 'hf-daily-papers', company: 'research' }), body);
    expect(out.map((a) => a.url)).toEqual(['https://huggingface.co/papers/2610.1', 'https://huggingface.co/papers/2610.2']);
    expect(out[1]!.rank).toBe(40);
  });
});
