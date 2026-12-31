import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type StudioClient, StudioClientError } from "../frontend/src/sources/client.ts";
import { createVideoStudioFlow } from "../frontend/src/video/video-flow.ts";
import {
  BRAND_PRESETS,
  type BrandSnapshot,
  type ComposerState,
  type CreateVideoRenderJobRequest,
  type CreateVideoRenderJobResponse,
  type SaveVideoArtifactRequest,
  type SaveVideoArtifactResponse,
  type StoryboardDraft,
  type VideoJobSnapshot,
  type VideoRenderJob,
  type VideoStudioData,
  type VideoStudioState,
  type VideoStudioStateInput,
} from "../src/studio.ts";

const JOB_ID = "job_11111111-1111-4111-8111-111111111111";
const SECOND_JOB_ID = "job_33333333-3333-4333-8333-333333333333";
const ARTIFACT_ID = "art_22222222-2222-4222-8222-222222222222";
const SECOND_ARTIFACT_ID = "art_44444444-4444-4444-8444-444444444444";
const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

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

interface ControlledVideoClient {
  readonly client: StudioClient;
  readonly draftLists: Array<{ workspaceId: string; deferred: Deferred<StoryboardDraft[]> }>;
  readonly composerGets: Array<{ workspaceId: string; deferred: Deferred<ComposerState> }>;
  readonly videoGets: Array<{ workspaceId: string; deferred: Deferred<VideoStudioData> }>;
  readonly stateSaves: Array<{
    workspaceId: string;
    input: VideoStudioStateInput;
    expectedRevision: number;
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

function createControlledClient(): ControlledVideoClient {
  const draftLists: ControlledVideoClient["draftLists"] = [];
  const composerGets: ControlledVideoClient["composerGets"] = [];
  const videoGets: ControlledVideoClient["videoGets"] = [];
  const stateSaves: ControlledVideoClient["stateSaves"] = [];
  const jobCreates: ControlledVideoClient["jobCreates"] = [];
  const artifactSaves: ControlledVideoClient["artifactSaves"] = [];
  const client: StudioClient = {
    listSources() {
      throw new Error("Source methods are not used in video flow tests");
    },
    saveSource() {
      throw new Error("Source methods are not used in video flow tests");
    },
    getBrandKit() {
      throw new Error("Brand kit methods are not used in video flow tests");
    },
    saveBrandKit() {
      throw new Error("Brand kit methods are not used in video flow tests");
    },
    getSettings() {
      throw new Error("Settings methods are not used in video flow tests");
    },
    saveSettings() {
      throw new Error("Settings methods are not used in video flow tests");
    },
    resetWorkspaceConfig() {
      throw new Error("Reset methods are not used in video flow tests");
    },
    listDrafts(workspaceId) {
      const deferred = defer<StoryboardDraft[]>();
      draftLists.push({ workspaceId, deferred });
      return deferred.promise;
    },
    createDraft() {
      throw new Error("Storyboard methods are not used in video flow tests");
    },
    saveDraft() {
      throw new Error("Storyboard methods are not used in video flow tests");
    },
    reapplyDraftBrand() {
      throw new Error("Storyboard methods are not used in video flow tests");
    },
    getComposerState(workspaceId) {
      const deferred = defer<ComposerState>();
      composerGets.push({ workspaceId, deferred });
      return deferred.promise;
    },
    saveComposerState() {
      throw new Error("Composer state methods are not used in video flow tests");
    },
    getVideoStudio(workspaceId) {
      const deferred = defer<VideoStudioData>();
      videoGets.push({ workspaceId, deferred });
      return deferred.promise;
    },
    saveVideoStudioState(workspaceId, input, options) {
      const deferred = defer<VideoStudioState>();
      stateSaves.push({ workspaceId, input, expectedRevision: options.expectedRevision, deferred });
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
      throw new Error("Artifact content methods are not used in video flow tests");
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
    draftLists,
    composerGets,
    videoGets,
    stateSaves,
    jobCreates,
    artifactSaves,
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

function draft(overrides: Partial<StoryboardDraft> = {}): StoryboardDraft {
  return {
    id: "drf_test",
    workspaceId: "growth",
    sourceId: "src_seed_manual",
    sourceKind: "manual",
    sourceTitle: "Seed Manual",
    name: "Video Storyboard",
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

function composerState(overrides: Partial<ComposerState> = {}): ComposerState {
  return {
    workspaceId: "growth",
    activeDraftId: "drf_test",
    previewFormat: "9:16",
    previewChannel: "youtube",
    selectedSceneRole: "hook",
    revision: 2,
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

function jobSnapshot(overrides: Partial<VideoJobSnapshot> = {}): VideoJobSnapshot {
  const source = draft();
  return {
    name: source.name,
    sourceTitle: source.sourceTitle,
    tone: source.tone,
    scenes: source.scenes,
    channelCopies: source.channelCopies,
    captionsEnabled: source.captionsEnabled,
    brandSnapshot: source.brandSnapshot,
    ...overrides,
  };
}

function job(overrides: Partial<VideoRenderJob> = {}): VideoRenderJob {
  return {
    id: JOB_ID,
    workspaceId: "growth",
    draftId: "drf_test",
    draftRevision: 1,
    brandRevision: 1,
    format: "16:9",
    channel: "instagram",
    status: "ready",
    snapshot: jobSnapshot(),
    brandSnapshotStale: false,
    revision: 1,
    createdAt: "2026-12-30T01:00:00.000Z",
    updatedAt: "2026-12-30T01:00:00.000Z",
    ...overrides,
  };
}

function artifact(overrides: Partial<SaveVideoArtifactResponse["artifact"]> = {}) {
  return {
    id: ARTIFACT_ID,
    workspaceId: "growth" as const,
    jobId: JOB_ID,
    draftId: "drf_test",
    draftRevision: 1,
    brandRevision: 1,
    brandSnapshot: brandSnapshot(),
    kind: "preview-frame" as const,
    mimeType: "image/png" as const,
    filename: "preview-frame.png",
    byteSize: 68,
    sha256: "a".repeat(64),
    createdAt: "2026-12-30T01:10:00.000Z",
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

async function loadedFlow(options?: {
  drafts?: StoryboardDraft[];
  composer?: ComposerState;
  video?: VideoStudioData;
}): Promise<{
  readonly controlled: ControlledVideoClient;
  readonly flow: ReturnType<typeof createVideoStudioFlow>;
}> {
  const controlled = createControlledClient();
  const flow = createVideoStudioFlow(controlled.client, "growth");
  const loading = flow.load();
  controlled.draftLists[0]?.deferred.resolve(options?.drafts ?? [draft()]);
  controlled.composerGets[0]?.deferred.resolve(options?.composer ?? composerState());
  controlled.videoGets[0]?.deferred.resolve(options?.video ?? videoData());
  assert.equal(await loading, true);
  return { controlled, flow };
}

describe("video studio flow async coordination", () => {
  it("loads drafts and composer selection, saves state selections, creates jobs, and saves artifacts", async () => {
    const { controlled, flow } = await loadedFlow();
    const loaded = flow.getSnapshot();
    assert.equal(loaded.loading, false);
    assert.equal(loaded.activeDraft?.id, "drf_test");
    assert.equal(loaded.activeJob, null);
    assert.equal(loaded.videoState?.revision, 1);

    const selectingFormat = flow.selectPreviewFormat("16:9");
    assert.ok(flow.getSnapshot().pendingSelection);
    assert.equal(controlled.stateSaves[0]?.expectedRevision, 1);
    assert.deepEqual(controlled.stateSaves[0]?.input, {
      activeDraftId: "drf_test",
      activeJobId: null,
      previewFormat: "16:9",
      previewChannel: "youtube",
      selectedSceneRole: "hook",
    });
    controlled.stateSaves[0]?.deferred.resolve(videoState({ previewFormat: "16:9", revision: 2 }));
    assert.equal(await selectingFormat, true);
    assert.equal(flow.getSnapshot().pendingSelection, null);
    assert.equal(flow.getSnapshot().videoState?.previewFormat, "16:9");
    assert.equal(flow.getSnapshot().stateNotice, "비디오 스튜디오 선택 상태를 저장했습니다.");

    const selectingScene = flow.selectSceneRole("demo");
    controlled.stateSaves[1]?.deferred.resolve(
      videoState({ previewFormat: "16:9", selectedSceneRole: "demo", revision: 3 }),
    );
    assert.equal(await selectingScene, true);
    const selectingChannel = flow.selectPreviewChannel("instagram");
    controlled.stateSaves[2]?.deferred.resolve(
      videoState({
        previewFormat: "16:9",
        previewChannel: "instagram",
        selectedSceneRole: "demo",
        revision: 4,
      }),
    );
    assert.equal(await selectingChannel, true);
    assert.deepEqual(controlled.stateSaves[2]?.input, {
      activeDraftId: "drf_test",
      activeJobId: null,
      previewFormat: "16:9",
      previewChannel: "instagram",
      selectedSceneRole: "demo",
    });
    assert.equal(await flow.selectPreviewChannel("instagram"), true);
    assert.equal(controlled.stateSaves.length, 3);

    const creating = flow.createJob();
    assert.equal(flow.getSnapshot().creatingJob, true);
    assert.deepEqual(controlled.jobCreates[0]?.input, {
      draftId: "drf_test",
      expectedDraftRevision: 1,
      expectedBrandRevision: 1,
      format: "16:9",
      channel: "instagram",
    });
    const createdJob = job();
    const createdState = videoState({
      activeDraftId: "drf_test",
      activeJobId: JOB_ID,
      previewFormat: "16:9",
      previewChannel: "instagram",
      selectedSceneRole: "demo",
      revision: 5,
    });
    controlled.jobCreates[0]?.deferred.resolve({ job: createdJob, videoState: createdState });
    assert.equal(await creating, true);
    assert.equal(flow.getSnapshot().creatingJob, false);
    assert.equal(flow.getSnapshot().activeJob?.id, JOB_ID);
    assert.equal(flow.getSnapshot().jobs.length, 1);
    assert.equal(flow.getSnapshot().videoState?.revision, 5);
    assert.equal(flow.getSnapshot().jobNotice, "렌더 작업을 만들었습니다.");

    const activeJob = flow.getSnapshot().activeJob;
    assert.ok(activeJob);
    if (activeJob === null) return;
    const savingFrame = flow.saveArtifact(activeJob, {
      kind: "preview-frame",
      filename: "preview-frame.png",
      mimeType: "image/png",
      bytesBase64: PNG_BASE64,
    });
    assert.equal(flow.getSnapshot().savingArtifact, true);
    assert.equal(controlled.artifactSaves[0]?.options.jobId, JOB_ID);
    assert.equal(controlled.artifactSaves[0]?.options.expectedJobRevision, 1);
    assert.equal(controlled.artifactSaves[0]?.input.kind, "preview-frame");
    const previewJob = job({ status: "preview", revision: 2 });
    const previewArtifact = artifact();
    controlled.artifactSaves[0]?.deferred.resolve({
      artifact: previewArtifact,
      job: previewJob,
    });
    assert.equal(await savingFrame, true);
    assert.equal(flow.getSnapshot().savingArtifact, false);
    assert.equal(flow.getSnapshot().activeJob?.status, "preview");
    assert.equal(flow.getSnapshot().activeJob?.revision, 2);
    assert.equal(flow.getSnapshot().artifacts[0]?.id, ARTIFACT_ID);
    assert.equal(flow.getSnapshot().artifactNotice, "프리뷰 프레임을 저장했습니다.");

    const exporting = flow.saveArtifact(previewJob, {
      kind: "video-export",
      filename: "export-clip.webm",
      mimeType: "video/webm",
      bytesBase64: "GkXfo4+ChgEC",
    });
    assert.equal(controlled.artifactSaves[1]?.options.expectedJobRevision, 2);
    const exportArtifact = artifact({
      id: SECOND_ARTIFACT_ID,
      kind: "video-export",
      mimeType: "video/webm",
      filename: "export-clip.webm",
      byteSize: 10,
      createdAt: "2026-12-30T01:20:00.000Z",
    });
    controlled.artifactSaves[1]?.deferred.resolve({
      artifact: exportArtifact,
      job: job({ status: "exported", revision: 3 }),
    });
    assert.equal(await exporting, true);
    assert.equal(flow.getSnapshot().activeJob?.status, "exported");
    assert.equal(flow.getSnapshot().activeJob?.revision, 3);
    assert.deepEqual(
      flow.getSnapshot().artifacts.map((item) => item.id),
      [SECOND_ARTIFACT_ID, ARTIFACT_ID],
    );
    assert.equal(flow.getSnapshot().artifactNotice, "영상 아티팩트를 저장했습니다.");

    const selectingLiveDraft = flow.selectDraft("drf_test");
    assert.deepEqual(controlled.stateSaves[3]?.input, {
      activeDraftId: "drf_test",
      activeJobId: null,
      previewFormat: "16:9",
      previewChannel: "instagram",
      selectedSceneRole: "demo",
    });
    controlled.stateSaves[3]?.deferred.resolve(
      videoState({
        activeDraftId: "drf_test",
        activeJobId: null,
        previewFormat: "16:9",
        previewChannel: "instagram",
        selectedSceneRole: "demo",
        revision: 6,
      }),
    );
    assert.equal(await selectingLiveDraft, true);
    assert.equal(flow.getSnapshot().activeJob, null);
    assert.equal(flow.getSnapshot().activeDraft?.id, "drf_test");
  });

  it("binds artifact saves to the captured originating job across mid-export job and format switches", async () => {
    const jobA = job({
      id: JOB_ID,
      format: "9:16",
      channel: "youtube",
      revision: 1,
      status: "ready",
    });
    const jobB = job({
      id: SECOND_JOB_ID,
      format: "16:9",
      channel: "instagram",
      revision: 1,
      status: "ready",
      createdAt: "2026-12-30T01:05:00.000Z",
      updatedAt: "2026-12-30T01:05:00.000Z",
    });
    const { controlled, flow } = await loadedFlow({
      video: videoData(
        videoState({
          activeJobId: JOB_ID,
          previewFormat: "9:16",
          previewChannel: "youtube",
          revision: 2,
        }),
        [jobA, jobB],
      ),
    });
    const originatingA = flow.getSnapshot().activeJob;
    assert.equal(originatingA?.id, JOB_ID);
    assert.ok(originatingA);
    if (originatingA === null) return;

    const switchingJob = flow.selectJob(jobB.id);
    const savingA = flow.saveArtifact(originatingA, {
      kind: "video-export",
      filename: "export-job-a.webm",
      mimeType: "video/webm",
      bytesBase64: "GkXfo4+ChgEC",
    });
    assert.equal(flow.getSnapshot().savingArtifact, true);
    assert.equal(controlled.artifactSaves.length, 0);
    controlled.stateSaves[0]?.deferred.resolve(
      videoState({
        activeJobId: SECOND_JOB_ID,
        previewFormat: "16:9",
        previewChannel: "instagram",
        revision: 3,
      }),
    );
    assert.equal(await switchingJob, true);
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(controlled.artifactSaves.length, 1);
    assert.deepEqual(controlled.artifactSaves[0]?.options, {
      jobId: JOB_ID,
      expectedJobRevision: 1,
    });
    const exportedA = artifact({
      jobId: JOB_ID,
      kind: "video-export",
      mimeType: "video/webm",
      filename: "export-job-a.webm",
      byteSize: 10,
    });
    controlled.artifactSaves[0]?.deferred.resolve({
      artifact: exportedA,
      job: job({
        id: JOB_ID,
        format: "9:16",
        channel: "youtube",
        revision: 2,
        status: "exported",
      }),
    });
    assert.equal(await savingA, true);
    const afterA = flow.getSnapshot();
    assert.equal(afterA.activeJob?.id, SECOND_JOB_ID);
    assert.equal(afterA.activeJob?.revision, 1);
    assert.equal(afterA.jobs.find((item) => item.id === JOB_ID)?.status, "exported");
    assert.equal(afterA.jobs.find((item) => item.id === JOB_ID)?.revision, 2);
    assert.equal(afterA.artifacts[0]?.jobId, JOB_ID);

    const originatingB = afterA.activeJob;
    assert.ok(originatingB);
    if (originatingB === null) return;
    const clearingJobForFormat = flow.selectPreviewFormat("9:16");
    controlled.stateSaves[1]?.deferred.resolve(
      videoState({
        activeJobId: null,
        previewFormat: "9:16",
        previewChannel: "instagram",
        revision: 4,
      }),
    );
    assert.equal(await clearingJobForFormat, true);
    assert.equal(flow.getSnapshot().activeJob, null);
    const savingB = flow.saveArtifact(originatingB, {
      kind: "preview-frame",
      filename: "preview-job-b.png",
      mimeType: "image/png",
      bytesBase64: PNG_BASE64,
    });
    assert.deepEqual(controlled.artifactSaves[1]?.options, {
      jobId: SECOND_JOB_ID,
      expectedJobRevision: 1,
    });
    controlled.artifactSaves[1]?.deferred.resolve({
      artifact: artifact({
        id: "art_55555555-5555-4555-8555-555555555555",
        jobId: SECOND_JOB_ID,
        kind: "preview-frame",
        filename: "preview-job-b.png",
        createdAt: "2026-12-30T01:25:00.000Z",
      }),
      job: job({
        id: SECOND_JOB_ID,
        format: "16:9",
        channel: "instagram",
        revision: 2,
        status: "preview",
      }),
    });
    assert.equal(await savingB, true);
    const afterB = flow.getSnapshot();
    assert.equal(afterB.activeJob, null);
    assert.equal(afterB.jobs.find((item) => item.id === SECOND_JOB_ID)?.status, "preview");
    assert.equal(afterB.artifacts[0]?.jobId, SECOND_JOB_ID);
    assert.equal(afterB.artifacts[0]?.filename, "preview-job-b.png");
  });

  it("gates job creation attempts and still saves artifacts for WebM and PNG fallback exports", async () => {
    const exportCases = [
      {
        kind: "video-export",
        filename: "export-clip.webm",
        mimeType: "video/webm",
        bytesBase64: "GkXfo4+ChgEC",
        notice: "영상 아티팩트를 저장했습니다.",
        status: "exported",
      },
      {
        kind: "fallback-image",
        filename: "fallback-sheet.png",
        mimeType: "image/png",
        bytesBase64: PNG_BASE64,
        notice: "대체 PNG 아티팩트를 저장했습니다.",
        status: "fallback",
      },
    ] as const;
    for (const exportCase of exportCases) {
      const { controlled, flow } = await loadedFlow({
        video: videoData(
          videoState({
            activeJobId: JOB_ID,
            previewFormat: "16:9",
            previewChannel: "instagram",
            revision: 2,
          }),
          [job()],
        ),
      });
      const originatingJob = flow.getSnapshot().activeJob;
      assert.ok(originatingJob);
      if (originatingJob === null) return;
      assert.equal(flow.beginExport(), true);
      assert.equal(flow.getSnapshot().exporting, true);

      assert.equal(await flow.createJob(), false);
      assert.equal(controlled.jobCreates.length, 0);
      assert.equal(flow.getSnapshot().creatingJob, false);
      const jobProblem = flow.getSnapshot().jobProblem;
      assert.equal(jobProblem?.title, "내보내기 또는 저장이 진행 중입니다.");
      assert.ok(jobProblem?.detail.includes("내보내기 또는 아티팩트 저장이 끝난 뒤"));

      const saving = flow.saveArtifact(originatingJob, {
        kind: exportCase.kind,
        filename: exportCase.filename,
        mimeType: exportCase.mimeType,
        bytesBase64: exportCase.bytesBase64,
      });
      assert.equal(flow.getSnapshot().savingArtifact, true);
      assert.equal(controlled.artifactSaves.length, 1);
      assert.deepEqual(controlled.artifactSaves[0]?.options, {
        jobId: JOB_ID,
        expectedJobRevision: 1,
      });
      assert.equal(controlled.artifactSaves[0]?.input.kind, exportCase.kind);
      controlled.artifactSaves[0]?.deferred.resolve({
        artifact: artifact({
          kind: exportCase.kind,
          mimeType: exportCase.mimeType,
          filename: exportCase.filename,
          byteSize: 10,
        }),
        job: job({ status: exportCase.status, revision: 2 }),
      });
      assert.equal(await saving, true);
      assert.equal(flow.getSnapshot().artifactProblem, null);
      assert.equal(flow.getSnapshot().artifactNotice, exportCase.notice);
      assert.equal(flow.getSnapshot().activeJob?.status, exportCase.status);
      flow.endExport();
      assert.equal(flow.getSnapshot().exporting, false);
    }
  });

  it("serializes a delayed job creation before saving WebM and PNG fallback exports", async () => {
    const exportCases = [
      {
        kind: "video-export",
        filename: "export-clip.webm",
        mimeType: "video/webm",
        bytesBase64: "GkXfo4+ChgEC",
        status: "exported",
      },
      {
        kind: "fallback-image",
        filename: "fallback-sheet.png",
        mimeType: "image/png",
        bytesBase64: PNG_BASE64,
        status: "fallback",
      },
    ] as const;
    for (const exportCase of exportCases) {
      const { controlled, flow } = await loadedFlow({
        video: videoData(
          videoState({
            activeJobId: JOB_ID,
            previewFormat: "16:9",
            previewChannel: "instagram",
            revision: 2,
          }),
          [job()],
        ),
      });
      const originatingJob = flow.getSnapshot().activeJob;
      assert.ok(originatingJob);
      if (originatingJob === null) return;
      const creating = flow.createJob();
      assert.equal(flow.getSnapshot().creatingJob, true);
      assert.equal(controlled.jobCreates.length, 1);
      assert.equal(flow.beginExport(), false);

      const saving = flow.saveArtifact(originatingJob, {
        kind: exportCase.kind,
        filename: exportCase.filename,
        mimeType: exportCase.mimeType,
        bytesBase64: exportCase.bytesBase64,
      });
      assert.equal(flow.getSnapshot().artifactProblem, null);
      assert.equal(flow.getSnapshot().savingArtifact, false);
      assert.equal(controlled.artifactSaves.length, 0);

      const secondJob = job({
        id: SECOND_JOB_ID,
        format: "9:16",
        channel: "youtube",
        createdAt: "2026-12-30T01:30:00.000Z",
        updatedAt: "2026-12-30T01:30:00.000Z",
      });
      controlled.jobCreates[0]?.deferred.resolve({
        job: secondJob,
        videoState: videoState({
          activeJobId: SECOND_JOB_ID,
          previewFormat: "9:16",
          previewChannel: "youtube",
          revision: 3,
        }),
      });
      assert.equal(await creating, true);
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
      assert.equal(controlled.artifactSaves.length, 1);
      assert.deepEqual(controlled.artifactSaves[0]?.options, {
        jobId: JOB_ID,
        expectedJobRevision: 1,
      });
      assert.equal(controlled.artifactSaves[0]?.input.kind, exportCase.kind);
      controlled.artifactSaves[0]?.deferred.resolve({
        artifact: artifact({
          jobId: JOB_ID,
          kind: exportCase.kind,
          mimeType: exportCase.mimeType,
          filename: exportCase.filename,
          byteSize: 10,
        }),
        job: job({ status: exportCase.status, revision: 2 }),
      });
      assert.equal(await saving, true);
      const settled = flow.getSnapshot();
      assert.equal(settled.artifactProblem, null);
      assert.equal(settled.activeJob?.id, SECOND_JOB_ID);
      assert.equal(settled.activeJob?.status, "ready");
      assert.equal(settled.artifacts[0]?.jobId, JOB_ID);
      assert.equal(settled.jobs.find((item) => item.id === JOB_ID)?.status, exportCase.status);
    }
  });

  it("surfaces clear errors when artifact saves are declined", async () => {
    const exportCases = [
      {
        kind: "video-export",
        filename: "export-clip.webm",
        mimeType: "video/webm",
        bytesBase64: "GkXfo4+ChgEC",
      },
      {
        kind: "fallback-image",
        filename: "fallback-sheet.png",
        mimeType: "image/png",
        bytesBase64: PNG_BASE64,
      },
    ] as const;
    const missingJob = job({ id: SECOND_JOB_ID });
    for (const exportCase of exportCases) {
      const { controlled, flow } = await loadedFlow({
        video: videoData(
          videoState({
            activeJobId: JOB_ID,
            previewFormat: "16:9",
            previewChannel: "instagram",
            revision: 2,
          }),
          [job()],
        ),
      });
      assert.equal(
        await flow.saveArtifact(missingJob, {
          kind: exportCase.kind,
          filename: exportCase.filename,
          mimeType: exportCase.mimeType,
          bytesBase64: exportCase.bytesBase64,
        }),
        false,
      );
      assert.equal(controlled.artifactSaves.length, 0);
      const problem = flow.getSnapshot().artifactProblem;
      assert.equal(problem?.code, "conflict");
      assert.equal(problem?.title, "아티팩트를 저장할 수 없습니다.");
      assert.ok(problem?.detail.includes("선택한 렌더 작업을 찾을 수 없습니다."));
    }

    const { controlled, flow } = await loadedFlow({
      video: videoData(
        videoState({
          activeJobId: JOB_ID,
          previewFormat: "16:9",
          previewChannel: "instagram",
          revision: 2,
        }),
        [job()],
      ),
    });
    const originatingJob = flow.getSnapshot().activeJob;
    assert.ok(originatingJob);
    if (originatingJob === null) return;
    const firstSave = flow.saveArtifact(originatingJob, {
      kind: "video-export",
      filename: "export-first.webm",
      mimeType: "video/webm",
      bytesBase64: "GkXfo4+ChgEC",
    });
    assert.equal(flow.getSnapshot().savingArtifact, true);
    const secondSave = await flow.saveArtifact(originatingJob, {
      kind: "fallback-image",
      filename: "fallback-second.png",
      mimeType: "image/png",
      bytesBase64: PNG_BASE64,
    });
    assert.equal(secondSave, false);
    assert.equal(controlled.artifactSaves.length, 1);
    const busyProblem = flow.getSnapshot().artifactProblem;
    assert.equal(busyProblem?.title, "아티팩트를 저장할 수 없습니다.");
    assert.ok(busyProblem?.detail.includes("아티팩트 저장이 이미 진행 중입니다."));
    controlled.artifactSaves[0]?.deferred.resolve({
      artifact: artifact({
        kind: "video-export",
        filename: "export-first.webm",
        mimeType: "video/webm",
        byteSize: 10,
      }),
      job: job({ status: "exported", revision: 2 }),
    });
    assert.equal(await firstSave, true);
  });

  it("surfaces selection, job, and artifact conflicts and recovers only through reloadAfterConflict", async () => {
    const firstJob = job();
    const { controlled, flow } = await loadedFlow({
      video: videoData(
        videoState({ activeJobId: JOB_ID, previewFormat: "16:9", previewChannel: "instagram" }),
        [firstJob],
      ),
    });
    assert.equal(flow.getSnapshot().activeJob?.id, JOB_ID);

    const selecting = flow.selectPreviewFormat("1:1");
    controlled.stateSaves[0]?.deferred.reject(
      new StudioClientError("conflict", "State changed elsewhere"),
    );
    assert.equal(await selecting, false);
    const conflicted = flow.getSnapshot();
    assert.equal(conflicted.pendingSelection, null);
    assert.equal(conflicted.stateProblem?.code, "conflict");
    assert.equal(conflicted.videoState?.previewFormat, "16:9");
    assert.equal(conflicted.activeJob?.id, JOB_ID);

    const failedReload = flow.reloadAfterConflict();
    assert.equal(flow.getSnapshot().reloading, true);
    controlled.draftLists[1]?.deferred.reject(new StudioClientError("unavailable", "Offline"));
    controlled.composerGets[1]?.deferred.reject(new StudioClientError("unavailable", "Offline"));
    controlled.videoGets[1]?.deferred.reject(new StudioClientError("unavailable", "Offline"));
    assert.equal(await failedReload, false);
    assert.equal(flow.getSnapshot().reloading, false);
    assert.equal(
      flow.getSnapshot().reloadProblem?.title,
      "최신 비디오 스튜디오 상태를 불러오지 못했습니다.",
    );
    assert.equal(flow.getSnapshot().stateProblem?.code, "conflict");

    const retryReload = flow.reloadAfterConflict();
    const freshJob = job({ id: SECOND_JOB_ID, revision: 2, status: "preview" });
    controlled.draftLists[2]?.deferred.resolve([draft({ revision: 2 })]);
    controlled.composerGets[2]?.deferred.resolve(composerState());
    controlled.videoGets[2]?.deferred.resolve(
      videoData(
        videoState({
          activeJobId: SECOND_JOB_ID,
          previewFormat: "4:5",
          previewChannel: "tiktok",
          selectedSceneRole: "cta",
          revision: 4,
        }),
        [freshJob],
      ),
    );
    assert.equal(await retryReload, true);
    const recovered = flow.getSnapshot();
    assert.equal(recovered.reloading, false);
    assert.equal(recovered.stateProblem, null);
    assert.equal(recovered.reloadProblem, null);
    assert.equal(recovered.videoState?.revision, 4);
    assert.equal(recovered.videoState?.previewFormat, "4:5");
    assert.equal(recovered.activeJob?.id, SECOND_JOB_ID);
    assert.equal(recovered.activeDraft?.revision, 2);
    assert.equal(
      recovered.stateNotice,
      "최신 비디오 스튜디오 상태를 불러왔습니다. 다시 시도해 주세요.",
    );

    const creating = flow.createJob();
    controlled.jobCreates[0]?.deferred.reject(
      new StudioClientError("conflict", "Draft changed elsewhere"),
    );
    assert.equal(await creating, false);
    assert.equal(flow.getSnapshot().jobProblem?.code, "conflict");
    assert.equal(flow.getSnapshot().jobNotice, null);
    assert.equal(flow.getSnapshot().activeJob?.id, SECOND_JOB_ID);

    const activeJob = flow.getSnapshot().activeJob;
    assert.ok(activeJob);
    if (activeJob === null) return;
    const savingArtifact = flow.saveArtifact(activeJob, {
      kind: "fallback-image",
      filename: "fallback-sheet.png",
      mimeType: "image/png",
      bytesBase64: PNG_BASE64,
    });
    controlled.artifactSaves[0]?.deferred.reject(
      new StudioClientError("invalid", "Artifact payload rejected"),
    );
    assert.equal(await savingArtifact, false);
    assert.equal(flow.getSnapshot().artifactProblem?.code, "invalid");
    assert.equal(flow.getSnapshot().savingArtifact, false);
    assert.equal(flow.getSnapshot().artifactProblem?.issues[0], "Artifact payload rejected");
  });

  it("handles empty workspaces, load failures, retry, and ignored disposed responses", async () => {
    const controlled = createControlledClient();
    const flow = createVideoStudioFlow(controlled.client, "launch");
    const loading = flow.load();
    assert.equal(flow.getSnapshot().loading, true);
    assert.equal(await flow.createJob(), false);
    assert.equal(await flow.selectDraft("drf_missing"), false);
    assert.equal(
      await flow.saveArtifact(job({ workspaceId: "launch" }), {
        kind: "preview-frame",
        filename: "x.png",
        mimeType: "image/png",
        bytesBase64: PNG_BASE64,
      }),
      false,
    );
    controlled.draftLists[0]?.deferred.resolve([]);
    controlled.composerGets[0]?.deferred.resolve(
      composerState({ workspaceId: "launch", activeDraftId: null, revision: 1 }),
    );
    controlled.videoGets[0]?.deferred.resolve(
      videoData(videoState({ workspaceId: "launch", activeDraftId: null, activeJobId: null })),
    );
    assert.equal(await loading, true);
    assert.deepEqual(flow.getSnapshot().drafts, []);
    assert.equal(flow.getSnapshot().activeDraft, null);
    assert.equal(flow.getSnapshot().activeJob, null);
    assert.equal(await flow.reloadAfterConflict(), false);

    const failing = createVideoStudioFlow(controlled.client, "launch");
    const failedLoad = failing.load();
    controlled.draftLists[1]?.deferred.reject(new StudioClientError("unavailable", "Offline"));
    controlled.composerGets[1]?.deferred.reject(new StudioClientError("unavailable", "Offline"));
    controlled.videoGets[1]?.deferred.reject(new StudioClientError("unavailable", "Offline"));
    assert.equal(await failedLoad, false);
    assert.equal(failing.getSnapshot().loading, false);
    assert.equal(failing.getSnapshot().loadProblem?.code, "unavailable");

    const retry = failing.load();
    controlled.draftLists[2]?.deferred.resolve([
      draft({ id: "drf_launch", workspaceId: "launch" }),
    ]);
    controlled.composerGets[2]?.deferred.resolve(
      composerState({ workspaceId: "launch", activeDraftId: "drf_launch" }),
    );
    controlled.videoGets[2]?.deferred.resolve(
      videoData(videoState({ workspaceId: "launch", activeDraftId: null, activeJobId: null })),
    );
    assert.equal(await retry, true);
    assert.equal(failing.getSnapshot().loadProblem, null);
    assert.equal(failing.getSnapshot().activeDraft?.id, "drf_launch");

    const disposed = createVideoStudioFlow(controlled.client, "launch");
    const disposedLoad = disposed.load();
    disposed.dispose();
    controlled.draftLists[3]?.deferred.resolve([]);
    controlled.composerGets[3]?.deferred.resolve(composerState({ workspaceId: "launch" }));
    controlled.videoGets[3]?.deferred.resolve(videoData(videoState({ workspaceId: "launch" })));
    assert.equal(await disposedLoad, false);
    assert.equal(disposed.getSnapshot().loading, true);
  });

  it("maps unauthorized and forbidden failures to session and permission problems", async () => {
    const controlled = createControlledClient();
    const flow = createVideoStudioFlow(controlled.client, "growth");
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
      const index = controlled.draftLists.length;
      const loading = flow.load();
      controlled.draftLists[index]?.deferred.reject(new StudioClientError(testCase.code, "Denied"));
      controlled.composerGets[index]?.deferred.reject(
        new StudioClientError(testCase.code, "Denied"),
      );
      controlled.videoGets[index]?.deferred.reject(new StudioClientError(testCase.code, "Denied"));
      assert.equal(await loading, false);
      const problem = flow.getSnapshot().loadProblem;
      assert.equal(problem?.code, testCase.code);
      assert.equal(problem?.title, testCase.title);
      assert.equal(problem?.detail, testCase.detail);
    }
  });
});
