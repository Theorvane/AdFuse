import type { StudioClient } from "../sources/client.ts";

interface PendingQueueWrite {
  readonly owner: symbol;
  readonly promise: Promise<void>;
}

interface QueueWriteState {
  readonly pending: Map<symbol, PendingQueueWrite>;
  version: number;
}

const queueWritesByClient = new WeakMap<StudioClient, Map<string, QueueWriteState>>();

function queueWriteState(client: StudioClient, workspaceId: string): QueueWriteState {
  let byWorkspace = queueWritesByClient.get(client);
  if (byWorkspace === undefined) {
    byWorkspace = new Map();
    queueWritesByClient.set(client, byWorkspace);
  }
  let state = byWorkspace.get(workspaceId);
  if (state === undefined) {
    state = { pending: new Map<symbol, PendingQueueWrite>(), version: 0 };
    byWorkspace.set(workspaceId, state);
  }
  return state;
}

export function trackQueueWrite(
  client: StudioClient,
  workspaceId: string,
  owner: symbol,
  operation: Promise<unknown>,
): Promise<void> {
  const state = queueWriteState(client, workspaceId);
  state.version += 1;
  const entryId = Symbol("queue-write");
  const settle = (): void => {
    if (state.pending.delete(entryId)) state.version += 1;
  };
  const settled = operation.then(settle, settle);
  state.pending.set(entryId, { owner, promise: settled });
  return settled;
}

export function queueWriteSnapshot(
  client: StudioClient,
  workspaceId: string,
  excludeOwner?: symbol,
): { readonly pending: Set<Promise<void>>; readonly version: number } {
  const state = queueWritesByClient.get(client)?.get(workspaceId);
  const pending = new Set<Promise<void>>();
  if (state !== undefined) {
    for (const entry of state.pending.values()) {
      if (entry.owner !== excludeOwner) pending.add(entry.promise);
    }
  }
  return { pending, version: state?.version ?? 0 };
}
