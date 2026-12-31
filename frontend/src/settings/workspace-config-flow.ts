import type {
  BrandKit,
  BrandKitInput,
  BrandTone,
  ChannelConnections,
  DeliveryFormat,
  MediaAsset,
  ScheduleSlotMinutes,
  StudioErrorCode,
  WorkspaceSettings,
  WorkspaceSettingsInput,
} from "../../../src/studio.ts";
import { BRAND_PRESETS } from "../../../src/studio.ts";
import { authAccessProblem } from "../auth/auth-actions.ts";
import { queueWriteSnapshot } from "../queue/queue-writes.ts";
import { type StudioClient, StudioClientError } from "../sources/client.ts";

export interface BrandDraft {
  readonly name: string;
  readonly accent: string;
  readonly ink: string;
  readonly paper: string;
  readonly tone: BrandTone;
  readonly mediaAssets: readonly MediaAsset[];
}

export interface SettingsDraft {
  readonly defaultFormats: readonly DeliveryFormat[];
  readonly scheduleSlotMinutes: ScheduleSlotMinutes;
  readonly connections: ChannelConnections;
  readonly monthlyBudgetKrw: string;
}

export interface ConfigProblem {
  readonly code: StudioErrorCode;
  readonly title: string;
  readonly detail: string;
  readonly issues: readonly string[];
}

export interface WorkspaceConfigSnapshot {
  readonly brandKit: BrandKit | null;
  readonly settings: WorkspaceSettings | null;
  readonly loading: boolean;
  readonly loadProblem: ConfigProblem | null;
  readonly brandDraft: BrandDraft;
  readonly settingsDraft: SettingsDraft;
  readonly brandSubmitting: boolean;
  readonly settingsSubmitting: boolean;
  readonly resetting: boolean;
  readonly brandProblem: ConfigProblem | null;
  readonly brandNotice: string | null;
  readonly brandReloading: boolean;
  readonly brandReloadProblem: ConfigProblem | null;
  readonly settingsProblem: ConfigProblem | null;
  readonly settingsNotice: string | null;
  readonly settingsReloading: boolean;
  readonly settingsReloadProblem: ConfigProblem | null;
  readonly resetProblem: ConfigProblem | null;
  readonly resetReloading: boolean;
  readonly resetReloadProblem: ConfigProblem | null;
}

export interface WorkspaceConfigFlow {
  subscribe(listener: () => void): () => void;
  getSnapshot(): WorkspaceConfigSnapshot;
  activate(): void;
  dispose(): void;
  load(): Promise<boolean>;
  updateBrandDraft(patch: Partial<BrandDraft>): boolean;
  updateSettingsDraft(patch: Partial<SettingsDraft>): boolean;
  saveBrand(): Promise<boolean>;
  saveSettings(): Promise<boolean>;
  resetWorkspaceConfig(): Promise<boolean>;
  reloadBrandAfterConflict(): Promise<boolean>;
  reloadSettingsAfterConflict(): Promise<boolean>;
  reloadAfterResetConflict(): Promise<boolean>;
}

const EMPTY_BRAND_DRAFT: BrandDraft = {
  name: "",
  accent: BRAND_PRESETS.theorvane.accent,
  ink: BRAND_PRESETS.theorvane.ink,
  paper: BRAND_PRESETS.theorvane.paper,
  tone: BRAND_PRESETS.theorvane.tone,
  mediaAssets: [],
};

const EMPTY_SETTINGS_DRAFT: SettingsDraft = {
  defaultFormats: ["9:16", "16:9", "1:1"],
  scheduleSlotMinutes: 15,
  connections: { youtube: true, instagram: true, tiktok: false },
  monthlyBudgetKrw: "300000",
};

interface ConfigWriteState {
  readonly pending: Set<Promise<void>>;
  version: number;
}

// In-flight brand/settings/reset writes are shared per client/workspace across
// route remounts so a returning GET cannot apply a pre-commit snapshot.
const configWritesByClient = new WeakMap<StudioClient, Map<string, ConfigWriteState>>();

function configWriteState(client: StudioClient, workspaceId: string): ConfigWriteState {
  let byWorkspace = configWritesByClient.get(client);
  if (byWorkspace === undefined) {
    byWorkspace = new Map();
    configWritesByClient.set(client, byWorkspace);
  }
  let state = byWorkspace.get(workspaceId);
  if (state === undefined) {
    state = { pending: new Set(), version: 0 };
    byWorkspace.set(workspaceId, state);
  }
  return state;
}

function trackConfigWrite(
  client: StudioClient,
  workspaceId: string,
  operation: Promise<unknown>,
): void {
  const state = configWriteState(client, workspaceId);
  state.version += 1;
  let settled: Promise<void>;
  const settle = (): void => {
    state.pending.delete(settled);
    state.version += 1;
  };
  settled = operation.then(settle, settle);
  state.pending.add(settled);
}

export function configWriteSnapshot(
  client: StudioClient,
  workspaceId: string,
  excludeQueueOwner?: symbol,
): { readonly pending: Set<Promise<void>>; readonly version: number } {
  const state = configWritesByClient.get(client)?.get(workspaceId);
  const queueWrites = queueWriteSnapshot(client, workspaceId, excludeQueueOwner);
  const ownPending = state?.pending ?? new Set<Promise<void>>();
  return {
    pending: new Set<Promise<void>>([...ownPending, ...queueWrites.pending]),
    version: (state?.version ?? 0) + queueWrites.version,
  };
}

async function fetchReconciled<T>(
  client: StudioClient,
  workspaceId: string,
  fetcher: () => Promise<T>,
  isCancelled: () => boolean,
): Promise<T | null> {
  for (;;) {
    const before = configWriteSnapshot(client, workspaceId);
    const result = await fetcher();
    if (isCancelled()) return null;
    const after = configWriteSnapshot(client, workspaceId);
    const pending = new Set<Promise<void>>([...before.pending, ...after.pending]);
    if (before.version === after.version && pending.size === 0) return result;
    if (pending.size > 0) {
      await Promise.allSettled([...pending]);
      if (isCancelled()) return null;
    }
  }
}

function configProblemFromError(error: unknown): ConfigProblem {
  if (!(error instanceof StudioClientError)) {
    return {
      code: "unavailable",
      title: "로컬 설정 서비스에 연결할 수 없습니다.",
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
        "브랜드 또는 설정이 이 워크스페이스에서 먼저 갱신되었습니다. 최신 내용을 불러온 뒤 다시 시도해 주세요.",
      issues: [],
    };
  }
  const accessProblem = authAccessProblem(error.code);
  if (accessProblem !== null) {
    return { ...accessProblem, issues: [] };
  }
  return {
    code: "unavailable",
    title: "로컬 설정 서비스에 연결할 수 없습니다.",
    detail: "서버가 실행 중인지 확인한 뒤 다시 시도해 주세요.",
    issues: [],
  };
}

function brandDraftFromKit(kit: BrandKit): BrandDraft {
  return {
    name: kit.name,
    accent: kit.accent,
    ink: kit.ink,
    paper: kit.paper,
    tone: kit.tone,
    mediaAssets: kit.mediaAssets.map((asset) => ({ ...asset })),
  };
}

function settingsDraftFromSettings(settings: WorkspaceSettings): SettingsDraft {
  return {
    defaultFormats: [...settings.defaultFormats],
    scheduleSlotMinutes: settings.scheduleSlotMinutes,
    connections: { ...settings.connections },
    monthlyBudgetKrw: String(settings.monthlyBudgetKrw),
  };
}

function buildBrandInput(draft: BrandDraft): BrandKitInput {
  const mediaAssets: MediaAsset[] = draft.mediaAssets.map((asset) => ({
    kind: asset.kind,
    label: asset.label.trim(),
    filename: asset.filename.trim(),
  }));
  return {
    name: draft.name.trim(),
    accent: draft.accent.trim(),
    ink: draft.ink.trim(),
    paper: draft.paper.trim(),
    tone: draft.tone,
    mediaAssets,
  };
}

function buildSettingsInput(draft: SettingsDraft): WorkspaceSettingsInput {
  const budgetText = draft.monthlyBudgetKrw.trim();
  const monthlyBudgetKrw = /^\d+$/.test(budgetText) ? Number(budgetText) : Number.NaN;
  return {
    defaultFormats: [...draft.defaultFormats],
    scheduleTimezone: "Asia/Seoul",
    scheduleSlotMinutes: draft.scheduleSlotMinutes,
    connections: { ...draft.connections },
    monthlyBudgetKrw,
    externalHosting: false,
  };
}

function isConfigBusy(snapshot: WorkspaceConfigSnapshot): boolean {
  return (
    snapshot.loading ||
    snapshot.brandSubmitting ||
    snapshot.settingsSubmitting ||
    snapshot.resetting ||
    snapshot.brandReloading ||
    snapshot.settingsReloading ||
    snapshot.resetReloading ||
    snapshot.loadProblem !== null
  );
}

export function createWorkspaceConfigFlow(
  client: StudioClient,
  workspaceId: string,
): WorkspaceConfigFlow {
  let state: WorkspaceConfigSnapshot = {
    brandKit: null,
    settings: null,
    loading: true,
    loadProblem: null,
    brandDraft: EMPTY_BRAND_DRAFT,
    settingsDraft: EMPTY_SETTINGS_DRAFT,
    brandSubmitting: false,
    settingsSubmitting: false,
    resetting: false,
    brandProblem: null,
    brandNotice: null,
    brandReloading: false,
    brandReloadProblem: null,
    settingsProblem: null,
    settingsNotice: null,
    settingsReloading: false,
    settingsReloadProblem: null,
    resetProblem: null,
    resetReloading: false,
    resetReloadProblem: null,
  };
  const listeners = new Set<() => void>();
  let disposed = false;
  let requestGeneration = 0;

  function setState(next: WorkspaceConfigSnapshot): void {
    if (disposed) return;
    state = next;
    for (const listener of listeners) listener();
  }

  function load(): Promise<boolean> {
    if (
      disposed ||
      state.brandSubmitting ||
      state.settingsSubmitting ||
      state.resetting ||
      state.brandReloading ||
      state.settingsReloading ||
      state.resetReloading
    ) {
      return Promise.resolve(false);
    }
    requestGeneration += 1;
    const generation = requestGeneration;
    const isCancelled = () => disposed || generation !== requestGeneration;
    setState({ ...state, loading: true, loadProblem: null });
    return Promise.all([
      fetchReconciled(client, workspaceId, () => client.getBrandKit(workspaceId), isCancelled),
      fetchReconciled(client, workspaceId, () => client.getSettings(workspaceId), isCancelled),
    ]).then(
      ([brandKit, settings]) => {
        if (brandKit === null || settings === null || isCancelled()) return false;
        setState({
          ...state,
          brandKit,
          settings,
          brandDraft: brandDraftFromKit(brandKit),
          settingsDraft: settingsDraftFromSettings(settings),
          loading: false,
          loadProblem: null,
          brandProblem: null,
          brandNotice: null,
          brandReloadProblem: null,
          settingsProblem: null,
          settingsNotice: null,
          settingsReloadProblem: null,
          resetProblem: null,
          resetReloadProblem: null,
        });
        return true;
      },
      (error: unknown) => {
        if (isCancelled()) return false;
        setState({ ...state, loading: false, loadProblem: configProblemFromError(error) });
        return false;
      },
    );
  }

  function updateBrandDraft(patch: Partial<BrandDraft>): boolean {
    if (disposed || isConfigBusy(state)) return false;
    setState({ ...state, brandDraft: { ...state.brandDraft, ...patch } });
    return true;
  }

  function updateSettingsDraft(patch: Partial<SettingsDraft>): boolean {
    if (disposed || isConfigBusy(state)) return false;
    setState({ ...state, settingsDraft: { ...state.settingsDraft, ...patch } });
    return true;
  }

  function saveBrand(): Promise<boolean> {
    if (disposed || isConfigBusy(state) || state.brandKit === null) return Promise.resolve(false);
    const expectedRevision = state.brandKit.revision;
    const input = buildBrandInput(state.brandDraft);
    setState({
      ...state,
      brandSubmitting: true,
      brandProblem: null,
      brandNotice: null,
      brandReloadProblem: null,
    });
    const operation = client.saveBrandKit(workspaceId, input, { expectedRevision });
    trackConfigWrite(client, workspaceId, operation);
    return operation.then(
      (brandKit) => {
        if (disposed) return false;
        setState({
          ...state,
          brandKit,
          brandDraft: brandDraftFromKit(brandKit),
          brandSubmitting: false,
          brandProblem: null,
          brandNotice: "브랜드를 저장했습니다.",
          brandReloadProblem: null,
        });
        return true;
      },
      (error: unknown) => {
        if (disposed) return false;
        setState({
          ...state,
          brandSubmitting: false,
          brandProblem: configProblemFromError(error),
        });
        return false;
      },
    );
  }

  function saveSettings(): Promise<boolean> {
    if (disposed || isConfigBusy(state) || state.settings === null) return Promise.resolve(false);
    const expectedRevision = state.settings.revision;
    const input = buildSettingsInput(state.settingsDraft);
    setState({
      ...state,
      settingsSubmitting: true,
      settingsProblem: null,
      settingsNotice: null,
      settingsReloadProblem: null,
    });
    const operation = client.saveSettings(workspaceId, input, { expectedRevision });
    trackConfigWrite(client, workspaceId, operation);
    return operation.then(
      (settings) => {
        if (disposed) return false;
        setState({
          ...state,
          settings,
          settingsDraft: settingsDraftFromSettings(settings),
          settingsSubmitting: false,
          settingsProblem: null,
          settingsNotice: "워크스페이스 설정을 저장했습니다.",
          settingsReloadProblem: null,
        });
        return true;
      },
      (error: unknown) => {
        if (disposed) return false;
        setState({
          ...state,
          settingsSubmitting: false,
          settingsProblem: configProblemFromError(error),
        });
        return false;
      },
    );
  }

  function resetWorkspaceConfig(): Promise<boolean> {
    if (disposed || isConfigBusy(state) || state.brandKit === null || state.settings === null) {
      return Promise.resolve(false);
    }
    const operation = client.resetWorkspaceConfig(workspaceId, {
      expectedBrandRevision: state.brandKit.revision,
      expectedSettingsRevision: state.settings.revision,
    });
    trackConfigWrite(client, workspaceId, operation);
    setState({
      ...state,
      resetting: true,
      resetProblem: null,
      resetReloadProblem: null,
      brandNotice: null,
      settingsNotice: null,
    });
    return operation.then(
      ({ brandKit, settings }) => {
        if (disposed) return false;
        setState({
          ...state,
          brandKit,
          settings,
          brandDraft: brandDraftFromKit(brandKit),
          settingsDraft: settingsDraftFromSettings(settings),
          resetting: false,
          resetProblem: null,
          resetReloadProblem: null,
          brandProblem: null,
          brandNotice: null,
          brandReloadProblem: null,
          settingsProblem: null,
          settingsNotice: "워크스페이스 브랜드와 설정을 기본값으로 초기화했습니다.",
          settingsReloadProblem: null,
        });
        return true;
      },
      (error: unknown) => {
        if (disposed) return false;
        setState({
          ...state,
          resetting: false,
          resetProblem: configProblemFromError(error),
          settingsNotice: null,
        });
        return false;
      },
    );
  }

  function reloadBrandAfterConflict(): Promise<boolean> {
    if (disposed || isConfigBusy(state) || state.brandProblem?.code !== "conflict") {
      return Promise.resolve(false);
    }
    requestGeneration += 1;
    const generation = requestGeneration;
    const isCancelled = () => disposed || generation !== requestGeneration;
    setState({ ...state, brandReloading: true, brandReloadProblem: null, brandNotice: null });
    return fetchReconciled(
      client,
      workspaceId,
      () => client.getBrandKit(workspaceId),
      isCancelled,
    ).then(
      (brandKit) => {
        if (brandKit === null || isCancelled()) return false;
        setState({
          ...state,
          brandKit,
          brandDraft: brandDraftFromKit(brandKit),
          brandReloading: false,
          brandProblem: null,
          brandReloadProblem: null,
          brandNotice: "최신 브랜드 내용을 불러왔습니다. 다시 편집해 주세요.",
        });
        return true;
      },
      (error: unknown) => {
        if (isCancelled()) return false;
        const problem = configProblemFromError(error);
        setState({
          ...state,
          brandReloading: false,
          brandReloadProblem: {
            ...problem,
            title: "최신 브랜드 내용을 불러오지 못했습니다.",
            detail: `${problem.title} ${problem.detail}`,
          },
          brandNotice: null,
        });
        return false;
      },
    );
  }

  function reloadSettingsAfterConflict(): Promise<boolean> {
    if (disposed || isConfigBusy(state) || state.settingsProblem?.code !== "conflict") {
      return Promise.resolve(false);
    }
    requestGeneration += 1;
    const generation = requestGeneration;
    const isCancelled = () => disposed || generation !== requestGeneration;
    setState({
      ...state,
      settingsReloading: true,
      settingsReloadProblem: null,
      settingsNotice: null,
    });
    return fetchReconciled(
      client,
      workspaceId,
      () => client.getSettings(workspaceId),
      isCancelled,
    ).then(
      (settings) => {
        if (settings === null || isCancelled()) return false;
        setState({
          ...state,
          settings,
          settingsDraft: settingsDraftFromSettings(settings),
          settingsReloading: false,
          settingsProblem: null,
          settingsReloadProblem: null,
          settingsNotice: "최신 설정 내용을 불러왔습니다. 다시 편집해 주세요.",
        });
        return true;
      },
      (error: unknown) => {
        if (isCancelled()) return false;
        const problem = configProblemFromError(error);
        setState({
          ...state,
          settingsReloading: false,
          settingsReloadProblem: {
            ...problem,
            title: "최신 설정 내용을 불러오지 못했습니다.",
            detail: `${problem.title} ${problem.detail}`,
          },
          settingsNotice: null,
        });
        return false;
      },
    );
  }

  function reloadAfterResetConflict(): Promise<boolean> {
    if (disposed || isConfigBusy(state) || state.resetProblem?.code !== "conflict") {
      return Promise.resolve(false);
    }
    requestGeneration += 1;
    const generation = requestGeneration;
    const isCancelled = () => disposed || generation !== requestGeneration;
    setState({
      ...state,
      resetReloading: true,
      resetReloadProblem: null,
      brandNotice: null,
      settingsNotice: null,
    });
    return Promise.all([
      fetchReconciled(client, workspaceId, () => client.getBrandKit(workspaceId), isCancelled),
      fetchReconciled(client, workspaceId, () => client.getSettings(workspaceId), isCancelled),
    ]).then(
      ([brandKit, settings]) => {
        if (brandKit === null || settings === null || isCancelled()) return false;
        setState({
          ...state,
          brandKit,
          settings,
          brandDraft: brandDraftFromKit(brandKit),
          settingsDraft: settingsDraftFromSettings(settings),
          resetReloading: false,
          resetProblem: null,
          resetReloadProblem: null,
          brandProblem: null,
          brandReloadProblem: null,
          settingsProblem: null,
          settingsReloadProblem: null,
          settingsNotice: "최신 브랜드·설정 내용을 불러왔습니다. 다시 초기화해 주세요.",
        });
        return true;
      },
      (error: unknown) => {
        if (isCancelled()) return false;
        const problem = configProblemFromError(error);
        setState({
          ...state,
          resetReloading: false,
          resetReloadProblem: {
            ...problem,
            title: "최신 내용을 불러오지 못했습니다.",
            detail: `${problem.title} ${problem.detail}`,
          },
          settingsNotice: null,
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
    updateBrandDraft,
    updateSettingsDraft,
    saveBrand,
    saveSettings,
    resetWorkspaceConfig,
    reloadBrandAfterConflict,
    reloadSettingsAfterConflict,
    reloadAfterResetConflict,
  };
}
