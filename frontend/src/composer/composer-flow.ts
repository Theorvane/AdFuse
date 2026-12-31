import type {
  BrandTone,
  ComposerState,
  ComposerStateInput,
  DeliveryFormat,
  Source,
  StoryboardDraft,
  StoryboardDraftInput,
  StoryboardScene,
  StoryChannel,
  StoryChannelCopy,
  StudioErrorCode,
} from "../../../src/studio.ts";
import { authAccessProblem } from "../auth/auth-actions.ts";
import { queueWriteSnapshot } from "../queue/queue-writes.ts";
import { configWriteSnapshot } from "../settings/workspace-config-flow.ts";
import { type StudioClient, StudioClientError } from "../sources/client.ts";
import { sourceWriteSnapshot } from "../sources/sources-flow.ts";

export interface ComposerFocusTarget {
  readonly disabled: boolean;
  focus(options?: { readonly preventScroll?: boolean }): void;
  scrollIntoView(options?: {
    readonly block?: "start" | "center" | "end" | "nearest";
    readonly inline?: "start" | "center" | "end" | "nearest";
  }): void;
}

export function focusComposerTriggerOnClose(trigger: ComposerFocusTarget | null): boolean {
  if (trigger === null || trigger.disabled) return false;
  trigger.focus({ preventScroll: false });
  trigger.scrollIntoView({ block: "nearest", inline: "nearest" });
  return true;
}

export function restoreComposerFocusIfUnclaimed(
  activeElement: unknown,
  body: unknown,
  documentElement: unknown,
  trigger: ComposerFocusTarget | null,
): boolean {
  if (trigger === null || trigger.disabled) return false;
  const focusUnclaimed =
    activeElement === null || activeElement === body || activeElement === documentElement;
  if (!focusUnclaimed) return false;
  return focusComposerTriggerOnClose(trigger);
}

export interface ComposerProblem {
  readonly code: StudioErrorCode;
  readonly title: string;
  readonly detail: string;
  readonly issues: readonly string[];
}

export interface ComposerSnapshot {
  readonly sources: readonly Source[];
  readonly drafts: readonly StoryboardDraft[];
  readonly composerState: ComposerState | null;
  readonly activeDraft: StoryboardDraft | null;
  readonly draftForm: StoryboardDraftInput | null;
  readonly draftFormBaseRevision: number | null;
  readonly loading: boolean;
  readonly loadProblem: ComposerProblem | null;
  readonly creating: boolean;
  readonly savingDraft: boolean;
  readonly reapplyingBrand: boolean;
  readonly pendingSelection: ComposerStateInput | null;
  readonly draftProblem: ComposerProblem | null;
  readonly draftNotice: string | null;
  readonly draftReloading: boolean;
  readonly draftReloadProblem: ComposerProblem | null;
  readonly stateProblem: ComposerProblem | null;
  readonly stateNotice: string | null;
  readonly stateReloading: boolean;
  readonly stateReloadProblem: ComposerProblem | null;
}

export interface ComposerFlow {
  subscribe(listener: () => void): () => void;
  getSnapshot(): ComposerSnapshot;
  activate(): void;
  dispose(): void;
  load(): Promise<boolean>;
  createDraft(sourceId: string, name: string): Promise<boolean>;
  updateDraftName(name: string): boolean;
  updateDraftTone(tone: BrandTone): boolean;
  updateCaptionsEnabled(enabled: boolean): boolean;
  updateScene(role: StoryboardScene["role"], patch: Partial<StoryboardScene>): boolean;
  moveScene(role: StoryboardScene["role"], direction: -1 | 1): boolean;
  updateChannelCopy(channel: StoryChannel, patch: Partial<StoryChannelCopy>): boolean;
  saveDraft(): Promise<boolean>;
  reapplyBrand(): Promise<boolean>;
  reloadDraftAfterConflict(): Promise<boolean>;
  selectDraft(draftId: string): Promise<boolean>;
  selectPreviewFormat(format: DeliveryFormat): Promise<boolean>;
  selectPreviewChannel(channel: StoryChannel): Promise<boolean>;
  selectSceneRole(role: StoryboardScene["role"]): Promise<boolean>;
  reloadStateAfterConflict(): Promise<boolean>;
}

interface ComposerWriteState {
  readonly pending: Set<Promise<void>>;
  version: number;
}

// In-flight draft and composer-state writes, plus Sources and Brand Kit writes
// tracked by their route flows, are shared per client/workspace so Composer
// reads reconcile after cross-navigation with pre-commit snapshots.
const composerWritesByClient = new WeakMap<StudioClient, Map<string, ComposerWriteState>>();

function composerWriteState(client: StudioClient, workspaceId: string): ComposerWriteState {
  let byWorkspace = composerWritesByClient.get(client);
  if (byWorkspace === undefined) {
    byWorkspace = new Map<string, ComposerWriteState>();
    composerWritesByClient.set(client, byWorkspace);
  }
  let state = byWorkspace.get(workspaceId);
  if (state === undefined) {
    state = { pending: new Set<Promise<void>>(), version: 0 };
    byWorkspace.set(workspaceId, state);
  }
  return state;
}

function trackComposerWrite(
  client: StudioClient,
  workspaceId: string,
  operation: Promise<unknown>,
): void {
  const state = composerWriteState(client, workspaceId);
  state.version += 1;
  let settled: Promise<void>;
  const settle = (): void => {
    state.pending.delete(settled);
    state.version += 1;
  };
  settled = operation.then(settle, settle);
  state.pending.add(settled);
}

export function composerWriteSnapshot(
  client: StudioClient,
  workspaceId: string,
  excludeQueueOwner?: symbol,
): { readonly pending: Set<Promise<void>>; readonly version: number } {
  const own = composerWritesByClient.get(client)?.get(workspaceId);
  const ownPending = own?.pending ?? new Set<Promise<void>>();
  const ownVersion = own?.version ?? 0;
  const sourceWrites = sourceWriteSnapshot(client, workspaceId, excludeQueueOwner);
  const configWrites = configWriteSnapshot(client, workspaceId, excludeQueueOwner);
  const queueWrites = queueWriteSnapshot(client, workspaceId, excludeQueueOwner);
  return {
    pending: new Set<Promise<void>>([
      ...ownPending,
      ...sourceWrites.pending,
      ...configWrites.pending,
      ...queueWrites.pending,
    ]),
    version: ownVersion + sourceWrites.version + configWrites.version + queueWrites.version,
  };
}

function pendingComposerWriteDrain(
  client: StudioClient,
  workspaceId: string,
): Promise<void> | null {
  const initial = composerWriteSnapshot(client, workspaceId);
  if (initial.pending.size === 0) return null;
  return (async () => {
    let pending = [...initial.pending];
    for (;;) {
      await Promise.allSettled(pending);
      const next = composerWriteSnapshot(client, workspaceId);
      if (next.pending.size === 0) return;
      pending = [...next.pending];
    }
  })();
}

async function fetchComposerReconciled<T>(
  client: StudioClient,
  workspaceId: string,
  fetcher: () => Promise<T>,
  isCancelled: () => boolean,
): Promise<T | null> {
  for (;;) {
    const before = composerWriteSnapshot(client, workspaceId);
    const result = await fetcher();
    if (isCancelled()) return null;
    const after = composerWriteSnapshot(client, workspaceId);
    const pending = new Set<Promise<void>>([...before.pending, ...after.pending]);
    if (before.version === after.version && pending.size === 0) return result;
    if (pending.size > 0) {
      await Promise.allSettled([...pending]);
      if (isCancelled()) return null;
    }
  }
}

function composerProblemFromError(error: unknown): ComposerProblem {
  if (!(error instanceof StudioClientError)) {
    return {
      code: "unavailable",
      title: "로컬 컴포저 서비스에 연결할 수 없습니다.",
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
        "스토리보드 또는 선택 상태가 이 워크스페이스에서 먼저 갱신되었습니다. 최신 내용을 불러온 뒤 다시 시도해 주세요.",
      issues: [],
    };
  }
  const accessProblem = authAccessProblem(error.code);
  if (accessProblem !== null) {
    return { ...accessProblem, issues: [] };
  }
  return {
    code: "unavailable",
    title: "로컬 컴포저 서비스에 연결할 수 없습니다.",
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

function draftFormFromDraft(draft: StoryboardDraft): StoryboardDraftInput {
  return {
    name: draft.name,
    tone: draft.tone,
    scenes: draft.scenes.map((scene) => ({ ...scene })),
    channelCopies: {
      youtube: { ...draft.channelCopies.youtube },
      instagram: { ...draft.channelCopies.instagram },
      tiktok: { ...draft.channelCopies.tiktok },
    },
    captionsEnabled: draft.captionsEnabled,
  };
}

function draftInputFromForm(form: StoryboardDraftInput): StoryboardDraftInput {
  return {
    name: form.name.trim(),
    tone: form.tone,
    scenes: form.scenes.map((scene) => ({
      role: scene.role,
      title: scene.title.trim(),
      script: scene.script.trim(),
      caption: scene.caption.trim(),
      durationSeconds: scene.durationSeconds,
    })),
    channelCopies: {
      youtube: {
        title: form.channelCopies.youtube.title.trim(),
        caption: form.channelCopies.youtube.caption.trim(),
      },
      instagram: {
        title: form.channelCopies.instagram.title.trim(),
        caption: form.channelCopies.instagram.caption.trim(),
      },
      tiktok: {
        title: form.channelCopies.tiktok.title.trim(),
        caption: form.channelCopies.tiktok.caption.trim(),
      },
    },
    captionsEnabled: form.captionsEnabled,
  };
}

export function draftFormMatchesDraft(draft: StoryboardDraft, form: StoryboardDraftInput): boolean {
  const normalized = draftInputFromForm(form);
  const saved: StoryboardDraftInput = {
    name: draft.name,
    tone: draft.tone,
    scenes: draft.scenes,
    channelCopies: draft.channelCopies,
    captionsEnabled: draft.captionsEnabled,
  };
  return JSON.stringify(normalized) === JSON.stringify(saved);
}

export function shouldConfirmDraftSwitch(
  draft: StoryboardDraft | null,
  form: StoryboardDraftInput | null,
  targetDraftId: string,
): boolean {
  if (draft === null || form === null || draft.id === targetDraftId) return false;
  return !draftFormMatchesDraft(draft, form);
}

function draftConflictProblem(): ComposerProblem {
  return {
    code: "conflict",
    title: "스토리보드가 다른 세션에서 갱신되었습니다.",
    detail:
      "현재 편집 중인 값은 이전 revision 기준입니다. 최신 스토리보드를 불러온 뒤 다시 시도해 주세요.",
    issues: [],
  };
}

function composerStateInput(state: ComposerState): ComposerStateInput {
  return {
    activeDraftId: state.activeDraftId,
    previewFormat: state.previewFormat,
    previewChannel: state.previewChannel,
    selectedSceneRole: state.selectedSceneRole,
  };
}

function sameComposerInput(current: ComposerState, next: ComposerStateInput): boolean {
  return (
    current.activeDraftId === next.activeDraftId &&
    current.previewFormat === next.previewFormat &&
    current.previewChannel === next.previewChannel &&
    current.selectedSceneRole === next.selectedSceneRole
  );
}

export function isComposerBusy(snapshot: ComposerSnapshot): boolean {
  return (
    snapshot.loading ||
    snapshot.creating ||
    snapshot.savingDraft ||
    snapshot.reapplyingBrand ||
    snapshot.pendingSelection !== null ||
    snapshot.draftReloading ||
    snapshot.stateReloading ||
    snapshot.loadProblem !== null
  );
}

export function createComposerFlow(client: StudioClient, workspaceId: string): ComposerFlow {
  let state: ComposerSnapshot = {
    sources: [],
    drafts: [],
    composerState: null,
    activeDraft: null,
    draftForm: null,
    draftFormBaseRevision: null,
    loading: true,
    loadProblem: null,
    creating: false,
    savingDraft: false,
    reapplyingBrand: false,
    pendingSelection: null,
    draftProblem: null,
    draftNotice: null,
    draftReloading: false,
    draftReloadProblem: null,
    stateProblem: null,
    stateNotice: null,
    stateReloading: false,
    stateReloadProblem: null,
  };
  const listeners = new Set<() => void>();
  let disposed = false;
  let requestGeneration = 0;

  function setState(next: ComposerSnapshot): void {
    if (disposed) return;
    state = next;
    for (const listener of listeners) listener();
  }

  function load(): Promise<boolean> {
    if (
      disposed ||
      state.creating ||
      state.savingDraft ||
      state.reapplyingBrand ||
      state.pendingSelection !== null ||
      state.draftReloading ||
      state.stateReloading
    ) {
      return Promise.resolve(false);
    }
    requestGeneration += 1;
    const generation = requestGeneration;
    const isCancelled = () => disposed || generation !== requestGeneration;
    setState({ ...state, loading: true, loadProblem: null });
    return Promise.all([
      fetchComposerReconciled(
        client,
        workspaceId,
        () => client.listSources(workspaceId),
        isCancelled,
      ),
      fetchComposerReconciled(
        client,
        workspaceId,
        () => client.listDrafts(workspaceId),
        isCancelled,
      ),
      fetchComposerReconciled(
        client,
        workspaceId,
        () => client.getComposerState(workspaceId),
        isCancelled,
      ),
    ]).then(
      ([sources, drafts, composerState]) => {
        if (sources === null || drafts === null || composerState === null || isCancelled()) {
          return false;
        }
        const sortedDrafts = sortDrafts(drafts);
        const activeDraft =
          composerState.activeDraftId === null
            ? null
            : (sortedDrafts.find((draft) => draft.id === composerState.activeDraftId) ?? null);
        setState({
          ...state,
          sources,
          drafts: sortedDrafts,
          composerState,
          activeDraft,
          draftForm: activeDraft === null ? null : draftFormFromDraft(activeDraft),
          draftFormBaseRevision: activeDraft === null ? null : activeDraft.revision,
          loading: false,
          loadProblem: null,
          draftProblem: null,
          draftNotice: null,
          draftReloadProblem: null,
          stateProblem: null,
          stateNotice: null,
          stateReloadProblem: null,
        });
        return true;
      },
      (error: unknown) => {
        if (isCancelled()) return false;
        setState({ ...state, loading: false, loadProblem: composerProblemFromError(error) });
        return false;
      },
    );
  }

  function createDraft(sourceId: string, name: string): Promise<boolean> {
    if (disposed || isComposerBusy(state) || sourceId.trim().length === 0) {
      return Promise.resolve(false);
    }
    const inputName = name.trim();
    setState({
      ...state,
      creating: true,
      draftProblem: null,
      draftNotice: null,
      draftReloadProblem: null,
    });
    const startRequest = () => {
      const request = client.createDraft(workspaceId, {
        sourceId,
        ...(inputName.length === 0 ? {} : { name: inputName }),
      });
      trackComposerWrite(client, workspaceId, request);
      return request;
    };
    const pendingWait = pendingComposerWriteDrain(client, workspaceId);
    const operation = pendingWait === null ? startRequest() : pendingWait.then(startRequest);
    return operation.then(
      ({ draft, composerState }) => {
        if (disposed) return false;
        const nextDrafts = sortDrafts([
          draft,
          ...state.drafts.filter((item) => item.id !== draft.id),
        ]);
        setState({
          ...state,
          drafts: nextDrafts,
          composerState,
          activeDraft: draft,
          draftForm: draftFormFromDraft(draft),
          draftFormBaseRevision: draft.revision,
          creating: false,
          draftProblem: null,
          draftNotice: "스토리보드를 만들었습니다.",
          draftReloadProblem: null,
          stateProblem: null,
          stateNotice: null,
          stateReloadProblem: null,
        });
        return true;
      },
      (error: unknown) => {
        if (disposed) return false;
        setState({
          ...state,
          creating: false,
          draftProblem: composerProblemFromError(error),
          draftNotice: null,
        });
        return false;
      },
    );
  }

  function updateDraftName(name: string): boolean {
    if (disposed || isComposerBusy(state) || state.draftForm === null) return false;
    setState({
      ...state,
      draftForm: { ...state.draftForm, name },
      draftNotice: null,
    });
    return true;
  }

  function updateDraftTone(tone: BrandTone): boolean {
    if (disposed || isComposerBusy(state) || state.draftForm === null) return false;
    setState({
      ...state,
      draftForm: { ...state.draftForm, tone },
      draftNotice: null,
    });
    return true;
  }

  function updateCaptionsEnabled(enabled: boolean): boolean {
    if (disposed || isComposerBusy(state) || state.draftForm === null) return false;
    setState({
      ...state,
      draftForm: { ...state.draftForm, captionsEnabled: enabled },
      draftNotice: null,
    });
    return true;
  }

  function updateScene(role: StoryboardScene["role"], patch: Partial<StoryboardScene>): boolean {
    if (disposed || isComposerBusy(state) || state.draftForm === null) return false;
    let found = false;
    const scenes = state.draftForm.scenes.map((scene) => {
      if (scene.role !== role) return scene;
      found = true;
      return { ...scene, ...patch, role: scene.role };
    });
    if (!found) return false;
    setState({
      ...state,
      draftForm: { ...state.draftForm, scenes },
      draftNotice: null,
    });
    return true;
  }

  function moveScene(role: StoryboardScene["role"], direction: -1 | 1): boolean {
    if (disposed || isComposerBusy(state) || state.draftForm === null) return false;
    const index = state.draftForm.scenes.findIndex((scene) => scene.role === role);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= state.draftForm.scenes.length) return false;
    const scenes = [...state.draftForm.scenes];
    const moving = scenes[index];
    const replacing = scenes[target];
    if (moving === undefined || replacing === undefined) return false;
    scenes[index] = replacing;
    scenes[target] = moving;
    setState({
      ...state,
      draftForm: { ...state.draftForm, scenes },
      draftNotice: null,
    });
    return true;
  }

  function updateChannelCopy(channel: StoryChannel, patch: Partial<StoryChannelCopy>): boolean {
    if (disposed || isComposerBusy(state) || state.draftForm === null) return false;
    setState({
      ...state,
      draftForm: {
        ...state.draftForm,
        channelCopies: {
          ...state.draftForm.channelCopies,
          [channel]: { ...state.draftForm.channelCopies[channel], ...patch },
        },
      },
      draftNotice: null,
    });
    return true;
  }

  function saveDraft(): Promise<boolean> {
    if (
      disposed ||
      isComposerBusy(state) ||
      state.activeDraft === null ||
      state.draftForm === null
    ) {
      return Promise.resolve(false);
    }
    const draftId = state.activeDraft.id;
    const expectedRevision = state.draftFormBaseRevision ?? state.activeDraft.revision;
    const input = draftInputFromForm(state.draftForm);
    setState({
      ...state,
      savingDraft: true,
      draftProblem: null,
      draftNotice: null,
      draftReloadProblem: null,
    });
    const operation = client.saveDraft(workspaceId, input, { draftId, expectedRevision });
    trackComposerWrite(client, workspaceId, operation);
    return operation.then(
      (draft) => {
        if (disposed) return false;
        const nextDrafts = sortDrafts(
          state.drafts.some((item) => item.id === draft.id)
            ? state.drafts.map((item) => (item.id === draft.id ? draft : item))
            : [draft, ...state.drafts],
        );
        setState({
          ...state,
          drafts: nextDrafts,
          activeDraft: draft,
          draftForm: draftFormFromDraft(draft),
          draftFormBaseRevision: draft.revision,
          savingDraft: false,
          draftProblem: null,
          draftNotice: "스토리보드를 저장했습니다.",
          draftReloadProblem: null,
        });
        return true;
      },
      (error: unknown) => {
        if (disposed) return false;
        setState({
          ...state,
          savingDraft: false,
          draftProblem: composerProblemFromError(error),
          draftNotice: null,
        });
        return false;
      },
    );
  }

  function reapplyBrand(): Promise<boolean> {
    if (
      disposed ||
      isComposerBusy(state) ||
      state.activeDraft === null ||
      state.draftForm === null
    ) {
      return Promise.resolve(false);
    }
    const draftId = state.activeDraft.id;
    const expectedRevision = state.draftFormBaseRevision ?? state.activeDraft.revision;
    setState({
      ...state,
      reapplyingBrand: true,
      draftProblem: null,
      draftNotice: null,
      draftReloadProblem: null,
    });
    const startRequest = () => {
      const request = client.reapplyDraftBrand(workspaceId, { draftId, expectedRevision });
      trackComposerWrite(client, workspaceId, request);
      return request;
    };
    const pendingWait = pendingComposerWriteDrain(client, workspaceId);
    const operation = pendingWait === null ? startRequest() : pendingWait.then(startRequest);
    return operation.then(
      (draft) => {
        if (disposed) return false;
        const nextDrafts = sortDrafts(
          state.drafts.some((item) => item.id === draft.id)
            ? state.drafts.map((item) => (item.id === draft.id ? draft : item))
            : [draft, ...state.drafts],
        );
        setState({
          ...state,
          drafts: nextDrafts,
          activeDraft: draft,
          draftFormBaseRevision: draft.revision,
          reapplyingBrand: false,
          draftProblem: null,
          draftNotice: "최신 브랜드 스냅샷을 재적용했습니다.",
          draftReloadProblem: null,
        });
        return true;
      },
      (error: unknown) => {
        if (disposed) return false;
        setState({
          ...state,
          reapplyingBrand: false,
          draftProblem: composerProblemFromError(error),
          draftNotice: null,
        });
        return false;
      },
    );
  }

  function reloadDraftAfterConflict(): Promise<boolean> {
    if (disposed || isComposerBusy(state) || state.draftProblem?.code !== "conflict") {
      return Promise.resolve(false);
    }
    requestGeneration += 1;
    const generation = requestGeneration;
    const isCancelled = () => disposed || generation !== requestGeneration;
    setState({
      ...state,
      draftReloading: true,
      draftReloadProblem: null,
      draftNotice: null,
    });
    return fetchComposerReconciled(
      client,
      workspaceId,
      () => client.listDrafts(workspaceId),
      isCancelled,
    ).then(
      (drafts) => {
        if (drafts === null || isCancelled()) return false;
        const sortedDrafts = sortDrafts(drafts);
        const activeId = state.activeDraft?.id ?? state.composerState?.activeDraftId ?? null;
        const activeDraft =
          activeId === null ? null : (sortedDrafts.find((draft) => draft.id === activeId) ?? null);
        setState({
          ...state,
          drafts: sortedDrafts,
          activeDraft,
          draftForm: activeDraft === null ? null : draftFormFromDraft(activeDraft),
          draftFormBaseRevision: activeDraft === null ? null : activeDraft.revision,
          draftReloading: false,
          draftProblem: null,
          draftReloadProblem: null,
          draftNotice: "최신 스토리보드를 불러왔습니다. 다시 편집해 주세요.",
        });
        return true;
      },
      (error: unknown) => {
        if (isCancelled()) return false;
        const problem = composerProblemFromError(error);
        setState({
          ...state,
          draftReloading: false,
          draftReloadProblem: {
            ...problem,
            title: "최신 스토리보드를 불러오지 못했습니다.",
            detail: `${problem.title} ${problem.detail}`,
          },
          draftNotice: null,
        });
        return false;
      },
    );
  }

  function persistComposerSelection(nextInput: ComposerStateInput): Promise<boolean> {
    if (disposed || isComposerBusy(state) || state.composerState === null) {
      return Promise.resolve(false);
    }
    const current = state.composerState;
    if (sameComposerInput(current, nextInput)) return Promise.resolve(true);
    setState({
      ...state,
      pendingSelection: nextInput,
      stateProblem: null,
      stateNotice: null,
      stateReloadProblem: null,
    });
    const operation = client.saveComposerState(workspaceId, nextInput, {
      expectedRevision: current.revision,
    });
    trackComposerWrite(client, workspaceId, operation);
    return operation.then(
      (composerState) => {
        if (disposed) return false;
        const activeChanged = composerState.activeDraftId !== state.activeDraft?.id;
        const activeDraft = activeChanged
          ? composerState.activeDraftId === null
            ? null
            : (state.drafts.find((draft) => draft.id === composerState.activeDraftId) ?? null)
          : state.activeDraft;
        setState({
          ...state,
          composerState,
          activeDraft,
          draftForm: activeChanged
            ? activeDraft === null
              ? null
              : draftFormFromDraft(activeDraft)
            : state.draftForm,
          draftFormBaseRevision: activeChanged
            ? activeDraft === null
              ? null
              : activeDraft.revision
            : state.draftFormBaseRevision,
          pendingSelection: null,
          stateProblem: null,
          stateNotice: "컴포저 선택 상태를 저장했습니다.",
          stateReloadProblem: null,
          ...(activeChanged
            ? {
                draftProblem: null,
                draftNotice: null,
                draftReloadProblem: null,
              }
            : {}),
        });
        return true;
      },
      (error: unknown) => {
        if (disposed) return false;
        setState({
          ...state,
          pendingSelection: null,
          stateProblem: composerProblemFromError(error),
          stateNotice: null,
        });
        return false;
      },
    );
  }

  function selectDraft(draftId: string): Promise<boolean> {
    if (
      disposed ||
      isComposerBusy(state) ||
      state.composerState === null ||
      !state.drafts.some((draft) => draft.id === draftId)
    ) {
      return Promise.resolve(false);
    }
    return persistComposerSelection({
      ...composerStateInput(state.composerState),
      activeDraftId: draftId,
    });
  }

  function selectPreviewFormat(format: DeliveryFormat): Promise<boolean> {
    if (disposed || isComposerBusy(state) || state.composerState === null) {
      return Promise.resolve(false);
    }
    return persistComposerSelection({
      ...composerStateInput(state.composerState),
      previewFormat: format,
    });
  }

  function selectPreviewChannel(channel: StoryChannel): Promise<boolean> {
    if (disposed || isComposerBusy(state) || state.composerState === null) {
      return Promise.resolve(false);
    }
    return persistComposerSelection({
      ...composerStateInput(state.composerState),
      previewChannel: channel,
    });
  }

  function selectSceneRole(role: StoryboardScene["role"]): Promise<boolean> {
    if (disposed || isComposerBusy(state) || state.composerState === null) {
      return Promise.resolve(false);
    }
    return persistComposerSelection({
      ...composerStateInput(state.composerState),
      selectedSceneRole: role,
    });
  }

  function reloadStateAfterConflict(): Promise<boolean> {
    if (disposed || isComposerBusy(state) || state.stateProblem?.code !== "conflict") {
      return Promise.resolve(false);
    }
    requestGeneration += 1;
    const generation = requestGeneration;
    const isCancelled = () => disposed || generation !== requestGeneration;
    setState({
      ...state,
      stateReloading: true,
      stateReloadProblem: null,
      stateNotice: null,
    });
    return Promise.all([
      fetchComposerReconciled(
        client,
        workspaceId,
        () => client.listDrafts(workspaceId),
        isCancelled,
      ),
      fetchComposerReconciled(
        client,
        workspaceId,
        () => client.getComposerState(workspaceId),
        isCancelled,
      ),
    ]).then(
      ([drafts, composerState]) => {
        if (drafts === null || composerState === null || isCancelled()) return false;
        const sortedDrafts = sortDrafts(drafts);
        const freshActive =
          composerState.activeDraftId === null
            ? null
            : (sortedDrafts.find((draft) => draft.id === composerState.activeDraftId) ?? null);
        const oldActive = state.activeDraft;
        const activeChanged =
          composerState.activeDraftId !== oldActive?.id ||
          (composerState.activeDraftId !== null && freshActive === null);
        if (activeChanged) {
          setState({
            ...state,
            drafts: sortedDrafts,
            composerState,
            activeDraft: freshActive,
            draftForm: freshActive === null ? null : draftFormFromDraft(freshActive),
            draftFormBaseRevision: freshActive === null ? null : freshActive.revision,
            stateReloading: false,
            stateProblem: null,
            stateReloadProblem: null,
            stateNotice: "최신 컴포저 상태를 불러왔습니다. 다시 선택해 주세요.",
            draftProblem: null,
            draftNotice: null,
            draftReloadProblem: null,
          });
          return true;
        }
        if (freshActive === null || oldActive === null) {
          setState({
            ...state,
            drafts: sortedDrafts,
            composerState,
            activeDraft: freshActive,
            draftForm: freshActive === null ? null : draftFormFromDraft(freshActive),
            draftFormBaseRevision: freshActive === null ? null : freshActive.revision,
            stateReloading: false,
            stateProblem: null,
            stateReloadProblem: null,
            stateNotice: "최신 컴포저 상태를 불러왔습니다. 다시 선택해 주세요.",
          });
          return true;
        }
        const baseRevision = state.draftFormBaseRevision ?? oldActive.revision;
        const formClean =
          state.draftForm === null || draftFormMatchesDraft(oldActive, state.draftForm);
        const revisionChanged =
          freshActive.revision !== oldActive.revision || freshActive.revision !== baseRevision;
        if (formClean) {
          setState({
            ...state,
            drafts: sortedDrafts,
            composerState,
            activeDraft: freshActive,
            draftForm: draftFormFromDraft(freshActive),
            draftFormBaseRevision: freshActive.revision,
            stateReloading: false,
            stateProblem: null,
            stateReloadProblem: null,
            stateNotice: "최신 컴포저 상태를 불러왔습니다. 다시 선택해 주세요.",
            ...(revisionChanged
              ? {
                  draftProblem: null,
                  draftNotice: null,
                  draftReloadProblem: null,
                }
              : {}),
          });
          return true;
        }
        // A dirty form keeps its local edits and base revision, but same-revision
        // reads can still carry fresher read-only metadata (for example
        // brandSnapshotStale after a brand-only kit change). Refresh that metadata
        // without replacing local edits or advancing the conflict-protection base.
        const activeDraft = revisionChanged ? oldActive : freshActive;
        setState({
          ...state,
          drafts: sortedDrafts,
          composerState,
          activeDraft,
          draftForm: state.draftForm,
          draftFormBaseRevision: baseRevision,
          stateReloading: false,
          stateProblem: null,
          stateReloadProblem: null,
          stateNotice: "최신 컴포저 상태를 불러왔습니다. 다시 선택해 주세요.",
          ...(revisionChanged
            ? {
                draftProblem: draftConflictProblem(),
                draftNotice: null,
                draftReloadProblem: null,
              }
            : {}),
        });
        return true;
      },
      (error: unknown) => {
        if (isCancelled()) return false;
        const problem = composerProblemFromError(error);
        setState({
          ...state,
          stateReloading: false,
          stateReloadProblem: {
            ...problem,
            title: "최신 컴포저 상태를 불러오지 못했습니다.",
            detail: `${problem.title} ${problem.detail}`,
          },
          stateNotice: null,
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
    createDraft,
    updateDraftName,
    updateDraftTone,
    updateCaptionsEnabled,
    updateScene,
    moveScene,
    updateChannelCopy,
    saveDraft,
    reapplyBrand,
    reloadDraftAfterConflict,
    selectDraft,
    selectPreviewFormat,
    selectPreviewChannel,
    selectSceneRole,
    reloadStateAfterConflict,
  };
}
