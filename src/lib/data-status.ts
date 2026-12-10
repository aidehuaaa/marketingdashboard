import { useSyncExternalStore } from "react";

export interface DataStatus {
  lastSuccessAt: number | null;
  lastFailureAt: number | null;
  failureCount: number;
}

let status: DataStatus = { lastSuccessAt: null, lastFailureAt: null, failureCount: 0 };
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

export function recordDataSuccess() {
  status = { ...status, lastSuccessAt: Date.now() };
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
