import { useEffect, useState } from 'react';

const KEY = 'adventures.visits.v1';
/** Reloading or coming back within this window counts as the same visit (dots stay). */
const SAME_VISIT_MS = 30 * 60 * 1000;
/** First-time visitors see what was added in the last day as new. */
const FIRST_VISIT_WINDOW_MS = 24 * 60 * 60 * 1000;

interface VisitState {
  baseline: number; // content newer than this is "new"
  lastSeen: number;
}

/**
 * Returns the moment after which content counts as new for this visitor of a blog
 * (their previous visit), or null before the browser has loaded (server render).
 */
const useNewSinceLastVisit = (blogKey: string): number | null => {
  const [baseline, setBaseline] = useState<number | null>(null);

  useEffect(() => {
    const now = Date.now();
    let all: Record<string, VisitState> = {};
    try {
      all = JSON.parse(localStorage.getItem(KEY) || '{}');
    } catch {
      all = {};
    }
    const prev = all[blogKey];
    let next: VisitState;
    if (!prev) next = { baseline: now - FIRST_VISIT_WINDOW_MS, lastSeen: now };
    else if (now - prev.lastSeen < SAME_VISIT_MS) next = { baseline: prev.baseline, lastSeen: now };
    else next = { baseline: prev.lastSeen, lastSeen: now };
    all[blogKey] = next;
    try {
      localStorage.setItem(KEY, JSON.stringify(all));
    } catch {
      // private mode: dots just won't persist
    }
    setBaseline(next.baseline);
  }, [blogKey]);

  return baseline;
};

export default useNewSinceLastVisit;
