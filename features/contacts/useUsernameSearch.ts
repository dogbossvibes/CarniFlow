import { useCallback, useEffect, useState } from 'react';
import {
  normalizeUsername, searchUsernames, USERNAME_SEARCH_MIN_LENGTH,
  type UsernameSearchResult, type UsernameSuggestion,
} from '@/services/contactService';

/** Wartezeit nach dem letzten Tastendruck, bevor gesucht wird. */
export const USERNAME_SEARCH_DELAY_MS = 300;

export type UsernameSearchState =
  | { phase: 'empty' }
  | { phase: 'short'; missing: number }
  | { phase: 'loading' }
  | { phase: 'results'; results: UsernameSuggestion[] }
  | { phase: 'none' }
  | { phase: 'rate_limited' }
  | { phase: 'failed' };

/** Zustand aus Eingabe und letzter Antwort ableiten (rein, testbar). */
export function deriveUsernameSearchState(
  query: string,
  done: { query: string; outcome: UsernameSearchResult } | null,
): UsernameSearchState {
  if (query.length === 0) return { phase: 'empty' };
  if (query.length < USERNAME_SEARCH_MIN_LENGTH) return { phase: 'short', missing: USERNAME_SEARCH_MIN_LENGTH - query.length };
  // Eine Antwort zu einer älteren Eingabe zählt nicht.
  if (!done || done.query !== query) return { phase: 'loading' };
  if (done.outcome.status === 'failed') return { phase: 'failed' };
  if (done.outcome.status === 'rate_limited') return { phase: 'rate_limited' };
  return done.outcome.data.length > 0 ? { phase: 'results', results: done.outcome.data } : { phase: 'none' };
}

/** Sucht mit Verzögerung nach Benutzernamen, während getippt wird. */
export function useUsernameSearch(raw: string): { query: string; state: UsernameSearchState; retry: () => void } {
  const query = normalizeUsername(raw);
  const [done, setDone] = useState<{ query: string; outcome: UsernameSearchResult } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (query.length < USERNAME_SEARCH_MIN_LENGTH) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void searchUsernames(query)
        .catch((): UsernameSearchResult => ({ status: 'failed' }))
        .then(outcome => { if (!cancelled) setDone({ query, outcome }); });
    }, USERNAME_SEARCH_DELAY_MS);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [query, attempt]);

  const retry = useCallback(() => { setDone(null); setAttempt(value => value + 1); }, []);

  return { query, state: deriveUsernameSearchState(query, done), retry };
}
