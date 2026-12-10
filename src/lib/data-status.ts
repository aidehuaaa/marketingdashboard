import { useSyncExternalStore } from "react";

export interface DataStatus {
  lastSuccessAt: number | null;
  lastFailureAt: number | null;
  failureCount: number;
  stale: boolean;
  source: string | null;
  asof: number | null;
}

let status: DataStatus = { lastSuccessAt: null, lastFailureAt: null, failureCount: 0, stale: false, source: null, asof: null };
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

export function recordDataSuccess(meta?: { stale?: boolean; source?: string | null; asof?: number | null }) {
  status = {
    ...status,
    lastSuccessAt: Date.now(),
    stale: !!meta?.stale,
    source: meta?.source ?? null,
    asof: meta?.asof ?? null,
  };
  emit();
}

export function recordDataFailure() {
  status = { ...status, lastFailureAt: Date.now(), failureCount: status.failureCount + 1 };
  emit();
}

export function useDataStatus(): DataStatus {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => status,
    () => status,
  );
}

