import React, { useEffect, useState } from 'react';
import { BUILD_LABEL, BUILD_SHA, BUILD_TIME } from '../lib/buildInfo';

type HealthState = 'checking' | 'ok' | 'down';

const DOT_CLASS: Record<HealthState, string> = {
  checking: 'bg-gray-500',
  ok: 'bg-emerald-400',
  down: 'bg-red-400',
};

const HEALTH_LABEL: Record<HealthState, string> = {
  checking: 'checking',
  ok: 'online',
  down: 'offline',
};

const HEALTH_CHECK_INTERVAL_MS = 60_000;

/**
 * Discreet footer build/health indicator: a live API health dot (green when
 * GET /api/health answers OK through the proxy, red when it does not, grey
 * until the first check lands) next to the build stamp (short commit SHA +
 * build time, from src/lib/buildInfo.ts). The row has a fixed height and the
 * text never changes size or content with health state, so the indicator
 * causes no layout shift; failures are shown only as the red dot — no raw
 * error text is ever rendered.
 */
export const BuildStamp: React.FC = () => {
  const [health, setHealth] = useState<HealthState>('checking');

  useEffect(() => {
    let cancelled = false;

    const check = async () => {
      if (typeof fetch !== 'function') {
        if (!cancelled) setHealth('down');
        return;
      }
      try {
        const res = await fetch('/api/health', { cache: 'no-store' });
        if (!cancelled) setHealth(res.ok ? 'ok' : 'down');
      } catch {
        if (!cancelled) setHealth('down');
      }
    };

    check();
    const id = window.setInterval(check, HEALTH_CHECK_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, []);

  return (
    <div
      className="flex h-4 items-center justify-center gap-2 font-mono text-[10px] leading-4 text-gray-500"
      title={`commit ${BUILD_SHA}${BUILD_TIME ? ` · built ${BUILD_TIME}` : ''}`}
    >
      <span
        role="status"
        aria-label={`API health: ${HEALTH_LABEL[health]}`}
        className={`inline-block h-2 w-2 shrink-0 rounded-full ${DOT_CLASS[health]}`}
      />
      <span>API</span>
      <span aria-hidden="true" className="text-gray-700">
        |
      </span>
      <span>{BUILD_LABEL}</span>
    </div>
  );
};

export default BuildStamp;
