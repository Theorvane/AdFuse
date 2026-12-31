import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createWorkspaceConfigFlow } from "../frontend/src/settings/workspace-config-flow.ts";
import { type StudioClient, StudioClientError } from "../frontend/src/sources/client.ts";
import {
  BRAND_PRESETS,
  type BrandKit,
  type BrandKitInput,
  type WorkspaceSettings,
  type WorkspaceSettingsInput,
} from "../src/studio.ts";

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}

function defer<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface SaveRequest<TInput, TOutput> {
  readonly workspaceId: string;
  readonly input: TInput;
  readonly options: { readonly expectedRevision: number };
  readonly deferred: Deferred<TOutput>;
}

interface ControlledClient {
  readonly client: StudioClient;
  readonly brandGets: Array<{
    readonly workspaceId: string;
    readonly deferred: Deferred<BrandKit>;
  }>;
  readonly settingsGets: Array<{
    readonly workspaceId: string;
    readonly deferred: Deferred<WorkspaceSettings>;
  }>;
  readonly brandSaves: Array<SaveRequest<BrandKitInput, BrandKit>>;
  readonly settingsSaves: Array<SaveRequest<WorkspaceSettingsInput, WorkspaceSettings>>;
  readonly resets: Array<{
    readonly workspaceId: string;
    readonly options: {
      readonly expectedBrandRevision: number;
      readonly expectedSettingsRevision: number;
    };
    readonly deferred: Deferred<{
      readonly brandKit: BrandKit;
      readonly settings: WorkspaceSettings;
    }>;
  }>;
}

function createControlledClient(): ControlledClient {
  const brandGets: ControlledClient["brandGets"] = [];
  const settingsGets: ControlledClient["settingsGets"] = [];
  const brandSaves: ControlledClient["brandSaves"] = [];
  const settingsSaves: ControlledClient["settingsSaves"] = [];
  const resets: ControlledClient["resets"] = [];
  const client: StudioClient = {
    listSources() {
      throw new Error("Source methods are not used in config flow tests");
    },
    saveSource() {
      throw new Error("Source methods are not used in config flow tests");
    },
    getBrandKit(workspaceId) {
      const deferred = defer<BrandKit>();
      brandGets.push({ workspaceId, deferred });
      return deferred.promise;
    },
    saveBrandKit(workspaceId, input, options) {
      const deferred = defer<BrandKit>();
      brandSaves.push({ workspaceId, input, options, deferred });
      return deferred.promise;
    },
    getSettings(workspaceId) {
      const deferred = defer<WorkspaceSettings>();
      settingsGets.push({ workspaceId, deferred });
      return deferred.promise;
    },
    saveSettings(workspaceId, input, options) {
      const deferred = defer<WorkspaceSettings>();
      settingsSaves.push({ workspaceId, input, options, deferred });
      return deferred.promise;
    },
    resetWorkspaceConfig(workspaceId, options) {
      const deferred = defer<{
        readonly brandKit: BrandKit;
        readonly settings: WorkspaceSettings;
      }>();
      resets.push({ workspaceId, options, deferred });
      return deferred.promise;
    },
    listDrafts() {
      throw new Error("Storyboard methods are not used in config flow tests");
    },
    createDraft() {
      throw new Error("Storyboard methods are not used in config flow tests");
    },
    saveDraft() {
      throw new Error("Storyboard methods are not used in config flow tests");
    },
    reapplyDraftBrand() {
      throw new Error("Storyboard methods are not used in config flow tests");
    },
    getComposerState() {
      throw new Error("Composer state methods are not used in config flow tests");
    },
    saveComposerState() {
      throw new Error("Composer state methods are not used in config flow tests");
    },
    getVideoStudio() {
      throw new Error("Video methods are not used in config flow tests");
    },
    saveVideoStudioState() {
      throw new Error("Video methods are not used in config flow tests");
    },
    createVideoJob() {
      throw new Error("Video methods are not used in config flow tests");
    },
    saveVideoArtifact() {
      throw new Error("Video methods are not used in config flow tests");
    },
    getVideoArtifactContent() {
      throw new Error("Video methods are not used in config flow tests");
    },
    getCostStudio() {
      throw new Error("Cost methods are not used in this flow test");
    },
    createCostEstimate() {
      throw new Error("Cost methods are not used in this flow test");
    },
    approveCostEstimate() {
      throw new Error("Cost methods are not used in this flow test");
    },
    consumeCostApproval() {
      throw new Error("Cost methods are not used in this flow test");
    },
    releaseCostApproval() {
      throw new Error("Cost methods are not used in this flow test");
    },
    getTargetStudio() {
      throw new Error("Target methods are not used in this flow test");
    },
    createTarget() {
      throw new Error("Target methods are not used in this flow test");
    },
    saveTarget() {
      throw new Error("Target methods are not used in this flow test");
    },
    approveTarget() {
      throw new Error("Target methods are not used in this flow test");
    },
    revokeTarget() {
      throw new Error("Target methods are not used in this flow test");
    },
    getQueueStudio() {
      throw new Error("Queue methods are not used in this flow test");
    },
    claimPublishTarget() {
      throw new Error("Queue methods are not used in this flow test");
    },
    retryPublishAttempt() {
      throw new Error("Queue methods are not used in this flow test");
    },
    reconcilePublishAttempt() {
      throw new Error("Queue methods are not used in this flow test");
    },
    getAnalyticsStudio() {
      throw new Error("Queue methods are not used in this flow test");
    },
  };
  return { client, brandGets, settingsGets, brandSaves, settingsSaves, resets };
}

function brandKit(overrides: Partial<BrandKit> = {}): BrandKit {
  return {
    workspaceId: "growth",
    preset: "theorvane",
    name: "Theorvane",
    accent: BRAND_PRESETS.theorvane.accent,
    ink: BRAND_PRESETS.theorvane.ink,
    paper: BRAND_PRESETS.theorvane.paper,
    tone: BRAND_PRESETS.theorvane.tone,
    mediaAssets: [{ kind: "logo", label: "Logo", filename: "logo.svg" }],
    revision: 1,
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
    ...overrides,
  };
}

function settings(overrides: Partial<WorkspaceSettings> = {}): WorkspaceSettings {
  return {
    workspaceId: "growth",
    defaultFormats: ["9:16", "16:9", "1:1"],
    scheduleTimezone: "Asia/Seoul",
    scheduleSlotMinutes: 15,
    connections: { youtube: true, instagram: true, tiktok: false },
    monthlyBudgetKrw: 300000,
    externalHosting: false,
    revision: 1,
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
    ...overrides,
  };
}

async function flushMicrotasks(rounds = 8): Promise<void> {
  for (let index = 0; index < rounds; index += 1) {
    await Promise.resolve();
  }
}

async function loadedFlow(): Promise<{
  readonly controlled: ControlledClient;
  readonly flow: ReturnType<typeof createWorkspaceConfigFlow>;
}> {
  const controlled = createControlledClient();
  const flow = createWorkspaceConfigFlow(controlled.client, "growth");
  const loading = flow.load();
  controlled.brandGets[0]?.deferred.resolve(brandKit());
  controlled.settingsGets[0]?.deferred.resolve(settings());
  assert.equal(await loading, true);
  return { controlled, flow };
}

describe("workspace config flow async coordination", () => {
  it("loads drafts, serializes saves, and updates only the saved resource", async () => {
    const controlled = createControlledClient();
    const flow = createWorkspaceConfigFlow(controlled.client, "growth");
    const loading = flow.load();
    assert.equal(flow.getSnapshot().loading, true);
    assert.equal(flow.updateBrandDraft({ name: "Blocked while loading" }), false);
    assert.equal(await flow.saveBrand(), false);
    assert.equal(await flow.saveSettings(), false);
    assert.equal(await flow.resetWorkspaceConfig(), false);
    controlled.brandGets[0]?.deferred.resolve(brandKit());
    controlled.settingsGets[0]?.deferred.resolve(settings());
    assert.equal(await loading, true);
    const loaded = flow.getSnapshot();
    assert.equal(loaded.brandDraft.name, "Theorvane");
    assert.equal(loaded.settingsDraft.monthlyBudgetKrw, "300000");
    assert.equal(flow.updateBrandDraft({ name: "Edited Brand" }), true);
    assert.equal(flow.updateSettingsDraft({ monthlyBudgetKrw: "450000" }), true);

    const savingBrand = flow.saveBrand();
    assert.equal(flow.getSnapshot().brandSubmitting, true);
    assert.equal(flow.updateBrandDraft({ name: "Blocked during save" }), false);
    assert.equal(flow.updateSettingsDraft({ scheduleSlotMinutes: 30 }), false);
    assert.equal(await flow.saveSettings(), false);
    assert.equal(await flow.resetWorkspaceConfig(), false);
    assert.equal(await flow.load(), false);
    assert.equal(controlled.brandSaves.length, 1);
    assert.equal(controlled.brandSaves[0]?.options.expectedRevision, 1);
    assert.equal(controlled.brandSaves[0]?.input.name, "Edited Brand");

    const savedBrand = brandKit({ revision: 2, name: "Edited Brand" });
    controlled.brandSaves[0]?.deferred.resolve(savedBrand);
    assert.equal(await savingBrand, true);
    const afterBrand = flow.getSnapshot();
    assert.equal(afterBrand.brandSubmitting, false);
    assert.equal(afterBrand.brandKit?.revision, 2);
    assert.equal(afterBrand.brandDraft.name, "Edited Brand");
    assert.equal(afterBrand.brandNotice, "브랜드를 저장했습니다.");
    assert.equal(afterBrand.settingsDraft.monthlyBudgetKrw, "450000");
    assert.equal(afterBrand.settingsNotice, null);

    const savingSettings = flow.saveSettings();
    assert.equal(flow.getSnapshot().settingsSubmitting, true);
    assert.equal(controlled.settingsSaves[0]?.options.expectedRevision, 1);
    assert.equal(controlled.settingsSaves[0]?.input.monthlyBudgetKrw, 450000);
    const savedSettings = settings({ revision: 2, monthlyBudgetKrw: 450000 });
    controlled.settingsSaves[0]?.deferred.resolve(savedSettings);
    assert.equal(await savingSettings, true);
    const afterSettings = flow.getSnapshot();
    assert.equal(afterSettings.settingsSubmitting, false);
    assert.equal(afterSettings.settings?.revision, 2);
    assert.equal(afterSettings.settingsDraft.monthlyBudgetKrw, "450000");
    assert.equal(afterSettings.settingsNotice, "워크스페이스 설정을 저장했습니다.");
  });

  it("keeps brand and settings drafts and conflict state until each reload succeeds", async () => {
    const { controlled, flow } = await loadedFlow();
    assert.equal(flow.updateBrandDraft({ name: "My Draft" }), true);
    const brandSave = flow.saveBrand();
    controlled.brandSaves[0]?.deferred.reject(
      new StudioClientError("conflict", "Brand changed elsewhere"),
    );
    assert.equal(await brandSave, false);
    const conflict = flow.getSnapshot();
    assert.equal(conflict.brandProblem?.code, "conflict");
    assert.equal(conflict.brandDraft.name, "My Draft");
    assert.equal(conflict.brandNotice, null);

    const brandReload = flow.reloadBrandAfterConflict();
    assert.equal(flow.getSnapshot().brandReloading, true);
    assert.equal(flow.getSnapshot().brandDraft.name, "My Draft");
    controlled.brandGets[1]?.deferred.reject(new StudioClientError("unavailable", "Offline"));
    assert.equal(await brandReload, false);
    const failedReload = flow.getSnapshot();
    assert.equal(failedReload.brandReloading, false);
    assert.equal(failedReload.brandProblem?.code, "conflict");
    assert.equal(failedReload.brandReloadProblem?.title, "최신 브랜드 내용을 불러오지 못했습니다.");
    assert.equal(failedReload.brandDraft.name, "My Draft");
    assert.equal(failedReload.brandNotice, null);

    const retryBrandReload = flow.reloadBrandAfterConflict();
    const updatedBrand = brandKit({ revision: 2, name: "Other Session Brand" });
    controlled.brandGets[2]?.deferred.resolve(updatedBrand);
    assert.equal(await retryBrandReload, true);
    const brandRecovered = flow.getSnapshot();
    assert.equal(brandRecovered.brandKit?.revision, 2);
    assert.equal(brandRecovered.brandDraft.name, "Other Session Brand");
    assert.equal(brandRecovered.brandProblem, null);
    assert.equal(brandRecovered.brandReloadProblem, null);
    assert.equal(
      brandRecovered.brandNotice,
      "최신 브랜드 내용을 불러왔습니다. 다시 편집해 주세요.",
    );

    assert.equal(flow.updateSettingsDraft({ monthlyBudgetKrw: "777000" }), true);
    const settingsSave = flow.saveSettings();
    controlled.settingsSaves[0]?.deferred.reject(
      new StudioClientError("conflict", "Settings changed elsewhere"),
    );
    assert.equal(await settingsSave, false);
    assert.equal(flow.getSnapshot().settingsProblem?.code, "conflict");
    assert.equal(flow.getSnapshot().settingsDraft.monthlyBudgetKrw, "777000");
    const settingsReload = flow.reloadSettingsAfterConflict();
    assert.equal(flow.getSnapshot().settingsReloading, true);
    assert.equal(flow.getSnapshot().settingsDraft.monthlyBudgetKrw, "777000");
    controlled.settingsGets[1]?.deferred.reject(new StudioClientError("unavailable", "Offline"));
    assert.equal(await settingsReload, false);
    assert.equal(flow.getSnapshot().settingsDraft.monthlyBudgetKrw, "777000");
    assert.equal(flow.getSnapshot().settingsProblem?.code, "conflict");
    assert.equal(
      flow.getSnapshot().settingsReloadProblem?.title,
      "최신 설정 내용을 불러오지 못했습니다.",
    );
    assert.equal(flow.getSnapshot().settingsNotice, null);

    const retrySettingsReload = flow.reloadSettingsAfterConflict();
    const updatedSettings = settings({ revision: 2, monthlyBudgetKrw: 555000 });
    controlled.settingsGets[2]?.deferred.resolve(updatedSettings);
    assert.equal(await retrySettingsReload, true);
    const settingsRecovered = flow.getSnapshot();
    assert.equal(settingsRecovered.settings?.revision, 2);
    assert.equal(settingsRecovered.settingsDraft.monthlyBudgetKrw, "555000");
    assert.equal(settingsRecovered.settingsProblem, null);
    assert.equal(settingsRecovered.settingsReloadProblem, null);
    assert.equal(
      settingsRecovered.settingsNotice,
      "최신 설정 내용을 불러왔습니다. 다시 편집해 주세요.",
    );
  });

  it("keeps reset conflict and failure feedback until reload succeeds, then resets both drafts", async () => {
    const { controlled, flow } = await loadedFlow();
    assert.equal(flow.updateSettingsDraft({ monthlyBudgetKrw: "888000" }), true);
    const reset = flow.resetWorkspaceConfig();
    assert.equal(flow.getSnapshot().resetting, true);
    assert.equal(flow.updateSettingsDraft({ monthlyBudgetKrw: "999000" }), false);
    controlled.resets[0]?.deferred.reject(
      new StudioClientError("conflict", "Brand or settings changed elsewhere"),
    );
    assert.equal(await reset, false);
    assert.equal(flow.getSnapshot().resetting, false);
    assert.equal(flow.getSnapshot().resetProblem?.code, "conflict");
    assert.equal(flow.getSnapshot().settingsDraft.monthlyBudgetKrw, "888000");
    assert.equal(flow.getSnapshot().settingsNotice, null);

    const reloadReset = flow.reloadAfterResetConflict();
    assert.equal(flow.getSnapshot().resetReloading, true);
    controlled.brandGets[1]?.deferred.reject(new StudioClientError("unavailable", "Offline"));
    controlled.settingsGets[1]?.deferred.reject(new StudioClientError("unavailable", "Offline"));
    assert.equal(await reloadReset, false);
    const failedReload = flow.getSnapshot();
    assert.equal(failedReload.resetReloading, false);
    assert.equal(failedReload.resetProblem?.code, "conflict");
    assert.equal(failedReload.resetReloadProblem?.title, "최신 내용을 불러오지 못했습니다.");
    assert.equal(failedReload.settingsDraft.monthlyBudgetKrw, "888000");
    assert.equal(failedReload.settingsNotice, null);

    const retryReload = flow.reloadAfterResetConflict();
    const refreshedBrand = brandKit({ revision: 2, name: "Externally Changed" });
    const refreshedSettings = settings({ revision: 2, monthlyBudgetKrw: 555000 });
    controlled.brandGets[2]?.deferred.resolve(refreshedBrand);
    controlled.settingsGets[2]?.deferred.resolve(refreshedSettings);
    assert.equal(await retryReload, true);
    const recovered = flow.getSnapshot();
    assert.equal(recovered.brandKit?.name, "Externally Changed");
    assert.equal(recovered.settings?.monthlyBudgetKrw, 555000);
    assert.equal(recovered.brandDraft.name, "Externally Changed");
    assert.equal(recovered.settingsDraft.monthlyBudgetKrw, "555000");
    assert.equal(recovered.resetProblem, null);
    assert.equal(recovered.resetReloadProblem, null);
    assert.equal(
      recovered.settingsNotice,
      "최신 브랜드·설정 내용을 불러왔습니다. 다시 초기화해 주세요.",
    );

    const confirmedReset = flow.resetWorkspaceConfig();
    assert.equal(flow.getSnapshot().resetting, true);
    assert.equal(controlled.resets[1]?.options.expectedBrandRevision, 2);
    assert.equal(controlled.resets[1]?.options.expectedSettingsRevision, 2);
    const resetBrand = brandKit({ revision: 3 });
    const resetSettings = settings({ revision: 3 });
    controlled.resets[1]?.deferred.resolve({ brandKit: resetBrand, settings: resetSettings });
    assert.equal(await confirmedReset, true);
    const afterReset = flow.getSnapshot();
    assert.equal(afterReset.resetting, false);
    assert.equal(afterReset.brandKit?.revision, 3);
    assert.equal(afterReset.brandDraft.name, "Theorvane");
    assert.equal(afterReset.settings?.revision, 3);
    assert.equal(afterReset.settingsDraft.monthlyBudgetKrw, "300000");
    assert.equal(
      afterReset.settingsNotice,
      "워크스페이스 브랜드와 설정을 기본값으로 초기화했습니다.",
    );
  });

  it("reconciles Growth to Launch to Growth pending brand save when GET resolves before POST", async () => {
    const controlled = createControlledClient();
    const first = createWorkspaceConfigFlow(controlled.client, "growth");
    const firstLoad = first.load();
    controlled.brandGets[0]?.deferred.resolve(brandKit());
    controlled.settingsGets[0]?.deferred.resolve(settings());
    assert.equal(await firstLoad, true);
    assert.equal(first.updateBrandDraft({ name: "Cross Remount Brand" }), true);
    const pendingSave = first.saveBrand();
    assert.equal(controlled.brandSaves.length, 1);
    first.dispose();

    const launch = createWorkspaceConfigFlow(controlled.client, "launch");
    const launchLoad = launch.load();
    controlled.brandGets[1]?.deferred.resolve(brandKit({ workspaceId: "launch", name: "Launch" }));
    controlled.settingsGets[1]?.deferred.resolve(settings({ workspaceId: "launch" }));
    assert.equal(await launchLoad, true);
    launch.dispose();

    const returning = createWorkspaceConfigFlow(controlled.client, "growth");
    const returningLoad = returning.load();
    assert.equal(controlled.brandGets.length, 3);
    assert.equal(controlled.settingsGets.length, 3);
    controlled.brandGets[2]?.deferred.resolve(brandKit());
    controlled.settingsGets[2]?.deferred.resolve(settings());
    await flushMicrotasks();
    assert.equal(returning.getSnapshot().loading, true);
    assert.equal(returning.getSnapshot().brandKit, null);
    assert.equal(returning.updateBrandDraft({ name: "Blocked" }), false);

    const saved = brandKit({ revision: 2, name: "Cross Remount Brand" });
    controlled.brandSaves[0]?.deferred.resolve(saved);
    assert.equal(await pendingSave, false);
    await flushMicrotasks();
    assert.equal(controlled.brandGets.length, 4);
    assert.equal(controlled.settingsGets.length, 4);
    controlled.brandGets[3]?.deferred.resolve(saved);
    controlled.settingsGets[3]?.deferred.resolve(
      settings({ revision: 2, monthlyBudgetKrw: 450000 }),
    );
    assert.equal(await returningLoad, true);
    const settled = returning.getSnapshot();
    assert.equal(settled.loading, false);
    assert.equal(settled.brandKit?.revision, 2);
    assert.equal(settled.brandDraft.name, "Cross Remount Brand");
    assert.equal(settled.settingsDraft.monthlyBudgetKrw, "450000");
    assert.equal(returning.updateBrandDraft({ name: "Ready" }), true);
  });

  it("reconciles Growth to Launch to Growth pending brand save when POST commits before stale GET", async () => {
    const controlled = createControlledClient();
    const first = createWorkspaceConfigFlow(controlled.client, "growth");
    const firstLoad = first.load();
    controlled.brandGets[0]?.deferred.resolve(brandKit());
    controlled.settingsGets[0]?.deferred.resolve(settings());
    assert.equal(await firstLoad, true);
    assert.equal(first.updateBrandDraft({ name: "Cross Remount Brand" }), true);
    const pendingSave = first.saveBrand();
    first.dispose();

    const launch = createWorkspaceConfigFlow(controlled.client, "launch");
    const launchLoad = launch.load();
    controlled.brandGets[1]?.deferred.resolve(brandKit({ workspaceId: "launch", name: "Launch" }));
    controlled.settingsGets[1]?.deferred.resolve(settings({ workspaceId: "launch" }));
    assert.equal(await launchLoad, true);
    launch.dispose();

    const returning = createWorkspaceConfigFlow(controlled.client, "growth");
    const returningLoad = returning.load();
    assert.equal(controlled.brandGets.length, 3);
    assert.equal(controlled.settingsGets.length, 3);

    const saved = brandKit({ revision: 2, name: "Cross Remount Brand" });
    controlled.brandSaves[0]?.deferred.resolve(saved);
    assert.equal(await pendingSave, false);
    await flushMicrotasks();
    assert.equal(returning.getSnapshot().loading, true);
    assert.equal(returning.updateBrandDraft({ name: "Blocked" }), false);
    controlled.brandGets[2]?.deferred.resolve(brandKit());
    controlled.settingsGets[2]?.deferred.resolve(settings());
    await flushMicrotasks();
    assert.equal(controlled.brandGets.length, 4);
    assert.equal(controlled.settingsGets.length, 4);
    controlled.brandGets[3]?.deferred.resolve(saved);
    controlled.settingsGets[3]?.deferred.resolve(
      settings({ revision: 2, monthlyBudgetKrw: 450000 }),
    );
    assert.equal(await returningLoad, true);
    const settled = returning.getSnapshot();
    assert.equal(settled.loading, false);
    assert.equal(settled.brandKit?.revision, 2);
    assert.equal(settled.brandDraft.name, "Cross Remount Brand");
    assert.equal(returning.updateBrandDraft({ name: "Ready" }), true);
  });

  it("reconciles a pending reset across workspace remount and ignores disposed responses", async () => {
    const controlled = createControlledClient();
    const first = createWorkspaceConfigFlow(controlled.client, "growth");
    const firstLoad = first.load();
    controlled.brandGets[0]?.deferred.resolve(
      brandKit({ revision: 2, name: "Changed Brand", preset: "custom", accent: "#112233" }),
    );
    controlled.settingsGets[0]?.deferred.resolve(
      settings({ revision: 2, monthlyBudgetKrw: 450000 }),
    );
    assert.equal(await firstLoad, true);
    const pendingReset = first.resetWorkspaceConfig();
    assert.equal(controlled.resets.length, 1);
    assert.equal(controlled.resets[0]?.options.expectedBrandRevision, 2);
    assert.equal(controlled.resets[0]?.options.expectedSettingsRevision, 2);
    first.dispose();

    const returning = createWorkspaceConfigFlow(controlled.client, "growth");
    const returningLoad = returning.load();
    assert.equal(controlled.brandGets.length, 2);
    assert.equal(controlled.settingsGets.length, 2);
    controlled.brandGets[1]?.deferred.resolve(
      brandKit({ revision: 2, name: "Changed Brand", preset: "custom", accent: "#112233" }),
    );
    controlled.settingsGets[1]?.deferred.resolve(
      settings({ revision: 2, monthlyBudgetKrw: 450000 }),
    );
    await flushMicrotasks();
    assert.equal(returning.getSnapshot().loading, true);

    const resetBrand = brandKit({ revision: 3 });
    const resetSettings = settings({ revision: 3 });
    controlled.resets[0]?.deferred.resolve({ brandKit: resetBrand, settings: resetSettings });
    assert.equal(await pendingReset, false);
    assert.equal(first.getSnapshot().resetting, true);
    await flushMicrotasks();
    assert.equal(controlled.brandGets.length, 3);
    assert.equal(controlled.settingsGets.length, 3);
    controlled.brandGets[2]?.deferred.resolve(resetBrand);
    controlled.settingsGets[2]?.deferred.resolve(resetSettings);
    assert.equal(await returningLoad, true);
    const settled = returning.getSnapshot();
    assert.equal(settled.loading, false);
    assert.equal(settled.brandKit?.revision, 3);
    assert.equal(settled.brandDraft.name, "Theorvane");
    assert.equal(settled.settingsDraft.monthlyBudgetKrw, "300000");
    assert.equal(returning.updateSettingsDraft({ monthlyBudgetKrw: "123456" }), true);

    const stale = createWorkspaceConfigFlow(controlled.client, "launch");
    const staleLoad = stale.load();
    stale.dispose();
    controlled.brandGets[3]?.deferred.resolve(brandKit({ workspaceId: "launch" }));
    controlled.settingsGets[3]?.deferred.resolve(settings({ workspaceId: "launch" }));
    assert.equal(await staleLoad, false);
    assert.equal(stale.getSnapshot().loading, true);
    assert.equal(stale.getSnapshot().brandKit, null);
    assert.equal(stale.getSnapshot().settings, null);
  });

  it("maps unauthorized and forbidden failures to session and permission problems", async () => {
    const controlled = createControlledClient();
    const flow = createWorkspaceConfigFlow(controlled.client, "growth");
    const cases = [
      {
        code: "unauthorized",
        title: "세션이 만료되었습니다.",
        detail: "다시 로그인한 뒤 작업을 직접 다시 실행해 주세요.",
      },
      {
        code: "forbidden",
        title: "접근 권한이 없습니다.",
        detail: "이 작업을 수행할 권한이 없습니다.",
      },
    ] as const;
    for (const testCase of cases) {
      const index = controlled.brandGets.length;
      const loading = flow.load();
      controlled.brandGets[index]?.deferred.reject(new StudioClientError(testCase.code, "Denied"));
      controlled.settingsGets[index]?.deferred.reject(
        new StudioClientError(testCase.code, "Denied"),
      );
      assert.equal(await loading, false);
      const problem = flow.getSnapshot().loadProblem;
      assert.equal(problem?.code, testCase.code);
      assert.equal(problem?.title, testCase.title);
      assert.equal(problem?.detail, testCase.detail);
    }
  });
});
