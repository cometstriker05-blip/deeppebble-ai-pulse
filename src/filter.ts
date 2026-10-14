/**
 * AI Pulse — AI Relevance Filter
 * Quick keyword pass to reduce Gemini API calls.
 * Only articles passing keyword check are sent to Gemini.
 */

import { RawArticle } from './fetcher';

const AI_KEYWORDS = [
  'artificial intelligence',
  '\\bai\\b',
  '\\bllm\\b',
  'large language model',
  'machine learning',
  '\\bml\\b',
  'deep learning',
  'neural network',
  'generative ai',
  'gen ai',
  '\\bgpt\\b',
  '\\bllama\\b',
  '\\bgemini\\b',
  '\\bclaude\\b',
  'chatgpt',
  '\\bgpt-',
  'agent\\b',
  'multimodal',
  'foundation model',
  'language model',
  'transformer',
  'diffusion model',
  'stable diffusion',
  'text-to-image',
  'text to image',
  'image generation',
  'ai chip',
  'ai hardware',
  'gpu\\b',
  '\\bh100\\b',
  '\\ba100\\b',
  'inference',
  'model training',
  'fine.tun',
  'robotics',
  'autonomous',
  'computer vision',
  'natural language',
  '\\bnlp\\b',
  'reinforcement learning',
  'rlhf',
  'alignment',
  'safety',
  'benchmark',
  'ai research',
  'ai startup',
  'ai funding',
  'developer tools',
  'openai',
  'anthropic',
  'deepmind',
  'google ai',
  'meta ai',
  'mistral',
  'hugging face',
  'nvidia',
  'microsoft azure ai',
  'cohere',
  'perplexity',
  'midjourney',
  'stability ai',
  'open source model',
  'open weight',
  'model release',
  'api update',
];

// Compile patterns once
const PATTERNS = AI_KEYWORDS.map(
  (kw) => new RegExp(kw, 'i')
);

function hasAIContent(article: RawArticle): boolean {
  const text = [
    article.title,
    article.description,
    article.content ?? '',
  ]
    .join(' ')
    .toLowerCase();

  return PATTERNS.some((p) => p.test(text));
}

export function keywordFilter(articles: RawArticle[]): RawArticle[] {
  return articles.filter(hasAIContent);
}
