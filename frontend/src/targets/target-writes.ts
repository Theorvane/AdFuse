import type { StudioClient } from "../sources/client.ts";

interface PendingTargetWrite {
  readonly owner: symbol;
  readonly promise: Promise<void>;
}

interface TargetWriteState {
  readonly pending: Map<symbol, PendingTargetWrite>;
  version: number;
}

const targetWritesByClient = new WeakMap<StudioClient, Map<string, TargetWriteState>>();

function targetWriteState(client: StudioClient, workspaceId: string): TargetWriteState {
  let byWorkspace = targetWritesByClient.get(client);
  if (byWorkspace === undefined) {
    byWorkspace = new Map();
    targetWritesByClient.set(client, byWorkspace);
  }
  let state = byWorkspace.get(workspaceId);
  if (state === undefined) {
    state = { pending: new Map<symbol, PendingTargetWrite>(), version: 0 };
    byWorkspace.set(workspaceId, state);
  }
  return state;
}

export function trackTargetWrite(
  client: StudioClient,
  workspaceId: string,
  owner: symbol,
  operation: Promise<unknown>,
): Promise<void> {
  const state = targetWriteState(client, workspaceId);
  state.version += 1;
  const entryId = Symbol("target-write");
  const settle = (): void => {
    if (state.pending.delete(entryId)) state.version += 1;
  };
  const settled = operation.then(settle, settle);
  state.pending.set(entryId, { owner, promise: settled });
  return settled;
}

export function targetWriteSnapshot(
  client: StudioClient,
  workspaceId: string,
  excludeOwner?: symbol,
): { readonly pending: Set<Promise<void>>; readonly version: number } {
  const state = targetWritesByClient.get(client)?.get(workspaceId);
  const pending = new Set<Promise<void>>();
  if (state !== undefined) {
    for (const entry of state.pending.values()) {
      if (entry.owner !== excludeOwner) pending.add(entry.promise);
    }
  }
  return { pending, version: state?.version ?? 0 };
}
