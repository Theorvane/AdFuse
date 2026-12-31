import type {
  BudgetLedgerEntry,
  CostApproval,
  CostApprovalActionResponse,
  CostBudgetSummary,
  CostEstimate,
  CostEstimateResponse,
  CostReleaseDisposition,
  CostStudioData,
  StoryboardDraft,
  StudioErrorCode,
  VideoRenderJob,
  VideoStudioData,
  VideoStudioState,
} from "../../../src/studio.ts";
import { type StudioClient, StudioClientError } from "../sources/client.ts";
import { videoWriteSnapshot } from "../video/video-flow.ts";

export interface CostFocusTarget {
  readonly disabled?: boolean;
  focus(options?: { readonly preventScroll?: boolean }): void;
  scrollIntoView(options?: {
    readonly block?: "start" | "center" | "end" | "nearest";
    readonly inline?: "start" | "center" | "end" | "nearest";
  }): void;
}

function focusCostTarget(target: CostFocusTarget | null): boolean {
  if (target === null || target.disabled === true) return false;
  target.focus({ preventScroll: false });
  target.scrollIntoView({ block: "nearest", inline: "nearest" });
  return true;
}

export function focusCostTriggerOnClose(trigger: CostFocusTarget | null): boolean {
  return focusCostTarget(trigger);
}

export function restoreCostFocusIfUnclaimed(
  activeElement: unknown,
  body: unknown,
  documentElement: unknown,
  trigger: CostFocusTarget | null,
  fallback: CostFocusTarget | null = null,
): boolean {
  if (!(activeElement === null || activeElement === body || activeElement === documentElement)) {
    return false;
  }
  return focusCostTarget(trigger) || focusCostTarget(fallback);
}

export interface CostProblem {
  readonly code: StudioErrorCode;
  readonly title: string;
  readonly detail: string;
  readonly issues: readonly string[];
}

export type CostPendingAction = "estimate" | "approve" | "consume" | "release";

export interface CostStudioSnapshot {
  readonly drafts: readonly StoryboardDraft[];
  readonly videoState: VideoStudioState | null;
  readonly jobs: readonly VideoRenderJob[];
  readonly estimates: readonly CostEstimate[];
  readonly approvals: readonly CostApproval[];
  readonly ledger: readonly BudgetLedgerEntry[];
  readonly budget: CostBudgetSummary | null;
  readonly selectedJobId: string | null;
  readonly selectedEstimateId: string | null;
  readonly loading: boolean;
  readonly loadProblem: CostProblem | null;
  readonly submitting: boolean;
  readonly pendingAction: CostPendingAction | null;
  readonly actionProblem: CostProblem | null;
  readonly actionNotice: string | null;
  readonly reloading: boolean;
  readonly reloadProblem: CostProblem | null;
}

export interface CostStudioFlow {
  subscribe(listener: () => void): () => void;
  getSnapshot(): CostStudioSnapshot;
  activate(): void;
  dispose(): void;
  load(): Promise<boolean>;
  selectJob(jobId: string): boolean;
  selectEstimate(estimateId: string): boolean;
  createEstimate(jobId?: string): Promise<boolean>;
  approveEstimate(estimateId: string): Promise<boolean>;
  consumeApproval(approvalId: string): Promise<boolean>;
  releaseApproval(approvalId: string, disposition?: CostReleaseDisposition): Promise<boolean>;
  reloadAfterConflict(): Promise<boolean>;
}

interface PendingCostWrite {
  readonly owner: symbol;
  readonly promise: Promise<void>;
}

interface CostWriteState {
  readonly pending: Map<symbol, PendingCostWrite>;
  version: number;
}

// Cost writes are tracked per client/workspace and combined with Sources,
// Brand/Settings, Composer, and Video writes so returning cost GETs never apply
// a pre-commit snapshot after any local write or navigation remount.
const costWritesByClient = new WeakMap<StudioClient, Map<string, CostWriteState>>();

function costWriteState(client: StudioClient, workspaceId: string): CostWriteState {
  let byWorkspace = costWritesByClient.get(client);
  if (byWorkspace === undefined) {
    byWorkspace = new Map();
    costWritesByClient.set(client, byWorkspace);
  }
  let state = byWorkspace.get(workspaceId);
  if (state === undefined) {
    state = { pending: new Map<symbol, PendingCostWrite>(), version: 0 };
    byWorkspace.set(workspaceId, state);
  }
  return state;
}

export function trackCostWrite(
  client: StudioClient,
  workspaceId: string,
  owner: symbol,
  operation: Promise<unknown>,
): Promise<void> {
  const state = costWriteState(client, workspaceId);
  state.version += 1;
  const entryId = Symbol("cost-write");
  const settle = (): void => {
    if (state.pending.delete(entryId)) state.version += 1;
  };
  const settled = operation.then(settle, settle);
  state.pending.set(entryId, { owner, promise: settled });
  return settled;
}

function costWriteSnapshotForOwner(
  client: StudioClient,
  workspaceId: string,
  excludeOwner?: symbol,
): { readonly pending: Set<Promise<void>>; readonly version: number } {
  const own = costWritesByClient.get(client)?.get(workspaceId);
  const ownPending = new Set<Promise<void>>();
  if (own !== undefined) {
    for (const entry of own.pending.values()) {
      if (entry.owner !== excludeOwner) ownPending.add(entry.promise);
    }
  }
  const ownVersion = own?.version ?? 0;
  const videoWrites = videoWriteSnapshot(client, workspaceId);
  return {
    pending: new Set<Promise<void>>([...ownPending, ...videoWrites.pending]),
    version: ownVersion + videoWrites.version,
  };
}

export function costWriteSnapshot(
  client: StudioClient,
  workspaceId: string,
): { readonly pending: Set<Promise<void>>; readonly version: number } {
  return costWriteSnapshotForOwner(client, workspaceId);
}

export function pendingCostWriteDrain(
  client: StudioClient,
  workspaceId: string,
  excludeOwner?: symbol,
): Promise<void> | null {
  // Await only the pending writes that existed before the caller registers its
  // new operation. Re-snapshotting here could add later operations (including
  // another loaded flow's operation waiting on this one) and form a wait cycle.
  const initial = costWriteSnapshotForOwner(client, workspaceId, excludeOwner);
  if (initial.pending.size === 0) return null;
  return Promise.allSettled([...initial.pending]).then(() => undefined);
}

interface ReconciledFetch<T> {
  readonly value: T;
  readonly version: number;
}

async function fetchCostReconciled<T>(
  client: StudioClient,
  workspaceId: string,
  fetcher: () => Promise<T>,
  isCancelled: () => boolean,
  excludeOwner?: symbol,
): Promise<ReconciledFetch<T> | null> {
  for (;;) {
    const before = costWriteSnapshotForOwner(client, workspaceId, excludeOwner);
    const result = await fetcher();
    if (isCancelled()) return null;
    const after = costWriteSnapshotForOwner(client, workspaceId, excludeOwner);
    const pending = new Set<Promise<void>>([...before.pending, ...after.pending]);
    if (before.version === after.version && pending.size === 0) {
      return { value: result, version: after.version };
    }
    if (pending.size > 0) {
      await Promise.allSettled([...pending]);
      if (isCancelled()) return null;
    }
  }
}

function costProblemFromError(error: unknown): CostProblem {
  if (!(error instanceof StudioClientError)) {
    return {
      code: "unavailable",
      title: "로컬 비용 승인 서비스에 연결할 수 없습니다.",
      detail: "서버가 실행 중인지 확인한 뒤 다시 시도해 주세요.",
      issues: [],
    };
  }
  if (error.code === "invalid") {
    return {
      code: "invalid",
      title: "비용 요청을 확인해 주세요.",
      detail: "서버 유효성 검사를 통과하지 못했습니다.",
      issues: error.issues ?? [error.message],
    };
  }
  if (error.code === "conflict") {
    return {
      code: "conflict",
      title: "현재 견적 또는 예산 상태가 오래되었습니다.",
      detail:
        "견적이 만료·무효화되었거나 이미 승인·사용·해제되었거나 사용 가능 예산이 부족합니다. 최신 상태를 불러온 뒤 다시 시도해 주세요.",
      issues: [],
    };
  }
  return {
    code: "unavailable",
    title: "로컬 비용 승인 서비스에 연결할 수 없습니다.",
    detail: "서버가 실행 중인지 확인한 뒤 다시 시도해 주세요.",
    issues: [],
  };
}

function sortDrafts(drafts: readonly StoryboardDraft[]): StoryboardDraft[] {
  return [...drafts].sort(
    (left, right) =>
      right.updatedAt.localeCompare(left.updatedAt) || left.id.localeCompare(right.id),
  );
}

function sortJobs(jobs: readonly VideoRenderJob[]): VideoRenderJob[] {
  return [...jobs].sort(
    (left, right) =>
      right.createdAt.localeCompare(left.createdAt) || left.id.localeCompare(right.id),
  );
}

function sortEstimates(estimates: readonly CostEstimate[]): CostEstimate[] {
  return [...estimates].sort(
    (left, right) =>
      right.createdAt.localeCompare(left.createdAt) || left.id.localeCompare(right.id),
  );
}

function sortApprovals(approvals: readonly CostApproval[]): CostApproval[] {
  return [...approvals].sort(
    (left, right) =>
      right.createdAt.localeCompare(left.createdAt) || left.id.localeCompare(right.id),
  );
}

function sortLedger(ledger: readonly BudgetLedgerEntry[]): BudgetLedgerEntry[] {
  return [...ledger].sort(
    (left, right) =>
      right.createdAt.localeCompare(left.createdAt) || left.id.localeCompare(right.id),
  );
}

function chooseJobId(
  previous: string | null,
  jobs: readonly VideoRenderJob[],
  videoState: VideoStudioState | null,
): string | null {
  if (previous !== null && jobs.some((job) => job.id === previous)) return previous;
  if (videoState?.activeJobId != null && jobs.some((job) => job.id === videoState.activeJobId)) {
    return videoState.activeJobId;
  }
  return jobs[0]?.id ?? null;
}

function chooseEstimateId(
  previous: string | null,
  estimates: readonly CostEstimate[],
): string | null {
  if (previous !== null && estimates.some((estimate) => estimate.id === previous)) return previous;
  return estimates[0]?.id ?? null;
}

function isCostBusy(snapshot: CostStudioSnapshot): boolean {
  return (
    snapshot.loading || snapshot.submitting || snapshot.reloading || snapshot.loadProblem !== null
  );
}

export function createCostStudioFlow(client: StudioClient, workspaceId: string): CostStudioFlow {
  let state: CostStudioSnapshot = {
    drafts: [],
    videoState: null,
    jobs: [],
    estimates: [],
    approvals: [],
    ledger: [],
    budget: null,
    selectedJobId: null,
    selectedEstimateId: null,
    loading: true,
    loadProblem: null,
    submitting: false,
    pendingAction: null,
    actionProblem: null,
    actionNotice: null,
    reloading: false,
    reloadProblem: null,
  };
  const owner = Symbol("cost-studio-flow");
  const listeners = new Set<() => void>();
  let disposed = false;
  let requestGeneration = 0;

  function setState(next: CostStudioSnapshot): void {
    if (disposed) return;
    state = next;
    for (const listener of listeners) listener();
  }

  function applyCostResponse(
    response: CostStudioData,
    selectedEstimateId: string | null,
    notice: string,
    selectedJobId?: string,
  ): void {
    if (disposed) return;
    const estimates = sortEstimates(response.estimates);
    const approvals = sortApprovals(response.approvals);
    const ledger = sortLedger(response.ledger);
    const selected = chooseEstimateId(selectedEstimateId ?? state.selectedEstimateId, estimates);
    setState({
      ...state,
      estimates,
      approvals,
      ledger,
      budget: response.budget,
      selectedJobId: selectedJobId ?? state.selectedJobId,
      selectedEstimateId: selected,
      submitting: false,
      pendingAction: null,
      actionProblem: null,
      actionNotice: notice,
    });
  }

  function runCostAction<T extends CostStudioData>(
    action: CostPendingAction,
    request: () => Promise<T>,
    onSuccess: (response: T) => void,
  ): Promise<boolean> {
    setState({
      ...state,
      submitting: true,
      pendingAction: action,
      actionProblem: null,
      actionNotice: null,
    });
    const pendingWait = pendingCostWriteDrain(client, workspaceId, owner);
    const operation = pendingWait === null ? request() : pendingWait.then(request);
    trackCostWrite(client, workspaceId, owner, operation);
    return operation.then(
      (response) => {
        if (disposed) return false;
        onSuccess(response);
        return true;
      },
      (error: unknown) => {
        if (disposed) return false;
        setState({
          ...state,
          submitting: false,
          pendingAction: null,
          actionProblem: costProblemFromError(error),
          actionNotice: null,
        });
        return false;
      },
    );
  }

  async function fetchCostViewReconciled(isCancelled: () => boolean): Promise<{
    readonly drafts: StoryboardDraft[];
    readonly videoData: VideoStudioData;
    readonly costData: CostStudioData;
  } | null> {
    const [draftsResult, videoResult, initialCostResult] = await Promise.all([
      fetchCostReconciled(
        client,
        workspaceId,
        () => client.listDrafts(workspaceId),
        isCancelled,
        owner,
      ),
      fetchCostReconciled(
        client,
        workspaceId,
        () => client.getVideoStudio(workspaceId),
        isCancelled,
        owner,
      ),
      fetchCostReconciled(
        client,
        workspaceId,
        () => client.getCostStudio(workspaceId),
        isCancelled,
        owner,
      ),
    ]);
    if (
      draftsResult === null ||
      videoResult === null ||
      initialCostResult === null ||
      isCancelled()
    ) {
      return null;
    }
    let costResult = initialCostResult;
    for (;;) {
      const currentVersion = costWriteSnapshotForOwner(client, workspaceId, owner).version;
      if (currentVersion === costResult.version) {
        return {
          drafts: draftsResult.value,
          videoData: videoResult.value,
          costData: costResult.value,
        };
      }
      const refreshed = await fetchCostReconciled(
        client,
        workspaceId,
        () => client.getCostStudio(workspaceId),
        isCancelled,
        owner,
      );
      if (refreshed === null || isCancelled()) return null;
      costResult = refreshed;
    }
  }

  function load(): Promise<boolean> {
    if (disposed || state.submitting || state.reloading) return Promise.resolve(false);
    requestGeneration += 1;
    const generation = requestGeneration;
    const isCancelled = () => disposed || generation !== requestGeneration;
    setState({ ...state, loading: true, loadProblem: null });
    return fetchCostViewReconciled(isCancelled).then(
      (loaded) => {
        if (loaded === null || isCancelled()) return false;
        const { drafts, videoData, costData } = loaded;
        const jobs = sortJobs(videoData.jobs);
        const estimates = sortEstimates(costData.estimates);
        setState({
          ...state,
          drafts: sortDrafts(drafts),
          videoState: videoData.videoState,
          jobs,
          estimates,
          approvals: sortApprovals(costData.approvals),
          ledger: sortLedger(costData.ledger),
          budget: costData.budget,
          selectedJobId: chooseJobId(state.selectedJobId, jobs, videoData.videoState),
          selectedEstimateId: chooseEstimateId(state.selectedEstimateId, estimates),
          loading: false,
          loadProblem: null,
          actionProblem: null,
          actionNotice: null,
          reloadProblem: null,
        });
        return true;
      },
      (error: unknown) => {
        if (isCancelled()) return false;
        setState({ ...state, loading: false, loadProblem: costProblemFromError(error) });
        return false;
      },
    );
  }

  function selectJob(jobId: string): boolean {
    if (disposed || !state.jobs.some((job) => job.id === jobId)) return false;
    if (state.selectedJobId === jobId) return true;
    setState({ ...state, selectedJobId: jobId });
    return true;
  }

  function selectEstimate(estimateId: string): boolean {
    if (disposed || !state.estimates.some((estimate) => estimate.id === estimateId)) return false;
    if (state.selectedEstimateId === estimateId) return true;
    setState({ ...state, selectedEstimateId: estimateId });
    return true;
  }

  function createEstimate(jobIdArg?: string): Promise<boolean> {
    if (disposed || isCostBusy(state)) return Promise.resolve(false);
    const jobId = jobIdArg ?? state.selectedJobId;
    const job = jobId === null ? undefined : state.jobs.find((item) => item.id === jobId);
    if (job === undefined || job.workspaceId !== workspaceId) return Promise.resolve(false);
    return runCostAction(
      "estimate",
      () =>
        client.createCostEstimate(workspaceId, {
          jobId: job.id,
          expectedJobRevision: job.revision,
          expectedDraftRevision: job.draftRevision,
          expectedBrandRevision: job.brandRevision,
        }),
      (response: CostEstimateResponse) => {
        applyCostResponse(
          response,
          response.estimate.id,
          "시뮬레이션 견적을 만들었습니다. 무료 경로는 항상 사용할 수 있습니다.",
          job.id,
        );
      },
    );
  }

  function approveEstimate(estimateId: string): Promise<boolean> {
    if (disposed || isCostBusy(state)) return Promise.resolve(false);
    const estimate = state.estimates.find((item) => item.id === estimateId);
    if (estimate === undefined || estimate.status !== "pending") return Promise.resolve(false);
    return runCostAction(
      "approve",
      () =>
        client.approveCostEstimate(workspaceId, {
          estimateId: estimate.id,
          expectedRevision: estimate.revision,
          executionMode: "simulated",
          confirmedTotalKrw: estimate.totalKrw,
        }),
      (response: CostApprovalActionResponse) => {
        applyCostResponse(
          response,
          response.estimate.id,
          "1회 승인을 기록하고 예산을 예약했습니다. 실제 유료 호출은 실행되지 않습니다.",
        );
      },
    );
  }

  function consumeApproval(approvalId: string): Promise<boolean> {
    if (disposed || isCostBusy(state)) return Promise.resolve(false);
    const approval = state.approvals.find((item) => item.id === approvalId);
    const estimate =
      approval === undefined
        ? undefined
        : state.estimates.find((item) => item.id === approval.estimateId);
    if (
      approval === undefined ||
      approval.status !== "reserved" ||
      estimate === undefined ||
      estimate.status !== "approved"
    ) {
      return Promise.resolve(false);
    }
    return runCostAction(
      "consume",
      () =>
        client.consumeCostApproval(workspaceId, {
          approvalId: approval.id,
          expectedRevision: approval.revision,
          executionMode: "simulated",
        }),
      (response: CostApprovalActionResponse) => {
        applyCostResponse(
          response,
          response.estimate.id,
          "시뮬레이션 생성을 1회 실행하고 예산을 사용 처리했습니다. 무료 경로는 계속 사용할 수 있습니다.",
        );
      },
    );
  }

  function releaseApproval(
    approvalId: string,
    disposition: CostReleaseDisposition = "released",
  ): Promise<boolean> {
    if (disposed || isCostBusy(state)) return Promise.resolve(false);
    const approval = state.approvals.find((item) => item.id === approvalId);
    const estimate =
      approval === undefined
        ? undefined
        : state.estimates.find((item) => item.id === approval.estimateId);
    if (
      approval === undefined ||
      approval.status !== "reserved" ||
      estimate === undefined ||
      estimate.status !== "approved"
    ) {
      return Promise.resolve(false);
    }
    return runCostAction(
      "release",
      () =>
        client.releaseCostApproval(workspaceId, {
          approvalId: approval.id,
          expectedRevision: approval.revision,
          disposition,
        }),
      (response: CostApprovalActionResponse) => {
        applyCostResponse(
          response,
          response.estimate.id,
          disposition === "declined"
            ? "승인을 거절하고 예약한 예산을 반환했습니다."
            : "승인을 해제하고 예약한 예산을 반환했습니다.",
        );
      },
    );
  }

  function reloadAfterConflict(): Promise<boolean> {
    if (disposed || state.submitting || state.reloading) return Promise.resolve(false);
    if (state.actionProblem?.code !== "conflict") return Promise.resolve(false);
    requestGeneration += 1;
    const generation = requestGeneration;
    const isCancelled = () => disposed || generation !== requestGeneration;
    setState({ ...state, reloading: true, reloadProblem: null });
    return fetchCostViewReconciled(isCancelled).then(
      (loaded) => {
        if (loaded === null || isCancelled()) return false;
        const { drafts, videoData, costData } = loaded;
        const jobs = sortJobs(videoData.jobs);
        const estimates = sortEstimates(costData.estimates);
        setState({
          ...state,
          drafts: sortDrafts(drafts),
          videoState: videoData.videoState,
          jobs,
          estimates,
          approvals: sortApprovals(costData.approvals),
          ledger: sortLedger(costData.ledger),
          budget: costData.budget,
          selectedJobId: chooseJobId(state.selectedJobId, jobs, videoData.videoState),
          selectedEstimateId: chooseEstimateId(state.selectedEstimateId, estimates),
          loadProblem: null,
          actionProblem: null,
          actionNotice: "최신 비용 상태를 불러왔습니다. 다시 시도해 주세요.",
          reloading: false,
          reloadProblem: null,
        });
        return true;
      },
      (error: unknown) => {
        if (isCancelled()) return false;
        const problem = costProblemFromError(error);
        setState({
          ...state,
          reloading: false,
          reloadProblem: {
            ...problem,
            title: "최신 비용 상태를 불러오지 못했습니다.",
            detail: `${problem.title} ${problem.detail}`,
          },
        });
        return false;
      },
    );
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
    selectJob,
    selectEstimate,
    createEstimate,
    approveEstimate,
    consumeApproval,
    releaseApproval,
    reloadAfterConflict,
  };
}
