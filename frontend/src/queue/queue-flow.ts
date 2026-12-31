import type {
  ClaimPublishRequest,
  PublishAnalytics,
  PublishAttempt,
  PublishEvent,
  PublishReceipt,
  QueueMutationResponse,
  QueueStudioData,
  ReconcilePublishRequest,
  RetryPublishRequest,
  StudioErrorCode,
} from "../../../src/studio.ts";
import { authAccessProblem } from "../auth/auth-actions.ts";
import { composerWriteSnapshot } from "../composer/composer-flow.ts";
import { costWriteSnapshot } from "../cost/cost-flow.ts";
import { configWriteSnapshot } from "../settings/workspace-config-flow.ts";
import { type StudioClient, StudioClientError } from "../sources/client.ts";
import { sourceWriteSnapshot } from "../sources/sources-flow.ts";
import { targetWriteSnapshot } from "../targets/target-writes.ts";
import { videoWriteSnapshot } from "../video/video-flow.ts";
import { queueWriteSnapshot, trackQueueWrite } from "./queue-writes.ts";

export interface QueueProblem {
  readonly code: StudioErrorCode;
  readonly title: string;
  readonly detail: string;
  readonly issues: readonly string[];
}

export type QueuePendingAction = "claim" | "retry" | "reconcile";

export interface QueueStudioSnapshot {
  readonly attempts: readonly PublishAttempt[];
  readonly receipts: readonly PublishReceipt[];
  readonly events: readonly PublishEvent[];
  readonly analytics: PublishAnalytics | null;
  readonly loading: boolean;
  readonly loadProblem: QueueProblem | null;
  readonly submitting: boolean;
  readonly pendingAction: QueuePendingAction | null;
  readonly actionProblem: QueueProblem | null;
  readonly actionNotice: string | null;
  readonly reloading: boolean;
  readonly reloadProblem: QueueProblem | null;
}

export interface QueueStudioFlow {
  subscribe(listener: () => void): () => void;
  getSnapshot(): QueueStudioSnapshot;
  activate(): void;
  dispose(): void;
  load(): Promise<boolean>;
  claimTarget(input: ClaimPublishRequest): Promise<boolean>;
  retryAttempt(input: RetryPublishRequest): Promise<boolean>;
  reconcileAttempt(input: ReconcilePublishRequest): Promise<boolean>;
  reloadAfterConflict(): Promise<boolean>;
}

export function queueWriteSnapshotForOwner(
  client: StudioClient,
  workspaceId: string,
  excludeOwner?: symbol,
): { readonly pending: Set<Promise<void>>; readonly version: number } {
  const own = queueWriteSnapshot(client, workspaceId, excludeOwner);
  const sources = sourceWriteSnapshot(client, workspaceId, excludeOwner);
  const config = configWriteSnapshot(client, workspaceId, excludeOwner);
  const composer = composerWriteSnapshot(client, workspaceId, excludeOwner);
  const video = videoWriteSnapshot(client, workspaceId, excludeOwner);
  const cost = costWriteSnapshot(client, workspaceId, excludeOwner);
  const target = targetWriteSnapshot(client, workspaceId, excludeOwner);
  return {
    pending: new Set<Promise<void>>([
      ...own.pending,
      ...sources.pending,
      ...config.pending,
      ...composer.pending,
      ...video.pending,
      ...cost.pending,
      ...target.pending,
    ]),
    version:
      own.version +
      sources.version +
      config.version +
      composer.version +
      video.version +
      cost.version +
      target.version,
  };
}

export function pendingQueueWriteDrain(
  client: StudioClient,
  workspaceId: string,
  excludeOwner?: symbol,
): Promise<void> | null {
  // Snapshot pending operations once before this flow registers its own write.
  // Re-snapshotting could include another loaded flow waiting on this operation.
  const initial = queueWriteSnapshotForOwner(client, workspaceId, excludeOwner);
  if (initial.pending.size === 0) return null;
  return Promise.allSettled([...initial.pending]).then(() => undefined);
}

function queueProblemFromError(error: unknown): QueueProblem {
  if (!(error instanceof StudioClientError)) {
    return {
      code: "unavailable",
      title: "로컬 시뮬레이션 게시 큐 서비스에 연결할 수 없습니다.",
      detail: "서버가 실행 중인지 확인한 뒤 다시 시도해 주세요.",
      issues: [],
    };
  }
  const accessProblem = authAccessProblem(error.code);
  if (accessProblem !== null) {
    return { ...accessProblem, issues: [] };
  }
  if (error.code === "invalid") {
    return {
      code: "invalid",
      title: "게시 큐 요청 내용을 확인해 주세요.",
      detail: "서버 유효성 검사를 통과하지 못했습니다.",
      issues: error.issues ?? [error.message],
    };
  }
  if (error.code === "conflict") {
    return {
      code: "conflict",
      title: "현재 게시 큐 또는 타겟 스냅샷 상태가 오래되었습니다.",
      detail:
        "승인된 타겟이 철회·변경되었거나 스냅샷·채널·바이트가 오래되었거나 아직 KST 예약 시각이 되지 않았거나 멱등성 키·재시도·조정 상태가 충돌했습니다. 최신 상태를 불러온 뒤 다시 시도해 주세요.",
      issues: error.issues ?? [],
    };
  }
  return {
    code: "unavailable",
    title: "로컬 시뮬레이션 게시 큐 서비스에 연결할 수 없습니다.",
    detail: "서버가 실행 중인지 확인한 뒤 다시 시도해 주세요.",
    issues: [],
  };
}

function sortAttempts(attempts: readonly PublishAttempt[]): PublishAttempt[] {
  return [...attempts].sort(
    (left, right) =>
      right.createdAt.localeCompare(left.createdAt) || left.id.localeCompare(right.id),
  );
}

function sortReceipts(receipts: readonly PublishReceipt[]): PublishReceipt[] {
  return [...receipts].sort(
    (left, right) =>
      right.createdAt.localeCompare(left.createdAt) || left.id.localeCompare(right.id),
  );
}

function sortEvents(events: readonly PublishEvent[]): PublishEvent[] {
  return [...events].sort(
    (left, right) =>
      right.occurredAt.localeCompare(left.occurredAt) || left.id.localeCompare(right.id),
  );
}

function isQueueBusy(snapshot: QueueStudioSnapshot): boolean {
  return (
    snapshot.loading || snapshot.submitting || snapshot.reloading || snapshot.loadProblem !== null
  );
}

export function createQueueStudioFlow(client: StudioClient, workspaceId: string): QueueStudioFlow {
  let state: QueueStudioSnapshot = {
    attempts: [],
    receipts: [],
    events: [],
    analytics: null,
    loading: true,
    loadProblem: null,
    submitting: false,
    pendingAction: null,
    actionProblem: null,
    actionNotice: null,
    reloading: false,
    reloadProblem: null,
  };
  const owner = Symbol("queue-studio-flow");
  const listeners = new Set<() => void>();
  let disposed = false;
  let requestGeneration = 0;

  function setState(next: QueueStudioSnapshot): void {
    if (disposed) return;
    state = next;
    for (const listener of listeners) listener();
  }

  function applyQueueResponse(response: QueueMutationResponse, notice: string): void {
    if (disposed) return;
    setState({
      ...state,
      attempts: sortAttempts(response.attempts),
      receipts: sortReceipts(response.receipts),
      events: sortEvents(response.events),
      analytics: response.analytics,
      submitting: false,
      pendingAction: null,
      actionProblem: null,
      actionNotice: response.applied
        ? notice
        : "같은 멱등성 키로 이미 기록된 시뮬레이션 영수증을 반환했습니다. 중복 게시 시도는 생성되지 않았습니다.",
    });
  }

  function runQueueAction(
    action: QueuePendingAction,
    request: () => Promise<QueueMutationResponse>,
    notice: string,
  ): Promise<boolean> {
    setState({
      ...state,
      submitting: true,
      pendingAction: action,
      actionProblem: null,
      actionNotice: null,
    });
    const pendingWait = pendingQueueWriteDrain(client, workspaceId, owner);
    const operation = pendingWait === null ? request() : pendingWait.then(request);
    trackQueueWrite(client, workspaceId, owner, operation);
    return operation.then(
      (response) => {
        if (disposed) return false;
        applyQueueResponse(response, notice);
        return true;
      },
      (error: unknown) => {
        if (disposed) return false;
        setState({
          ...state,
          submitting: false,
          pendingAction: null,
          actionProblem: queueProblemFromError(error),
          actionNotice: null,
        });
        return false;
      },
    );
  }

  async function refreshView(reloading: boolean): Promise<boolean> {
    const generation = ++requestGeneration;
    const isCancelled = () => disposed || generation !== requestGeneration;
    setState(
      reloading
        ? { ...state, reloading: true, reloadProblem: null }
        : { ...state, loading: true, loadProblem: null },
    );
    while (!isCancelled()) {
      const before = queueWriteSnapshotForOwner(client, workspaceId, owner);
      try {
        const data: QueueStudioData = await client.getQueueStudio(workspaceId);
        if (isCancelled()) return false;
        const after = queueWriteSnapshotForOwner(client, workspaceId, owner);
        if (before.version !== after.version || after.pending.size > 0) {
          if (after.pending.size > 0) await Promise.allSettled(after.pending);
          continue;
        }
        setState({
          ...state,
          attempts: sortAttempts(data.attempts),
          receipts: sortReceipts(data.receipts),
          events: sortEvents(data.events),
          analytics: data.analytics,
          loading: false,
          reloading: false,
          loadProblem: null,
          reloadProblem: null,
          actionProblem: null,
          actionNotice: reloading
            ? "최신 게시 큐와 영수증 상태를 불러왔습니다. 다시 시도해 주세요."
            : null,
        });
        return true;
      } catch (error) {
        if (isCancelled()) return false;
        const problem = queueProblemFromError(error);
        if (reloading) {
          setState({
            ...state,
            reloading: false,
            reloadProblem: {
              ...problem,
              title: "최신 게시 큐 상태를 불러오지 못했습니다.",
              detail: `${problem.title} ${problem.detail}`,
            },
          });
        } else {
          setState({ ...state, loading: false, loadProblem: problem });
        }
        return false;
      }
    }
    return false;
  }

  function load(): Promise<boolean> {
    if (disposed || state.submitting || state.reloading) return Promise.resolve(false);
    return refreshView(false);
  }

  function claimTarget(input: ClaimPublishRequest): Promise<boolean> {
    if (disposed || isQueueBusy(state)) return Promise.resolve(false);
    return runQueueAction(
      "claim",
      () => client.claimPublishTarget(workspaceId, input),
      "승인된 타겟의 시뮬레이션 게시 클레임과 멱등성 영수증을 기록했습니다. 실제 소셜 업로드나 외부 전송은 실행되지 않습니다.",
    );
  }

  function retryAttempt(input: RetryPublishRequest): Promise<boolean> {
    if (disposed || isQueueBusy(state)) return Promise.resolve(false);
    return runQueueAction(
      "retry",
      () => client.retryPublishAttempt(workspaceId, input),
      "실패한 시뮬레이션 게시 시도를 제한된 재시도 횟수 안에서 다시 실행하고 새 영수증을 기록했습니다.",
    );
  }

  function reconcileAttempt(input: ReconcilePublishRequest): Promise<boolean> {
    if (disposed || isQueueBusy(state)) return Promise.resolve(false);
    return runQueueAction(
      "reconcile",
      () => client.reconcilePublishAttempt(workspaceId, input),
      "미확인(unknown) 시뮬레이션 영수증을 조정 결과로 확정했습니다. 조정 전에는 재시도가 허용되지 않습니다.",
    );
  }

  function reloadAfterConflict(): Promise<boolean> {
    if (disposed || state.submitting || state.reloading) return Promise.resolve(false);
    if (state.actionProblem?.code !== "conflict") return Promise.resolve(false);
    return refreshView(true);
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot() {
      return state;
    },
    activate() {
      disposed = false;
    },
    dispose() {
      disposed = true;
      requestGeneration += 1;
    },
    load,
    claimTarget,
    retryAttempt,
    reconcileAttempt,
    reloadAfterConflict,
  };
}
