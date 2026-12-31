import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createComposerFlow } from "../frontend/src/composer/composer-flow.ts";
import { createWorkspaceConfigFlow } from "../frontend/src/settings/workspace-config-flow.ts";
import type { StudioClient } from "../frontend/src/sources/client.ts";
import { createSourcesFlow } from "../frontend/src/sources/sources-flow.ts";
import { createVideoStudioFlow } from "../frontend/src/video/video-flow.ts";
import {
  BRAND_PRESETS,
  type BrandKit,
  type BrandKitInput,
  type BrandSnapshot,
  type ComposerState,
  type CreateStoryboardDraftRequest,
  type CreateStoryboardDraftResponse,
  type CreateVideoRenderJobRequest,
  type CreateVideoRenderJobResponse,
  type SaveVideoArtifactRequest,
  type SaveVideoArtifactResponse,
  type Source,
  type SourceInput,
  type StoryboardDraft,
  type VideoJobSnapshot,
  type VideoRenderJob,
  type VideoStudioData,
  type VideoStudioState,
  type VideoStudioStateInput,
  type WorkspaceSettings,
  type WorkspaceSettingsInput,
} from "../src/studio.ts";

const JOB_ID = "job_11111111-1111-4111-8111-111111111111";
const ARTIFACT_ID = "art_22222222-2222-4222-8222-222222222222";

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
  readonly sourceGets: Array<{ workspaceId: string; deferred: Deferred<Source[]> }>;
  readonly sourceSaves: Array<{
    workspaceId: string;
    input: SourceInput;
    options: unknown;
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
  readonly creates: Array<{
    workspaceId: string;
    input: CreateStoryboardDraftRequest;
    deferred: Deferred<CreateStoryboardDraftResponse>;
  }>;
  readonly draftSaves: Array<{
    workspaceId: string;
    input: unknown;
    options: { readonly draftId: string; readonly expectedRevision: number };
    deferred: Deferred<StoryboardDraft>;
  }>;
  readonly reapplies: Array<{
    workspaceId: string;
    options: { readonly draftId: string; readonly expectedRevision: number };
    deferred: Deferred<StoryboardDraft>;
  }>;
  readonly composerGets: Array<{ workspaceId: string; deferred: Deferred<ComposerState> }>;
  readonly composerStateSaves: Array<{
    workspaceId: string;
    input: unknown;
    options: { readonly expectedRevision: number };
    deferred: Deferred<ComposerState>;
  }>;
  readonly videoGets: Array<{ workspaceId: string; deferred: Deferred<VideoStudioData> }>;
  readonly videoStateSaves: Array<{
    workspaceId: string;
    input: VideoStudioStateInput;
    options: { readonly expectedRevision: number };
    deferred: Deferred<VideoStudioState>;
  }>;
  readonly jobCreates: Array<{
    workspaceId: string;
    input: CreateVideoRenderJobRequest;
    deferred: Deferred<CreateVideoRenderJobResponse>;
  }>;
  readonly artifactSaves: Array<{
    workspaceId: string;
    input: SaveVideoArtifactRequest;
    options: { readonly jobId: string; readonly expectedJobRevision: number };
    deferred: Deferred<SaveVideoArtifactResponse>;
  }>;
}

function createControlledClient(): ControlledClient {
  const sourceGets: ControlledClient["sourceGets"] = [];
  const sourceSaves: ControlledClient["sourceSaves"] = [];
  const brandGets: ControlledClient["brandGets"] = [];
  const brandSaves: ControlledClient["brandSaves"] = [];
  const settingsGets: ControlledClient["settingsGets"] = [];
  const settingsSaves: ControlledClient["settingsSaves"] = [];
  const resets: ControlledClient["resets"] = [];
  const draftGets: ControlledClient["draftGets"] = [];
  const creates: ControlledClient["creates"] = [];
  const draftSaves: ControlledClient["draftSaves"] = [];
  const reapplies: ControlledClient["reapplies"] = [];
  const composerGets: ControlledClient["composerGets"] = [];
  const composerStateSaves: ControlledClient["composerStateSaves"] = [];
  const videoGets: ControlledClient["videoGets"] = [];
  const videoStateSaves: ControlledClient["videoStateSaves"] = [];
  const jobCreates: ControlledClient["jobCreates"] = [];
  const artifactSaves: ControlledClient["artifactSaves"] = [];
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
    saveDraft(workspaceId, input, options) {
      const deferred = defer<StoryboardDraft>();
      draftSaves.push({ workspaceId, input, options, deferred });
      return deferred.promise;
    },
    reapplyDraftBrand(workspaceId, options) {
      const deferred = defer<StoryboardDraft>();
      reapplies.push({ workspaceId, options, deferred });
      return deferred.promise;
    },
    getComposerState(workspaceId) {
      const deferred = defer<ComposerState>();
      composerGets.push({ workspaceId, deferred });
      return deferred.promise;
    },
    saveComposerState(workspaceId, input, options) {
      const deferred = defer<ComposerState>();
      composerStateSaves.push({ workspaceId, input, options, deferred });
      return deferred.promise;
    },
    getVideoStudio(workspaceId) {
      const deferred = defer<VideoStudioData>();
      videoGets.push({ workspaceId, deferred });
      return deferred.promise;
    },
    saveVideoStudioState(workspaceId, input, options) {
      const deferred = defer<VideoStudioState>();
      videoStateSaves.push({ workspaceId, input, options, deferred });
      return deferred.promise;
    },
    createVideoJob(workspaceId, input) {
      const deferred = defer<CreateVideoRenderJobResponse>();
      jobCreates.push({ workspaceId, input, deferred });
      return deferred.promise;
    },
    saveVideoArtifact(workspaceId, input, options) {
      const deferred = defer<SaveVideoArtifactResponse>();
      artifactSaves.push({
        workspaceId,
        input: {
          jobId: options.jobId,
          expectedJobRevision: options.expectedJobRevision,
          ...input,
        },
        options,
        deferred,
      });
      return deferred.promise;
    },
    getVideoArtifactContent() {
      throw new Error("Artifact content methods are not used in cross-navigation tests");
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
    creates,
    draftSaves,
    reapplies,
    composerGets,
    composerStateSaves,
    videoGets,
    videoStateSaves,
    jobCreates,
    artifactSaves,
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
    preset: "theorvane",
    name: "Theorvane",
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
    name: "Video Draft",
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
        durationSeconds: 1,
      },
      {
        role: "problem",
        title: "Problem",
        script: "Problem script",
        caption: "Problem caption",
        durationSeconds: 1,
      },
      {
        role: "demo",
        title: "Demo",
        script: "Demo script",
        caption: "Demo caption",
        durationSeconds: 1,
      },
      {
        role: "cta",
        title: "CTA",
        script: "CTA script",
        caption: "CTA caption",
        durationSeconds: 1,
      },
    ],
    channelCopies: {
      youtube: { title: "Video | YouTube", caption: "Hook #Shorts" },
      instagram: { title: "Video | Reels", caption: "Hook #Reels" },
      tiktok: { title: "Video | TikTok", caption: "Hook #TikTok" },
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

function composerState(
  activeDraftId: string | null = "drf_test",
  overrides: Partial<ComposerState> = {},
): ComposerState {
  return {
    workspaceId: "growth",
    activeDraftId,
    previewFormat: "9:16",
    previewChannel: "youtube",
    selectedSceneRole: "hook",
    revision: activeDraftId === null ? 1 : 2,
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
    ...overrides,
  };
}

function videoState(overrides: Partial<VideoStudioState> = {}): VideoStudioState {
  return {
    workspaceId: "growth",
    activeDraftId: "drf_test",
    activeJobId: null,
    previewFormat: "9:16",
    previewChannel: "youtube",
    selectedSceneRole: "hook",
    revision: 1,
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
    ...overrides,
  };
}

function jobSnapshot(): VideoJobSnapshot {
  const base = draft();
  return {
    name: base.name,
    sourceTitle: base.sourceTitle,
    tone: base.tone,
    scenes: base.scenes,
    channelCopies: base.channelCopies,
    captionsEnabled: base.captionsEnabled,
    brandSnapshot: base.brandSnapshot,
  };
}

function videoJob(overrides: Partial<VideoRenderJob> = {}): VideoRenderJob {
  return {
    id: JOB_ID,
    workspaceId: "growth",
    draftId: "drf_test",
    draftRevision: 1,
    brandRevision: 1,
    format: "9:16",
    channel: "youtube",
    status: "ready",
    snapshot: jobSnapshot(),
    brandSnapshotStale: false,
    revision: 1,
    createdAt: "2026-12-30T01:00:00.000Z",
    updatedAt: "2026-12-30T01:00:00.000Z",
    ...overrides,
  };
}

function videoData(
  state: VideoStudioState = videoState(),
  jobs: VideoRenderJob[] = [],
  artifacts: VideoStudioData["artifacts"] = [],
): VideoStudioData {
  return { videoState: state, jobs, artifacts };
}

async function flushMicrotasks(rounds = 8): Promise<void> {
  for (let index = 0; index < rounds; index += 1) await Promise.resolve();
}

async function resolveVideoLoad(
  controlled: ControlledClient,
  options: {
    readonly draftList: StoryboardDraft[];
    readonly composer: ComposerState;
    readonly video: VideoStudioData;
    readonly round: number;
    readonly videoRound?: number;
  },
): Promise<void> {
  controlled.draftGets[options.round]?.deferred.resolve(options.draftList);
  controlled.composerGets[options.round]?.deferred.resolve(options.composer);
  controlled.videoGets[options.videoRound ?? options.round]?.deferred.resolve(options.video);
}

describe("video studio cross-navigation pending write reconciliation", () => {
  it("reconciles a pending Sources save across navigation in both completion orders", async () => {
    for (const postFirst of [true, false]) {
      const controlled = createControlledClient();
      const sourceFlow = createSourcesFlow(controlled.client, "growth");
      const sourceLoad = sourceFlow.load();
      controlled.sourceGets[0]?.deferred.resolve([source()]);
      assert.equal(await sourceLoad, true);
      assert.equal(sourceFlow.startCreate(), true);
      assert.equal(sourceFlow.updateDraft("title", "Pending Source"), true);
      assert.equal(sourceFlow.updateDraft("content", "Pending facts"), true);
      const pendingSourceSave = sourceFlow.submit();
      sourceFlow.dispose();

      const videoFlow = createVideoStudioFlow(controlled.client, "growth");
      const videoLoad = videoFlow.load();
      const staleDraft = draft({ revision: 1 });
      const freshDraft = draft({ revision: 2, name: "Fresh After Source Save" });
      const settleSource = () =>
        controlled.sourceSaves[0]?.deferred.resolve(
          source({
            id: "src_new",
            title: "Pending Source",
            content: "Pending facts",
          }),
        );
      const resolveInitial = () =>
        resolveVideoLoad(controlled, {
          draftList: [staleDraft],
          composer: composerState(),
          video: videoData(),
          round: 0,
        });
      if (postFirst) {
        settleSource();
        await pendingSourceSave;
        resolveInitial();
      } else {
        resolveInitial();
        await flushMicrotasks();
        assert.equal(videoFlow.getSnapshot().loading, true);
        settleSource();
        await pendingSourceSave;
      }
      await flushMicrotasks();
      assert.equal(videoFlow.getSnapshot().loading, true);
      assert.equal(controlled.draftGets.length, 2);
      assert.equal(controlled.composerGets.length, 2);
      assert.equal(controlled.videoGets.length, 2);
      await resolveVideoLoad(controlled, {
        draftList: [freshDraft],
        composer: composerState(),
        video: videoData(),
        round: 1,
      });
      assert.equal(await videoLoad, true);
      const settled = videoFlow.getSnapshot();
      assert.equal(settled.loading, false);
      assert.equal(settled.activeDraft?.revision, 2);
      assert.equal(settled.activeDraft?.name, "Fresh After Source Save");
      videoFlow.dispose();
    }
  });

  it("reconciles pending Brand Kit saves and resets across navigation in both completion orders", async () => {
    for (const resetAction of [false, true]) {
      for (const postFirst of [true, false]) {
        const controlled = createControlledClient();
        const configFlow = createWorkspaceConfigFlow(controlled.client, "growth");
        const configLoad = configFlow.load();
        controlled.brandGets[0]?.deferred.resolve(brandKit());
        controlled.settingsGets[0]?.deferred.resolve(settings());
        assert.equal(await configLoad, true);
        const pendingConfigWrite = resetAction
          ? configFlow.resetWorkspaceConfig()
          : configFlow.saveBrand();
        configFlow.dispose();

        const videoFlow = createVideoStudioFlow(controlled.client, "growth");
        const videoLoad = videoFlow.load();
        const staleDraft = draft({ revision: 1, brandSnapshotStale: false });
        const freshDraft = draft({ revision: 1, brandSnapshotStale: true });
        const settleConfig = () => {
          if (resetAction) {
            controlled.resets[0]?.deferred.resolve({
              brandKit: brandKit({ revision: 2 }),
              settings: settings({ revision: 2 }),
            });
          } else {
            controlled.brandSaves[0]?.deferred.resolve(brandKit({ revision: 2 }));
          }
        };
        const resolveInitial = () =>
          resolveVideoLoad(controlled, {
            draftList: [staleDraft],
            composer: composerState(),
            video: videoData(
              videoState({ activeDraftId: "drf_test" }),
              [videoJob({ brandSnapshotStale: false })],
              [],
            ),
            round: 0,
          });
        if (postFirst) {
          settleConfig();
          await pendingConfigWrite;
          resolveInitial();
        } else {
          resolveInitial();
          await flushMicrotasks();
          assert.equal(videoFlow.getSnapshot().loading, true);
          settleConfig();
          await pendingConfigWrite;
        }
        await flushMicrotasks();
        assert.equal(videoFlow.getSnapshot().loading, true);
        await resolveVideoLoad(controlled, {
          draftList: [freshDraft],
          composer: composerState(),
          video: videoData(
            videoState({ activeDraftId: "drf_test" }),
            [videoJob({ brandSnapshotStale: true })],
            [],
          ),
          round: 1,
        });
        assert.equal(await videoLoad, true);
        const settled = videoFlow.getSnapshot();
        assert.equal(settled.loading, false);
        assert.equal(settled.activeDraft?.brandSnapshotStale, true);
        assert.equal(settled.jobs[0]?.brandSnapshotStale, true);
        videoFlow.dispose();
      }
    }
  });

  it("reconciles pending Composer draft saves and brand reapplies across navigation in both completion orders", async () => {
    for (const reapply of [false, true]) {
      for (const postFirst of [true, false]) {
        const controlled = createControlledClient();
        const activeDraft = draft();
        const composerFlow = createComposerFlow(controlled.client, "growth");
        const composerLoad = composerFlow.load();
        controlled.sourceGets[0]?.deferred.resolve([]);
        controlled.draftGets[0]?.deferred.resolve([activeDraft]);
        controlled.composerGets[0]?.deferred.resolve(composerState(activeDraft.id));
        assert.equal(await composerLoad, true);
        const pendingComposerWrite = reapply
          ? composerFlow.reapplyBrand()
          : (() => {
              assert.equal(composerFlow.updateDraftName("Pending Draft Save"), true);
              return composerFlow.saveDraft();
            })();
        composerFlow.dispose();

        const videoFlow = createVideoStudioFlow(controlled.client, "growth");
        const videoLoad = videoFlow.load();
        const freshDraft = reapply
          ? draft({
              revision: 2,
              brandSnapshot: brandSnapshot({ brandRevision: 2, name: "Fresh Brand" }),
              brandSnapshotStale: false,
            })
          : draft({ revision: 2, name: "Pending Draft Save" });
        const settleComposer = () => {
          if (reapply) {
            controlled.reapplies[0]?.deferred.resolve(freshDraft);
          } else {
            controlled.draftSaves[0]?.deferred.resolve(freshDraft);
          }
        };
        const resolveInitial = () =>
          resolveVideoLoad(controlled, {
            draftList: [activeDraft],
            composer: composerState(activeDraft.id),
            video: videoData(videoState({ activeDraftId: activeDraft.id })),
            round: 1,
            videoRound: 0,
          });
        if (postFirst) {
          settleComposer();
          await pendingComposerWrite;
          resolveInitial();
        } else {
          resolveInitial();
          await flushMicrotasks();
          assert.equal(videoFlow.getSnapshot().loading, true);
          settleComposer();
          await pendingComposerWrite;
        }
        await flushMicrotasks();
        assert.equal(videoFlow.getSnapshot().loading, true);
        await resolveVideoLoad(controlled, {
          draftList: [freshDraft],
          composer: composerState(activeDraft.id),
          video: videoData(videoState({ activeDraftId: activeDraft.id })),
          round: 2,
          videoRound: 1,
        });
        assert.equal(await videoLoad, true);
        const settled = videoFlow.getSnapshot();
        assert.equal(settled.activeDraft?.revision, 2);
        if (reapply) {
          assert.equal(settled.activeDraft?.brandSnapshot.brandRevision, 2);
          assert.equal(settled.activeDraft?.brandSnapshot.name, "Fresh Brand");
        } else {
          assert.equal(settled.activeDraft?.name, "Pending Draft Save");
        }
        videoFlow.dispose();
      }
    }
  });

  it("reconciles a pending Composer selection save across navigation in both completion orders", async () => {
    for (const postFirst of [true, false]) {
      const controlled = createControlledClient();
      const activeDraft = draft();
      const composerFlow = createComposerFlow(controlled.client, "growth");
      const composerLoad = composerFlow.load();
      controlled.sourceGets[0]?.deferred.resolve([]);
      controlled.draftGets[0]?.deferred.resolve([activeDraft]);
      controlled.composerGets[0]?.deferred.resolve(composerState(null));
      assert.equal(await composerLoad, true);
      const pendingSelection = composerFlow.selectPreviewFormat("4:5");
      composerFlow.dispose();

      const videoFlow = createVideoStudioFlow(controlled.client, "growth");
      const videoLoad = videoFlow.load();
      const freshState = composerState(activeDraft.id, { previewFormat: "4:5", revision: 2 });
      const settleState = () => controlled.composerStateSaves[0]?.deferred.resolve(freshState);
      const resolveInitial = () =>
        resolveVideoLoad(controlled, {
          draftList: [activeDraft],
          composer: composerState(null),
          video: videoData(videoState({ activeDraftId: null })),
          round: 1,
          videoRound: 0,
        });
      if (postFirst) {
        settleState();
        await pendingSelection;
        resolveInitial();
      } else {
        resolveInitial();
        await flushMicrotasks();
        assert.equal(videoFlow.getSnapshot().loading, true);
        settleState();
        await pendingSelection;
      }
      await flushMicrotasks();
      assert.equal(videoFlow.getSnapshot().loading, true);
      await resolveVideoLoad(controlled, {
        draftList: [activeDraft],
        composer: freshState,
        video: videoData(videoState({ activeDraftId: null })),
        round: 2,
        videoRound: 1,
      });
      assert.equal(await videoLoad, true);
      const settled = videoFlow.getSnapshot();
      assert.equal(settled.activeDraft?.id, activeDraft.id);
      assert.equal(settled.composerState?.previewFormat, "4:5");
      videoFlow.dispose();
    }
  });

  it("waits for a pending Brand Kit save before creating a render job", async () => {
    const controlled = createControlledClient();
    const activeDraft = draft();
    const videoFlow = createVideoStudioFlow(controlled.client, "growth");
    const videoLoad = videoFlow.load();
    await resolveVideoLoad(controlled, {
      draftList: [activeDraft],
      composer: composerState(activeDraft.id),
      video: videoData(videoState({ activeDraftId: activeDraft.id })),
      round: 0,
    });
    assert.equal(await videoLoad, true);

    const configFlow = createWorkspaceConfigFlow(controlled.client, "growth");
    const configLoad = configFlow.load();
    controlled.brandGets[0]?.deferred.resolve(brandKit());
    controlled.settingsGets[0]?.deferred.resolve(settings());
    assert.equal(await configLoad, true);
    const pendingBrandSave = configFlow.saveBrand();
    configFlow.dispose();

    const creating = videoFlow.createJob();
    assert.equal(videoFlow.getSnapshot().creatingJob, true);
    await flushMicrotasks();
    assert.equal(controlled.jobCreates.length, 0);
    controlled.brandSaves[0]?.deferred.resolve(brandKit({ revision: 2, name: "Updated Brand" }));
    assert.equal(await pendingBrandSave, false);
    await flushMicrotasks();
    assert.equal(controlled.jobCreates.length, 1);
    assert.deepEqual(controlled.jobCreates[0]?.input, {
      draftId: activeDraft.id,
      expectedDraftRevision: activeDraft.revision,
      expectedBrandRevision: activeDraft.brandSnapshot.brandRevision,
      format: "9:16",
      channel: "youtube",
    });
    const createdJob = videoJob();
    controlled.jobCreates[0]?.deferred.resolve({
      job: createdJob,
      videoState: videoState({
        activeJobId: JOB_ID,
        revision: 2,
      }),
    });
    assert.equal(await creating, true);
    assert.equal(videoFlow.getSnapshot().activeJob?.id, JOB_ID);
    videoFlow.dispose();
  });

  it("reconciles pending video state writes across remounts and ignores disposed responses", async () => {
    const controlled = createControlledClient();
    const first = createVideoStudioFlow(controlled.client, "growth");
    const firstLoad = first.load();
    await resolveVideoLoad(controlled, {
      draftList: [draft()],
      composer: composerState(),
      video: videoData(),
      round: 0,
    });
    assert.equal(await firstLoad, true);
    const pendingSelection = first.selectPreviewFormat("16:9");
    assert.equal(controlled.videoStateSaves.length, 1);
    first.dispose();

    const second = createVideoStudioFlow(controlled.client, "growth");
    const secondLoad = second.load();
    await resolveVideoLoad(controlled, {
      draftList: [draft()],
      composer: composerState(),
      video: videoData(),
      round: 1,
    });
    await flushMicrotasks();
    assert.equal(second.getSnapshot().loading, true);
    assert.equal(controlled.videoGets.length, 2);
    const savedState = videoState({ previewFormat: "16:9", revision: 2 });
    controlled.videoStateSaves[0]?.deferred.resolve(savedState);
    assert.equal(await pendingSelection, false);
    await flushMicrotasks();
    assert.equal(second.getSnapshot().loading, true);
    assert.equal(controlled.videoGets.length, 3);
    await resolveVideoLoad(controlled, {
      draftList: [draft()],
      composer: composerState(),
      video: videoData(savedState),
      round: 2,
    });
    assert.equal(await secondLoad, true);
    assert.equal(second.getSnapshot().videoState?.previewFormat, "16:9");
    second.dispose();

    const disposed = createVideoStudioFlow(controlled.client, "growth");
    const disposedLoad = disposed.load();
    disposed.dispose();
    await resolveVideoLoad(controlled, {
      draftList: [draft()],
      composer: composerState(),
      video: videoData(savedState),
      round: 3,
    });
    assert.equal(await disposedLoad, false);
    assert.equal(disposed.getSnapshot().loading, true);
  });

  it("reconciles a pending video artifact save across remounts", async () => {
    const controlled = createControlledClient();
    const activeDraft = draft();
    const first = createVideoStudioFlow(controlled.client, "growth");
    const firstLoad = first.load();
    await resolveVideoLoad(controlled, {
      draftList: [activeDraft],
      composer: composerState(activeDraft.id),
      video: videoData(
        videoState({ activeDraftId: activeDraft.id, activeJobId: JOB_ID }),
        [videoJob({ revision: 1 })],
        [],
      ),
      round: 0,
    });
    assert.equal(await firstLoad, true);
    const originatingJob = first.getSnapshot().activeJob;
    assert.ok(originatingJob);
    if (originatingJob === null) return;
    const pendingArtifact = first.saveArtifact(originatingJob, {
      kind: "video-export",
      filename: "export-clip.webm",
      mimeType: "video/webm",
      bytesBase64: "GkXfo4+ChgEC",
    });
    assert.equal(controlled.artifactSaves.length, 1);
    first.dispose();

    const second = createVideoStudioFlow(controlled.client, "growth");
    const secondLoad = second.load();
    await resolveVideoLoad(controlled, {
      draftList: [activeDraft],
      composer: composerState(activeDraft.id),
      video: videoData(
        videoState({ activeDraftId: activeDraft.id, activeJobId: JOB_ID }),
        [videoJob({ revision: 1 })],
        [],
      ),
      round: 1,
    });
    await flushMicrotasks();
    assert.equal(second.getSnapshot().loading, true);
    const savedArtifact = {
      id: ARTIFACT_ID,
      workspaceId: "growth" as const,
      jobId: JOB_ID,
      draftId: activeDraft.id,
      draftRevision: 1,
      brandRevision: 1,
      brandSnapshot: brandSnapshot(),
      kind: "video-export" as const,
      mimeType: "video/webm" as const,
      filename: "export-clip.webm",
      byteSize: 10,
      sha256: "b".repeat(64),
      createdAt: "2026-12-30T01:10:00.000Z",
    };
    const updatedJob = videoJob({ status: "exported", revision: 2 });
    controlled.artifactSaves[0]?.deferred.resolve({ artifact: savedArtifact, job: updatedJob });
    assert.equal(await pendingArtifact, false);
    await flushMicrotasks();
    assert.equal(second.getSnapshot().loading, true);
    assert.equal(controlled.videoGets.length, 3);
    await resolveVideoLoad(controlled, {
      draftList: [activeDraft],
      composer: composerState(activeDraft.id),
      video: videoData(
        videoState({ activeDraftId: activeDraft.id, activeJobId: JOB_ID }),
        [updatedJob],
        [savedArtifact],
      ),
      round: 2,
    });
    assert.equal(await secondLoad, true);
    const settled = second.getSnapshot();
    assert.equal(settled.activeJob?.revision, 2);
    assert.equal(settled.activeJob?.status, "exported");
    assert.equal(settled.artifacts.length, 1);
    assert.equal(settled.artifacts[0]?.id, ARTIFACT_ID);
    second.dispose();
  });
});
