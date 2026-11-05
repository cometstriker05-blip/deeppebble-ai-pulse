/**
 * Sample signals for local development (STORE=memory, SEED_SAMPLE_DATA=true).
 * Clearly fictional; never used with a real database.
 */

import { importanceFromImpact, MAJOR_IMPACT_THRESHOLD, type Audience, type Category, type CompanyId } from '../domain.js';
import type { Store } from './types.js';

type Sample = [CompanyId, number, number, Category, string, Audience[], string, string, string];

const SAMPLES: Sample[] = [
  ['openai', 2, 92, 'Agents', 'New agent capability announced', ['Developers', 'Startups', 'Enterprises'],
    'The company announced agents that can plan multi-step tasks and call external tools with less supervision. Access starts with a limited group of developers.',
    'It lowers the effort needed to automate real workflows, not just answer questions.',
    'Agents are moving from demos to products. The race now is about reliability, not raw model size.'],
  ['openai', 5, 71, 'Developer Tools', 'API update cuts long-context pricing', ['Developers', 'Startups'],
    'A new API release adds lower pricing for long inputs and faster responses on smaller models.',
    'Cheaper, faster calls make more app ideas affordable to run.',
    'Price drops like this tend to pull small teams toward one provider. Watch for rival responses.'],
  ['google', 3, 84, 'Models', 'Gemini update improves video and document reasoning', ['Developers', 'Consumers'],
    'A new Gemini version improves how the model reasons over video and long documents together.',
    'Better multimodal reasoning opens up search, education and support use cases.',
    'Google is leaning on distribution: the model matters less than where it ships.'],
  ['anthropic', 6, 77, 'Enterprise AI', 'Enterprise admin controls expanded', ['Enterprises', 'Developers'],
    'Anthropic added admin controls and longer context options for business customers.',
    'Governance features are often what unblocks large company rollouts.',
    'Enterprise readiness is becoming a product category of its own.'],
  ['nvidia', 4, 81, 'Hardware', 'Next inference chip details shared', ['Enterprises', 'Researchers'],
    'NVIDIA shared specs for its next inference-focused hardware, aimed at lowering the cost of serving large models.',
    'Inference cost decides who can afford to run AI at scale.',
    'Hardware cycles set the pace for everyone downstream. Supply, not specs, is the open question.'],
  ['meta', 7, 68, 'Open Source', 'Open model weights released in several sizes', ['Developers', 'Startups', 'Researchers'],
    'Meta published a new set of open-weight models in several sizes with a permissive licence.',
    'Open weights let teams run and fine-tune models themselves.',
    'Open releases keep pressure on closed providers and are good news for builders outside big labs.'],
  ['microsoft', 9, 63, 'Enterprise AI', 'Copilot adds workflow automation for teams', ['Enterprises'],
    'Microsoft added scheduled, multi-step automations to its workplace Copilot.',
    'Bundling automation into existing tools speeds up enterprise adoption.',
    'Distribution through Office remains Microsoft’s strongest AI moat.'],
  ['research', 1, 66, 'Research', 'Paper proposes cheaper long-context training', ['Researchers'],
    'A new paper reports a training method that handles very long inputs with much less memory.',
    'If it holds up, long-context models get cheaper to build.',
    'Promising, but not yet reproduced. Treat as a lead, not a result.'],
  ['industry', 3, 58, 'Funding', 'AI infrastructure startup raises growth round', ['Investors', 'Startups'],
    'An AI infrastructure startup announced a large growth round to expand GPU capacity.',
    'Capital keeps flowing to compute, the main bottleneck for AI products.',
    'Infrastructure bets are crowded; differentiation will come from software, not racks.'],
];

export async function seedSampleSignals(store: Store): Promise<number> {
  let n = 0;
  for (const [i, [company, hoursAgo, impact, category, headline, audiences, summary, why, take]] of SAMPLES.entries()) {
    const saved = await store.insertSignal({
      articleKey: `sample-${i + 1}`,
      originalTitle: headline,
      headline,
      summary,
      whyItMatters: why,
      take,
      company,
      category,
      impactScore: impact,
      relevanceScore: 90,
      importance: importanceFromImpact(impact),
      trend: impact >= 80 ? 'up' : 'stable',
      audiences,
      sourceId: 'sample',
      sourceName: 'Sample data',
      sourceUrl: 'https://example.com/',
      publishedAt: new Date(Date.now() - hoursAgo * 3_600_000).toISOString(),
      isMajor: impact >= MAJOR_IMPACT_THRESHOLD,
    });
    if (saved) n++;
  }
  return n;
}
