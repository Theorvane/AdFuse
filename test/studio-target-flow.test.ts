import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createCostStudioFlow } from "../frontend/src/cost/cost-flow.ts";
import { type StudioClient, StudioClientError } from "../frontend/src/sources/client.ts";
import { createTargetStudioFlow } from "../frontend/src/targets/target-flow.ts";
import { trackTargetWrite } from "../frontend/src/targets/target-writes.ts";
import { createVideoStudioFlow } from "../frontend/src/video/video-flow.ts";
import {
  BRAND_PRESETS,
  type BrandSnapshot,
  COST_MOCK_LINE_ITEMS,
  COST_MOCK_TOTAL_KRW,
  type ComposerState,
  type CostBudgetSummary,
  type CostEstimate,
  type CostEstimateResponse,
  type CostStudioData,
  type CreateVideoRenderJobRequest,
  type CreateVideoRenderJobResponse,
  type ReviewTarget,
  type StoryboardDraft,
  type TargetApproval,
  type TargetInput,
  type TargetMutationResponse,
  type TargetStudioData,
  type VideoArtifact,
  type VideoJobSnapshot,
  type VideoRenderJob,
  type VideoStudioData,
  type VideoStudioState,
  type WorkspaceSettings,
} from "../src/studio.ts";

const JOB_ID = "job_11111111-1111-4111-8111-111111111111";
const ARTIFACT_ID = "art_11111111-1111-4111-8111-111111111111";
const TARGET_ID = "tgt_11111111-1111-4111-8111-111111111111";
const APPROVAL_ID = "tap_11111111-1111-4111-8111-111111111111";
const ESTIMATE_ID = "est_11111111-1111-4111-8111-111111111111";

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

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function settings(revision = 1): WorkspaceSettings {
  return {
    workspaceId: "growth",
    defaultFormats: ["9:16", "16:9", "1:1"],
    scheduleTimezone: "Asia/Seoul",
    scheduleSlotMinutes: 15,
    connections: { youtube: true, instagram: true, tiktok: false },
    monthlyBudgetKrw: 300000,
    externalHosting: false,
    revision,
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
  };
}

function brandSnapshot(): BrandSnapshot {
  return {
    brandRevision: 1,
    preset: "theorvane",
    name: "Theorvane",
    accent: BRAND_PRESETS.theorvane.accent,
    ink: BRAND_PRESETS.theorvane.ink,
    paper: BRAND_PRESETS.theorvane.paper,
    tone: BRAND_PRESETS.theorvane.tone,
    mediaAssets: [{ kind: "logo", label: "Logo", filename: "logo.svg" }],
  };
}

function videoState(activeJobId: string | null): VideoStudioState {
  return {
    workspaceId: "growth",
    activeDraftId: "drf_target",
    activeJobId,
    previewFormat: "9:16",
    previewChannel: "youtube",
    selectedSceneRole: "hook",
    revision: 1,
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
  };
}

function jobSnapshot(): VideoJobSnapshot {
  return {
    name: "Target storyboard",
    sourceTitle: "Seed Manual",
    tone: BRAND_PRESETS.theorvane.tone,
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
        script: "Problem",
        caption: "Problem",
        durationSeconds: 6,
      },
      { role: "demo", title: "Demo", script: "Demo", caption: "Demo", durationSeconds: 8 },
      { role: "cta", title: "CTA", script: "CTA", caption: "CTA", durationSeconds: 6 },
    ],
    channelCopies: {
      youtube: { title: "YouTube title", caption: "YouTube caption" },
      instagram: { title: "Instagram title", caption: "Instagram caption" },
      tiktok: { title: "TikTok title", caption: "TikTok caption" },
    },
    captionsEnabled: true,
    brandSnapshot: brandSnapshot(),
  };
}

function job(overrides: Partial<VideoRenderJob> = {}): VideoRenderJob {
  return {
    id: JOB_ID,
    workspaceId: "growth",
    draftId: "drf_target",
    draftRevision: 1,
    brandRevision: 1,
    format: "9:16",
    channel: "youtube",
    status: "fallback",
    snapshot: jobSnapshot(),
    brandSnapshotStale: false,
    revision: 2,
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
    ...overrides,
  };
}

function artifact(overrides: Partial<VideoArtifact> = {}): VideoArtifact {
  return {
    id: ARTIFACT_ID,
    workspaceId: "growth",
    jobId: JOB_ID,
    draftId: "drf_target",
    draftRevision: 1,
    brandRevision: 1,
    brandSnapshot: brandSnapshot(),
    kind: "fallback-image",
    mimeType: "image/png",
    filename: "target-media.png",
    byteSize: 8,
    sha256: "a".repeat(64),
    createdAt: "2026-12-30T00:00:00.000Z",
    ...overrides,
  };
}

function target(overrides: Partial<ReviewTarget> = {}): ReviewTarget {
  return {
    id: TARGET_ID,
    workspaceId: "growth",
    jobId: JOB_ID,
    jobRevision: 2,
    draftId: "drf_target",
    draftRevision: 1,
    brandRevision: 1,
    artifactId: ARTIFACT_ID,
    mediaSha256: "a".repeat(64),
    mediaByteSize: 8,
    mediaKind: "fallback-image",
    mediaMimeType: "image/png",
    mediaFilename: "target-media.png",
    format: "9:16",
    channel: "youtube",
    account: "@theorvane",
    title: "Target storyboard",
    caption: "Target caption",
    scheduledDate: "2027-01-02",
    scheduledTime: "10:30",
    scheduledTimezone: "Asia/Seoul",
    scheduledAt: "2027-01-02T01:30:00.000Z",
    status: "draft",
    bindingSha256: "b".repeat(64),
    approvalId: null,
    revision: 1,
    approvedAt: null,
    revokedAt: null,
    revokedReason: null,
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
    ...overrides,
  };
}

function approval(overrides: Partial<TargetApproval> = {}): TargetApproval {
  return {
    id: APPROVAL_ID,
    workspaceId: "growth",
    targetId: TARGET_ID,
    targetRevision: 2,
    bindingSha256: "b".repeat(64),
    status: "approved",
    revokeReason: null,
    approvedAt: "2026-12-30T01:00:00.000Z",
    revokedAt: null,
    createdAt: "2026-12-30T01:00:00.000Z",
    updatedAt: "2026-12-30T01:00:00.000Z",
    ...overrides,
  };
}

function targetInput(overrides: Partial<TargetInput> = {}): TargetInput {
  return {
    artifactId: ARTIFACT_ID,
    format: "9:16",
    channel: "youtube",
    account: "@theorvane",
    title: "Target storyboard",
    caption: "Target caption",
    scheduledDate: "2027-01-02",
    scheduledTime: "10:30",
    ...overrides,
  };
}

function targetMutationResponse(
  overrides: Partial<TargetMutationResponse> = {},
): TargetMutationResponse {
  const changed = overrides.target ?? target({ title: "New target" });
  return {
    target: changed,
    approval: null,
    targets: [changed],
    approvals: [],
    ...overrides,
  };
}

function costData(): CostStudioData {
  const estimate: CostEstimate = {
    id: ESTIMATE_ID,
    workspaceId: "growth",
    jobId: JOB_ID,
    jobRevision: 2,
    draftId: "drf_target",
    draftRevision: 1,
    brandRevision: 1,
    bindingSha256: "c".repeat(64),
    executionMode: "simulated",
    items: COST_MOCK_LINE_ITEMS,
    totalKrw: COST_MOCK_TOTAL_KRW,
    freePathKrw: 0,
    status: "pending",
    approvalId: null,
    revision: 1,
    expiresAt: "2026-12-30T00:15:00.000Z",
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
  };
  const budget: CostBudgetSummary = {
    workspaceId: "growth",
    month: "2026-12",
    monthlyBudgetKrw: 300000,
    spentKrw: 0,
    reservedKrw: 0,
    availableKrw: 300000,
    simulatedSpentKrw: 0,
    realSpentKrw: 0,
    currency: "KRW",
  };
  return { estimates: [estimate], approvals: [], ledger: [], budget };
}

function costEstimateResponse(): CostEstimateResponse {
  const data = costData();
  return { ...data, estimate: data.estimates[0] as CostEstimate };
}

function draft(): StoryboardDraft {
  return {
    id: "drf_target",
    workspaceId: "growth",
    sourceId: "src_seed_manual",
    sourceKind: "manual",
    sourceTitle: "Seed Manual",
    name: "Target storyboard",
    tone: BRAND_PRESETS.theorvane.tone,
    valuePropositions: [
      { title: "One", body: "Body one" },
      { title: "Two", body: "Body two" },
      { title: "Three", body: "Body three" },
    ],
    scenes: jobSnapshot().scenes,
    channelCopies: jobSnapshot().channelCopies,
    captionsEnabled: true,
    brandSnapshot: brandSnapshot(),
    brandSnapshotStale: false,
    revision: 1,
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
  };
}

function composerState(): ComposerState {
  return {
    workspaceId: "growth",
    activeDraftId: "drf_target",
    previewFormat: "9:16",
    previewChannel: "youtube",
    selectedSceneRole: "hook",
    revision: 1,
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
  };
}

interface ControlledClient {
  readonly client: StudioClient;
  readonly settingsGets: Array<{
    readonly workspaceId: string;
    readonly deferred: Deferred<WorkspaceSettings>;
  }>;
  readonly videoGets: Array<{
    readonly workspaceId: string;
    readonly deferred: Deferred<VideoStudioData>;
  }>;
  readonly targetGets: Array<{
    readonly workspaceId: string;
    readonly deferred: Deferred<TargetStudioData>;
  }>;
  readonly targetCreates: Array<{
    readonly workspaceId: string;
    readonly input: unknown;
    readonly deferred: Deferred<TargetMutationResponse>;
  }>;
  readonly targetSaves: Array<{
    readonly workspaceId: string;
    readonly input: unknown;
    readonly deferred: Deferred<TargetMutationResponse>;
  }>;
  readonly targetApprovals: Array<{
    readonly workspaceId: string;
    readonly input: unknown;
    readonly deferred: Deferred<TargetMutationResponse>;
  }>;
  readonly targetRevocations: Array<{
    readonly workspaceId: string;
    readonly input: unknown;
    readonly deferred: Deferred<TargetMutationResponse>;
  }>;
  readonly draftGets: Array<{
    readonly workspaceId: string;
    readonly deferred: Deferred<StoryboardDraft[]>;
  }>;
  readonly composerGets: Array<{
    readonly workspaceId: string;
    readonly deferred: Deferred<ComposerState>;
  }>;
  readonly costGets: Array<{
    readonly workspaceId: string;
    readonly deferred: Deferred<CostStudioData>;
  }>;
  readonly estimateCreates: Array<{
    readonly workspaceId: string;
    readonly input: unknown;
    readonly deferred: Deferred<CostEstimateResponse>;
  }>;
  readonly videoJobCreates: Array<{
    readonly workspaceId: string;
    readonly input: CreateVideoRenderJobRequest;
    readonly deferred: Deferred<CreateVideoRenderJobResponse>;
  }>;
}

function createControlledClient(): ControlledClient {
  const settingsGets: ControlledClient["settingsGets"] = [];
  const videoGets: ControlledClient["videoGets"] = [];
  const targetGets: ControlledClient["targetGets"] = [];
  const targetCreates: ControlledClient["targetCreates"] = [];
  const targetSaves: ControlledClient["targetSaves"] = [];
  const targetApprovals: ControlledClient["targetApprovals"] = [];
  const targetRevocations: ControlledClient["targetRevocations"] = [];
  const draftGets: ControlledClient["draftGets"] = [];
  const composerGets: ControlledClient["composerGets"] = [];
  const costGets: ControlledClient["costGets"] = [];
  const estimateCreates: ControlledClient["estimateCreates"] = [];
  const videoJobCreates: ControlledClient["videoJobCreates"] = [];
  const client: StudioClient = {
    listSources() {
      throw new Error("Unused");
    },
    saveSource() {
      throw new Error("Unused");
    },
    getBrandKit() {
      throw new Error("Unused");
    },
    saveBrandKit() {
      throw new Error("Unused");
    },
    getSettings(workspaceId) {
      const deferred = defer<WorkspaceSettings>();
      settingsGets.push({ workspaceId, deferred });
      return deferred.promise;
    },
    saveSettings() {
      throw new Error("Unused");
    },
    resetWorkspaceConfig() {
      throw new Error("Unused");
    },
    listDrafts(workspaceId) {
      const deferred = defer<StoryboardDraft[]>();
      draftGets.push({ workspaceId, deferred });
      return deferred.promise;
    },
    createDraft() {
      throw new Error("Unused");
    },
    saveDraft() {
      throw new Error("Unused");
    },
    reapplyDraftBrand() {
      throw new Error("Unused");
    },
    getComposerState(workspaceId) {
      const deferred = defer<ComposerState>();
      composerGets.push({ workspaceId, deferred });
      return deferred.promise;
    },
    saveComposerState() {
      throw new Error("Unused");
    },
    getVideoStudio(workspaceId) {
      const deferred = defer<VideoStudioData>();
      videoGets.push({ workspaceId, deferred });
      return deferred.promise;
    },
    saveVideoStudioState() {
      throw new Error("Unused");
    },
    createVideoJob(workspaceId, input) {
      const deferred = defer<CreateVideoRenderJobResponse>();
      videoJobCreates.push({ workspaceId, input, deferred });
      return deferred.promise;
    },
    saveVideoArtifact() {
      throw new Error("Unused");
    },
    getVideoArtifactContent() {
      throw new Error("Unused");
    },
    getCostStudio(workspaceId) {
      const deferred = defer<CostStudioData>();
      costGets.push({ workspaceId, deferred });
      return deferred.promise;
    },
    createCostEstimate(workspaceId, input) {
      const deferred = defer<CostEstimateResponse>();
      estimateCreates.push({ workspaceId, input, deferred });
      return deferred.promise;
    },
    approveCostEstimate() {
      throw new Error("Unused");
    },
    consumeCostApproval() {
      throw new Error("Unused");
    },
    releaseCostApproval() {
      throw new Error("Unused");
    },
    getTargetStudio(workspaceId) {
      const deferred = defer<TargetStudioData>();
      targetGets.push({ workspaceId, deferred });
      return deferred.promise;
    },
    createTarget(workspaceId, input) {
      const deferred = defer<TargetMutationResponse>();
      targetCreates.push({ workspaceId, input, deferred });
      return deferred.promise;
    },
    saveTarget(workspaceId, input) {
      const deferred = defer<TargetMutationResponse>();
      targetSaves.push({ workspaceId, input, deferred });
      return deferred.promise;
    },
    approveTarget(workspaceId, input) {
      const deferred = defer<TargetMutationResponse>();
      targetApprovals.push({ workspaceId, input, deferred });
      return deferred.promise;
    },
    revokeTarget(workspaceId, input) {
      const deferred = defer<TargetMutationResponse>();
      targetRevocations.push({ workspaceId, input, deferred });
      return deferred.promise;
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
    settingsGets,
    videoGets,
    targetGets,
    targetCreates,
    targetSaves,
    targetApprovals,
    targetRevocations,
    draftGets,
    composerGets,
    costGets,
    estimateCreates,
    videoJobCreates,
  };
}

async function resolveTargetLoad(
  controlled: ControlledClient,
  settingsValue: WorkspaceSettings,
  videoValue: VideoStudioData,
  targetValue: TargetStudioData,
): Promise<void> {
  const settingsGet = controlled.settingsGets.shift();
  const videoGet = controlled.videoGets.shift();
  const targetGet = controlled.targetGets.shift();
  assert.ok(settingsGet && videoGet && targetGet);
  settingsGet.deferred.resolve(settingsValue);
  videoGet.deferred.resolve(videoValue);
  targetGet.deferred.resolve(targetValue);
  await flush();
}

describe("target studio flow loading and async coordination", () => {
  it("loads settings, video studio and saved targets together and selects a valid job, artifact and target", async () => {
    const controlled = createControlledClient();
    const flow = createTargetStudioFlow(controlled.client, "growth");
    const loading = flow.load();
    await flush();
    assert.equal(controlled.settingsGets.length, 1);
    assert.equal(controlled.videoGets.length, 1);
    assert.equal(controlled.targetGets.length, 1);
    await resolveTargetLoad(
      controlled,
      settings(),
      {
        videoState: videoState(JOB_ID),
        jobs: [job()],
        artifacts: [artifact()],
      },
      { targets: [target()], approvals: [] },
    );
    assert.equal(await loading, true);
    const snapshot = flow.getSnapshot();
    assert.equal(snapshot.loading, false);
    assert.equal(snapshot.selectedJobId, JOB_ID);
    assert.equal(snapshot.selectedArtifactId, ARTIFACT_ID);
    assert.equal(snapshot.selectedTargetId, TARGET_ID);
    assert.equal(snapshot.settings?.scheduleSlotMinutes, 15);
    assert.equal(snapshot.targets.length, 1);
    flow.dispose();
  });

  it("re-reads the entire view after an interleaving target write completes during load and after remount", async () => {
    const controlled = createControlledClient();
    const flow = createTargetStudioFlow(controlled.client, "growth");
    const loading = flow.load();
    await flush();
    assert.equal(controlled.targetGets.length, 1);
    const pendingWrite = defer<void>();
    const tracked = trackTargetWrite(
      controlled.client,
      "growth",
      Symbol("other-flow"),
      pendingWrite.promise,
    );
    // Resolve first read with stale pre-write data while the write is still pending.
    await resolveTargetLoad(
      controlled,
      settings(1),
      { videoState: videoState(JOB_ID), jobs: [job()], artifacts: [artifact()] },
      { targets: [target()], approvals: [] },
    );
    await flush();
    // The flow must not commit the stale snapshot; it waits for the pending write.
    assert.equal(flow.getSnapshot().loading, true);
    pendingWrite.resolve();
    await tracked;
    await flush();
    assert.equal(controlled.settingsGets.length, 1);
    assert.equal(controlled.videoGets.length, 1);
    assert.equal(controlled.targetGets.length, 1);
    await resolveTargetLoad(
      controlled,
      settings(2),
      { videoState: videoState(JOB_ID), jobs: [job()], artifacts: [artifact()] },
      { targets: [target({ title: "Fresh target", revision: 2 })], approvals: [] },
    );
    assert.equal(await loading, true);
    assert.equal(flow.getSnapshot().targets[0]?.title, "Fresh target");
    assert.equal(flow.getSnapshot().settings?.revision, 2);

    // Remount: dispose the first flow, start an in-flight create on a second flow,
    // and ensure a third remounted flow waits for that pending write and re-reads.
    flow.dispose();
    const writer = createTargetStudioFlow(controlled.client, "growth");
    const writerLoading = writer.load();
    await flush();
    await resolveTargetLoad(
      controlled,
      settings(2),
      { videoState: videoState(JOB_ID), jobs: [job()], artifacts: [artifact()] },
      { targets: [target()], approvals: [] },
    );
    assert.equal(await writerLoading, true);
    const createPromise = writer.createTarget(targetInput({ title: "Target storyboard" }));
    await flush();
    assert.equal(controlled.targetCreates.length, 1);
    const pendingCreate = controlled.targetCreates[0];
    assert.ok(pendingCreate !== undefined);
    const remounted = createTargetStudioFlow(controlled.client, "growth");
    const remountedLoad = remounted.load();
    await flush();
    assert.equal(controlled.settingsGets.length, 1);
    assert.equal(controlled.videoGets.length, 1);
    assert.equal(controlled.targetGets.length, 1);
    await resolveTargetLoad(
      controlled,
      settings(2),
      { videoState: videoState(JOB_ID), jobs: [job()], artifacts: [artifact()] },
      { targets: [target()], approvals: [] },
    );
    await flush();
    assert.equal(remounted.getSnapshot().loading, true);
    assert.equal(controlled.targetGets.length, 0);
    const created = target({
      id: "tgt_99999999-9999-4999-8999-999999999999",
      title: "New target",
    });
    pendingCreate.deferred.resolve(
      targetMutationResponse({ target: created, targets: [target(), created] }),
    );
    assert.equal(await createPromise, true);
    assert.equal(writer.getSnapshot().targets.length, 2, "writer keeps response");
    await flush();
    // Remounted flow now retries the whole GET triple after pending write settles.
    assert.equal(controlled.settingsGets.length, 1);
    await resolveTargetLoad(
      controlled,
      settings(2),
      { videoState: videoState(JOB_ID), jobs: [job()], artifacts: [artifact()] },
      { targets: [target(), created], approvals: [] },
    );
    assert.equal(await remountedLoad, true);
    assert.equal(remounted.getSnapshot().targets.length, 2);
    assert.equal(remounted.getSnapshot().selectedTargetId, TARGET_ID);
    writer.dispose();
    remounted.dispose();
  });

  it("uses flow-owner tokens so a target action waits on other loaded flows without deadlocking reciprocal actions", async () => {
    const controlled = createControlledClient();
    const targetFlow = createTargetStudioFlow(controlled.client, "growth");
    const costFlow = createCostStudioFlow(controlled.client, "growth");
    const targetLoading = targetFlow.load();
    const costLoading = costFlow.load();
    await flush();
    // Cost flow reads drafts, video and cost in parallel; target flow reads settings, video, targets.
    const settingsDeferred = controlled.settingsGets.shift();
    const targetVideoDeferred = controlled.videoGets.shift();
    const costVideoDeferred = controlled.videoGets.shift();
    const targetDeferred = controlled.targetGets.shift();
    const draftDeferred = controlled.draftGets.shift();
    const costDeferred = controlled.costGets.shift();
    assert.ok(
      settingsDeferred &&
        targetVideoDeferred &&
        costVideoDeferred &&
        targetDeferred &&
        draftDeferred &&
        costDeferred,
    );
    targetDeferred.deferred.resolve({ targets: [target()], approvals: [] });
    targetVideoDeferred.deferred.resolve({
      videoState: videoState(JOB_ID),
      jobs: [job()],
      artifacts: [artifact()],
    });
    costVideoDeferred.deferred.resolve({
      videoState: videoState(JOB_ID),
      jobs: [job()],
      artifacts: [artifact()],
    });
    settingsDeferred.deferred.resolve(settings());
    draftDeferred.deferred.resolve([draft()]);
    costDeferred.deferred.resolve(costData());
    await flush();
    assert.equal(await targetLoading, true);
    assert.equal(await costLoading, true);

    // Start a cost estimate first; it is tracked as a pending cost write.
    const costAction = costFlow.createEstimate(JOB_ID);
    await flush();
    assert.equal(controlled.estimateCreates.length, 1);
    const estimateDeferred = controlled.estimateCreates[0];
    assert.ok(estimateDeferred !== undefined);
    // Target flow starts while the cost write is pending; its create must wait.
    const targetAction = targetFlow.createTarget(targetInput());
    await flush();
    assert.equal(controlled.targetCreates.length, 0, "target waits for pending cost write");
    // Resolve the cost write; target create now starts and settles.
    estimateDeferred.deferred.resolve(costEstimateResponse());
    assert.equal(await costAction, true);
    await flush();
    assert.equal(controlled.targetCreates.length, 1);
    const targetCreate = controlled.targetCreates[0];
    assert.ok(targetCreate !== undefined);
    targetCreate.deferred.resolve(targetMutationResponse());
    assert.equal(await targetAction, true);

    // Reverse direction: start a target write and verify cost flow waits for it
    // instead of deadlocking on reciprocal pending writes.
    const targetSave = targetFlow.saveTarget(TARGET_ID, targetInput({ title: "Changed" }));
    await flush();
    assert.equal(controlled.targetSaves.length, 1);
    const saveDeferred = controlled.targetSaves[0];
    assert.ok(saveDeferred !== undefined);
    const secondCostAction = costFlow.createEstimate(JOB_ID);
    await flush();
    assert.equal(controlled.estimateCreates.length, 1, "cost waits for pending target write");
    saveDeferred.deferred.resolve(
      targetMutationResponse({
        target: target({ title: "Changed", revision: 2 }),
        targets: [target({ title: "Changed", revision: 2 })],
      }),
    );
    assert.equal(await targetSave, true);
    await flush();
    assert.equal(controlled.estimateCreates.length, 2);
    const secondEstimate = controlled.estimateCreates[1];
    assert.ok(secondEstimate !== undefined);
    secondEstimate.deferred.resolve(costEstimateResponse());
    assert.equal(await secondCostAction, true);
    targetFlow.dispose();
    costFlow.dispose();
  });

  it("reconciles video and target writes on returning reads and maps conflict reloads", async () => {
    const controlled = createControlledClient();
    const targetFlow = createTargetStudioFlow(controlled.client, "growth");
    const videoFlow = createVideoStudioFlow(controlled.client, "growth");
    const targetLoading = targetFlow.load();
    await flush();
    const settingsDeferred = controlled.settingsGets.shift();
    const videoDeferred = controlled.videoGets.shift();
    const targetDeferred = controlled.targetGets.shift();
    assert.ok(settingsDeferred && videoDeferred && targetDeferred);
    // Video flow load also requests drafts/composer/video; target flow already
    // requested video first, so resolve target flow and then video flow separately.
    settingsDeferred.deferred.resolve(settings());
    videoDeferred.deferred.resolve({
      videoState: videoState(JOB_ID),
      jobs: [job()],
      artifacts: [artifact()],
    });
    targetDeferred.deferred.resolve({ targets: [target()], approvals: [] });
    assert.equal(await targetLoading, true);

    const videoLoading = videoFlow.load();
    await flush();
    const videoDraft = controlled.draftGets.shift();
    const videoComposer = controlled.composerGets.shift();
    const videoGet = controlled.videoGets.shift();
    assert.ok(videoDraft && videoComposer && videoGet);
    const pendingVideo = defer<void>();
    const trackedVideo = trackTargetWrite(
      controlled.client,
      "growth",
      Symbol("video-peer"),
      pendingVideo.promise,
    );
    videoDraft.deferred.resolve([draft()]);
    videoComposer.deferred.resolve(composerState());
    videoGet.deferred.resolve({
      videoState: videoState(JOB_ID),
      jobs: [job()],
      artifacts: [artifact()],
    });
    await flush();
    assert.equal(videoFlow.getSnapshot().loading, true);
    pendingVideo.resolve();
    await trackedVideo;
    await flush();
    // Video flow re-reads drafts, composer and video after pending write settles.
    assert.equal(controlled.draftGets.length, 1);
    const retryDraft = controlled.draftGets.shift();
    const retryComposer = controlled.composerGets.shift();
    const retryVideo = controlled.videoGets.shift();
    assert.ok(retryDraft && retryComposer && retryVideo);
    retryDraft.deferred.resolve([draft()]);
    retryComposer.deferred.resolve(composerState());
    retryVideo.deferred.resolve({
      videoState: videoState(JOB_ID),
      jobs: [job()],
      artifacts: [artifact()],
    });
    assert.equal(await videoLoading, true);

    // Target flow conflict action shows actionable conflict and reload refreshes all reads.
    const approve = targetFlow.approveTarget(TARGET_ID);
    await flush();
    assert.equal(controlled.targetApprovals.length, 1);
    controlled.targetApprovals[0]?.deferred.reject(
      new StudioClientError("conflict", "Target is stale."),
    );
    assert.equal(await approve, false);
    assert.equal(targetFlow.getSnapshot().actionProblem?.code, "conflict");
    assert.equal(targetFlow.getSnapshot().submitting, false);
    assert.equal(targetFlow.getSnapshot().targets[0]?.status, "draft");
    const reloading = targetFlow.reloadAfterConflict();
    await flush();
    assert.equal(controlled.settingsGets.length, 1);
    assert.equal(controlled.videoGets.length, 1);
    assert.equal(controlled.targetGets.length, 1);
    const freshTarget = target({ status: "approved", revision: 2, approvalId: APPROVAL_ID });
    await resolveTargetLoad(
      controlled,
      settings(),
      { videoState: videoState(JOB_ID), jobs: [job()], artifacts: [artifact()] },
      { targets: [freshTarget], approvals: [approval()] },
    );
    assert.equal(await reloading, true);
    assert.equal(targetFlow.getSnapshot().actionProblem, null);
    assert.equal(
      targetFlow.getSnapshot().actionNotice,
      "최신 타겟 리뷰 상태를 불러왔습니다. 다시 시도해 주세요.",
    );
    assert.equal(targetFlow.getSnapshot().targets[0]?.status, "approved");
    targetFlow.dispose();
    videoFlow.dispose();
  });

  it("maps unauthorized, forbidden, and unavailable target failures without replay", async () => {
    const controlled = createControlledClient();
    const flow = createTargetStudioFlow(controlled.client, "growth");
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
      {
        code: "unavailable",
        title: "로컬 타겟 리뷰 서비스에 연결할 수 없습니다.",
        detail: "서버가 실행 중인지 확인한 뒤 다시 시도해 주세요.",
      },
    ] as const;

    for (const testCase of cases) {
      const beforeGets = controlled.targetGets.length;
      const loading = flow.load();
      controlled.settingsGets.shift()?.deferred.reject(new StudioClientError(testCase.code, "Err"));
      controlled.videoGets.shift()?.deferred.reject(new StudioClientError(testCase.code, "Err"));
      controlled.targetGets.shift()?.deferred.reject(new StudioClientError(testCase.code, "Err"));
      assert.equal(await loading, false);
      assert.equal(controlled.targetGets.length, beforeGets);
      const problem = flow.getSnapshot().loadProblem;
      assert.equal(problem?.code, testCase.code);
      assert.equal(problem?.title, testCase.title);
      assert.equal(problem?.detail, testCase.detail);
    }

    const reload = flow.load();
    await resolveTargetLoad(
      controlled,
      settings(),
      { videoState: videoState(JOB_ID), jobs: [job()], artifacts: [artifact()] },
      { targets: [target()], approvals: [] },
    );
    assert.equal(await reload, true);

    for (const testCase of cases) {
      const approving = flow.approveTarget(TARGET_ID);
      await flush();
      assert.equal(controlled.targetApprovals.length, 1);
      controlled.targetApprovals
        .shift()
        ?.deferred.reject(new StudioClientError(testCase.code, "Err"));
      assert.equal(await approving, false);
      assert.equal(controlled.targetApprovals.length, 0);
      const problem = flow.getSnapshot().actionProblem;
      assert.equal(problem?.code, testCase.code);
      assert.equal(problem?.title, testCase.title);
      assert.equal(problem?.detail, testCase.detail);
    }
    flow.dispose();
  });
});
