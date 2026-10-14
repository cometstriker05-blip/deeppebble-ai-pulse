/**
 * Cheap keyword pre-filter for general-purpose feeds (company newsrooms, MIT TR...).
 * AI-focused feeds skip this entirely. Final relevance is judged by the model.
 */

import type { RawArticle } from './article.js';

const AI_PATTERNS: RegExp[] = [
  /\bartificial intelligence\b/i,
  /\bA\.?I\.?\b/, // case-sensitive: "AI", not "ai" inside words
  /\bgen(erative)?[ -]?ai\b/i,
  /\b(llms?|large language models?|language models?|foundation models?|frontier models?)\b/i,
  /\bmachine learning\b/i,
  /\bdeep learning\b/i,
  /\bneural (network|net)s?\b/i,
  /\b(chatgpt|gpt-?\d|openai|anthropic|claude|gemini|deepmind|copilot|llama|mistral|grok|hugging ?face|perplexity|midjourney|stability ai)\b/i,
  /\bai (agents?|models?|chips?|safety|research|startups?|infrastructure|data ?cent(er|re)s?)\b/i,
  /\b(agentic|multimodal|diffusion models?|text-to-(image|video|speech))\b/i,
  /\b(reinforcement learning|rlhf|fine-?tun(e|ed|ing)|open[- ]weights?)\b/i,
  /\b(computer vision|natural language processing|nlp)\b/i,
  /\b(gpus?|tpus?|accelerators?)\b.*\b(training|inference|ai)\b/i,
  /\bhumanoid|robot(s|ics)?\b/i,
];

export function isLikelyAI(a: Pick<RawArticle, 'title' | 'description' | 'content'>): boolean {
  const text = `${a.title}\n${a.description}\n${a.content.slice(0, 1500)}`;
  return AI_PATTERNS.some((p) => p.test(text));
}

export function keywordFilter(articles: RawArticle[], aiFocusedSourceIds: Set<string>): RawArticle[] {
  return articles.filter((a) => aiFocusedSourceIds.has(a.sourceId) || isLikelyAI(a));
}
