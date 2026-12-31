import type {
  ComposerState,
  CreateVideoRenderJobResponse,
  DeliveryFormat,
  StoryboardDraft,
  StoryboardSceneRole,
  StoryChannel,
  StudioErrorCode,
  VideoArtifact,
  VideoArtifactInput,
  VideoRenderJob,
  VideoStudioState,
  VideoStudioStateInput,
} from "../../../src/studio.ts";
import { authAccessProblem } from "../auth/auth-actions.ts";
import { composerWriteSnapshot } from "../composer/composer-flow.ts";
import { queueWriteSnapshot } from "../queue/queue-writes.ts";
import { configWriteSnapshot } from "../settings/workspace-config-flow.ts";
import { type StudioClient, StudioClientError } from "../sources/client.ts";
import { sourceWriteSnapshot } from "../sources/sources-flow.ts";
import { targetWriteSnapshot } from "../targets/target-writes.ts";

export interface VideoFocusTarget {
  readonly disabled: boolean;
  focus(options?: { readonly preventScroll?: boolean }): void;
  scrollIntoView(options?: {
    readonly block?: "start" | "center" | "end" | "nearest";
    readonly inline?: "start" | "center" | "end" | "nearest";
  }): void;
}

export function focusVideoTriggerOnClose(trigger: VideoFocusTarget | null): boolean {
  if (trigger === null || trigger.disabled) return false;
  trigger.focus({ preventScroll: false });
  trigger.scrollIntoView({ block: "nearest", inline: "nearest" });
  return true;
}

export function restoreVideoFocusIfUnclaimed(
  activeElement: unknown,
  body: unknown,
  documentElement: unknown,
  trigger: VideoFocusTarget | null,
): boolean {
  if (trigger === null || trigger.disabled) return false;
  const focusUnclaimed =
    activeElement === null || activeElement === body || activeElement === documentElement;
  if (!focusUnclaimed) return false;
  return focusVideoTriggerOnClose(trigger);
}

export interface VideoProblem {
  readonly code: StudioErrorCode;
  readonly title: string;
  readonly detail: string;
  readonly issues: readonly string[];
}

export interface VideoStudioSnapshot {
  readonly drafts: readonly StoryboardDraft[];
  readonly composerState: ComposerState | null;
  readonly videoState: VideoStudioState | null;
  readonly jobs: readonly VideoRenderJob[];
  readonly artifacts: readonly VideoArtifact[];
  readonly activeDraft: StoryboardDraft | null;
  readonly activeJob: VideoRenderJob | null;
  readonly loading: boolean;
  readonly loadProblem: VideoProblem | null;
  readonly pendingSelection: VideoStudioStateInput | null;
  readonly exporting: boolean;
  readonly stateProblem: VideoProblem | null;
  readonly stateNotice: string | null;
  readonly creatingJob: boolean;
  readonly jobProblem: VideoProblem | null;
  readonly jobNotice: string | null;
  readonly savingArtifact: boolean;
  readonly artifactProblem: VideoProblem | null;
  readonly artifactNotice: string | null;
  readonly reloading: boolean;
  readonly reloadProblem: VideoProblem | null;
}

export interface VideoStudioFlow {
  subscribe(listener: () => void): () => void;
  getSnapshot(): VideoStudioSnapshot;
  activate(): void;
  dispose(): void;
  load(): Promise<boolean>;
  createJob(): Promise<boolean>;
  beginExport(): boolean;
  endExport(): void;
  selectDraft(draftId: string): Promise<boolean>;
  selectJob(jobId: string): Promise<boolean>;
  selectPreviewFormat(format: DeliveryFormat): Promise<boolean>;
  selectPreviewChannel(channel: StoryChannel): Promise<boolean>;
  selectSceneRole(role: StoryboardSceneRole): Promise<boolean>;
  saveArtifact(job: VideoRenderJob, input: VideoArtifactInput): Promise<boolean>;
  reloadAfterConflict(): Promise<boolean>;
}

interface VideoWriteState {
  readonly pending: Set<Promise<void>>;
  version: number;
}

const videoWritesByClient = new WeakMap<StudioClient, Map<string, VideoWriteState>>();

function videoWriteState(client: StudioClient, workspaceId: string): VideoWriteState {
  let byWorkspace = videoWritesByClient.get(client);
  if (byWorkspace === undefined) {
    byWorkspace = new Map();
    videoWritesByClient.set(client, byWorkspace);
  }
  let state = byWorkspace.get(workspaceId);
  if (state === undefined) {
    state = { pending: new Set<Promise<void>>(), version: 0 };
    byWorkspace.set(workspaceId, state);
  }
  return state;
}

function trackVideoWrite(
  client: StudioClient,
  workspaceId: string,
  operation: Promise<unknown>,
): void {
  const state = videoWriteState(client, workspaceId);
  state.version += 1;
  let settled: Promise<void>;
  const settle = (): void => {
    state.pending.delete(settled);
    state.version += 1;
  };
  settled = operation.then(settle, settle);
  state.pending.add(settled);
}

export function videoWriteSnapshot(
  client: StudioClient,
  workspaceId: string,
  excludeTargetOwner?: symbol,
): { readonly pending: Set<Promise<void>>; readonly version: number } {
  const own = videoWritesByClient.get(client)?.get(workspaceId);
  const ownPending = own?.pending ?? new Set<Promise<void>>();
  const ownVersion = own?.version ?? 0;
  const sourceWrites = sourceWriteSnapshot(client, workspaceId, excludeTargetOwner);
  const configWrites = configWriteSnapshot(client, workspaceId, excludeTargetOwner);
  const composerWrites = composerWriteSnapshot(client, workspaceId, excludeTargetOwner);
  const targetWrites = targetWriteSnapshot(client, workspaceId, excludeTargetOwner);
  const queueWrites = queueWriteSnapshot(client, workspaceId, excludeTargetOwner);
  return {
    pending: new Set<Promise<void>>([
      ...ownPending,
      ...sourceWrites.pending,
      ...configWrites.pending,
      ...composerWrites.pending,
      ...targetWrites.pending,
      ...queueWrites.pending,
    ]),
    version:
      ownVersion +
      sourceWrites.version +
      configWrites.version +
      composerWrites.version +
      targetWrites.version +
      queueWrites.version,
  };
}

function pendingVideoWriteDrain(client: StudioClient, workspaceId: string): Promise<void> | null {
  const initial = videoWriteSnapshot(client, workspaceId);
  if (initial.pending.size === 0) return null;
  return (async () => {
    let pending = [...initial.pending];
    for (;;) {
      await Promise.allSettled(pending);
      const next = videoWriteSnapshot(client, workspaceId);
      if (next.pending.size === 0) return;
      pending = [...next.pending];
    }
  })();
}

async function fetchVideoReconciled<T>(
  client: StudioClient,
  workspaceId: string,
  fetcher: () => Promise<T>,
  isCancelled: () => boolean,
): Promise<T | null> {
  for (;;) {
    const before = videoWriteSnapshot(client, workspaceId);
    const result = await fetcher();
    if (isCancelled()) return null;
    const after = videoWriteSnapshot(client, workspaceId);
    const pending = new Set<Promise<void>>([...before.pending, ...after.pending]);
    if (before.version === after.version && pending.size === 0) return result;
    if (pending.size > 0) {
      await Promise.allSettled([...pending]);
      if (isCancelled()) return null;
    }
  }
}

function videoProblemFromError(error: unknown): VideoProblem {
  if (!(error instanceof StudioClientError)) {
    return {
      code: "unavailable",
      title: "로컬 비디오 스튜디오 서비스에 연결할 수 없습니다.",
      detail: "서버가 실행 중인지 확인한 뒤 다시 시도해 주세요.",
      issues: [],
    };
  }
  if (error.code === "invalid") {
    return {
      code: "invalid",
      title: "입력 내용을 확인해 주세요.",
      detail: "서버 유효성 검사를 통과하지 못했습니다.",
      issues: error.issues ?? [error.message],
    };
  }
  if (error.code === "conflict") {
    return {
      code: "conflict",
      title: "현재 워크스페이스의 revision이 오래되었습니다.",
      detail:
        "비디오 작업, 스튜디오 상태 또는 초안이 먼저 갱신되었습니다. 최신 상태를 불러온 뒤 다시 시도해 주세요.",
      issues: [],
    };
  }
  const accessProblem = authAccessProblem(error.code);
  if (accessProblem !== null) {
    return { ...accessProblem, issues: [] };
  }
  return {
    code: "unavailable",
    title: "로컬 비디오 스튜디오 서비스에 연결할 수 없습니다.",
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

function sortArtifacts(artifacts: readonly VideoArtifact[]): VideoArtifact[] {
  return [...artifacts].sort(
    (left, right) =>
      right.createdAt.localeCompare(left.createdAt) || left.id.localeCompare(right.id),
  );
}

function isVideoBusy(snapshot: VideoStudioSnapshot): boolean {
  return (
    snapshot.loading ||
    snapshot.pendingSelection !== null ||
    snapshot.creatingJob ||
    snapshot.savingArtifact ||
    snapshot.reloading ||
    snapshot.loadProblem !== null
  );
}

function resolveVideoSelection(
  drafts: readonly StoryboardDraft[],
  jobs: readonly VideoRenderJob[],
  videoState: VideoStudioState | null,
  composerState: ComposerState | null,
): {
  readonly activeDraft: StoryboardDraft | null;
  readonly activeJob: VideoRenderJob | null;
} {
  const draftId = videoState?.activeDraftId ?? composerState?.activeDraftId ?? null;
  const activeDraft =
    draftId === null ? null : (drafts.find((draft) => draft.id === draftId) ?? null);
  const jobId = videoState?.activeJobId ?? null;
  const activeJob =
    jobId === null || activeDraft === null
      ? null
      : (jobs.find((job) => job.id === jobId && job.draftId === activeDraft.id) ?? null);
  return { activeDraft, activeJob };
}

function videoStateInputFor(snapshot: VideoStudioSnapshot): VideoStudioStateInput | null {
  if (snapshot.videoState === null) return null;
  return {
    activeDraftId: snapshot.activeDraft?.id ?? snapshot.videoState.activeDraftId,
    activeJobId: snapshot.activeJob?.id ?? snapshot.videoState.activeJobId,
    previewFormat: snapshot.videoState.previewFormat,
    previewChannel: snapshot.videoState.previewChannel,
    selectedSceneRole: snapshot.videoState.selectedSceneRole,
  };
}

function sameVideoStateInput(current: VideoStudioStateInput, next: VideoStudioStateInput): boolean {
  return (
    current.activeDraftId === next.activeDraftId &&
    current.activeJobId === next.activeJobId &&
    current.previewFormat === next.previewFormat &&
    current.previewChannel === next.previewChannel &&
    current.selectedSceneRole === next.selectedSceneRole
  );
}

export function createVideoStudioFlow(client: StudioClient, workspaceId: string): VideoStudioFlow {
  let state: VideoStudioSnapshot = {
    drafts: [],
    composerState: null,
    videoState: null,
    jobs: [],
    artifacts: [],
    activeDraft: null,
    activeJob: null,
    loading: true,
    loadProblem: null,
    pendingSelection: null,
    exporting: false,
    stateProblem: null,
    stateNotice: null,
    creatingJob: false,
    jobProblem: null,
    jobNotice: null,
    savingArtifact: false,
    artifactProblem: null,
    artifactNotice: null,
    reloading: false,
    reloadProblem: null,
  };
  const listeners = new Set<() => void>();
  let disposed = false;
  let requestGeneration = 0;
  let pendingJobCreation: Promise<boolean> | null = null;

  function setState(next: VideoStudioSnapshot): void {
    if (disposed) return;
    state = next;
    for (const listener of listeners) listener();
  }

  function declineArtifactSave(
    detail: string,
    code: StudioErrorCode = "unavailable",
  ): Promise<boolean> {
    if (disposed) return Promise.resolve(false);
    setState({
      ...state,
      artifactProblem: {
        code,
        title: "아티팩트를 저장할 수 없습니다.",
        detail,
        issues: [],
      },
      artifactNotice: null,
    });
    return Promise.resolve(false);
  }

  function beginExport(): boolean {
    if (disposed || isVideoBusy(state) || state.exporting || state.videoState === null) {
      return false;
    }
    setState({
      ...state,
      exporting: true,
      artifactProblem: null,
      artifactNotice: null,
    });
    return true;
  }

  function endExport(): void {
    if (disposed || !state.exporting) return;
    setState({ ...state, exporting: false });
  }

  function load(): Promise<boolean> {
    if (
      disposed ||
      state.pendingSelection !== null ||
      state.creatingJob ||
      state.savingArtifact ||
      state.reloading
    ) {
      return Promise.resolve(false);
    }
    requestGeneration += 1;
    const generation = requestGeneration;
    const isCancelled = () => disposed || generation !== requestGeneration;
    setState({ ...state, loading: true, loadProblem: null });
    return Promise.all([
      fetchVideoReconciled(client, workspaceId, () => client.listDrafts(workspaceId), isCancelled),
      fetchVideoReconciled(
        client,
        workspaceId,
        () => client.getComposerState(workspaceId),
        isCancelled,
      ),
      fetchVideoReconciled(
        client,
        workspaceId,
        () => client.getVideoStudio(workspaceId),
        isCancelled,
      ),
    ]).then(
      ([drafts, composerState, videoData]) => {
        if (drafts === null || composerState === null || videoData === null || isCancelled()) {
          return false;
        }
        const sortedDrafts = sortDrafts(drafts);
        const jobs = sortJobs(videoData.jobs);
        const artifacts = sortArtifacts(videoData.artifacts);
        const selection = resolveVideoSelection(
          sortedDrafts,
          jobs,
          videoData.videoState,
          composerState,
        );
        setState({
          ...state,
          drafts: sortedDrafts,
          composerState,
          videoState: videoData.videoState,
          jobs,
          artifacts,
          activeDraft: selection.activeDraft,
          activeJob: selection.activeJob,
          loading: false,
          loadProblem: null,
          stateProblem: null,
          stateNotice: null,
          jobProblem: null,
          jobNotice: null,
          artifactProblem: null,
          artifactNotice: null,
          reloadProblem: null,
        });
        return true;
      },
      (error: unknown) => {
        if (isCancelled()) return false;
        setState({ ...state, loading: false, loadProblem: videoProblemFromError(error) });
        return false;
      },
    );
  }

  function persistVideoState(nextInput: VideoStudioStateInput): Promise<boolean> {
    if (disposed || isVideoBusy(state) || state.videoState === null) {
      return Promise.resolve(false);
    }
    const current = videoStateInputFor(state);
    if (current !== null && sameVideoStateInput(current, nextInput)) {
      return Promise.resolve(true);
    }
    const expectedRevision = state.videoState.revision;
    setState({
      ...state,
      pendingSelection: nextInput,
      stateProblem: null,
      stateNotice: null,
    });
    const operation = client.saveVideoStudioState(workspaceId, nextInput, {
      expectedRevision,
    });
    trackVideoWrite(client, workspaceId, operation);
    return operation.then(
      (videoState) => {
        if (disposed) return false;
        const selection = resolveVideoSelection(
          state.drafts,
          state.jobs,
          videoState,
          state.composerState,
        );
        setState({
          ...state,
          videoState,
          activeDraft: selection.activeDraft,
          activeJob: selection.activeJob,
          pendingSelection: null,
          stateProblem: null,
          stateNotice: "비디오 스튜디오 선택 상태를 저장했습니다.",
        });
        return true;
      },
      (error: unknown) => {
        if (disposed) return false;
        setState({
          ...state,
          pendingSelection: null,
          stateProblem: videoProblemFromError(error),
          stateNotice: null,
        });
        return false;
      },
    );
  }

  function createJob(): Promise<boolean> {
    if (disposed) return Promise.resolve(false);
    if (state.exporting || state.savingArtifact) {
      setState({
        ...state,
        jobProblem: {
          code: "unavailable",
          title: "내보내기 또는 저장이 진행 중입니다.",
          detail:
            "내보내기 또는 아티팩트 저장이 끝난 뒤 다시 시도해 주세요. 완료된 내보내기와 프레임은 저장이 끝나면 자동으로 저장됩니다.",
          issues: [],
        },
        jobNotice: null,
      });
      return Promise.resolve(false);
    }
    if (isVideoBusy(state) || state.activeDraft === null || state.videoState === null) {
      return Promise.resolve(false);
    }
    const draft = state.activeDraft;
    const format = state.videoState.previewFormat;
    const channel = state.videoState.previewChannel;
    setState({
      ...state,
      creatingJob: true,
      jobProblem: null,
      jobNotice: null,
    });
    const startRequest = () => {
      const request = client.createVideoJob(workspaceId, {
        draftId: draft.id,
        expectedDraftRevision: draft.revision,
        expectedBrandRevision: draft.brandSnapshot.brandRevision,
        format,
        channel,
      });
      trackVideoWrite(client, workspaceId, request);
      return request;
    };
    const pendingWait = pendingVideoWriteDrain(client, workspaceId);
    const operation = pendingWait === null ? startRequest() : pendingWait.then(startRequest);
    const jobOperation = operation.then(
      ({ job, videoState }: CreateVideoRenderJobResponse) => {
        if (disposed) return false;
        const jobs = sortJobs([job, ...state.jobs.filter((item) => item.id !== job.id)]);
        const selection = resolveVideoSelection(
          state.drafts,
          jobs,
          videoState,
          state.composerState,
        );
        setState({
          ...state,
          videoState,
          jobs,
          activeDraft: selection.activeDraft,
          activeJob: selection.activeJob,
          creatingJob: false,
          jobProblem: null,
          jobNotice: "렌더 작업을 만들었습니다.",
          stateProblem: null,
          stateNotice: null,
        });
        return true;
      },
      (error: unknown) => {
        if (disposed) return false;
        setState({
          ...state,
          creatingJob: false,
          jobProblem: videoProblemFromError(error),
          jobNotice: null,
        });
        return false;
      },
    );
    pendingJobCreation = jobOperation;
    void jobOperation.then(() => {
      if (pendingJobCreation === jobOperation) pendingJobCreation = null;
    });
    return jobOperation;
  }

  function selectDraft(draftId: string): Promise<boolean> {
    if (disposed || isVideoBusy(state) || !state.drafts.some((draft) => draft.id === draftId)) {
      return Promise.resolve(false);
    }
    const current = videoStateInputFor(state);
    if (current === null) return Promise.resolve(false);
    return persistVideoState({
      ...current,
      activeDraftId: draftId,
      activeJobId: null,
    });
  }

  function selectJob(jobId: string): Promise<boolean> {
    if (disposed || isVideoBusy(state)) return Promise.resolve(false);
    const job = state.jobs.find((item) => item.id === jobId);
    if (job === undefined || !state.drafts.some((draft) => draft.id === job.draftId)) {
      return Promise.resolve(false);
    }
    const current = videoStateInputFor(state);
    if (current === null) return Promise.resolve(false);
    return persistVideoState({
      ...current,
      activeDraftId: job.draftId,
      activeJobId: job.id,
      previewFormat: job.format,
      previewChannel: job.channel,
    });
  }

  function selectPreviewFormat(format: DeliveryFormat): Promise<boolean> {
    if (disposed || isVideoBusy(state)) return Promise.resolve(false);
    const current = videoStateInputFor(state);
    if (current === null) return Promise.resolve(false);
    return persistVideoState({
      ...current,
      activeJobId: null,
      previewFormat: format,
    });
  }

  function selectPreviewChannel(channel: StoryChannel): Promise<boolean> {
    if (disposed || isVideoBusy(state)) return Promise.resolve(false);
    const current = videoStateInputFor(state);
    if (current === null) return Promise.resolve(false);
    return persistVideoState({
      ...current,
      activeJobId: null,
      previewChannel: channel,
    });
  }

  function selectSceneRole(role: StoryboardSceneRole): Promise<boolean> {
    if (disposed || isVideoBusy(state)) return Promise.resolve(false);
    const current = videoStateInputFor(state);
    if (current === null) return Promise.resolve(false);
    return persistVideoState({
      ...current,
      selectedSceneRole: role,
    });
  }

  function saveArtifact(job: VideoRenderJob, input: VideoArtifactInput): Promise<boolean> {
    if (disposed) return Promise.resolve(false);
    if (state.creatingJob) {
      const pending = pendingJobCreation;
      if (pending !== null) {
        return pending.then(() => saveArtifact(job, input));
      }
    }
    if (state.loading || state.creatingJob || state.reloading || state.loadProblem !== null) {
      return declineArtifactSave(
        "작업 생성 또는 상태 불러오기가 진행 중이라 아티팩트를 저장할 수 없습니다. 완료된 내보내기는 저장되지 않았으니 다시 내보내 주세요.",
      );
    }
    if (state.savingArtifact) {
      return declineArtifactSave(
        "아티팩트 저장이 이미 진행 중입니다. 저장이 끝난 뒤 다시 시도해 주세요.",
      );
    }
    if (job.workspaceId !== workspaceId) {
      return declineArtifactSave(
        "현재 워크스페이스의 렌더 작업에만 아티팩트를 저장할 수 있습니다. 작업을 다시 선택한 뒤 내보내 주세요.",
        "invalid",
      );
    }
    if (!state.jobs.some((item) => item.id === job.id)) {
      return declineArtifactSave(
        "선택한 렌더 작업을 찾을 수 없습니다. 최신 상태를 불러온 뒤 다시 내보내 주세요.",
        "conflict",
      );
    }
    setState({
      ...state,
      savingArtifact: true,
      artifactProblem: null,
      artifactNotice: null,
    });
    const startRequest = () => {
      const request = client.saveVideoArtifact(workspaceId, input, {
        jobId: job.id,
        expectedJobRevision: job.revision,
      });
      trackVideoWrite(client, workspaceId, request);
      return request;
    };
    const pendingWait = pendingVideoWriteDrain(client, workspaceId);
    const operation = pendingWait === null ? startRequest() : pendingWait.then(startRequest);
    return operation.then(
      ({ artifact, job: updatedJob }) => {
        if (disposed) return false;
        const jobs = sortJobs(
          state.jobs.some((item) => item.id === updatedJob.id)
            ? state.jobs.map((item) => (item.id === updatedJob.id ? updatedJob : item))
            : [updatedJob, ...state.jobs],
        );
        const artifacts = sortArtifacts([
          artifact,
          ...state.artifacts.filter((item) => item.id !== artifact.id),
        ]);
        const selection = resolveVideoSelection(
          state.drafts,
          jobs,
          state.videoState,
          state.composerState,
        );
        const notice =
          input.kind === "preview-frame"
            ? "프리뷰 프레임을 저장했습니다."
            : input.kind === "video-export"
              ? "영상 아티팩트를 저장했습니다."
              : "대체 PNG 아티팩트를 저장했습니다.";
        setState({
          ...state,
          jobs,
          artifacts,
          activeDraft: selection.activeDraft,
          activeJob: selection.activeJob,
          savingArtifact: false,
          artifactProblem: null,
          artifactNotice: notice,
        });
        return true;
      },
      (error: unknown) => {
        if (disposed) return false;
        setState({
          ...state,
          savingArtifact: false,
          artifactProblem: videoProblemFromError(error),
          artifactNotice: null,
        });
        return false;
      },
    );
  }

  function reloadAfterConflict(): Promise<boolean> {
    if (disposed || state.reloading) return Promise.resolve(false);
    const hasConflict =
      state.stateProblem?.code === "conflict" ||
      state.jobProblem?.code === "conflict" ||
      state.artifactProblem?.code === "conflict";
    if (!hasConflict) return Promise.resolve(false);
    requestGeneration += 1;
    const generation = requestGeneration;
    const isCancelled = () => disposed || generation !== requestGeneration;
    setState({ ...state, reloading: true, reloadProblem: null });
    return Promise.all([
      fetchVideoReconciled(client, workspaceId, () => client.listDrafts(workspaceId), isCancelled),
      fetchVideoReconciled(
        client,
        workspaceId,
        () => client.getComposerState(workspaceId),
        isCancelled,
      ),
      fetchVideoReconciled(
        client,
        workspaceId,
        () => client.getVideoStudio(workspaceId),
        isCancelled,
      ),
    ]).then(
      ([drafts, composerState, videoData]) => {
        if (drafts === null || composerState === null || videoData === null || isCancelled()) {
          return false;
        }
        const sortedDrafts = sortDrafts(drafts);
        const jobs = sortJobs(videoData.jobs);
        const artifacts = sortArtifacts(videoData.artifacts);
        const selection = resolveVideoSelection(
          sortedDrafts,
          jobs,
          videoData.videoState,
          composerState,
        );
        setState({
          ...state,
          drafts: sortedDrafts,
          composerState,
          videoState: videoData.videoState,
          jobs,
          artifacts,
          activeDraft: selection.activeDraft,
          activeJob: selection.activeJob,
          loadProblem: null,
          stateProblem: null,
          stateNotice: "최신 비디오 스튜디오 상태를 불러왔습니다. 다시 시도해 주세요.",
          jobProblem: null,
          jobNotice: null,
          artifactProblem: null,
          artifactNotice: null,
          reloading: false,
          reloadProblem: null,
        });
        return true;
      },
      (error: unknown) => {
        if (isCancelled()) return false;
        const problem = videoProblemFromError(error);
        setState({
          ...state,
          reloading: false,
          reloadProblem: {
            ...problem,
            title: "최신 비디오 스튜디오 상태를 불러오지 못했습니다.",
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
    createJob,
    beginExport,
    endExport,
    selectDraft,
    selectJob,
    selectPreviewFormat,
    selectPreviewChannel,
    selectSceneRole,
    saveArtifact,
    reloadAfterConflict,
  };
}
