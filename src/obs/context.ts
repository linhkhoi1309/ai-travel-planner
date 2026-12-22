// The request id of the HTTP request and the run id of the agent run, carried
// through every await by AsyncLocalStorage, so each log line and span has them
// without passing them by hand.
import { AsyncLocalStorage } from 'node:async_hooks';

export interface LogContext {
  requestId?: string | undefined;
  runId?: string | undefined;
  userId?: number | undefined;
}

const storage = new AsyncLocalStorage<LogContext>();

export function withContext<T>(ctx: LogContext, fn: () => T): T {
  return storage.run({ ...ctx }, fn);
}

export function logContext(): LogContext {
  return storage.getStore() ?? {};
}

/** Sets the run id of the current request, so its `http.request` line links to the run too. */
export function setRunId(runId: string): void {
  const store = storage.getStore();
  if (store) store.runId = runId;
}

export function setUserId(userId: number): void {
  const store = storage.getStore();
  if (store) store.userId = userId;
}
