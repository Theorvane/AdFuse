import type {
  ReviewTarget,
  StudioErrorCode,
  TargetApproval,
  TargetInput,
  TargetMutationResponse,
  VideoArtifact,
  VideoRenderJob,
  VideoStudioState,
  WorkspaceSettings,
} from "../../../src/studio.ts";
import { authAccessProblem } from "../auth/auth-actions.ts";
import { costWriteSnapshot } from "../cost/cost-flow.ts";
import { queueWriteSnapshot } from "../queue/queue-writes.ts";
import { type StudioClient, StudioClientError } from "../sources/client.ts";
import { videoWriteSnapshot } from "../video/video-flow.ts";
import { targetWriteSnapshot, trackTargetWrite } from "./target-writes.ts";

export interface TargetFocusTarget {
  readonly disabled?: boolean;
  readonly isConnected?: boolean;
  focus(options?: { readonly preventScroll?: boolean }): void;
  scrollIntoView(options?: {
    readonly block?: "start" | "center" | "end" | "nearest";
    readonly inline?: "start" | "center" | "end" | "nearest";
  }): void;
}

export function focusTargetOnClose(target: TargetFocusTarget | null): boolean {
  if (target === null || target.disabled === true || target.isConnected === false) return false;
  target.focus({ preventScroll: false });
  target.scrollIntoView({ block: "nearest", inline: "nearest" });
  return true;
}

export function restoreTargetFocusIfUnclaimed(
  activeElement: unknown,
  body: unknown,
  documentElement: unknown,
  trigger: TargetFocusTarget | null,
  fallback: TargetFocusTarget | null = null,
): boolean {
  if (!(activeElement === null || activeElement === body || activeElement === documentElement)) {
    return false;
  }
  return focusTargetOnClose(trigger) || focusTargetOnClose(fallback);
}

export interface TargetProblem {
  readonly code: StudioErrorCode;
  readonly title: string;
  readonly detail: string;
  readonly issues: readonly string[];
}

export type TargetPendingAction = "create" | "save" | "approve" | "revoke";

export interface TargetStudioSnapshot {
  readonly settings: WorkspaceSettings | null;
  readonly videoState: VideoStudioState | null;
  readonly jobs: readonly VideoRenderJob[];
  readonly artifacts: readonly VideoArtifact[];
  readonly targets: readonly ReviewTarget[];
  readonly approvals: readonly TargetApproval[];
  readonly selectedJobId: string | null;
  readonly selectedArtifactId: string | null;
  readonly selectedTargetId: string | null;
  readonly loading: boolean;
  readonly loadProblem: TargetProblem | null;
  readonly submitting: boolean;
  readonly pendingAction: TargetPendingAction | null;
  readonly actionProblem: TargetProblem | null;
  readonly actionNotice: string | null;
  readonly reloading: boolean;
  readonly reloadProblem: TargetProblem | null;
}

export interface TargetStudioFlow {
  subscribe(listener: () => void): () => void;
  getSnapshot(): TargetStudioSnapshot;
  activate(): void;
  dispose(): void;
  load(): Promise<boolean>;
  selectJob(jobId: string): boolean;
  selectArtifact(artifactId: string): boolean;
  selectTarget(targetId: string): boolean;
  createTarget(input: TargetInput): Promise<boolean>;
  saveTarget(targetId: string, input: TargetInput): Promise<boolean>;
  approveTarget(targetId: string): Promise<boolean>;
  revokeTarget(targetId: string): Promise<boolean>;
  reloadAfterConflict(): Promise<boolean>;
}

export function targetWriteSnapshotForOwner(
  client: StudioClient,
  workspaceId: string,
  excludeOwner?: symbol,
): { readonly pending: Set<Promise<void>>; readonly version: number } {
  const own = targetWriteSnapshot(client, workspaceId, excludeOwner);
  const videoWrites = videoWriteSnapshot(client, workspaceId, excludeOwner);
  const costWrites = costWriteSnapshot(client, workspaceId, excludeOwner);
  const queueWrites = queueWriteSnapshot(client, workspaceId, excludeOwner);
  return {
    pending: new Set<Promise<void>>([
      ...own.pending,
      ...videoWrites.pending,
      ...costWrites.pending,
      ...queueWrites.pending,
    ]),
    version: own.version + videoWrites.version + costWrites.version + queueWrites.version,
  };
}

export function pendingTargetWriteDrain(
  client: StudioClient,
  workspaceId: string,
  excludeOwner?: symbol,
): Promise<void> | null {
  // Snapshot pending operations once before registering this flow's new write.
  // Re-snapshotting could include another loaded flow waiting on this operation.
  const initial = targetWriteSnapshotForOwner(client, workspaceId, excludeOwner);
  if (initial.pending.size === 0) return null;
  return Promise.allSettled([...initial.pending]).then(() => undefined);
}

function targetProblemFromError(error: unknown): TargetProblem {
  if (!(error instanceof StudioClientError)) {
    return {
      code: "unavailable",
      title: "로컬 타겟 리뷰 서비스에 연결할 수 없습니다.",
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
      title: "타겟 입력 내용을 확인해 주세요.",
      detail: "서버 유효성 검사를 통과하지 못했습니다.",
      issues: error.issues ?? [error.message],
    };
  }
  if (error.code === "conflict") {
    return {
      code: "conflict",
      title: "현재 타겟 또는 스냅샷 상태가 오래되었습니다.",
      detail:
        "타겟이 변경·승인·철회되었거나 채널 연결·재생 작업·초안·브랜드·미디어 스냅샷이 바뀌었거나 선택한 KST 슬롯이 이미 사용 중입니다. 최신 상태를 불러온 뒤 다시 시도해 주세요.",
      issues: [],
    };
  }
  return {
    code: "unavailable",
    title: "로컬 타겟 리뷰 서비스에 연결할 수 없습니다.",
    detail: "서버가 실행 중인지 확인한 뒤 다시 시도해 주세요.",
    issues: [],
  };
}

function sortJobs(jobs: readonly VideoRenderJob[]): VideoRenderJob[] {
  return [...jobs].sort(
    (left, right) =>
      right.createdAt.localeCompare(left.createdAt) || left.id.localeCompare(right.id),
  );
}

function sortArtifacts(artifacts: readonly VideoArtifact[]): VideoArtifact[] {
  return [...artifacts].sort(
    (left, right) =>
      right.createdAt.localeCompare(left.createdAt) || left.id.localeCompare(right.id),
  );
}

function sortTargets(targets: readonly ReviewTarget[]): ReviewTarget[] {
  return [...targets].sort(
    (left, right) =>
      left.scheduledAt.localeCompare(right.scheduledAt) ||
      right.createdAt.localeCompare(left.createdAt) ||
      left.id.localeCompare(right.id),
  );
}

function sortApprovals(approvals: readonly TargetApproval[]): TargetApproval[] {
  return [...approvals].sort(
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

function chooseArtifactId(
  previous: string | null,
  artifacts: readonly VideoArtifact[],
  jobId: string | null,
): string | null {
  const forJob = artifacts.filter((artifact) => jobId !== null && artifact.jobId === jobId);
  if (previous !== null && forJob.some((artifact) => artifact.id === previous)) return previous;
  const preferred =
    forJob.find(
      (artifact) => artifact.kind === "video-export" || artifact.kind === "fallback-image",
    ) ?? forJob[0];
  return preferred?.id ?? null;
}

function chooseTargetId(previous: string | null, targets: readonly ReviewTarget[]): string | null {
  if (previous !== null && targets.some((target) => target.id === previous)) return previous;
  return targets[0]?.id ?? null;
}

function isTargetBusy(snapshot: TargetStudioSnapshot): boolean {
  return (
    snapshot.loading || snapshot.submitting || snapshot.reloading || snapshot.loadProblem !== null
  );
}

export function createTargetStudioFlow(
  client: StudioClient,
  workspaceId: string,
): TargetStudioFlow {
  let state: TargetStudioSnapshot = {
    settings: null,
    videoState: null,
    jobs: [],
    artifacts: [],
    targets: [],
    approvals: [],
    selectedJobId: null,
    selectedArtifactId: null,
    selectedTargetId: null,
    loading: true,
    loadProblem: null,
    submitting: false,
    pendingAction: null,
    actionProblem: null,
    actionNotice: null,
    reloading: false,
    reloadProblem: null,
  };
  const owner = Symbol("target-studio-flow");
  const listeners = new Set<() => void>();
  let disposed = false;
  let requestGeneration = 0;

  function setState(next: TargetStudioSnapshot): void {
    if (disposed) return;
    state = next;
    for (const listener of listeners) listener();
  }

  function applyTargetResponse(response: TargetMutationResponse, notice: string): void {
    if (disposed) return;
    const targets = sortTargets(response.targets);
    const approvals = sortApprovals(response.approvals);
    const jobs = state.jobs;
    const selectedJobId = chooseJobId(response.target.jobId, jobs, state.videoState);
    setState({
      ...state,
      targets,
      approvals,
      selectedJobId,
      selectedArtifactId: chooseArtifactId(
        response.target.artifactId,
        state.artifacts,
        selectedJobId,
      ),
      selectedTargetId: response.target.id,
      submitting: false,
      pendingAction: null,
      actionProblem: null,
      actionNotice: notice,
    });
  }

  function runTargetAction(
    action: TargetPendingAction,
    request: () => Promise<TargetMutationResponse>,
    onSuccess: (response: TargetMutationResponse) => void,
  ): Promise<boolean> {
    setState({
      ...state,
      submitting: true,
      pendingAction: action,
      actionProblem: null,
      actionNotice: null,
    });
    const pendingWait = pendingTargetWriteDrain(client, workspaceId, owner);
    const operation = pendingWait === null ? request() : pendingWait.then(request);
    trackTargetWrite(client, workspaceId, owner, operation);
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
          actionProblem: targetProblemFromError(error),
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
      const before = targetWriteSnapshotForOwner(client, workspaceId, owner);
      try {
        const [settings, videoData, targetData] = await Promise.all([
          client.getSettings(workspaceId),
          client.getVideoStudio(workspaceId),
          client.getTargetStudio(workspaceId),
        ]);
        if (isCancelled()) return false;
        const after = targetWriteSnapshotForOwner(client, workspaceId, owner);
        if (before.version !== after.version || after.pending.size > 0) {
          if (after.pending.size > 0) await Promise.allSettled(after.pending);
          continue;
        }
        const jobs = sortJobs(videoData.jobs);
        const artifacts = sortArtifacts(videoData.artifacts);
        const targets = sortTargets(targetData.targets);
        const selectedJobId = chooseJobId(state.selectedJobId, jobs, videoData.videoState);
        setState({
          ...state,
          settings,
          videoState: videoData.videoState,
          jobs,
          artifacts,
          targets,
          approvals: sortApprovals(targetData.approvals),
          selectedJobId,
          selectedArtifactId: chooseArtifactId(state.selectedArtifactId, artifacts, selectedJobId),
          selectedTargetId: chooseTargetId(state.selectedTargetId, targets),
          loading: false,
          reloading: false,
          loadProblem: null,
          reloadProblem: null,
          actionProblem: null,
          actionNotice: reloading
            ? "최신 타겟 리뷰 상태를 불러왔습니다. 다시 시도해 주세요."
            : null,
        });
        return true;
      } catch (error) {
        if (isCancelled()) return false;
        const problem = targetProblemFromError(error);
        if (reloading) {
          setState({
            ...state,
            reloading: false,
            reloadProblem: {
              ...problem,
              title: "최신 타겟 리뷰 상태를 불러오지 못했습니다.",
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

  function selectJob(jobId: string): boolean {
    if (disposed || !state.jobs.some((job) => job.id === jobId)) return false;
    setState({
      ...state,
      selectedJobId: jobId,
      selectedArtifactId: chooseArtifactId(null, state.artifacts, jobId),
    });
    return true;
  }

  function selectArtifact(artifactId: string): boolean {
    if (disposed) return false;
    const artifact = state.artifacts.find((item) => item.id === artifactId);
    if (artifact === undefined) return false;
    if (state.selectedJobId !== null && artifact.jobId !== state.selectedJobId) return false;
    setState({
      ...state,
      selectedJobId: artifact.jobId,
      selectedArtifactId: artifact.id,
    });
    return true;
  }

  function selectTarget(targetId: string): boolean {
    if (disposed || !state.targets.some((target) => target.id === targetId)) return false;
    setState({ ...state, selectedTargetId: targetId });
    return true;
  }

  function createTarget(input: TargetInput): Promise<boolean> {
    if (disposed || isTargetBusy(state)) return Promise.resolve(false);
    const jobId = state.selectedJobId;
    const artifactId = state.selectedArtifactId;
    const job = jobId === null ? undefined : state.jobs.find((item) => item.id === jobId);
    const artifact =
      artifactId === null
        ? undefined
        : state.artifacts.find((item) => item.id === artifactId && item.jobId === job?.id);
    if (
      job === undefined ||
      job.workspaceId !== workspaceId ||
      artifact === undefined ||
      artifact.workspaceId !== workspaceId
    ) {
      return Promise.resolve(false);
    }
    if (
      input.artifactId !== artifact.id ||
      input.format !== job.format ||
      input.channel !== job.channel
    ) {
      return Promise.resolve(false);
    }
    return runTargetAction(
      "create",
      () =>
        client.createTarget(workspaceId, {
          jobId: job.id,
          expectedJobRevision: job.revision,
          expectedDraftRevision: job.draftRevision,
          expectedBrandRevision: job.brandRevision,
          input,
        }),
      (response) => {
        applyTargetResponse(
          response,
          "타겟 초안을 저장했습니다. 검토 후 정확한 스냅샷에 묶인 예약 승인을 명시적으로 확정해 주세요.",
        );
      },
    );
  }

  function saveTarget(targetId: string, input: TargetInput): Promise<boolean> {
    if (disposed || isTargetBusy(state)) return Promise.resolve(false);
    const target = state.targets.find((item) => item.id === targetId);
    if (target === undefined || target.workspaceId !== workspaceId) return Promise.resolve(false);
    if (input.format !== target.format || input.channel !== target.channel) {
      return Promise.resolve(false);
    }
    const artifact = state.artifacts.find(
      (item) => item.id === input.artifactId && item.jobId === target.jobId,
    );
    if (artifact === undefined) return Promise.resolve(false);
    return runTargetAction(
      "save",
      () =>
        client.saveTarget(workspaceId, {
          targetId: target.id,
          expectedRevision: target.revision,
          input,
        }),
      (response) => {
        applyTargetResponse(
          response,
          response.target.status === "revoked"
            ? "타겟 변경을 저장하고 이전 예약 승인을 철회했습니다. 다시 검토한 뒤 새 승인을 확정해 주세요."
            : "타겟 변경을 저장했습니다. 검토 후 승인을 확정해 주세요.",
        );
      },
    );
  }

  function approveTarget(targetId: string): Promise<boolean> {
    if (disposed || isTargetBusy(state)) return Promise.resolve(false);
    const target = state.targets.find((item) => item.id === targetId);
    if (target === undefined || target.status === "approved") return Promise.resolve(false);
    return runTargetAction(
      "approve",
      () =>
        client.approveTarget(workspaceId, {
          targetId: target.id,
          expectedRevision: target.revision,
          confirmedBindingSha256: target.bindingSha256,
        }),
      (response) => {
        applyTargetResponse(
          response,
          "정확한 미디어 해시·문구·채널·계정·KST 슬롯 스냅샷에 묶인 예약 승인을 기록했습니다. 외부 게시나 실제 업로드는 실행되지 않습니다.",
        );
      },
    );
  }

  function revokeTarget(targetId: string): Promise<boolean> {
    if (disposed || isTargetBusy(state)) return Promise.resolve(false);
    const target = state.targets.find((item) => item.id === targetId);
    if (target === undefined || (target.status !== "approved" && target.status !== "draft")) {
      return Promise.resolve(false);
    }
    const releasingDraft = target.status === "draft";
    return runTargetAction(
      "revoke",
      () =>
        client.revokeTarget(workspaceId, {
          targetId: target.id,
          expectedRevision: target.revision,
        }),
      (response) => {
        applyTargetResponse(
          response,
          releasingDraft
            ? "타겟 초안을 해제했습니다. KST 슬롯 점유가 풀리며 이후 수정하거나 다시 명시적으로 승인할 수 있습니다."
            : "예약 승인을 철회했습니다. 타겟은 게시되지 않으며 다시 검토하고 승인해야 합니다.",
        );
      },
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
    selectJob,
    selectArtifact,
    selectTarget,
    createTarget,
    saveTarget,
    approveTarget,
    revokeTarget,
    reloadAfterConflict,
  };
}
