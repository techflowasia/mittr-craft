import { useSyncExternalStore } from 'react';

let request: { sessionId: string; id: number } | null = null;
const listeners = new Set<() => void>();
export const requestCompanionSessionReveal = (sessionId: string) => {
  request = { sessionId, id: (request?.id ?? 0) + 1 };
  for (const listener of listeners) listener();
};
export const useCompanionSessionReveal = () => useSyncExternalStore(
  (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  () => request,
  () => null,
);
