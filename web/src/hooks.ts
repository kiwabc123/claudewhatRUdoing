import { useEffect, useRef, useState } from 'react';

/** Calls fn every `ms` while `enabled`; always the latest fn, without restarting the timer. */
export function useInterval(fn: () => void, ms: number, enabled = true) {
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => latest.current(), ms);
    return () => clearInterval(id);
  }, [ms, enabled]);
}

/** Re-renders every `ms` while `enabled`, for views of data the legacy code changes in place. */
export function useTick(ms: number, enabled = true) {
  const [tick, setTick] = useState(0);
  useInterval(() => setTick(t => t + 1), ms, enabled);
  return tick;
}

/** A string setting saved in localStorage under `key` (an unreadable or unknown value gives `initial`). */
export function useSavedSetting<T extends string>(key: string, initial: T, allowed: readonly T[]) {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = localStorage.getItem(key) as T | null;
      return saved !== null && allowed.includes(saved) ? saved : initial;
    } catch {
      return initial;
    }
  });
  const save = (next: T) => {
    setValue(next);
    try { localStorage.setItem(key, next); } catch { /* private mode: keep it for this visit */ }
  };
  return [value, save] as const;
}
