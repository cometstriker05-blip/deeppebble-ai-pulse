/**
 * AI Pulse — Gemini Analyzer
 * Sends articles to Gemini and returns structured signal data.
 * Retries once on failure. Validates output before returning.
 */

import {
  GoogleGenerativeAI,
  HarmCategory,
  HarmBlockThreshold,
} from '@google/generative-ai';
import { RawArticle } from './fetcher';
import { log, logError } from './logger';

export interface GeminiSignal {
  headline: string;
  summary: string;
  whyItMatters: string;
  deepPebbleTake: string;
  company: string;
  category: string;
  impactScore: number;
  relevanceScore: number;
  importance: 'low' | 'medium' | 'high' | 'critical';
  trend: 'up' | 'stable' | 'watch';
  affectedGroups: string[];
  isMajor: boolean;
}

const VALID_COMPANIES = [
  'OpenAI',
  'Google',
  'Anthropic',
  'NVIDIA',
  'Meta',
  'Microsoft',
  'Hugging Face',
  'Research',
  'Other',
];

const VALID_IMPORTANCE = ['low', 'medium', 'high', 'critical'];
const VALID_TREND = ['up', 'stable', 'watch'];

function validateSignal(obj: any): obj is GeminiSignal {
  if (!obj || typeof obj !== 'object') return false;
  if (typeof obj.headline !== 'string' || !obj.headline.trim()) return false;
  if (typeof obj.summary !== 'string' || !obj.summary.trim()) return false;
  if (typeof obj.whyItMatters !== 'string') return false;
  if (typeof obj.deepPebbleTake !== 'string') return false;
  if (!VALID_COMPANIES.includes(obj.company)) return false;
  if (typeof obj.category !== 'string' || !obj.category.trim()) return false;
  if (
    typeof obj.impactScore !== 'number' ||
    obj.impactScore < 0 ||
    obj.impactScore > 100
  )
    return false;
  if (
    typeof obj.relevanceScore !== 'number' ||
    obj.relevanceScore < 0 ||
    obj.relevanceScore > 100
  )
    return false;
  if (!VALID_IMPORTANCE.includes(obj.importance)) return false;
  if (!VALID_TREND.includes(obj.trend)) return false;
  if (!Array.isArray(obj.affectedGroups)) return false;
  if (typeof obj.isMajor !== 'boolean') return false;
  return true;
}

function buildPrompt(article: RawArticle): string {
  return `You are an AI news analyst for DeepPebble Tech, a technology intelligence company.

Analyze the following AI news article and return ONLY a strict JSON object. Do not include any text before or after the JSON. Do not include markdown code fences.

ARTICLE:
Title: ${article.title}
Source: ${article.sourceName}
Published: ${article.publishedAt.toISOString()}
Description: ${article.description}
Content: ${article.content || '(not available)'}

Return this exact JSON structure:
{
  "headline": "Short, clear headline (max 12 words)",
  "summary": "2-3 sentence factual summary of what happened",
  "whyItMatters": "Brief explanation of why this is significant for the AI industry",
  "deepPebbleTake": "Short analytical observation in a professional, confident tone",
  "company": "ONE of: OpenAI | Google | Anthropic | NVIDIA | Meta | Microsoft | Hugging Face | Research | Other",
  "category": "ONE of: Models | Agents | Research | Hardware | Robotics | Developer Tools | Enterprise AI | Funding | Policy | Open Source | Other",
  "impactScore": <integer 0-100>,
  "relevanceScore": <integer 0-100>,
  "importance": "ONE of: low | medium | high | critical",
  "trend": "ONE of: up | stable | watch",
  "affectedGroups": ["array", "of", "affected", "groups from: Developers | Startups | Researchers | Enterprises | Consumers | Investors"],
  "isMajor": <true if impactScore >= 70, else false>
}

SCORING GUIDE:
- 0-30: Minor update or routine news
- 31-50: Worth watching
- 51-70: Important development
- 71-89: Major industry news
- 90-100: Potential industry-changing development

RULES:
- Do NOT invent facts. Only use information in the article above.
- Be objective and analytical.
- impactScore should reflect genuine significance, not hype.
- relevanceScore must reflect how relevant this is to the AI industry (0-100).
- If the article is not clearly AI-related, set relevanceScore below 70.`;
}

let genAI: GoogleGenerativeAI | null = null;

function getClient(): GoogleGenerativeAI {
  if (!genAI) {
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw new Error('GEMINI_API_KEY is not set');
    genAI = new GoogleGenerativeAI(key);
  }
  return genAI;
}

async function callGemini(article: RawArticle): Promise<GeminiSignal | null> {
  const client = getClient();
  const model = client.getGenerativeModel({
    model: 'gemini-1.5-flash',
    safetySettings: [
      {
        category: HarmCategory.HARM_CATEGORY_HARASSMENT,
        threshold: HarmBlockThreshold.BLOCK_NONE,
      },
      {
        category: HarmCategory.HARM_CATEGORY_HATE_SPEECH,
        threshold: HarmBlockThreshold.BLOCK_NONE,
      },
    ],
    generationConfig: {
      temperature: 0.2,
      topP: 0.8,
      maxOutputTokens: 1024,
    },
  });

  const prompt = buildPrompt(article);
  const result = await model.generateContent(prompt);
  const text = result.response.text().trim();

  // Extract JSON — handle any accidental markdown fences
  let jsonText = text;
  const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) jsonText = fenceMatch[1].trim();

  const parsed = JSON.parse(jsonText);
  return parsed;
}

export async function analyzeArticle(
  article: RawArticle
): Promise<GeminiSignal | null> {
  // Attempt 1
  try {
    const result = await callGemini(article);
    if (validateSignal(result)) return result;
    log(`[AI Pulse] Gemini validation failed for "${article.title}" — retrying`);
  } catch (err: any) {
    logError(`Gemini attempt 1 failed for "${article.title}"`, err);
  }

  // Attempt 2 (single retry)
  try {
    await new Promise((r) => setTimeout(r, 2000)); // brief pause before retry
    const result = await callGemini(article);
    if (validateSignal(result)) return result;
    log(`[AI Pulse] Gemini validation failed on retry for "${article.title}" — skipping`);
  } catch (err: any) {
    logError(`Gemini attempt 2 failed for "${article.title}" — skipping`, err);
  }

  return null;
}

export { validateSignal };
