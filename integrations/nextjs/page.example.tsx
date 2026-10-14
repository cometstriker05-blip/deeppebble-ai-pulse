// Example: app/ai-pulse/page.tsx in the deeppebbletech.in Next.js (App Router) site.
// Gives you https://deeppebbletech.in/ai-pulse
import type { Metadata } from 'next';
import AIPulse from '@/components/AIPulse';

export const metadata: Metadata = {
  title: 'AI Pulse: what’s moving AI today | Deep Pebble Tech',
  description:
    'Live radar of the most important AI-industry news from OpenAI, Google, Anthropic, Meta, Microsoft, NVIDIA and research, summarised with analysis from Deep Pebble Tech.',
};

export default function AIPulsePage() {
  return (
    <main>
      <AIPulse />
    </main>
  );
}
