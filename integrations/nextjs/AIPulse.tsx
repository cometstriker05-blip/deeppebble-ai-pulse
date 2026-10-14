'use client';

/**
 * Drop-in AI Pulse section for the deeppebbletech.in Next.js site.
 *
 * 1. Copy this file into the site, e.g. components/AIPulse.tsx
 * 2. Set NEXT_PUBLIC_AI_PULSE_API=https://<your-render-service>.onrender.com
 *    (or your custom API domain) in the site's environment.
 * 3. Render it anywhere:  <AIPulse />   or   <AIPulse hero={false} hours={48} />
 *
 * The widget renders inside Shadow DOM, so the site's CSS (Tailwind etc.)
 * can't break it and it can't leak styles into the site.
 */

import { useEffect, useRef } from 'react';

type PulseOptions = {
  apiBase?: string;
  hours?: number;
  hero?: boolean;
  background?: boolean;
  refreshMinutes?: number;
  loadFont?: boolean;
  title?: string;
  highlight?: string;
  subtitle?: string;
};

declare global {
  interface Window {
    DeepPebbleAIPulse?: {
      mount(el: HTMLElement, opts: PulseOptions): { destroy(): void; refresh(): Promise<void> };
      version: string;
    };
  }
}

const API_BASE = (process.env.NEXT_PUBLIC_AI_PULSE_API ?? '').replace(/\/$/, '');

let scriptPromise: Promise<void> | null = null;
function loadWidgetScript(apiBase: string): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.DeepPebbleAIPulse) return Promise.resolve();
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = `${apiBase}/widget/ai-pulse.js`;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      scriptPromise = null; // allow a retry on next mount
      reject(new Error('AI Pulse widget failed to load'));
    };
    document.head.appendChild(s);
  });
  return scriptPromise;
}

export type AIPulseProps = Omit<PulseOptions, 'apiBase'> & {
  apiBase?: string;
  className?: string;
};

export default function AIPulse({ apiBase = API_BASE, className, ...options }: AIPulseProps) {
  const ref = useRef<HTMLDivElement>(null);
  const optionsKey = JSON.stringify(options);

  useEffect(() => {
    if (!apiBase) {
      console.error('[AIPulse] Set NEXT_PUBLIC_AI_PULSE_API or pass apiBase.');
      return;
    }
    let handle: { destroy(): void } | undefined;
    let cancelled = false;
    loadWidgetScript(apiBase)
      .then(() => {
        if (!cancelled && ref.current && window.DeepPebbleAIPulse) {
          handle = window.DeepPebbleAIPulse.mount(ref.current, { apiBase, ...JSON.parse(optionsKey) });
        }
      })
      .catch((err) => console.error('[AIPulse]', err));
    return () => {
      cancelled = true;
      handle?.destroy();
    };
  }, [apiBase, optionsKey]);

  // min-height reserves space so the page doesn't jump while the widget loads
  return <div ref={ref} className={className} style={{ minHeight: options.hero === false ? 560 : 820 }} />;
}
