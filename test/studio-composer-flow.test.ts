import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createComposerFlow,
  draftFormMatchesDraft,
  shouldConfirmDraftSwitch,
} from "../frontend/src/composer/composer-flow.ts";
import { type StudioClient, StudioClientError } from "../frontend/src/sources/client.ts";
import {
  BRAND_PRESETS,
  type BrandSnapshot,
  type ComposerState,
  type ComposerStateInput,
  type CreateStoryboardDraftRequest,
  type CreateStoryboardDraftResponse,
  type DeliveryFormat,
  type Source,
  type StoryboardDraft,
  type StoryboardDraftInput,
  type StoryboardScene,
  type StoryboardValueProposition,
  type StoryChannel,
  storyboardTotalDuration,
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

interface ControlledClient {
  readonly client: StudioClient;
  readonly sourceLists: Array<{ workspaceId: string; deferred: Deferred<Source[]> }>;
  readonly draftLists: Array<{ workspaceId: string; deferred: Deferred<StoryboardDraft[]> }>;
  readonly stateGets: Array<{ workspaceId: string; deferred: Deferred<ComposerState> }>;
  readonly creates: Array<{
    workspaceId: string;
    input: CreateStoryboardDraftRequest;
    deferred: Deferred<CreateStoryboardDraftResponse>;
  }>;
  readonly draftSaves: Array<{
    workspaceId: string;
    draftId: string;
    expectedRevision: number;
    input: StoryboardDraftInput;
    deferred: Deferred<StoryboardDraft>;
  }>;
  readonly reapplies: Array<{
    workspaceId: string;
    draftId: string;
    expectedRevision: number;
    deferred: Deferred<StoryboardDraft>;
  }>;
  readonly stateSaves: Array<{
    workspaceId: string;
    expectedRevision: number;
    input: ComposerStateInput;
    deferred: Deferred<ComposerState>;
  }>;
}

function createControlledClient(): ControlledClient {
  const sourceLists: ControlledClient["sourceLists"] = [];
  const draftLists: ControlledClient["draftLists"] = [];
  const stateGets: ControlledClient["stateGets"] = [];
  const creates: ControlledClient["creates"] = [];
  const draftSaves: ControlledClient["draftSaves"] = [];
  const reapplies: ControlledClient["reapplies"] = [];
  const stateSaves: ControlledClient["stateSaves"] = [];
  const client: StudioClient = {
    listSources(workspaceId) {
      const deferred = defer<Source[]>();
      sourceLists.push({ workspaceId, deferred });
      return deferred.promise;
    },
    saveSource() {
      throw new Error("Source methods are not used in composer flow tests");
    },
    getBrandKit() {
      throw new Error("Brand kit methods are not used in composer flow tests");
    },
    saveBrandKit() {
      throw new Error("Brand kit methods are not used in composer flow tests");
    },
    getSettings() {
      throw new Error("Settings methods are not used in composer flow tests");
    },
    saveSettings() {
      throw new Error("Settings methods are not used in composer flow tests");
    },
    resetWorkspaceConfig() {
      throw new Error("Reset methods are not used in composer flow tests");
    },
    listDrafts(workspaceId) {
      const deferred = defer<StoryboardDraft[]>();
      draftLists.push({ workspaceId, deferred });
      return deferred.promise;
    },
    createDraft(workspaceId, input) {
      const deferred = defer<CreateStoryboardDraftResponse>();
      creates.push({ workspaceId, input, deferred });
      return deferred.promise;
    },
    saveDraft(workspaceId, input, options) {
      const deferred = defer<StoryboardDraft>();
      draftSaves.push({
        workspaceId,
        draftId: options.draftId,
        expectedRevision: options.expectedRevision,
        input,
        deferred,
      });
      return deferred.promise;
    },
    reapplyDraftBrand(workspaceId, options) {
      const deferred = defer<StoryboardDraft>();
      reapplies.push({
        workspaceId,
        draftId: options.draftId,
        expectedRevision: options.expectedRevision,
        deferred,
      });
      return deferred.promise;
    },
    getComposerState(workspaceId) {
      const deferred = defer<ComposerState>();
      stateGets.push({ workspaceId, deferred });
      return deferred.promise;
    },
    saveComposerState(workspaceId, input, options) {
      const deferred = defer<ComposerState>();
      stateSaves.push({
        workspaceId,
        expectedRevision: options.expectedRevision,
        input,
        deferred,
      });
      return deferred.promise;
    },
    getVideoStudio() {
      throw new Error("Video methods are not used in composer flow tests");
    },
    saveVideoStudioState() {
      throw new Error("Video methods are not used in composer flow tests");
    },
    createVideoJob() {
      throw new Error("Video methods are not used in composer flow tests");
    },
    saveVideoArtifact() {
      throw new Error("Video methods are not used in composer flow tests");
    },
    getVideoArtifactContent() {
      throw new Error("Video methods are not used in composer flow tests");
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
    sourceLists,
    draftLists,
    stateGets,
    creates,
    draftSaves,
    reapplies,
    stateSaves,
  };
}

function source(overrides: Partial<Source> = {}): Source {
  return {
    id: "src_seed_manual",
    workspaceId: "growth",
    kind: "manual",
    url: null,
    title: "Seed Manual",
    content: "Seed facts for the storyboard.",
    provenance: "demo-seed",
    revision: 1,
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
    ...overrides,
  };
}

function brandSnapshot(overrides: Partial<BrandSnapshot> = {}): BrandSnapshot {
  return {
    brandRevision: 1,
    preset: "theorvane",
    name: "Theorvane",
    accent: BRAND_PRESETS.theorvane.accent,
    ink: BRAND_PRESETS.theorvane.ink,
    paper: BRAND_PRESETS.theorvane.paper,
    tone: BRAND_PRESETS.theorvane.tone,
    mediaAssets: [{ kind: "logo", label: "Logo", filename: "logo.svg" }],
    ...overrides,
  };
}

const valuePropositions: readonly StoryboardValueProposition[] = [
  { title: "한 소스, 네 채널", body: "소스의 사실을 네 장면으로 재구성합니다." },
  { title: "승인 전에는 비용 0원", body: "승인 뒤에만 생성을 시작합니다." },
  { title: "흔들리지 않는 브랜드", body: "팔레트와 톤을 일관되게 적용합니다." },
];

function scenes(): readonly StoryboardScene[] {
  return [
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
    { role: "cta", title: "CTA", script: "CTA script", caption: "CTA caption", durationSeconds: 6 },
  ];
}

function draft(overrides: Partial<StoryboardDraft> = {}): StoryboardDraft {
  return {
    id: "drf_test",
    workspaceId: "growth",
    sourceId: "src_seed_manual",
    sourceKind: "manual",
    sourceTitle: "Seed Manual",
    name: "Test Storyboard",
    tone: BRAND_PRESETS.theorvane.tone,
    valuePropositions,
    scenes: scenes(),
    channelCopies: {
      youtube: { title: "Story | YouTube", caption: "Story #Shorts" },
      instagram: { title: "Story | Reels", caption: "Story #Reels" },
      tiktok: { title: "Story | TikTok", caption: "Story #TikTok" },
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

function composerState(overrides: Partial<ComposerState> = {}): ComposerState {
  return {
    workspaceId: "growth",
    activeDraftId: null,
    previewFormat: "9:16",
    previewChannel: "youtube",
    selectedSceneRole: "hook",
    revision: 1,
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
    ...overrides,
  };
}

async function loadedFlow(options?: {
  sources?: Source[];
  drafts?: StoryboardDraft[];
  state?: ComposerState;
}): Promise<{
  readonly controlled: ControlledClient;
  readonly flow: ReturnType<typeof createComposerFlow>;
}> {
  const controlled = createControlledClient();
  const flow = createComposerFlow(controlled.client, "growth");
  const loading = flow.load();
  controlled.sourceLists[0]?.deferred.resolve(options?.sources ?? [source()]);
  controlled.draftLists[0]?.deferred.resolve(options?.drafts ?? []);
  controlled.stateGets[0]?.deferred.resolve(options?.state ?? composerState());
  assert.equal(await loading, true);
  return { controlled, flow };
}

async function flushMicrotasks(rounds = 8): Promise<void> {
  for (let index = 0; index < rounds; index += 1) {
    await Promise.resolve();
  }
}

describe("composer flow async coordination", () => {
  it("loads, creates, edits scenes/order/duration/copy, saves, reapplies, and persists selections", async () => {
    const controlled = createControlledClient();
    const flow = createComposerFlow(controlled.client, "growth");
    const loading = flow.load();
    assert.equal(flow.getSnapshot().loading, true);
    assert.equal(flow.updateDraftName("Blocked"), false);
    assert.equal(await flow.createDraft("src_seed_manual", "Blocked"), false);
    controlled.sourceLists[0]?.deferred.resolve([source()]);
    controlled.draftLists[0]?.deferred.resolve([]);
    controlled.stateGets[0]?.deferred.resolve(composerState());
    assert.equal(await loading, true);
    assert.equal(flow.getSnapshot().sources.length, 1);
    assert.equal(flow.getSnapshot().activeDraft, null);

    const createdDraft = draft({ name: "New Storyboard" });
    const creating = flow.createDraft("src_seed_manual", "  New Storyboard  ");
    assert.equal(flow.getSnapshot().creating, true);
    assert.equal(flow.getSnapshot().sources.length, 1);
    assert.deepEqual(controlled.creates[0]?.input, {
      sourceId: "src_seed_manual",
      name: "New Storyboard",
    });
    controlled.creates[0]?.deferred.resolve({
      draft: createdDraft,
      composerState: composerState({ activeDraftId: createdDraft.id, revision: 2 }),
    });
    assert.equal(await creating, true);
    const afterCreate = flow.getSnapshot();
    assert.equal(afterCreate.creating, false);
    assert.equal(afterCreate.activeDraft?.id, createdDraft.id);
    assert.equal(afterCreate.draftForm?.name, "New Storyboard");
    assert.equal(afterCreate.composerState?.activeDraftId, createdDraft.id);
    assert.equal(afterCreate.draftNotice, "스토리보드를 만들었습니다.");

    assert.equal(flow.updateDraftName("Edited Storyboard"), true);
    assert.equal(flow.updateDraftTone("친근하고 명확한 설명형"), true);
    assert.equal(flow.updateCaptionsEnabled(false), true);
    assert.equal(flow.updateScene("hook", { title: "Edited Hook", script: "Edited script" }), true);
    assert.equal(flow.updateScene("hook", { durationSeconds: 4 }), true);
    assert.equal(flow.updateChannelCopy("youtube", { title: "Edited YouTube" }), true);
    assert.equal(flow.moveScene("cta", -1), true);
    const editedForm = flow.getSnapshot().draftForm;
    assert.ok(editedForm);
    if (editedForm === null) return;
    assert.deepEqual(
      editedForm.scenes.map((item) => item.role),
      ["hook", "problem", "cta", "demo"],
    );
    assert.equal(storyboardTotalDuration(editedForm.scenes), 24);
    assert.equal(editedForm.scenes[0]?.title, "Edited Hook");
    assert.equal(editedForm.channelCopies.youtube.title, "Edited YouTube");

    const saving = flow.saveDraft();
    assert.equal(flow.getSnapshot().savingDraft, true);
    assert.equal(controlled.draftSaves[0]?.draftId, createdDraft.id);
    assert.equal(controlled.draftSaves[0]?.expectedRevision, 1);
    assert.deepEqual(
      controlled.draftSaves[0]?.input.scenes.map((item) => item.role),
      ["hook", "problem", "cta", "demo"],
    );
    const savedDraft = draft({ ...editedForm, id: createdDraft.id, revision: 2 });
    controlled.draftSaves[0]?.deferred.resolve(savedDraft);
    assert.equal(await saving, true);
    assert.equal(flow.getSnapshot().activeDraft?.revision, 2);
    assert.equal(flow.getSnapshot().draftForm?.name, "Edited Storyboard");
    assert.equal(flow.getSnapshot().draftNotice, "스토리보드를 저장했습니다.");

    const reapplying = flow.reapplyBrand();
    assert.equal(flow.getSnapshot().reapplyingBrand, true);
    assert.equal(controlled.reapplies[0]?.expectedRevision, 2);
    const reapplied = draft({
      ...editedForm,
      id: createdDraft.id,
      revision: 3,
      brandSnapshot: brandSnapshot({ brandRevision: 2, name: "New Brand" }),
      brandSnapshotStale: false,
    });
    controlled.reapplies[0]?.deferred.resolve(reapplied);
    assert.equal(await reapplying, true);
    assert.equal(flow.getSnapshot().activeDraft?.brandSnapshot.brandRevision, 2);
    assert.equal(flow.getSnapshot().draftForm?.name, "Edited Storyboard");
    assert.equal(flow.getSnapshot().draftNotice, "최신 브랜드 스냅샷을 재적용했습니다.");

    const selectingFormat = flow.selectPreviewFormat("4:5");
    assert.equal(flow.getSnapshot().pendingSelection?.previewFormat, "4:5");
    assert.deepEqual(controlled.stateSaves[0]?.input, {
      activeDraftId: createdDraft.id,
      previewFormat: "4:5",
      previewChannel: "youtube",
      selectedSceneRole: "hook",
    });
    assert.equal(controlled.stateSaves[0]?.expectedRevision, 2);
    controlled.stateSaves[0]?.deferred.resolve(
      composerState({
        activeDraftId: createdDraft.id,
        previewFormat: "4:5",
        previewChannel: "youtube",
        selectedSceneRole: "hook",
        revision: 3,
      }),
    );
    assert.equal(await selectingFormat, true);
    assert.equal(flow.getSnapshot().composerState?.previewFormat, "4:5");
    assert.equal(flow.getSnapshot().stateNotice, "컴포저 선택 상태를 저장했습니다.");

    const selectingChannel = flow.selectPreviewChannel("tiktok");
    controlled.stateSaves[1]?.deferred.resolve(
      composerState({
        activeDraftId: createdDraft.id,
        previewFormat: "4:5",
        previewChannel: "tiktok",
        selectedSceneRole: "hook",
        revision: 4,
      }),
    );
    assert.equal(await selectingChannel, true);
    const selectingScene = flow.selectSceneRole("cta");
    controlled.stateSaves[2]?.deferred.resolve(
      composerState({
        activeDraftId: createdDraft.id,
        previewFormat: "4:5",
        previewChannel: "tiktok",
        selectedSceneRole: "cta",
        revision: 5,
      }),
    );
    assert.equal(await selectingScene, true);
    assert.equal(flow.getSnapshot().composerState?.selectedSceneRole, "cta");
    assert.equal(await flow.selectPreviewChannel("tiktok"), true);
    assert.equal(controlled.stateSaves.length, 3);
  });

  it("keeps draft edits and conflict feedback until draft reload succeeds, then restores fresh data", async () => {
    const active = draft({ revision: 2, name: "Server Draft" });
    const { controlled, flow } = await loadedFlow({
      drafts: [active],
      state: composerState({ activeDraftId: active.id, revision: 2 }),
    });
    assert.equal(flow.updateDraftName("Local Dirty Draft"), true);
    const saving = flow.saveDraft();
    controlled.draftSaves[0]?.deferred.reject(
      new StudioClientError("conflict", "Draft changed elsewhere"),
    );
    assert.equal(await saving, false);
    const conflict = flow.getSnapshot();
    assert.equal(conflict.draftProblem?.code, "conflict");
    assert.equal(conflict.draftForm?.name, "Local Dirty Draft");
    assert.equal(conflict.activeDraft?.name, "Server Draft");

    const reload = flow.reloadDraftAfterConflict();
    assert.equal(flow.getSnapshot().draftReloading, true);
    assert.equal(flow.getSnapshot().draftForm?.name, "Local Dirty Draft");
    controlled.draftLists[1]?.deferred.reject(new StudioClientError("unavailable", "Offline"));
    assert.equal(await reload, false);
    const failedReload = flow.getSnapshot();
    assert.equal(failedReload.draftReloading, false);
    assert.equal(failedReload.draftProblem?.code, "conflict");
    assert.equal(failedReload.draftReloadProblem?.title, "최신 스토리보드를 불러오지 못했습니다.");
    assert.equal(failedReload.draftForm?.name, "Local Dirty Draft");

    const retry = flow.reloadDraftAfterConflict();
    const externalDraft = draft({
      revision: 2,
      name: "Externally Changed Draft",
      brandSnapshotStale: true,
    });
    controlled.draftLists[2]?.deferred.resolve([externalDraft]);
    assert.equal(await retry, true);
    const recovered = flow.getSnapshot();
    assert.equal(recovered.draftProblem, null);
    assert.equal(recovered.draftReloadProblem, null);
    assert.equal(recovered.activeDraft?.name, "Externally Changed Draft");
    assert.equal(recovered.draftForm?.name, "Externally Changed Draft");
    assert.equal(recovered.activeDraft?.brandSnapshotStale, true);
    assert.equal(recovered.draftNotice, "최신 스토리보드를 불러왔습니다. 다시 편집해 주세요.");
  });

  it("locks competing choices and keeps edits until a draft switch commits", async () => {
    const active = draft();
    const other = draft({ id: "other-draft", name: "Other draft" });
    const initial = composerState({ activeDraftId: active.id });
    const { controlled, flow } = await loadedFlow({ drafts: [active, other], state: initial });
    flow.updateDraftName("Local edit");
    const preview = flow.selectPreviewFormat("16:9");
    assert.equal(await flow.selectDraft(other.id), false);
    assert.equal(await flow.selectSceneRole("demo"), false);
    assert.equal(await flow.selectPreviewChannel("instagram"), false);
    assert.equal(controlled.stateSaves.length, 1);
    const saved = { ...initial, previewFormat: "16:9" as const, revision: 2 };
    controlled.stateSaves[0]?.deferred.resolve(saved);
    assert.equal(await preview, true);
    const switching = flow.selectDraft(other.id);
    assert.equal(controlled.stateSaves[1]?.expectedRevision, 2);
    assert.equal(flow.getSnapshot().pendingSelection?.activeDraftId, other.id);
    assert.equal(flow.getSnapshot().draftForm?.name, "Local edit");
    assert.equal(flow.getSnapshot().draftFormBaseRevision, active.revision);
    controlled.stateSaves[1]?.deferred.resolve({ ...saved, activeDraftId: other.id, revision: 3 });
    assert.equal(await switching, true);
    assert.equal(flow.getSnapshot().pendingSelection, null);
    assert.equal(flow.getSnapshot().draftForm?.name, other.name);
    assert.equal(flow.getSnapshot().composerState?.previewFormat, "16:9");
  });

  it("keeps selection state conflict feedback until composer state reload succeeds", async () => {
    const active = draft();
    const { controlled, flow } = await loadedFlow({
      drafts: [active],
      state: composerState({ activeDraftId: active.id, revision: 2 }),
    });
    const selecting = flow.selectPreviewFormat("16:9");
    controlled.stateSaves[0]?.deferred.reject(
      new StudioClientError("conflict", "Composer state changed elsewhere"),
    );
    assert.equal(await selecting, false);
    assert.equal(flow.getSnapshot().pendingSelection, null);
    assert.equal(flow.getSnapshot().stateProblem?.code, "conflict");
    assert.equal(flow.getSnapshot().composerState?.previewFormat, "9:16");

    const reload = flow.reloadStateAfterConflict();
    assert.equal(flow.getSnapshot().stateReloading, true);
    controlled.draftLists[1]?.deferred.reject(new StudioClientError("unavailable", "Offline"));
    controlled.stateGets[1]?.deferred.reject(new StudioClientError("unavailable", "Offline"));
    assert.equal(await reload, false);
    assert.equal(
      flow.getSnapshot().stateReloadProblem?.title,
      "최신 컴포저 상태를 불러오지 못했습니다.",
    );
    assert.equal(flow.getSnapshot().stateProblem?.code, "conflict");

    const retry = flow.reloadStateAfterConflict();
    controlled.draftLists[2]?.deferred.resolve([active]);
    controlled.stateGets[2]?.deferred.resolve(
      composerState({
        activeDraftId: active.id,
        previewFormat: "16:9",
        previewChannel: "instagram",
        selectedSceneRole: "demo",
        revision: 3,
      }),
    );
    assert.equal(await retry, true);
    const recovered = flow.getSnapshot();
    assert.equal(recovered.stateProblem, null);
    assert.equal(recovered.stateReloadProblem, null);
    assert.equal(recovered.composerState?.previewFormat, "16:9");
    assert.equal(recovered.composerState?.previewChannel, "instagram");
    assert.equal(recovered.composerState?.selectedSceneRole, "demo");
    assert.equal(recovered.stateNotice, "최신 컴포저 상태를 불러왔습니다. 다시 선택해 주세요.");
  });

  it("refreshes drafts and selection together on conflict reload and retains local edits when recovery fails", async () => {
    const active = draft({ name: "Existing Draft", revision: 2 });
    const createdElsewhere = draft({
      id: "drf_new",
      name: "Created In Another Session",
      revision: 1,
    });
    const { controlled, flow } = await loadedFlow({
      drafts: [active],
      state: composerState({ activeDraftId: active.id, revision: 2 }),
    });
    assert.equal(flow.updateDraftName("Local Unsaved Draft"), true);
    const selecting = flow.selectPreviewFormat("4:5");
    controlled.stateSaves[0]?.deferred.reject(
      new StudioClientError("conflict", "Composer state changed elsewhere"),
    );
    assert.equal(await selecting, false);
    assert.equal(flow.getSnapshot().stateProblem?.code, "conflict");

    const failedReload = flow.reloadStateAfterConflict();
    controlled.draftLists[1]?.deferred.reject(new StudioClientError("unavailable", "Offline"));
    controlled.stateGets[1]?.deferred.reject(new StudioClientError("unavailable", "Offline"));
    assert.equal(await failedReload, false);
    const failed = flow.getSnapshot();
    assert.equal(failed.activeDraft?.id, active.id);
    assert.equal(failed.draftForm?.name, "Local Unsaved Draft");
    assert.deepEqual(
      failed.drafts.map((item) => item.id),
      [active.id],
    );
    assert.equal(failed.stateProblem?.code, "conflict");
    assert.equal(failed.stateReloadProblem?.title, "최신 컴포저 상태를 불러오지 못했습니다.");

    const retryReload = flow.reloadStateAfterConflict();
    controlled.draftLists[2]?.deferred.resolve([active, createdElsewhere]);
    controlled.stateGets[2]?.deferred.resolve(
      composerState({
        activeDraftId: createdElsewhere.id,
        previewFormat: "1:1",
        previewChannel: "tiktok",
        selectedSceneRole: "cta",
        revision: 4,
      }),
    );
    assert.equal(await retryReload, true);
    const recovered = flow.getSnapshot();
    assert.equal(recovered.stateProblem, null);
    assert.equal(recovered.stateReloadProblem, null);
    assert.deepEqual(
      recovered.drafts.map((item) => item.id).sort(),
      [active.id, createdElsewhere.id].sort(),
    );
    assert.equal(recovered.composerState?.activeDraftId, createdElsewhere.id);
    assert.equal(recovered.activeDraft?.id, createdElsewhere.id);
    assert.equal(recovered.activeDraft?.name, "Created In Another Session");
    assert.equal(recovered.draftForm?.name, "Created In Another Session");
    assert.equal(recovered.composerState?.previewFormat, "1:1");
    assert.equal(recovered.composerState?.previewChannel, "tiktok");
    assert.equal(recovered.composerState?.selectedSceneRole, "cta");
  });

  it("pairs a refreshed clean form with the fresh revision after a selection 409 on the same draft id", async () => {
    const original = draft({ name: "Shared Draft", revision: 1 });
    const { controlled, flow } = await loadedFlow({
      drafts: [original],
      state: composerState({ activeDraftId: original.id, revision: 2 }),
    });
    const selecting = flow.selectPreviewFormat("16:9");
    controlled.stateSaves[0]?.deferred.reject(
      new StudioClientError("conflict", "Composer state changed elsewhere"),
    );
    assert.equal(await selecting, false);
    assert.equal(flow.getSnapshot().stateProblem?.code, "conflict");

    const fresh = draft({
      id: original.id,
      name: "Shared Draft",
      revision: 2,
      scenes: original.scenes.map((scene) =>
        scene.role === "demo" ? { ...scene, title: "THEIR EDIT" } : scene,
      ),
    });
    const reload = flow.reloadStateAfterConflict();
    controlled.draftLists[1]?.deferred.resolve([fresh]);
    controlled.stateGets[1]?.deferred.resolve(
      composerState({
        activeDraftId: fresh.id,
        previewFormat: "4:5",
        previewChannel: "youtube",
        selectedSceneRole: "hook",
        revision: 3,
      }),
    );
    assert.equal(await reload, true);
    const refreshed = flow.getSnapshot();
    assert.equal(refreshed.activeDraft?.revision, 2);
    assert.equal(refreshed.draftFormBaseRevision, 2);
    assert.equal(
      refreshed.draftForm?.scenes.find((scene) => scene.role === "demo")?.title,
      "THEIR EDIT",
    );
    assert.equal(refreshed.draftProblem, null);
    assert.equal(refreshed.stateProblem, null);

    assert.equal(flow.updateDraftName("Only Name Changed"), true);
    const saving = flow.saveDraft();
    assert.equal(controlled.draftSaves[0]?.expectedRevision, 2);
    const sent = controlled.draftSaves[0]?.input;
    assert.ok(sent);
    if (sent === undefined) return;
    assert.equal(sent.name, "Only Name Changed");
    assert.equal(sent.scenes.find((scene) => scene.role === "demo")?.title, "THEIR EDIT");
    controlled.draftSaves[0]?.deferred.resolve(draft({ ...sent, id: original.id, revision: 3 }));
    assert.equal(await saving, true);
    assert.equal(flow.getSnapshot().activeDraft?.revision, 3);
    assert.equal(flow.getSnapshot().draftFormBaseRevision, 3);
  });

  it("keeps dirty form values paired with their original revision after a selection 409 and surfaces conflict before overwrite", async () => {
    const original = draft({ name: "Shared Draft", revision: 1 });
    const { controlled, flow } = await loadedFlow({
      drafts: [original],
      state: composerState({ activeDraftId: original.id, revision: 2 }),
    });
    assert.equal(flow.updateDraftName("Local Dirty Name"), true);
    const selecting = flow.selectPreviewFormat("16:9");
    controlled.stateSaves[0]?.deferred.reject(
      new StudioClientError("conflict", "Composer state changed elsewhere"),
    );
    assert.equal(await selecting, false);
    assert.equal(flow.getSnapshot().stateProblem?.code, "conflict");

    const fresh = draft({
      id: original.id,
      name: "Shared Draft",
      revision: 2,
      scenes: original.scenes.map((scene) =>
        scene.role === "demo" ? { ...scene, title: "THEIR EDIT" } : scene,
      ),
    });
    const reload = flow.reloadStateAfterConflict();
    controlled.draftLists[1]?.deferred.resolve([fresh]);
    controlled.stateGets[1]?.deferred.resolve(
      composerState({
        activeDraftId: fresh.id,
        previewFormat: "4:5",
        previewChannel: "youtube",
        selectedSceneRole: "hook",
        revision: 3,
      }),
    );
    assert.equal(await reload, true);
    const reconciled = flow.getSnapshot();
    assert.equal(reconciled.stateProblem, null);
    assert.equal(reconciled.drafts[0]?.revision, 2);
    assert.equal(reconciled.activeDraft?.revision, 1);
    assert.equal(reconciled.draftFormBaseRevision, 1);
    assert.equal(reconciled.draftForm?.name, "Local Dirty Name");
    assert.equal(reconciled.draftProblem?.code, "conflict");
    assert.ok(reconciled.draftProblem?.detail.includes("이전 revision"));

    const saving = flow.saveDraft();
    assert.equal(controlled.draftSaves[0]?.expectedRevision, 1);
    const sent = controlled.draftSaves[0]?.input;
    assert.ok(sent);
    if (sent === undefined) return;
    assert.equal(sent.name, "Local Dirty Name");
    assert.equal(sent.scenes.find((scene) => scene.role === "demo")?.title, "Demo");
    controlled.draftSaves[0]?.deferred.reject(
      new StudioClientError("conflict", "Draft changed elsewhere"),
    );
    assert.equal(await saving, false);
    assert.equal(flow.getSnapshot().draftProblem?.code, "conflict");
    assert.equal(flow.getSnapshot().draftForm?.name, "Local Dirty Name");

    const draftReload = flow.reloadDraftAfterConflict();
    controlled.draftLists[2]?.deferred.resolve([fresh]);
    assert.equal(await draftReload, true);
    const finalState = flow.getSnapshot();
    assert.equal(finalState.draftProblem, null);
    assert.equal(finalState.activeDraft?.revision, 2);
    assert.equal(finalState.draftFormBaseRevision, 2);
    assert.equal(finalState.draftForm?.name, "Shared Draft");
    assert.equal(
      finalState.draftForm?.scenes.find((scene) => scene.role === "demo")?.title,
      "THEIR EDIT",
    );
  });

  it("refreshes stale brand metadata on a dirty form after a selection 409 without advancing its base revision", async () => {
    const original = draft({ name: "Brand Draft", revision: 1, brandSnapshotStale: false });
    const { controlled, flow } = await loadedFlow({
      drafts: [original],
      state: composerState({ activeDraftId: original.id, revision: 2 }),
    });
    assert.equal(flow.updateDraftName("Local Brand Edit"), true);
    assert.equal(flow.updateScene("demo", { title: "Local Demo Edit" }), true);

    const selecting = flow.selectPreviewFormat("16:9");
    controlled.stateSaves[0]?.deferred.reject(
      new StudioClientError("conflict", "Composer state changed elsewhere"),
    );
    assert.equal(await selecting, false);
    assert.equal(flow.getSnapshot().stateProblem?.code, "conflict");

    const brandOnlyFresh = draft({
      id: original.id,
      name: original.name,
      revision: 1,
      brandSnapshotStale: true,
    });
    const reload = flow.reloadStateAfterConflict();
    controlled.draftLists[1]?.deferred.resolve([brandOnlyFresh]);
    controlled.stateGets[1]?.deferred.resolve(
      composerState({
        activeDraftId: original.id,
        previewFormat: "4:5",
        previewChannel: "instagram",
        selectedSceneRole: "demo",
        revision: 4,
      }),
    );
    assert.equal(await reload, true);
    const refreshed = flow.getSnapshot();
    assert.equal(refreshed.stateProblem, null);
    assert.equal(refreshed.draftProblem, null);
    assert.equal(refreshed.activeDraft?.id, original.id);
    assert.equal(refreshed.activeDraft?.revision, 1);
    assert.equal(refreshed.activeDraft?.brandSnapshotStale, true);
    assert.equal(refreshed.activeDraft?.brandSnapshot.brandRevision, 1);
    assert.equal(refreshed.draftFormBaseRevision, 1);
    assert.equal(refreshed.draftForm?.name, "Local Brand Edit");
    assert.equal(
      refreshed.draftForm?.scenes.find((scene) => scene.role === "demo")?.title,
      "Local Demo Edit",
    );
    assert.equal(refreshed.drafts[0]?.brandSnapshotStale, true);
    assert.equal(refreshed.composerState?.previewFormat, "4:5");
    assert.equal(refreshed.composerState?.previewChannel, "instagram");
    assert.equal(refreshed.composerState?.selectedSceneRole, "demo");

    const saving = flow.saveDraft();
    assert.equal(controlled.draftSaves[0]?.expectedRevision, 1);
    assert.equal(controlled.draftSaves[0]?.input.name, "Local Brand Edit");
    assert.equal(
      controlled.draftSaves[0]?.input.scenes.find((scene) => scene.role === "demo")?.title,
      "Local Demo Edit",
    );
    controlled.draftSaves[0]?.deferred.reject(
      new StudioClientError("conflict", "Draft changed elsewhere"),
    );
    assert.equal(await saving, false);
    assert.equal(flow.getSnapshot().draftProblem?.code, "conflict");
    assert.equal(flow.getSnapshot().draftFormBaseRevision, 1);
    assert.equal(flow.getSnapshot().draftForm?.name, "Local Brand Edit");

    const reapplying = flow.reapplyBrand();
    assert.equal(controlled.reapplies[0]?.expectedRevision, 1);
    controlled.reapplies[0]?.deferred.reject(
      new StudioClientError("conflict", "Draft changed elsewhere"),
    );
    assert.equal(await reapplying, false);
    assert.equal(flow.getSnapshot().draftProblem?.code, "conflict");
    assert.equal(flow.getSnapshot().draftFormBaseRevision, 1);
    assert.equal(flow.getSnapshot().draftForm?.name, "Local Brand Edit");
  });

  it("loads empty Launch state and reports create/load failures for retry", async () => {
    const controlled = createControlledClient();
    const flow = createComposerFlow(controlled.client, "launch");
    const loading = flow.load();
    controlled.sourceLists[0]?.deferred.resolve([]);
    controlled.draftLists[0]?.deferred.resolve([]);
    controlled.stateGets[0]?.deferred.resolve(composerState({ workspaceId: "launch" }));
    assert.equal(await loading, true);
    assert.deepEqual(flow.getSnapshot().sources, []);
    assert.deepEqual(flow.getSnapshot().drafts, []);
    assert.equal(flow.getSnapshot().activeDraft, null);
    const creating = flow.createDraft("src_missing", "Launch Story");
    assert.equal(flow.getSnapshot().creating, true);
    assert.equal(controlled.creates.length, 1);
    controlled.creates[0]?.deferred.reject(new StudioClientError("invalid", "Missing source"));
    assert.equal(await creating, false);
    assert.equal(flow.getSnapshot().draftProblem?.code, "invalid");

    const failing = createComposerFlow(controlled.client, "growth");
    const failedLoad = failing.load();
    controlled.sourceLists[1]?.deferred.reject(new StudioClientError("unavailable", "Offline"));
    controlled.draftLists[1]?.deferred.reject(new StudioClientError("unavailable", "Offline"));
    controlled.stateGets[1]?.deferred.reject(new StudioClientError("unavailable", "Offline"));
    assert.equal(await failedLoad, false);
    assert.equal(failing.getSnapshot().loading, false);
    assert.equal(failing.getSnapshot().loadProblem?.code, "unavailable");

    const retry = failing.load();
    controlled.sourceLists[2]?.deferred.resolve([source()]);
    controlled.draftLists[2]?.deferred.resolve([draft()]);
    controlled.stateGets[2]?.deferred.resolve(
      composerState({ activeDraftId: "drf_test", revision: 2 }),
    );
    assert.equal(await retry, true);
    assert.equal(failing.getSnapshot().loadProblem, null);
    assert.equal(failing.getSnapshot().activeDraft?.id, "drf_test");
  });

  it("reconciles a pending draft save across Growth to Launch to Growth remounts", async () => {
    const active = draft({ name: "Before Save" });
    const controlled = createControlledClient();
    const growth = createComposerFlow(controlled.client, "growth");
    const growthLoad = growth.load();
    controlled.sourceLists[0]?.deferred.resolve([source()]);
    controlled.draftLists[0]?.deferred.resolve([active]);
    controlled.stateGets[0]?.deferred.resolve(
      composerState({ activeDraftId: active.id, revision: 2 }),
    );
    assert.equal(await growthLoad, true);
    assert.equal(growth.updateDraftName("Cross Remount Draft"), true);
    const pendingSave = growth.saveDraft();
    assert.equal(controlled.draftSaves.length, 1);
    growth.dispose();

    const launch = createComposerFlow(controlled.client, "launch");
    const launchLoad = launch.load();
    controlled.sourceLists[1]?.deferred.resolve([]);
    controlled.draftLists[1]?.deferred.resolve([]);
    controlled.stateGets[1]?.deferred.resolve(composerState({ workspaceId: "launch" }));
    assert.equal(await launchLoad, true);
    assert.equal(launch.getSnapshot().activeDraft, null);
    launch.dispose();

    const returning = createComposerFlow(controlled.client, "growth");
    const returningLoad = returning.load();
    assert.equal(controlled.sourceLists.length, 3);
    assert.equal(controlled.draftLists.length, 3);
    assert.equal(controlled.stateGets.length, 3);
    controlled.sourceLists[2]?.deferred.resolve([source()]);
    controlled.draftLists[2]?.deferred.resolve([active]);
    controlled.stateGets[2]?.deferred.resolve(
      composerState({ activeDraftId: active.id, revision: 2 }),
    );
    await flushMicrotasks();
    assert.equal(returning.getSnapshot().loading, true);
    assert.equal(returning.getSnapshot().drafts.length, 0);
    assert.equal(returning.updateDraftName("Blocked"), false);

    const saved = draft({ name: "Cross Remount Draft", revision: 2 });
    controlled.draftSaves[0]?.deferred.resolve(saved);
    assert.equal(await pendingSave, false);
    await flushMicrotasks();
    assert.equal(controlled.sourceLists.length, 4);
    assert.equal(controlled.draftLists.length, 4);
    assert.equal(controlled.stateGets.length, 4);
    controlled.sourceLists[3]?.deferred.resolve([source()]);
    controlled.draftLists[3]?.deferred.resolve([saved]);
    controlled.stateGets[3]?.deferred.resolve(
      composerState({ activeDraftId: active.id, revision: 2 }),
    );
    assert.equal(await returningLoad, true);
    const settled = returning.getSnapshot();
    assert.equal(settled.loading, false);
    assert.equal(settled.activeDraft?.name, "Cross Remount Draft");
    assert.equal(settled.draftForm?.name, "Cross Remount Draft");
    assert.equal(returning.updateDraftName("Ready"), true);

    const persisted = createComposerFlow(controlled.client, "launch");
    const persistedLoad = persisted.load();
    persisted.dispose();
    controlled.sourceLists[4]?.deferred.resolve([]);
    controlled.draftLists[4]?.deferred.resolve([]);
    controlled.stateGets[4]?.deferred.resolve(composerState({ workspaceId: "launch" }));
    assert.equal(await persistedLoad, false);
    assert.equal(persisted.getSnapshot().loading, true);
    assert.equal(persisted.getSnapshot().drafts.length, 0);
  });

  it("reconciles a pending composer state selection across remounts", async () => {
    const active = draft();
    const controlled = createControlledClient();
    const growth = createComposerFlow(controlled.client, "growth");
    const growthLoad = growth.load();
    controlled.sourceLists[0]?.deferred.resolve([source()]);
    controlled.draftLists[0]?.deferred.resolve([active]);
    controlled.stateGets[0]?.deferred.resolve(
      composerState({ activeDraftId: active.id, revision: 2 }),
    );
    assert.equal(await growthLoad, true);
    const pendingSelection = growth.selectPreviewFormat("16:9");
    assert.equal(controlled.stateSaves.length, 1);
    growth.dispose();

    const returning = createComposerFlow(controlled.client, "growth");
    const returningLoad = returning.load();
    assert.equal(controlled.stateGets.length, 2);
    controlled.sourceLists[1]?.deferred.resolve([source()]);
    controlled.draftLists[1]?.deferred.resolve([active]);
    controlled.stateGets[1]?.deferred.resolve(
      composerState({ activeDraftId: active.id, revision: 2 }),
    );
    await flushMicrotasks();
    assert.equal(returning.getSnapshot().loading, true);
    assert.equal(returning.getSnapshot().composerState, null);

    controlled.stateSaves[0]?.deferred.resolve(
      composerState({
        activeDraftId: active.id,
        previewFormat: "16:9",
        revision: 3,
      }),
    );
    assert.equal(await pendingSelection, false);
    await flushMicrotasks();
    assert.equal(controlled.stateGets.length, 3);
    controlled.sourceLists[2]?.deferred.resolve([source()]);
    controlled.draftLists[2]?.deferred.resolve([active]);
    controlled.stateGets[2]?.deferred.resolve(
      composerState({
        activeDraftId: active.id,
        previewFormat: "16:9",
        revision: 3,
      }),
    );
    assert.equal(await returningLoad, true);
    const settled = returning.getSnapshot();
    assert.equal(settled.loading, false);
    assert.equal(settled.composerState?.previewFormat, "16:9");
    assert.equal(settled.activeDraft?.id, active.id);
    const format: DeliveryFormat = "4:5";
    const channel: StoryChannel = "instagram";
    const formatSelection = returning.selectPreviewFormat(format);
    assert.equal(returning.getSnapshot().pendingSelection?.previewFormat, format);
    assert.deepEqual(controlled.stateSaves[1]?.input, {
      activeDraftId: active.id,
      previewFormat: "4:5",
      previewChannel: "youtube",
      selectedSceneRole: "hook",
    });
    controlled.stateSaves[1]?.deferred.resolve(
      composerState({
        activeDraftId: active.id,
        previewFormat: "4:5",
        previewChannel: "youtube",
        revision: 4,
      }),
    );
    assert.equal(await formatSelection, true);
    const channelSelection = returning.selectPreviewChannel(channel);
    assert.deepEqual(controlled.stateSaves[2]?.input, {
      activeDraftId: active.id,
      previewFormat: "4:5",
      previewChannel: "instagram",
      selectedSceneRole: "hook",
    });
    controlled.stateSaves[2]?.deferred.resolve(
      composerState({
        activeDraftId: active.id,
        previewFormat: "4:5",
        previewChannel: "instagram",
        revision: 5,
      }),
    );
    assert.equal(await channelSelection, true);
    assert.equal(returning.getSnapshot().composerState?.previewChannel, "instagram");
    assert.equal(controlled.stateSaves.length, 3);
  });

  it("confirms dirty draft switches while allowing clean switches", () => {
    const saved = draft({ id: "drf_one", name: "Saved One" });
    const cleanForm: StoryboardDraftInput = {
      name: saved.name,
      tone: saved.tone,
      scenes: saved.scenes,
      channelCopies: saved.channelCopies,
      captionsEnabled: saved.captionsEnabled,
    };
    const dirtyForm: StoryboardDraftInput = { ...cleanForm, name: "Unsaved Edit" };

    assert.equal(draftFormMatchesDraft(saved, cleanForm), true);
    assert.equal(draftFormMatchesDraft(saved, dirtyForm), false);
    assert.equal(shouldConfirmDraftSwitch(saved, cleanForm, "drf_two"), false);
    assert.equal(shouldConfirmDraftSwitch(saved, cleanForm, saved.id), false);
    assert.equal(shouldConfirmDraftSwitch(saved, dirtyForm, saved.id), false);
    assert.equal(shouldConfirmDraftSwitch(saved, dirtyForm, "drf_two"), true);
    assert.equal(shouldConfirmDraftSwitch(null, dirtyForm, "drf_two"), false);
    assert.equal(shouldConfirmDraftSwitch(saved, null, "drf_two"), false);
  });

  it("maps unauthorized and forbidden failures to session and permission problems", async () => {
    const controlled = createControlledClient();
    const flow = createComposerFlow(controlled.client, "growth");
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
      const index = controlled.sourceLists.length;
      const loading = flow.load();
      controlled.sourceLists[index]?.deferred.reject(
        new StudioClientError(testCase.code, "Denied"),
      );
      controlled.draftLists[index]?.deferred.reject(new StudioClientError(testCase.code, "Denied"));
      controlled.stateGets[index]?.deferred.reject(new StudioClientError(testCase.code, "Denied"));
      assert.equal(await loading, false);
      const problem = flow.getSnapshot().loadProblem;
      assert.equal(problem?.code, testCase.code);
      assert.equal(problem?.title, testCase.title);
      assert.equal(problem?.detail, testCase.detail);
    }
  });
});
