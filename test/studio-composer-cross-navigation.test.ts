import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createComposerFlow } from "../frontend/src/composer/composer-flow.ts";
import { createWorkspaceConfigFlow } from "../frontend/src/settings/workspace-config-flow.ts";
import type { StudioClient } from "../frontend/src/sources/client.ts";
import { createSourcesFlow } from "../frontend/src/sources/sources-flow.ts";
import {
  BRAND_PRESETS,
  type BrandKit,
  type BrandKitInput,
  type BrandSnapshot,
  type ComposerState,
  type CreateStoryboardDraftRequest,
  type CreateStoryboardDraftResponse,
  type Source,
  type SourceInput,
  type StoryboardDraft,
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

interface ControlledWrites {
  readonly client: StudioClient;
  readonly sourceGets: Array<{ workspaceId: string; deferred: Deferred<Source[]> }>;
  readonly sourceSaves: Array<{
    workspaceId: string;
    input: SourceInput;
    options:
      | {
          readonly sourceId?: string;
          readonly expectedRevision?: number;
          readonly useSample?: boolean;
        }
      | undefined;
    deferred: Deferred<Source>;
  }>;
  readonly brandGets: Array<{ workspaceId: string; deferred: Deferred<BrandKit> }>;
  readonly brandSaves: Array<{
    workspaceId: string;
    input: BrandKitInput;
    options: { readonly expectedRevision: number };
    deferred: Deferred<BrandKit>;
  }>;
  readonly settingsGets: Array<{ workspaceId: string; deferred: Deferred<WorkspaceSettings> }>;
  readonly settingsSaves: Array<{
    workspaceId: string;
    input: WorkspaceSettingsInput;
    options: { readonly expectedRevision: number };
    deferred: Deferred<WorkspaceSettings>;
  }>;
  readonly resets: Array<{
    workspaceId: string;
    options: {
      readonly expectedBrandRevision: number;
      readonly expectedSettingsRevision: number;
    };
    deferred: Deferred<{
      readonly brandKit: BrandKit;
      readonly settings: WorkspaceSettings;
    }>;
  }>;
  readonly draftGets: Array<{ workspaceId: string; deferred: Deferred<StoryboardDraft[]> }>;
  readonly stateGets: Array<{ workspaceId: string; deferred: Deferred<ComposerState> }>;
  readonly creates: Array<{
    workspaceId: string;
    input: CreateStoryboardDraftRequest;
    deferred: Deferred<CreateStoryboardDraftResponse>;
  }>;
  readonly reapplies: Array<{
    workspaceId: string;
    options: { readonly draftId: string; readonly expectedRevision: number };
    deferred: Deferred<StoryboardDraft>;
  }>;
}

function createControlledWrites(): ControlledWrites {
  const sourceGets: ControlledWrites["sourceGets"] = [];
  const sourceSaves: ControlledWrites["sourceSaves"] = [];
  const brandGets: ControlledWrites["brandGets"] = [];
  const brandSaves: ControlledWrites["brandSaves"] = [];
  const settingsGets: ControlledWrites["settingsGets"] = [];
  const settingsSaves: ControlledWrites["settingsSaves"] = [];
  const resets: ControlledWrites["resets"] = [];
  const draftGets: ControlledWrites["draftGets"] = [];
  const stateGets: ControlledWrites["stateGets"] = [];
  const creates: ControlledWrites["creates"] = [];
  const reapplies: ControlledWrites["reapplies"] = [];
  const client: StudioClient = {
    listSources(workspaceId) {
      const deferred = defer<Source[]>();
      sourceGets.push({ workspaceId, deferred });
      return deferred.promise;
    },
    saveSource(workspaceId, input, options) {
      const deferred = defer<Source>();
      sourceSaves.push({ workspaceId, input, options, deferred });
      return deferred.promise;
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
    listDrafts(workspaceId) {
      const deferred = defer<StoryboardDraft[]>();
      draftGets.push({ workspaceId, deferred });
      return deferred.promise;
    },
    createDraft(workspaceId, input) {
      const deferred = defer<CreateStoryboardDraftResponse>();
      creates.push({ workspaceId, input, deferred });
      return deferred.promise;
    },
    saveDraft() {
      throw new Error("Draft saves are not used in cross-navigation tests");
    },
    reapplyDraftBrand(workspaceId, options) {
      const deferred = defer<StoryboardDraft>();
      reapplies.push({ workspaceId, options, deferred });
      return deferred.promise;
    },
    getComposerState(workspaceId) {
      const deferred = defer<ComposerState>();
      stateGets.push({ workspaceId, deferred });
      return deferred.promise;
    },
    saveComposerState() {
      throw new Error("Composer state saves are not used in cross-navigation tests");
    },
    getVideoStudio() {
      throw new Error("Video methods are not used in cross-navigation tests");
    },
    saveVideoStudioState() {
      throw new Error("Video methods are not used in cross-navigation tests");
    },
    createVideoJob() {
      throw new Error("Video methods are not used in cross-navigation tests");
    },
    saveVideoArtifact() {
      throw new Error("Video methods are not used in cross-navigation tests");
    },
    getVideoArtifactContent() {
      throw new Error("Video methods are not used in cross-navigation tests");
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
  return {
    client,
    sourceGets,
    sourceSaves,
    brandGets,
    brandSaves,
    settingsGets,
    settingsSaves,
    resets,
    draftGets,
    stateGets,
    creates,
    reapplies,
  };
}

function source(overrides: Partial<Source> = {}): Source {
  return {
    id: "src_old",
    workspaceId: "growth",
    kind: "manual",
    url: null,
    title: "Old Source",
    content: "Old facts",
    provenance: "pasted",
    revision: 1,
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
    ...overrides,
  };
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
    mediaAssets: [],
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

function brandSnapshot(overrides: Partial<BrandSnapshot> = {}): BrandSnapshot {
  return {
    brandRevision: 1,
    preset: BRAND_PRESETS.theorvane.id,
    name: BRAND_PRESETS.theorvane.name,
    accent: BRAND_PRESETS.theorvane.accent,
    ink: BRAND_PRESETS.theorvane.ink,
    paper: BRAND_PRESETS.theorvane.paper,
    tone: BRAND_PRESETS.theorvane.tone,
    mediaAssets: [],
    ...overrides,
  };
}

function draft(overrides: Partial<StoryboardDraft> = {}): StoryboardDraft {
  return {
    id: "drf_test",
    workspaceId: "growth",
    sourceId: "src_old",
    sourceKind: "manual",
    sourceTitle: "Old Source",
    name: "Cross Navigation Draft",
    tone: BRAND_PRESETS.theorvane.tone,
    valuePropositions: [
      { title: "One", body: "Body one" },
      { title: "Two", body: "Body two" },
      { title: "Three", body: "Body three" },
    ],
    scenes: [
      {
        role: "hook",
        title: "Hook",
        script: "Hook script",
        caption: "Hook caption",
        durationSeconds: 3,
      },
      {
        role: "problem",
        title: "Problem",
        script: "Problem script",
        caption: "Problem caption",
        durationSeconds: 6,
      },
      {
        role: "demo",
        title: "Demo",
        script: "Demo script",
        caption: "Demo caption",
        durationSeconds: 8,
      },
      {
        role: "cta",
        title: "CTA",
        script: "CTA script",
        caption: "CTA caption",
        durationSeconds: 6,
      },
    ],
    channelCopies: {
      youtube: { title: "YouTube", caption: "YouTube caption" },
      instagram: { title: "Instagram", caption: "Instagram caption" },
      tiktok: { title: "TikTok", caption: "TikTok caption" },
    },
    captionsEnabled: true,
    brandSnapshot: brandSnapshot(),
    brandSnapshotStale: false,
    revision: 1,
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
    ...overrides,
  };
}

function composerState(activeDraftId: string | null = null): ComposerState {
  return {
    workspaceId: "growth",
    activeDraftId,
    previewFormat: "9:16",
    previewChannel: "youtube",
    selectedSceneRole: "hook",
    revision: activeDraftId === null ? 1 : 2,
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
  };
}

async function flushMicrotasks(rounds = 8): Promise<void> {
  for (let index = 0; index < rounds; index += 1) {
    await Promise.resolve();
  }
}

describe("composer cross-navigation pending write reconciliation", () => {
  it("reconciles a pending Sources save across navigation in both completion orders", async () => {
    for (const postFirst of [true, false]) {
      const controlled = createControlledWrites();
      const sourceFlow = createSourcesFlow(controlled.client, "growth");
      const sourceLoad = sourceFlow.load();
      controlled.sourceGets[0]?.deferred.resolve([source()]);
      assert.equal(await sourceLoad, true);
      assert.equal(sourceFlow.startCreate(), true);
      assert.equal(sourceFlow.updateDraft("title", "Pending Source"), true);
      assert.equal(sourceFlow.updateDraft("content", "Pending facts"), true);
      const pendingSourceSave = sourceFlow.submit();
      assert.equal(controlled.sourceSaves.length, 1);
      sourceFlow.dispose();

      const composerFlow = createComposerFlow(controlled.client, "growth");
      const composerLoad = composerFlow.load();
      assert.equal(controlled.sourceGets.length, 2);
      assert.equal(controlled.draftGets.length, 1);
      assert.equal(controlled.stateGets.length, 1);
      const newSource = source({
        id: "src_new",
        title: "Pending Source",
        content: "Pending facts",
        updatedAt: "2026-12-31T00:00:00.000Z",
      });
      const staleSource = source();

      if (postFirst) {
        controlled.sourceSaves[0]?.deferred.resolve(newSource);
        assert.equal(await pendingSourceSave, false);
        controlled.sourceGets[1]?.deferred.resolve([staleSource]);
        controlled.draftGets[0]?.deferred.resolve([]);
        controlled.stateGets[0]?.deferred.resolve(composerState());
      } else {
        controlled.sourceGets[1]?.deferred.resolve([staleSource]);
        controlled.draftGets[0]?.deferred.resolve([]);
        controlled.stateGets[0]?.deferred.resolve(composerState());
        await flushMicrotasks();
        assert.equal(composerFlow.getSnapshot().loading, true);
        assert.equal(composerFlow.getSnapshot().sources.length, 0);
        controlled.sourceSaves[0]?.deferred.resolve(newSource);
        assert.equal(await pendingSourceSave, false);
      }
      await flushMicrotasks();
      assert.equal(composerFlow.getSnapshot().loading, true);
      assert.equal(controlled.sourceGets.length, 3);
      assert.equal(controlled.draftGets.length, 2);
      assert.equal(controlled.stateGets.length, 2);
      controlled.sourceGets[2]?.deferred.resolve([staleSource, newSource]);
      controlled.draftGets[1]?.deferred.resolve([]);
      controlled.stateGets[1]?.deferred.resolve(composerState());
      assert.equal(await composerLoad, true);
      const settled = composerFlow.getSnapshot();
      assert.equal(settled.loading, false);
      assert.equal(
        settled.sources.some((item) => item.id === newSource.id),
        true,
      );
      composerFlow.dispose();
    }
  });

  it("reconciles pending Brand Kit saves and resets across navigation in both completion orders", async () => {
    for (const resetAction of [false, true]) {
      for (const postFirst of [true, false]) {
        const controlled = createControlledWrites();
        const configFlow = createWorkspaceConfigFlow(controlled.client, "growth");
        const configLoad = configFlow.load();
        controlled.brandGets[0]?.deferred.resolve(brandKit());
        controlled.settingsGets[0]?.deferred.resolve(settings());
        assert.equal(await configLoad, true);
        const pendingConfigWrite = resetAction
          ? configFlow.resetWorkspaceConfig()
          : configFlow.saveBrand();
        assert.equal(controlled.brandSaves.length + controlled.resets.length, 1);
        configFlow.dispose();

        const draftBefore = draft();
        const draftAfter = draft({ brandSnapshotStale: true, revision: 2 });
        const composerFlow = createComposerFlow(controlled.client, "growth");
        const composerLoad = composerFlow.load();
        assert.equal(controlled.sourceGets.length, 1);
        assert.equal(controlled.draftGets.length, 1);
        assert.equal(controlled.stateGets.length, 1);

        const settleConfigWrite = (): void => {
          if (resetAction) {
            controlled.resets[0]?.deferred.resolve({
              brandKit: brandKit({ revision: 2 }),
              settings: settings({ revision: 2 }),
            });
          } else {
            controlled.brandSaves[0]?.deferred.resolve(brandKit({ revision: 2 }));
          }
        };
        const resolveInitialReads = (): void => {
          controlled.sourceGets[0]?.deferred.resolve([]);
          controlled.draftGets[0]?.deferred.resolve([draftBefore]);
          controlled.stateGets[0]?.deferred.resolve(composerState(draftBefore.id));
        };

        if (postFirst) {
          settleConfigWrite();
          assert.equal(await pendingConfigWrite, false);
          resolveInitialReads();
        } else {
          resolveInitialReads();
          await flushMicrotasks();
          assert.equal(composerFlow.getSnapshot().loading, true);
          assert.equal(composerFlow.getSnapshot().activeDraft, null);
          settleConfigWrite();
          assert.equal(await pendingConfigWrite, false);
        }
        await flushMicrotasks();
        assert.equal(composerFlow.getSnapshot().loading, true);
        assert.equal(controlled.sourceGets.length, 2);
        assert.equal(controlled.draftGets.length, 2);
        assert.equal(controlled.stateGets.length, 2);
        controlled.sourceGets[1]?.deferred.resolve([]);
        controlled.draftGets[1]?.deferred.resolve([draftAfter]);
        controlled.stateGets[1]?.deferred.resolve(composerState(draftAfter.id));
        assert.equal(await composerLoad, true);
        const settled = composerFlow.getSnapshot();
        assert.equal(settled.loading, false);
        assert.equal(settled.activeDraft?.brandSnapshotStale, true);
        assert.equal(settled.activeDraft?.revision, 2);
        composerFlow.dispose();
      }
    }
  });

  it("waits for a pending Sources save before generating a draft", async () => {
    const controlled = createControlledWrites();
    const composerFlow = createComposerFlow(controlled.client, "growth");
    const composerLoad = composerFlow.load();
    controlled.sourceGets[0]?.deferred.resolve([]);
    controlled.draftGets[0]?.deferred.resolve([]);
    controlled.stateGets[0]?.deferred.resolve(composerState());
    assert.equal(await composerLoad, true);

    const sourceFlow = createSourcesFlow(controlled.client, "growth");
    const sourceLoad = sourceFlow.load();
    controlled.sourceGets[1]?.deferred.resolve([]);
    assert.equal(await sourceLoad, true);
    assert.equal(sourceFlow.startCreate(), true);
    assert.equal(sourceFlow.updateDraft("title", "New Pending Source"), true);
    assert.equal(sourceFlow.updateDraft("content", "Pending source facts"), true);
    const pendingSourceSave = sourceFlow.submit();
    assert.equal(controlled.sourceSaves.length, 1);
    sourceFlow.dispose();

    const creating = composerFlow.createDraft("src_new", "Generated Draft");
    assert.equal(composerFlow.getSnapshot().creating, true);
    await flushMicrotasks();
    assert.equal(controlled.creates.length, 0);
    const newSource = source({
      id: "src_new",
      title: "New Pending Source",
      content: "Pending source facts",
    });
    controlled.sourceSaves[0]?.deferred.resolve(newSource);
    assert.equal(await pendingSourceSave, false);
    await flushMicrotasks();
    assert.equal(controlled.creates.length, 1);
    assert.deepEqual(controlled.creates[0]?.input, {
      sourceId: "src_new",
      name: "Generated Draft",
    });
    const createdDraft = draft({ id: "drf_created", name: "Generated Draft", sourceId: "src_new" });
    controlled.creates[0]?.deferred.resolve({
      draft: createdDraft,
      composerState: composerState(createdDraft.id),
    });
    assert.equal(await creating, true);
    assert.equal(composerFlow.getSnapshot().activeDraft?.id, createdDraft.id);
    composerFlow.dispose();
  });

  it("waits for a pending Brand Kit save before reapplying a brand snapshot", async () => {
    const controlled = createControlledWrites();
    const activeDraft = draft();
    const composerFlow = createComposerFlow(controlled.client, "growth");
    const composerLoad = composerFlow.load();
    controlled.sourceGets[0]?.deferred.resolve([]);
    controlled.draftGets[0]?.deferred.resolve([activeDraft]);
    controlled.stateGets[0]?.deferred.resolve(composerState(activeDraft.id));
    assert.equal(await composerLoad, true);

    const configFlow = createWorkspaceConfigFlow(controlled.client, "growth");
    const configLoad = configFlow.load();
    controlled.brandGets[0]?.deferred.resolve(brandKit());
    controlled.settingsGets[0]?.deferred.resolve(settings());
    assert.equal(await configLoad, true);
    const pendingBrandSave = configFlow.saveBrand();
    assert.equal(controlled.brandSaves.length, 1);
    configFlow.dispose();

    const reapplying = composerFlow.reapplyBrand();
    assert.equal(composerFlow.getSnapshot().reapplyingBrand, true);
    await flushMicrotasks();
    assert.equal(controlled.reapplies.length, 0);
    controlled.brandSaves[0]?.deferred.resolve(brandKit({ revision: 2, name: "Updated Brand" }));
    assert.equal(await pendingBrandSave, false);
    await flushMicrotasks();
    assert.equal(controlled.reapplies.length, 1);
    assert.deepEqual(controlled.reapplies[0]?.options, {
      draftId: activeDraft.id,
      expectedRevision: activeDraft.revision,
    });
    const reappliedDraft = draft({
      revision: 2,
      brandSnapshot: brandSnapshot({ brandRevision: 2, name: "Updated Brand" }),
      brandSnapshotStale: false,
    });
    controlled.reapplies[0]?.deferred.resolve(reappliedDraft);
    assert.equal(await reapplying, true);
    assert.equal(composerFlow.getSnapshot().activeDraft?.brandSnapshot.brandRevision, 2);
    assert.equal(composerFlow.getSnapshot().activeDraft?.revision, 2);
    composerFlow.dispose();
  });
});
