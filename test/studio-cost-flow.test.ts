import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  costWriteSnapshot,
  createCostStudioFlow,
  pendingCostWriteDrain,
  trackCostWrite,
} from "../frontend/src/cost/cost-flow.ts";
import { type StudioClient, StudioClientError } from "../frontend/src/sources/client.ts";
import { createVideoStudioFlow } from "../frontend/src/video/video-flow.ts";
import {
  type ApproveCostEstimateRequest,
  BRAND_PRESETS,
  type BrandSnapshot,
  COST_MOCK_LINE_ITEMS,
  COST_MOCK_TOTAL_KRW,
  type ComposerState,
  type ConsumeCostApprovalRequest,
  type CostApproval,
  type CostApprovalActionResponse,
  type CostBudgetSummary,
  type CostEstimate,
  type CostEstimateResponse,
  type CostStudioData,
  type CreateCostEstimateRequest,
  type CreateVideoRenderJobRequest,
  type CreateVideoRenderJobResponse,
  type ReleaseCostApprovalRequest,
  type StoryboardDraft,
  type VideoJobSnapshot,
  type VideoRenderJob,
  type VideoStudioData,
  type VideoStudioState,
} from "../src/studio.ts";

const JOB_ID = "job_11111111-1111-4111-8111-111111111111";
const SECOND_JOB_ID = "job_33333333-3333-4333-8333-333333333333";
const ESTIMATE_ID = "est_22222222-2222-4222-8222-222222222222";
const SECOND_ESTIMATE_ID = "est_88888888-8888-4888-8999-888888888888";
const APPROVAL_ID = "apr_44444444-4444-4444-8444-444444444444";
const RESERVE_ID = "led_55555555-5555-4555-8555-555555555555";
const CONSUME_ID = "led_66666666-6666-4666-8666-666666666666";
const RELEASE_ID = "led_77777777-7777-4777-8777-777777777777";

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

interface ControlledCostClient {
  readonly client: StudioClient;
  readonly draftLists: Array<{ workspaceId: string; deferred: Deferred<StoryboardDraft[]> }>;
  readonly composerGets: Array<{ workspaceId: string; deferred: Deferred<ComposerState> }>;
  readonly videoGets: Array<{ workspaceId: string; deferred: Deferred<VideoStudioData> }>;
  readonly videoJobCreates: Array<{
    workspaceId: string;
    input: CreateVideoRenderJobRequest;
    deferred: Deferred<CreateVideoRenderJobResponse>;
  }>;
  readonly costGets: Array<{ workspaceId: string; deferred: Deferred<CostStudioData> }>;
  readonly estimateCreates: Array<{
    workspaceId: string;
    input: CreateCostEstimateRequest;
    deferred: Deferred<CostEstimateResponse>;
  }>;
  readonly approvals: Array<{
    workspaceId: string;
    input: ApproveCostEstimateRequest;
    deferred: Deferred<CostApprovalActionResponse>;
  }>;
  readonly consumptions: Array<{
    workspaceId: string;
    input: ConsumeCostApprovalRequest;
    deferred: Deferred<CostApprovalActionResponse>;
  }>;
  readonly releases: Array<{
    workspaceId: string;
    input: ReleaseCostApprovalRequest;
    deferred: Deferred<CostApprovalActionResponse>;
  }>;
}

function createControlledClient(): ControlledCostClient {
  const draftLists: ControlledCostClient["draftLists"] = [];
  const composerGets: ControlledCostClient["composerGets"] = [];
  const videoGets: ControlledCostClient["videoGets"] = [];
  const videoJobCreates: ControlledCostClient["videoJobCreates"] = [];
  const costGets: ControlledCostClient["costGets"] = [];
  const estimateCreates: ControlledCostClient["estimateCreates"] = [];
  const approvals: ControlledCostClient["approvals"] = [];
  const consumptions: ControlledCostClient["consumptions"] = [];
  const releases: ControlledCostClient["releases"] = [];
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
    getSettings() {
      throw new Error("Unused");
    },
    saveSettings() {
      throw new Error("Unused");
    },
    resetWorkspaceConfig() {
      throw new Error("Unused");
    },
    listDrafts(workspaceId) {
      const deferred = defer<StoryboardDraft[]>();
      draftLists.push({ workspaceId, deferred });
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
    approveCostEstimate(workspaceId, input) {
      const deferred = defer<CostApprovalActionResponse>();
      approvals.push({ workspaceId, input, deferred });
      return deferred.promise;
    },
    consumeCostApproval(workspaceId, input) {
      const deferred = defer<CostApprovalActionResponse>();
      consumptions.push({ workspaceId, input, deferred });
      return deferred.promise;
    },
    releaseCostApproval(workspaceId, input) {
      const deferred = defer<CostApprovalActionResponse>();
      releases.push({ workspaceId, input, deferred });
      return deferred.promise;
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
    videoJobCreates,
    costGets,
    estimateCreates,
    approvals,
    consumptions,
    releases,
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

function draft(): StoryboardDraft {
  return {
    id: "drf_cost",
    workspaceId: "growth",
    sourceId: "src_seed_manual",
    sourceKind: "manual",
    sourceTitle: "Seed Manual",
    name: "Cost Storyboard",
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
      youtube: { title: "Cost | YouTube", caption: "Hook #Shorts" },
      instagram: { title: "Cost | Reels", caption: "Hook #Reels" },
      tiktok: { title: "Cost | TikTok", caption: "Hook #TikTok" },
    },
    captionsEnabled: true,
    brandSnapshot: brandSnapshot(),
    brandSnapshotStale: false,
    revision: 1,
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
  };
}

function jobSnapshot(): VideoJobSnapshot {
  const baseDraft = draft();
  return {
    name: baseDraft.name,
    sourceTitle: baseDraft.sourceTitle,
    tone: baseDraft.tone,
    scenes: baseDraft.scenes,
    channelCopies: baseDraft.channelCopies,
    captionsEnabled: true,
    brandSnapshot: brandSnapshot(),
  };
}

function job(overrides: Partial<VideoRenderJob> = {}): VideoRenderJob {
  return {
    id: JOB_ID,
    workspaceId: "growth",
    draftId: "drf_cost",
    draftRevision: 1,
    brandRevision: 1,
    format: "9:16",
    channel: "youtube",
    status: "ready",
    snapshot: jobSnapshot(),
    brandSnapshotStale: false,
    revision: 1,
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
    ...overrides,
  };
}

function composerState(activeDraftId: string | null): ComposerState {
  return {
    workspaceId: "growth",
    activeDraftId,
    previewFormat: "9:16",
    previewChannel: "youtube",
    selectedSceneRole: "hook",
    revision: 1,
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
  };
}

function videoState(activeJobId: string | null): VideoStudioState {
  return {
    workspaceId: "growth",
    activeDraftId: "drf_cost",
    activeJobId,
    previewFormat: "9:16",
    previewChannel: "youtube",
    selectedSceneRole: "hook",
    revision: 2,
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
  };
}

function videoData(jobs: readonly VideoRenderJob[], activeJobId: string | null): VideoStudioData {
  return { videoState: videoState(activeJobId), jobs, artifacts: [] };
}

function estimate(overrides: Partial<CostEstimate> = {}): CostEstimate {
  return {
    id: ESTIMATE_ID,
    workspaceId: "growth",
    jobId: JOB_ID,
    jobRevision: 1,
    draftId: "drf_cost",
    draftRevision: 1,
    brandRevision: 1,
    bindingSha256: "a".repeat(64),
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
    ...overrides,
  };
}

function approval(overrides: Partial<CostApproval> = {}): CostApproval {
  return {
    id: APPROVAL_ID,
    workspaceId: "growth",
    estimateId: ESTIMATE_ID,
    jobId: JOB_ID,
    jobRevision: 1,
    draftId: "drf_cost",
    draftRevision: 1,
    brandRevision: 1,
    bindingSha256: "a".repeat(64),
    executionMode: "simulated",
    spendKind: "simulated",
    amountKrw: COST_MOCK_TOTAL_KRW,
    status: "reserved",
    revision: 1,
    expiresAt: "2026-12-30T00:15:00.000Z",
    approvedAt: "2026-12-30T00:01:00.000Z",
    settledAt: null,
    createdAt: "2026-12-30T00:01:00.000Z",
    updatedAt: "2026-12-30T00:01:00.000Z",
    ...overrides,
  };
}

function budget(overrides: Partial<CostBudgetSummary> = {}): CostBudgetSummary {
  return {
    workspaceId: "growth",
    month: "2026-12",
    monthlyBudgetKrw: 300000,
    spentKrw: 0,
    reservedKrw: 0,
    availableKrw: 300000,
    simulatedSpentKrw: 0,
    realSpentKrw: 0,
    currency: "KRW",
    ...overrides,
  };
}

function costData(overrides: Partial<CostStudioData> = {}): CostStudioData {
  return {
    estimates: [],
    approvals: [],
    ledger: [],
    budget: budget(),
    ...overrides,
  };
}

async function resolveGet(
  controlled: ControlledCostClient,
  index: number,
  payload: {
    readonly drafts?: readonly StoryboardDraft[];
    readonly video?: VideoStudioData;
    readonly cost?: CostStudioData;
    readonly composer?: ComposerState;
  },
): Promise<void> {
  const draftDeferred = controlled.draftLists[index]?.deferred;
  const videoDeferred = controlled.videoGets[index]?.deferred;
  const costDeferred = controlled.costGets[index]?.deferred;
  const composerDeferred = controlled.composerGets[index]?.deferred;
  if (payload.drafts !== undefined && draftDeferred !== undefined) {
    draftDeferred.resolve([...payload.drafts]);
  }
  if (payload.video !== undefined && videoDeferred !== undefined) {
    videoDeferred.resolve(payload.video);
  }
  if (payload.cost !== undefined && costDeferred !== undefined) {
    costDeferred.resolve(payload.cost);
  }
  if (payload.composer !== undefined && composerDeferred !== undefined) {
    composerDeferred.resolve(payload.composer);
  }
}

describe("cost studio flow", () => {
  it("loads jobs and estimates, serializes actions, and applies one-use approval state transitions", async () => {
    const controlled = createControlledClient();
    const flow = createCostStudioFlow(controlled.client, "growth");
    const loadPromise = flow.load();
    assert.equal(controlled.draftLists.length, 1);
    assert.equal(controlled.videoGets.length, 1);
    assert.equal(controlled.costGets.length, 1);
    await resolveGet(controlled, 0, {
      drafts: [draft()],
      video: videoData([job()], JOB_ID),
      cost: costData(),
    });
    assert.equal(await loadPromise, true);
    const loaded = flow.getSnapshot();
    assert.equal(loaded.jobs.length, 1);
    assert.equal(loaded.selectedJobId, JOB_ID);
    assert.equal(loaded.selectedEstimateId, null);
    assert.equal(loaded.loading, false);
    assert.equal(loaded.budget?.availableKrw, 300000);

    const createPromise = flow.createEstimate();
    assert.equal(controlled.estimateCreates.length, 1);
    assert.deepEqual(controlled.estimateCreates[0]?.input, {
      jobId: JOB_ID,
      expectedJobRevision: 1,
      expectedDraftRevision: 1,
      expectedBrandRevision: 1,
    });
    assert.equal(flow.getSnapshot().submitting, true);
    assert.equal(flow.getSnapshot().pendingAction, "estimate");
    assert.equal(await flow.createEstimate(), false);
    assert.equal(controlled.estimateCreates.length, 1);
    const pending = estimate();
    controlled.estimateCreates[0]?.deferred.resolve({
      ...costData({ estimates: [pending] }),
      estimate: pending,
    });
    assert.equal(await createPromise, true);
    const afterCreate = flow.getSnapshot();
    assert.equal(afterCreate.selectedEstimateId, ESTIMATE_ID);
    assert.equal(afterCreate.estimates[0]?.status, "pending");
    assert.equal(afterCreate.submitting, false);
    assert.equal(afterCreate.pendingAction, null);
    assert.match(afterCreate.actionNotice ?? "", /견적을 만들었습니다/);

    // Non-pending targets are ignored without calling the client.
    const missingEstimate = flow.approveEstimate("est_99999999-9999-4999-8999-999999999999");
    assert.equal(await missingEstimate, false);
    assert.equal(controlled.approvals.length, 0);

    const approvePromise = flow.approveEstimate(ESTIMATE_ID);
    assert.equal(controlled.approvals.length, 1);
    assert.deepEqual(controlled.approvals[0]?.input, {
      estimateId: ESTIMATE_ID,
      expectedRevision: 1,
      executionMode: "simulated",
      confirmedTotalKrw: COST_MOCK_TOTAL_KRW,
    });
    const approvedEstimate = estimate({
      status: "approved",
      approvalId: APPROVAL_ID,
      revision: 2,
    });
    const reservedApproval = approval();
    const reserveEntry = {
      id: RESERVE_ID,
      workspaceId: "growth" as const,
      estimateId: ESTIMATE_ID,
      approvalId: APPROVAL_ID,
      jobId: JOB_ID,
      entryType: "reserve" as const,
      spendKind: "simulated" as const,
      amountKrw: COST_MOCK_TOTAL_KRW,
      note: null,
      createdAt: "2026-12-30T00:01:00.000Z",
    };
    const reservedBudget = budget({ reservedKrw: 29000, availableKrw: 271000 });
    controlled.approvals[0]?.deferred.resolve({
      estimates: [approvedEstimate],
      approvals: [reservedApproval],
      ledger: [reserveEntry],
      budget: reservedBudget,
      estimate: approvedEstimate,
      approval: reservedApproval,
      ledgerEntry: reserveEntry,
    });
    assert.equal(await approvePromise, true);
    const afterApprove = flow.getSnapshot();
    assert.equal(afterApprove.estimates[0]?.status, "approved");
    assert.equal(afterApprove.approvals[0]?.status, "reserved");
    assert.equal(afterApprove.ledger.length, 1);
    assert.equal(afterApprove.budget?.reservedKrw, 29000);
    assert.match(afterApprove.actionNotice ?? "", /1회 승인/);

    assert.equal(await flow.consumeApproval("apr_99999999-9999-4999-8999-999999999999"), false);
    const consumePromise = flow.consumeApproval(APPROVAL_ID);
    assert.equal(controlled.consumptions.length, 1);
    assert.deepEqual(controlled.consumptions[0]?.input, {
      approvalId: APPROVAL_ID,
      expectedRevision: 1,
      executionMode: "simulated",
    });
    const consumedEstimate = estimate({
      status: "consumed",
      approvalId: APPROVAL_ID,
      revision: 3,
    });
    const consumedApproval = approval({
      status: "consumed",
      revision: 2,
      settledAt: "2026-12-30T00:02:00.000Z",
    });
    const consumeEntry = { ...reserveEntry, id: CONSUME_ID, entryType: "consume" as const };
    const consumedBudget = budget({
      spentKrw: 29000,
      reservedKrw: 0,
      availableKrw: 271000,
      simulatedSpentKrw: 29000,
    });
    controlled.consumptions[0]?.deferred.resolve({
      estimates: [consumedEstimate],
      approvals: [consumedApproval],
      ledger: [consumeEntry, reserveEntry],
      budget: consumedBudget,
      estimate: consumedEstimate,
      approval: consumedApproval,
      ledgerEntry: consumeEntry,
    });
    assert.equal(await consumePromise, true);
    const afterConsume = flow.getSnapshot();
    assert.equal(afterConsume.estimates[0]?.status, "consumed");
    assert.equal(afterConsume.budget?.spentKrw, 29000);
    assert.equal(await flow.releaseApproval(APPROVAL_ID), false);
    assert.equal(controlled.releases.length, 0);

    // A reserved approval can be released with an explicit disposition.
    const controlledRelease = createControlledClient();
    const releaseFlow = createCostStudioFlow(controlledRelease.client, "growth");
    const releaseLoad = releaseFlow.load();
    await resolveGet(controlledRelease, 0, {
      drafts: [draft()],
      video: videoData([job()], JOB_ID),
      cost: costData({
        estimates: [approvedEstimate],
        approvals: [reservedApproval],
        ledger: [reserveEntry],
        budget: reservedBudget,
      }),
    });
    assert.equal(await releaseLoad, true);
    const releasePromise = releaseFlow.releaseApproval(APPROVAL_ID, "declined");
    assert.equal(controlledRelease.releases.length, 1);
    assert.deepEqual(controlledRelease.releases[0]?.input, {
      approvalId: APPROVAL_ID,
      expectedRevision: 1,
      disposition: "declined",
    });
    const releasedEstimate = estimate({
      status: "declined",
      approvalId: APPROVAL_ID,
      revision: 3,
    });
    const releasedApproval = approval({
      status: "declined",
      revision: 2,
      settledAt: "2026-12-30T00:03:00.000Z",
    });
    const releaseEntry = {
      ...reserveEntry,
      id: RELEASE_ID,
      entryType: "release" as const,
      note: "declined",
    };
    controlledRelease.releases[0]?.deferred.resolve({
      estimates: [releasedEstimate],
      approvals: [releasedApproval],
      ledger: [releaseEntry, reserveEntry],
      budget: budget(),
      estimate: releasedEstimate,
      approval: releasedApproval,
      ledgerEntry: releaseEntry,
    });
    assert.equal(await releasePromise, true);
    assert.equal(releaseFlow.getSnapshot().estimates[0]?.status, "declined");
    assert.equal(releaseFlow.getSnapshot().budget?.reservedKrw, 0);
    assert.match(releaseFlow.getSnapshot().actionNotice ?? "", /거절/);
  });

  it("surfaces conflict and invalid action problems and reloads fresh cost state", async () => {
    const controlled = createControlledClient();
    const flow = createCostStudioFlow(controlled.client, "growth");
    const pending = estimate();
    const loadPromise = flow.load();
    await resolveGet(controlled, 0, {
      drafts: [draft()],
      video: videoData([job()], JOB_ID),
      cost: costData({ estimates: [pending] }),
    });
    assert.equal(await loadPromise, true);

    const approvePromise = flow.approveEstimate(ESTIMATE_ID);
    assert.equal(controlled.approvals.length, 1);
    controlled.approvals[0]?.deferred.reject(
      new StudioClientError("conflict", "Estimate expired or stale."),
    );
    assert.equal(await approvePromise, false);
    const conflicted = flow.getSnapshot();
    assert.equal(conflicted.submitting, false);
    assert.equal(conflicted.actionProblem?.code, "conflict");
    assert.equal(conflicted.actionProblem?.title, "현재 견적 또는 예산 상태가 오래되었습니다.");
    assert.equal(conflicted.actionNotice, null);

    const reloadPromise = flow.reloadAfterConflict();
    assert.equal(controlled.draftLists.length, 2);
    assert.equal(controlled.videoGets.length, 2);
    assert.equal(controlled.costGets.length, 2);
    assert.equal(flow.getSnapshot().reloading, true);
    const expired = estimate({ status: "expired", revision: 2 });
    await resolveGet(controlled, 1, {
      drafts: [draft()],
      video: videoData([job()], JOB_ID),
      cost: costData({ estimates: [expired] }),
    });
    assert.equal(await reloadPromise, true);
    const reloaded = flow.getSnapshot();
    assert.equal(reloaded.reloading, false);
    assert.equal(reloaded.actionProblem, null);
    assert.equal(reloaded.estimates[0]?.status, "expired");
    assert.match(reloaded.actionNotice ?? "", /최신 비용 상태/);

    // Reload requires a current conflict and invalid errors keep their issues.
    assert.equal(await flow.reloadAfterConflict(), false);
    const invalidFlow = createCostStudioFlow(controlled.client, "growth");
    const invalidLoad = invalidFlow.load();
    await resolveGet(controlled, 2, {
      drafts: [draft()],
      video: videoData([job()], JOB_ID),
      cost: costData({ estimates: [pending] }),
    });
    assert.equal(await invalidLoad, true);
    const invalidPromise = invalidFlow.approveEstimate(ESTIMATE_ID);
    controlled.approvals[1]?.deferred.reject(
      new StudioClientError("invalid", "Bad confirm total.", ["confirmedTotalKrw mismatch"]),
    );
    assert.equal(await invalidPromise, false);
    assert.equal(invalidFlow.getSnapshot().actionProblem?.code, "invalid");
    assert.deepEqual(invalidFlow.getSnapshot().actionProblem?.issues, [
      "confirmedTotalKrw mismatch",
    ]);
  });

  it("reconciles in-flight cost writes across remount and video job creation across navigation", async () => {
    const controlled = createControlledClient();
    const firstFlow = createCostStudioFlow(controlled.client, "growth");
    const firstLoad = firstFlow.load();
    await resolveGet(controlled, 0, {
      drafts: [draft()],
      video: videoData([job()], JOB_ID),
      cost: costData(),
    });
    assert.equal(await firstLoad, true);

    const createPromise = firstFlow.createEstimate();
    assert.equal(controlled.estimateCreates.length, 1);
    assert.equal(costWriteSnapshot(controlled.client, "growth").pending.size >= 1, true);

    // Remount cost studio while the estimate write is still in flight.
    const secondFlow = createCostStudioFlow(controlled.client, "growth");
    const secondLoad = secondFlow.load();
    assert.equal(controlled.draftLists.length, 2);
    assert.equal(controlled.videoGets.length, 2);
    assert.equal(controlled.costGets.length, 2);
    await resolveGet(controlled, 1, {
      drafts: [draft()],
      video: videoData([job()], JOB_ID),
      cost: costData(),
    });
    await flush();
    assert.equal(secondFlow.getSnapshot().loading, true);

    const pending = estimate();
    controlled.estimateCreates[0]?.deferred.resolve({
      ...costData({ estimates: [pending] }),
      estimate: pending,
    });
    assert.equal(await createPromise, true);
    assert.equal(costWriteSnapshot(controlled.client, "growth").pending.size, 0);
    await flush();
    assert.equal(controlled.draftLists.length, 3);
    assert.equal(controlled.videoGets.length, 3);
    assert.equal(controlled.costGets.length, 3);
    await resolveGet(controlled, 2, {
      drafts: [draft()],
      video: videoData([job()], JOB_ID),
      cost: costData({ estimates: [pending] }),
    });
    assert.equal(await secondLoad, true);
    const afterRemount = secondFlow.getSnapshot();
    assert.equal(afterRemount.estimates.length, 1);
    assert.equal(afterRemount.selectedEstimateId, ESTIMATE_ID);

    // A pending video render-job creation from another route also delays cost loads.
    const navigationClient = createControlledClient();
    const videoFlow = createVideoStudioFlow(navigationClient.client, "growth");
    const videoLoad = videoFlow.load();
    assert.equal(navigationClient.draftLists.length, 1);
    assert.equal(navigationClient.composerGets.length, 1);
    assert.equal(navigationClient.videoGets.length, 1);
    await resolveGet(navigationClient, 0, {
      drafts: [draft()],
      composer: composerState("drf_cost"),
      video: videoData([], null),
    });
    assert.equal(await videoLoad, true);

    const jobCreatePromise = videoFlow.createJob();
    assert.equal(navigationClient.videoJobCreates.length, 1);
    const costFlow = createCostStudioFlow(navigationClient.client, "growth");
    const costLoad = costFlow.load();
    assert.equal(navigationClient.draftLists.length, 2);
    assert.equal(navigationClient.videoGets.length, 2);
    assert.equal(navigationClient.costGets.length, 1);
    navigationClient.draftLists[1]?.deferred.resolve([draft()]);
    navigationClient.videoGets[1]?.deferred.resolve(videoData([], null));
    navigationClient.costGets[0]?.deferred.resolve(costData());
    await flush();
    assert.equal(costFlow.getSnapshot().loading, true);

    const createdJob = job({ id: SECOND_JOB_ID });
    navigationClient.videoJobCreates[0]?.deferred.resolve({
      job: createdJob,
      videoState: videoState(SECOND_JOB_ID),
    });
    assert.equal(await jobCreatePromise, true);
    await flush();
    assert.equal(navigationClient.draftLists.length, 3);
    assert.equal(navigationClient.videoGets.length, 3);
    assert.equal(navigationClient.costGets.length, 2);
    navigationClient.draftLists[2]?.deferred.resolve([draft()]);
    navigationClient.videoGets[2]?.deferred.resolve(videoData([createdJob], SECOND_JOB_ID));
    navigationClient.costGets[1]?.deferred.resolve(costData());
    assert.equal(await costLoad, true);
    const navigationSnapshot = costFlow.getSnapshot();
    assert.equal(navigationSnapshot.jobs.length, 1);
    assert.equal(navigationSnapshot.selectedJobId, SECOND_JOB_ID);
    assert.equal(navigationSnapshot.loading, false);
  });

  it("excludes a flow's own pending cost write from drains while awaiting prior external writes", async () => {
    const controlled = createControlledClient();
    const ownOwner = Symbol("self-flow");
    const externalOwner = Symbol("external-flow");
    const own = defer<void>();
    const external = defer<void>();
    trackCostWrite(controlled.client, "growth", ownOwner, own.promise);
    trackCostWrite(controlled.client, "growth", externalOwner, external.promise);
    assert.equal(costWriteSnapshot(controlled.client, "growth").pending.size, 2);

    let drained = false;
    const drain = pendingCostWriteDrain(controlled.client, "growth", ownOwner);
    assert.ok(drain);
    const drainedPromise = drain.then(() => {
      drained = true;
    });
    await flush();
    assert.equal(drained, false);

    external.resolve(undefined);
    await drainedPromise;
    assert.equal(drained, true);
    // The flow's own operation is still pending, but it did not wait on itself.
    assert.equal(costWriteSnapshot(controlled.client, "growth").pending.size, 1);

    own.resolve(undefined);
    await own.promise;
    await flush();
    assert.equal(costWriteSnapshot(controlled.client, "growth").pending.size, 0);
  });

  it("keeps two already-loaded flows from mutually waiting during concurrent writes and refreshes", async () => {
    const controlled = createControlledClient();
    const flowA = createCostStudioFlow(controlled.client, "growth");
    const flowB = createCostStudioFlow(controlled.client, "growth");
    const loadA = flowA.load();
    const loadB = flowB.load();
    assert.equal(controlled.draftLists.length, 2);
    assert.equal(controlled.videoGets.length, 2);
    assert.equal(controlled.costGets.length, 2);
    await resolveGet(controlled, 0, {
      drafts: [draft()],
      video: videoData([job()], JOB_ID),
      cost: costData(),
    });
    await resolveGet(controlled, 1, {
      drafts: [draft()],
      video: videoData([job()], JOB_ID),
      cost: costData(),
    });
    assert.equal(await loadA, true);
    assert.equal(await loadB, true);

    // Simulate a prior external pending write while both loaded flows start a
    // cost action concurrently: A waits on the external write, B waits on A,
    // and neither may wait on the other in a cycle.
    const externalOwner = Symbol("external-write");
    const external = defer<void>();
    trackCostWrite(controlled.client, "growth", externalOwner, external.promise);
    const actionA = flowA.createEstimate();
    const actionB = flowB.createEstimate();
    assert.equal(controlled.estimateCreates.length, 0);
    external.resolve(undefined);
    await flush();
    assert.equal(controlled.estimateCreates.length, 1);
    const estimateA = estimate({ id: ESTIMATE_ID });
    controlled.estimateCreates[0]?.deferred.resolve({
      ...costData({ estimates: [estimateA] }),
      estimate: estimateA,
    });
    assert.equal(await actionA, true);
    await flush();
    assert.equal(controlled.estimateCreates.length, 2);
    const estimateB = estimate({
      id: SECOND_ESTIMATE_ID,
      createdAt: "2026-12-30T00:01:00.000Z",
      updatedAt: "2026-12-30T00:01:00.000Z",
    });
    controlled.estimateCreates[1]?.deferred.resolve({
      ...costData({ estimates: [estimateB, estimateA] }),
      estimate: estimateB,
    });
    assert.equal(await actionB, true);
    assert.equal(flowA.getSnapshot().estimates.length, 1);
    assert.equal(flowB.getSnapshot().estimates.length, 2);

    // Concurrent loads on both already-loaded flows settle independently.
    const refreshA = flowA.load();
    const refreshB = flowB.load();
    assert.equal(controlled.draftLists.length, 4);
    assert.equal(controlled.videoGets.length, 4);
    assert.equal(controlled.costGets.length, 4);
    await resolveGet(controlled, 2, {
      drafts: [draft()],
      video: videoData([job()], JOB_ID),
      cost: costData({ estimates: [estimateA] }),
    });
    await resolveGet(controlled, 3, {
      drafts: [draft()],
      video: videoData([job()], JOB_ID),
      cost: costData({ estimates: [estimateB, estimateA] }),
    });
    assert.equal(await refreshA, true);
    assert.equal(await refreshB, true);
    assert.equal(flowA.getSnapshot().loading, false);
    assert.equal(flowB.getSnapshot().loading, false);
    assert.equal(costWriteSnapshot(controlled.client, "growth").pending.size, 0);
  });

  for (const mode of ["load", "reload"] as const) {
    it(`refreshes completed video and draft reads after a preview save during cost ${mode}`, async () => {
      const controlled = createControlledClient();
      const preview = job({ revision: 2, status: "preview" });
      const client: StudioClient = {
        ...controlled.client,
        async saveVideoArtifact() {
          return {
            job: preview,
            artifact: {
              id: "art_11111111-1111-4111-8111-111111111111",
              workspaceId: "growth",
              jobId: JOB_ID,
              draftId: preview.draftId,
              draftRevision: 1,
              brandRevision: 1,
              brandSnapshot: brandSnapshot(),
              kind: "preview-frame",
              mimeType: "image/png",
              filename: "frame.png",
              byteSize: 3,
              sha256: "a".repeat(64),
              createdAt: preview.updatedAt,
            },
          };
        },
      };
      const video = createVideoStudioFlow(client, "growth");
      const flow = createCostStudioFlow(client, "growth");
      const initial = { drafts: [draft()], video: videoData([job()], JOB_ID) };
      const videoLoad = video.load();
      await resolveGet(controlled, 0, { ...initial, composer: composerState("drf_cost") });
      assert.equal(await videoLoad, true);
      if (mode === "reload") {
        const first = flow.load();
        await resolveGet(controlled, 1, initial);
        controlled.costGets[0]?.deferred.resolve(costData());
        assert.equal(await first, true);
        const action = flow.createEstimate();
        controlled.estimateCreates[0]?.deferred.reject(new StudioClientError("conflict", "Stale"));
        assert.equal(await action, false);
      }
      const index = controlled.draftLists.length;
      const loading = mode === "load" ? flow.load() : flow.reloadAfterConflict();
      await resolveGet(controlled, index, mode === "load" ? initial : { video: initial.video });
      if (mode === "reload") controlled.costGets[index - 1]?.deferred.resolve(costData());
      await flush();
      assert.equal(
        await video.saveArtifact(job(), {
          kind: "preview-frame",
          filename: "frame.png",
          mimeType: "image/png",
          bytesBase64: "AAAA",
        }),
        true,
      );
      if (mode === "load") controlled.costGets[index - 1]?.deferred.resolve(costData());
      else controlled.draftLists[index]?.deferred.resolve([draft()]);
      await flush();
      assert.equal(controlled.videoGets.length, index + 2);
      assert.equal(controlled.draftLists.length, index + 2);
      controlled.costGets[index]?.deferred.resolve(costData());
      await resolveGet(controlled, index + 1, {
        drafts: [{ ...draft(), revision: 2 }],
        video: videoData([preview], JOB_ID),
      });
      assert.equal(await loading, true);
      assert.equal(flow.getSnapshot().jobs[0]?.revision, 2);
      assert.equal(flow.getSnapshot().drafts[0]?.revision, 2);
    });
  }

  it("re-reads cost data when a write completes after the cost read while draft and video reads are pending", async () => {
    const controlled = createControlledClient();
    const flow = createCostStudioFlow(controlled.client, "growth");
    const loadPromise = flow.load();
    assert.equal(controlled.draftLists.length, 1);
    assert.equal(controlled.videoGets.length, 1);
    assert.equal(controlled.costGets.length, 1);

    // Cost read completes first with stale data while draft/video reads remain pending.
    controlled.costGets[0]?.deferred.resolve(costData());
    await flush();
    assert.equal(flow.getSnapshot().loading, true);
    assert.equal(controlled.costGets.length, 1);

    // Another write completes after the cost read while draft/video reads are pending.
    const external = defer<void>();
    const tracked = trackCostWrite(
      controlled.client,
      "growth",
      Symbol("external-write"),
      external.promise,
    );
    external.resolve(undefined);
    await tracked;
    await flush();

    controlled.draftLists[0]?.deferred.resolve([draft()]);
    controlled.videoGets[0]?.deferred.resolve(videoData([job()], JOB_ID));
    await flush();
    assert.equal(controlled.draftLists.length, 2);
    assert.equal(controlled.videoGets.length, 2);
    controlled.draftLists[1]?.deferred.resolve([draft()]);
    controlled.videoGets[1]?.deferred.resolve(videoData([job()], JOB_ID));
    await flush();

    // The view helper must re-read cost because the cost result predates the write.
    assert.equal(controlled.costGets.length, 2);
    const freshEstimate = estimate({ id: SECOND_ESTIMATE_ID });
    controlled.costGets[1]?.deferred.resolve(costData({ estimates: [freshEstimate] }));
    assert.equal(await loadPromise, true);
    const snapshot = flow.getSnapshot();
    assert.equal(snapshot.loading, false);
    assert.equal(snapshot.estimates.length, 1);
    assert.equal(snapshot.estimates[0]?.id, SECOND_ESTIMATE_ID);
    assert.equal(snapshot.selectedEstimateId, SECOND_ESTIMATE_ID);
  });

  it("maps unauthorized and forbidden failures to session and permission problems", async () => {
    const controlled = createControlledClient();
    const flow = createCostStudioFlow(controlled.client, "growth");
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
      controlled.videoGets[index]?.deferred.reject(new StudioClientError(testCase.code, "Denied"));
      controlled.costGets[index]?.deferred.reject(new StudioClientError(testCase.code, "Denied"));
      assert.equal(await loading, false);
      const problem = flow.getSnapshot().loadProblem;
      assert.equal(problem?.code, testCase.code);
      assert.equal(problem?.title, testCase.title);
      assert.equal(problem?.detail, testCase.detail);
    }
  });
});
