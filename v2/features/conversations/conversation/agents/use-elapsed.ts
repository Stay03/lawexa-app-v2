'use client';

import { useEffect, useState } from 'react';
import { elapsedWords } from './agent-deck';

/** A clock from `startedAt`: "0:32". It ticks only in its timer, never computed in render. Null with no start. */
export function useElapsed(startedAt: number | null): string | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (startedAt === null) return;
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [startedAt]);
  return startedAt === null || now === null ? null : elapsedWords(now - startedAt);
}
