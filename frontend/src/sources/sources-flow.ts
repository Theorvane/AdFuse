import type {
  SaveSourceOptions,
  Source,
  SourceInput,
  SourceKind,
  StudioErrorCode,
} from "../../../src/studio.ts";
import { authAccessProblem } from "../auth/auth-actions.ts";
import { queueWriteSnapshot } from "../queue/queue-writes.ts";
import { type StudioClient, StudioClientError } from "./client.ts";

export interface SourceDraft {
  readonly kind: SourceKind;
  readonly title: string;
  readonly url: string;
  readonly content: string;
  readonly useSample: boolean;
}

export interface EditingSource {
  readonly sourceId: string;
  readonly expectedRevision: number;
}

export interface SourceProblem {
  readonly code: StudioErrorCode;
  readonly title: string;
  readonly detail: string;
  readonly issues: readonly string[];
}

export interface SourcesSnapshot {
  readonly sources: readonly Source[];
  readonly loading: boolean;
  readonly loadProblem: SourceProblem | null;
  readonly editing: EditingSource | null;
  readonly draft: SourceDraft;
  readonly submitting: boolean;
  readonly formProblem: SourceProblem | null;
  readonly notice: string | null;
  readonly conflictReloading: boolean;
  readonly conflictReloadProblem: SourceProblem | null;
}

export interface SourcesFlow {
  subscribe(listener: () => void): () => void;
  getSnapshot(): SourcesSnapshot;
  activate(): void;
  dispose(): void;
  load(): Promise<boolean>;
  startCreate(): boolean;
  startEdit(source: Source): boolean;
  cancelEdit(): boolean;
  updateDraft<K extends keyof SourceDraft>(field: K, value: SourceDraft[K]): boolean;
  submit(): Promise<boolean>;
  reloadAfterConflict(): Promise<boolean>;
}

const EMPTY_DRAFT: SourceDraft = {
  kind: "webpage",
  title: "",
  url: "",
  content: "",
  useSample: false,
};

interface WorkspaceWriteState {
  readonly pending: Set<Promise<void>>;
  version: number;
}

// Tracks in-flight saves across Sources remounts/workspace switches for the
// same client so a returning workspace list cannot apply a pre-commit snapshot.
const workspaceWritesByClient = new WeakMap<StudioClient, Map<string, WorkspaceWriteState>>();

function workspaceWriteState(client: StudioClient, workspaceId: string): WorkspaceWriteState {
  let byWorkspace = workspaceWritesByClient.get(client);
  if (byWorkspace === undefined) {
    byWorkspace = new Map();
    workspaceWritesByClient.set(client, byWorkspace);
  }
  let state = byWorkspace.get(workspaceId);
  if (state === undefined) {
    state = { pending: new Set(), version: 0 };
    byWorkspace.set(workspaceId, state);
  }
  return state;
}

function trackWorkspaceWrite(
  client: StudioClient,
  workspaceId: string,
  operation: Promise<unknown>,
): void {
  const state = workspaceWriteState(client, workspaceId);
  state.version += 1;
  let settled: Promise<void>;
  const settle = (): void => {
    state.pending.delete(settled);
    state.version += 1;
  };
  settled = operation.then(settle, settle);
  state.pending.add(settled);
}

export function sourceWriteSnapshot(
  client: StudioClient,
  workspaceId: string,
  excludeQueueOwner?: symbol,
): { readonly pending: Set<Promise<void>>; readonly version: number } {
  const state = workspaceWritesByClient.get(client)?.get(workspaceId);
  const queueWrites = queueWriteSnapshot(client, workspaceId, excludeQueueOwner);
  const ownPending = state?.pending ?? new Set<Promise<void>>();
  return {
    pending: new Set<Promise<void>>([...ownPending, ...queueWrites.pending]),
    version: (state?.version ?? 0) + queueWrites.version,
  };
}

async function listSourcesReconciled(
  client: StudioClient,
  workspaceId: string,
  isCancelled: () => boolean,
): Promise<Source[] | null> {
  for (;;) {
    const before = sourceWriteSnapshot(client, workspaceId);
    const list = await client.listSources(workspaceId);
    if (isCancelled()) return null;
    const after = sourceWriteSnapshot(client, workspaceId);
    const pending = new Set<Promise<void>>([...before.pending, ...after.pending]);
    if (before.version === after.version && pending.size === 0) return list;
    if (pending.size > 0) {
      await Promise.allSettled([...pending]);
      if (isCancelled()) return null;
    }
  }
}

function problemFromError(error: unknown): SourceProblem {
  if (!(error instanceof StudioClientError)) {
    return {
      code: "unavailable",
      title: "로컬 소스 서비스에 연결할 수 없습니다.",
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
      title: "현재 워크스페이스의 소스 revision이 오래되었거나 소스가 없습니다.",
      detail:
        "현재 워크스페이스에 없는 소스이거나 revision이 오래되었습니다. 최신 목록을 불러온 뒤 다시 편집해 주세요.",
      issues: [],
    };
  }
  const accessProblem = authAccessProblem(error.code);
  if (accessProblem !== null) {
    return { ...accessProblem, issues: [] };
  }
  return {
    code: "unavailable",
    title: "로컬 소스 서비스에 연결할 수 없습니다.",
    detail: "서버가 실행 중인지 확인한 뒤 다시 시도해 주세요.",
    issues: [],
  };
}

function sortSources(sources: readonly Source[]): Source[] {
  return [...sources].sort(
    (left, right) =>
      right.updatedAt.localeCompare(left.updatedAt) || left.id.localeCompare(right.id),
  );
}

function mergeSaved(sources: readonly Source[], saved: Source, wasEditing: boolean): Source[] {
  return sortSources(
    wasEditing
      ? sources.map((source) => (source.id === saved.id ? saved : source))
      : [saved, ...sources.filter((source) => source.id !== saved.id)],
  );
}

function isBusy(snapshot: SourcesSnapshot): boolean {
  return (
    snapshot.loading ||
    snapshot.submitting ||
    snapshot.conflictReloading ||
    snapshot.loadProblem !== null
  );
}

function buildInput(draft: SourceDraft): SourceInput {
  const trimmedTitle = draft.title.trim();
  const trimmedUrl = draft.url.trim();
  return {
    kind: draft.kind,
    ...(trimmedTitle.length > 0 ? { title: trimmedTitle } : {}),
    ...(trimmedUrl.length > 0 ? { url: trimmedUrl } : {}),
    ...(draft.content.trim().length > 0 ? { content: draft.content } : {}),
  };
}

function buildOptions(editing: EditingSource | null, useSample: boolean): SaveSourceOptions {
  return {
    ...(editing === null ? {} : editing),
    ...(useSample ? { useSample: true } : {}),
  };
}

export function createSourcesFlow(client: StudioClient, workspaceId: string): SourcesFlow {
  let state: SourcesSnapshot = {
    sources: [],
    loading: true,
    loadProblem: null,
    editing: null,
    draft: EMPTY_DRAFT,
    submitting: false,
    formProblem: null,
    notice: null,
    conflictReloading: false,
    conflictReloadProblem: null,
  };
  const listeners = new Set<() => void>();
  let disposed = false;
  let editorToken = 0;
  let loadGeneration = 0;

  function setState(next: SourcesSnapshot): void {
    if (disposed) return;
    state = next;
    for (const listener of listeners) listener();
  }

  function resetForm(base: SourcesSnapshot, notice: string | null): SourcesSnapshot {
    return {
      ...base,
      editing: null,
      draft: EMPTY_DRAFT,
      formProblem: null,
      notice,
      conflictReloadProblem: null,
    };
  }

  function load(): Promise<boolean> {
    if (disposed || state.submitting || state.conflictReloading) return Promise.resolve(false);
    loadGeneration += 1;
    const generation = loadGeneration;
    setState({ ...state, loading: true, loadProblem: null });
    return listSourcesReconciled(
      client,
      workspaceId,
      () => disposed || generation !== loadGeneration,
    ).then(
      (list) => {
        if (list === null || disposed || generation !== loadGeneration) return false;
        setState({
          ...state,
          sources: sortSources(list),
          loading: false,
          loadProblem: null,
        });
        return true;
      },
      (error: unknown) => {
        if (disposed || generation !== loadGeneration) return false;
        setState({ ...state, loading: false, loadProblem: problemFromError(error) });
        return false;
      },
    );
  }

  function startCreate(): boolean {
    if (disposed || isBusy(state)) return false;
    editorToken += 1;
    setState(resetForm({ ...state, notice: null }, null));
    return true;
  }

  function startEdit(source: Source): boolean {
    if (disposed || isBusy(state)) return false;
    editorToken += 1;
    setState({
      ...state,
      editing: { sourceId: source.id, expectedRevision: source.revision },
      draft: {
        kind: source.kind,
        title: source.title ?? "",
        url: source.url ?? "",
        content: source.content,
        useSample: false,
      },
      formProblem: null,
      notice: null,
      conflictReloadProblem: null,
    });
    return true;
  }

  function cancelEdit(): boolean {
    if (disposed || isBusy(state)) return false;
    editorToken += 1;
    setState(resetForm({ ...state, notice: null }, null));
    return true;
  }

  function updateDraft<K extends keyof SourceDraft>(field: K, value: SourceDraft[K]): boolean {
    if (disposed || isBusy(state)) return false;
    setState({
      ...state,
      draft: { ...state.draft, [field]: value },
    });
    return true;
  }

  function submit(): Promise<boolean> {
    if (disposed || isBusy(state)) return Promise.resolve(false);
    const submittedToken = editorToken;
    const submittedEditing = state.editing;
    const wasEditing = submittedEditing !== null;
    const input = buildInput(state.draft);
    const options = buildOptions(submittedEditing, state.draft.useSample);
    setState({
      ...state,
      submitting: true,
      formProblem: null,
      notice: null,
      conflictReloadProblem: null,
    });
    const savePromise = client.saveSource(workspaceId, input, options);
    trackWorkspaceWrite(client, workspaceId, savePromise);
    return savePromise.then(
      (saved) => {
        if (disposed) return false;
        const merged = mergeSaved(state.sources, saved, wasEditing);
        const notice = wasEditing ? "소스를 수정했습니다." : "소스를 저장했습니다.";
        if (editorToken === submittedToken) {
          editorToken += 1;
          setState({ ...resetForm(state, notice), sources: merged, submitting: false });
        } else {
          setState({ ...state, sources: merged, submitting: false, notice });
        }
        return true;
      },
      (error: unknown) => {
        if (disposed) return false;
        setState({
          ...state,
          submitting: false,
          formProblem: problemFromError(error),
        });
        return false;
      },
    );
  }

  function reloadAfterConflict(): Promise<boolean> {
    if (
      disposed ||
      state.submitting ||
      state.loading ||
      state.conflictReloading ||
      state.formProblem?.code !== "conflict"
    ) {
      return Promise.resolve(false);
    }
    loadGeneration += 1;
    const generation = loadGeneration;
    setState({
      ...state,
      conflictReloading: true,
      conflictReloadProblem: null,
      notice: null,
    });
    return listSourcesReconciled(
      client,
      workspaceId,
      () => disposed || generation !== loadGeneration,
    ).then(
      (list) => {
        if (list === null || disposed || generation !== loadGeneration) return false;
        editorToken += 1;
        setState({
          ...resetForm(state, "최신 목록을 불러왔습니다. 다시 편집해 주세요."),
          sources: sortSources(list),
          conflictReloading: false,
          loadProblem: null,
        });
        return true;
      },
      (error: unknown) => {
        if (disposed || generation !== loadGeneration) return false;
        const problem = problemFromError(error);
        setState({
          ...state,
          conflictReloading: false,
          conflictReloadProblem: {
            ...problem,
            title: "최신 목록을 불러오지 못했습니다.",
            detail: `${problem.title} ${problem.detail}`,
          },
          notice: null,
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
      loadGeneration += 1;
    },
    load,
    startCreate,
    startEdit,
    cancelEdit,
    updateDraft,
    submit,
    reloadAfterConflict,
  };
}
