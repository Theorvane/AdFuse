import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createQueueStudioFlow,
  pendingQueueWriteDrain,
  queueWriteSnapshotForOwner,
} from "../frontend/src/queue/queue-flow.ts";
import { trackQueueWrite } from "../frontend/src/queue/queue-writes.ts";
import { type StudioClient, StudioClientError } from "../frontend/src/sources/client.ts";
import { createTargetStudioFlow } from "../frontend/src/targets/target-flow.ts";
import { trackTargetWrite } from "../frontend/src/targets/target-writes.ts";
import {
  BRAND_PRESETS,
  type BrandSnapshot,
  type ClaimPublishRequest,
  type PublishAnalytics,
  type PublishAttempt,
  type PublishEvent,
  type PublishReceipt,
  type QueueMutationResponse,
  type QueueStudioData,
  type ReconcilePublishRequest,
  type RetryPublishRequest,
  type ReviewTarget,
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
const ATTEMPT_ID = "att_11111111-1111-4111-8111-111111111111";
const RETRY_ATTEMPT_ID = "att_22222222-2222-4222-8222-222222222222";
const RECEIPT_ID = "rcp_11111111-1111-4111-8111-111111111111";
const EVENT_ID = "evt_11111111-1111-4111-8111-111111111111";
const KEY1 = "idem_flow_key_0001";
const KEY2 = "idem_flow_key_0002";
const NOW = "2027-01-02T05:00:00.000Z";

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
    activeDraftId: "drf_flow",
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
    name: "Queue storyboard",
    sourceTitle: "Seed Manual",
    tone: BRAND_PRESETS.theorvane.tone,
    scenes: [
      { role: "hook", title: "Hook", script: "Hook", caption: "Hook", durationSeconds: 3 },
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
      youtube: { title: "YT", caption: "YT caption" },
      instagram: { title: "IG", caption: "IG caption" },
      tiktok: { title: "TT", caption: "TT caption" },
    },
    captionsEnabled: true,
    brandSnapshot: brandSnapshot(),
  };
}

function job(overrides: Partial<VideoRenderJob> = {}): VideoRenderJob {
  return {
    id: JOB_ID,
    workspaceId: "growth",
    draftId: "drf_flow",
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

function artifact(): VideoArtifact {
  return {
    id: ARTIFACT_ID,
    workspaceId: "growth",
    jobId: JOB_ID,
    draftId: "drf_flow",
    draftRevision: 1,
    brandRevision: 1,
    brandSnapshot: brandSnapshot(),
    kind: "fallback-image",
    mimeType: "image/png",
    filename: "queue.png",
    byteSize: 8,
    sha256: "a".repeat(64),
    createdAt: "2026-12-30T00:00:00.000Z",
  };
}

function target(overrides: Partial<ReviewTarget> = {}): ReviewTarget {
  return {
    id: TARGET_ID,
    workspaceId: "growth",
    jobId: JOB_ID,
    jobRevision: 2,
    draftId: "drf_flow",
    draftRevision: 1,
    brandRevision: 1,
    artifactId: ARTIFACT_ID,
    mediaSha256: "a".repeat(64),
    mediaByteSize: 8,
    mediaKind: "fallback-image",
    mediaMimeType: "image/png",
    mediaFilename: "queue.png",
    format: "9:16",
    channel: "youtube",
    account: "@theorvane",
    title: "Queue target",
    caption: "Queue caption",
    scheduledDate: "2027-01-02",
    scheduledTime: "10:30",
    scheduledTimezone: "Asia/Seoul",
    scheduledAt: "2027-01-02T01:30:00.000Z",
    status: "approved",
    bindingSha256: "b".repeat(64),
    approvalId: APPROVAL_ID,
    revision: 2,
    approvedAt: NOW,
    revokedAt: null,
    revokedReason: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function attempt(overrides: Partial<PublishAttempt> = {}): PublishAttempt {
  return {
    id: ATTEMPT_ID,
    workspaceId: "growth",
    targetId: TARGET_ID,
    parentAttemptId: null,
    targetRevision: 2,
    bindingSha256: "b".repeat(64),
    channel: "youtube",
    format: "9:16",
    title: "Queue target",
    account: "@theorvane",
    idempotencyKey: KEY1,
    attemptNumber: 1,
    status: "failed",
    simulatedOnly: true,
    revision: 1,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function receipt(overrides: Partial<PublishReceipt> = {}): PublishReceipt {
  return {
    id: RECEIPT_ID,
    workspaceId: "growth",
    attemptId: ATTEMPT_ID,
    targetId: TARGET_ID,
    targetRevision: 2,
    bindingSha256: "b".repeat(64),
    channel: "youtube",
    format: "9:16",
    title: "Queue target",
    account: "@theorvane",
    idempotencyKey: KEY1,
    outcome: "failed",
    retryable: true,
    simulatedOnly: true,
    reference: "sim_11111111-1111-4111-8111-111111111111",
    message: "Simulated failure",
    reconciledFromUnknown: false,
    reconciledAt: null,
    reconciliationIdempotencyKey: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function event(overrides: Partial<PublishEvent> = {}): PublishEvent {
  return {
    id: EVENT_ID,
    workspaceId: "growth",
    attemptId: ATTEMPT_ID,
    targetId: TARGET_ID,
    kind: "attempt-claimed",
    outcome: "failed",
    message: "Simulated claim",
    occurredAt: NOW,
    ...overrides,
  };
}

function analytics(overrides: Partial<PublishAnalytics> = {}): PublishAnalytics {
  return {
    workspaceId: "growth",
    generatedAt: NOW,
    seriesBasis: "receipt-created-at-kst-date",
    totalAttempts: 1,
    totalReceipts: 1,
    totalRetries: 0,
    totalReconciliations: 0,
    pendingUnknown: 0,
    outcomes: { uploaded: 0, published: 0, "inbox-draft": 0, failed: 1, unknown: 0 },
    channels: [
      {
        channel: "youtube",
        totalAttempts: 1,
        totalReceipts: 1,
        totalRetries: 0,
        totalReconciliations: 0,
        pendingUnknown: 0,
        outcomes: { uploaded: 0, published: 0, "inbox-draft": 0, failed: 1, unknown: 0 },
      },
      {
        channel: "instagram",
        totalAttempts: 0,
        totalReceipts: 0,
        totalRetries: 0,
        totalReconciliations: 0,
        pendingUnknown: 0,
        outcomes: { uploaded: 0, published: 0, "inbox-draft": 0, failed: 0, unknown: 0 },
      },
      {
        channel: "tiktok",
        totalAttempts: 0,
        totalReceipts: 0,
        totalRetries: 0,
        totalReconciliations: 0,
        pendingUnknown: 0,
        outcomes: { uploaded: 0, published: 0, "inbox-draft": 0, failed: 0, unknown: 0 },
      },
    ],
    series: [
      {
        date: "2027-01-02",
        channel: "youtube",
        totalAttempts: 1,
        totalReceipts: 1,
        totalRetries: 0,
        totalReconciliations: 0,
        pendingUnknown: 0,
        outcomes: { uploaded: 0, published: 0, "inbox-draft": 0, failed: 1, unknown: 0 },
      },
    ],
    ...overrides,
  };
}

function queueData(overrides: Partial<QueueStudioData> = {}): QueueStudioData {
  return {
    attempts: [attempt()],
    receipts: [receipt()],
    events: [event()],
    analytics: analytics(),
    ...overrides,
  };
}

function mutationResponse(overrides: Partial<QueueMutationResponse> = {}): QueueMutationResponse {
  const data = queueData();
  return {
    ...data,
    applied: true,
    attempt: attempt(),
    receipt: receipt(),
    ...overrides,
  };
}

function targetMutation(overrides: Partial<TargetMutationResponse> = {}): TargetMutationResponse {
  const changed = target({ status: "revoked", revokedReason: "manual", revision: 3 });
  return {
    target: changed,
    approval: null,
    targets: [changed],
    approvals: [],
    ...overrides,
  };
}

interface ControlledClient {
  readonly client: StudioClient;
  readonly queueGets: Array<{
    readonly workspaceId: string;
    readonly deferred: Deferred<QueueStudioData>;
  }>;
  readonly queueClaims: Array<{
    readonly workspaceId: string;
    readonly input: ClaimPublishRequest;
    readonly deferred: Deferred<QueueMutationResponse>;
  }>;
  readonly queueRetries: Array<{
    readonly workspaceId: string;
    readonly input: RetryPublishRequest;
    readonly deferred: Deferred<QueueMutationResponse>;
  }>;
  readonly queueReconciles: Array<{
    readonly workspaceId: string;
    readonly input: ReconcilePublishRequest;
    readonly deferred: Deferred<QueueMutationResponse>;
  }>;
  readonly settingsGets: Array<{ readonly deferred: Deferred<WorkspaceSettings> }>;
  readonly videoGets: Array<{ readonly deferred: Deferred<VideoStudioData> }>;
  readonly targetGets: Array<{ readonly deferred: Deferred<TargetStudioData> }>;
  readonly targetRevokes: Array<{
    readonly input: unknown;
    readonly deferred: Deferred<TargetMutationResponse>;
  }>;
}

function createControlledClient(): ControlledClient {
  const queueGets: ControlledClient["queueGets"] = [];
  const queueClaims: ControlledClient["queueClaims"] = [];
  const queueRetries: ControlledClient["queueRetries"] = [];
  const queueReconciles: ControlledClient["queueReconciles"] = [];
  const settingsGets: ControlledClient["settingsGets"] = [];
  const videoGets: ControlledClient["videoGets"] = [];
  const targetGets: ControlledClient["targetGets"] = [];
  const targetRevokes: ControlledClient["targetRevokes"] = [];
  const unused = () => {
    throw new Error("Unused in queue flow test");
  };
  const client: StudioClient = {
    listSources: unused,
    saveSource: unused,
    getBrandKit: unused,
    saveBrandKit: unused,
    getSettings() {
      const deferred = defer<WorkspaceSettings>();
      settingsGets.push({ deferred });
      return deferred.promise;
    },
    saveSettings: unused,
    resetWorkspaceConfig: unused,
    listDrafts: unused,
    createDraft: unused,
    saveDraft: unused,
    reapplyDraftBrand: unused,
    getComposerState: unused,
    saveComposerState: unused,
    getVideoStudio() {
      const deferred = defer<VideoStudioData>();
      videoGets.push({ deferred });
      return deferred.promise;
    },
    saveVideoStudioState: unused,
    createVideoJob: unused,
    saveVideoArtifact: unused,
    getVideoArtifactContent: unused,
    getCostStudio: unused,
    createCostEstimate: unused,
    approveCostEstimate: unused,
    consumeCostApproval: unused,
    releaseCostApproval: unused,
    getTargetStudio() {
      const deferred = defer<TargetStudioData>();
      targetGets.push({ deferred });
      return deferred.promise;
    },
    createTarget: unused,
    saveTarget: unused,
    approveTarget: unused,
    revokeTarget(_workspaceId, input) {
      const deferred = defer<TargetMutationResponse>();
      targetRevokes.push({ input, deferred });
      return deferred.promise;
    },
    getQueueStudio(workspaceId) {
      const deferred = defer<QueueStudioData>();
      queueGets.push({ workspaceId, deferred });
      return deferred.promise;
    },
    claimPublishTarget(workspaceId, input) {
      const deferred = defer<QueueMutationResponse>();
      queueClaims.push({ workspaceId, input, deferred });
      return deferred.promise;
    },
    retryPublishAttempt(workspaceId, input) {
      const deferred = defer<QueueMutationResponse>();
      queueRetries.push({ workspaceId, input, deferred });
      return deferred.promise;
    },
    reconcilePublishAttempt(workspaceId, input) {
      const deferred = defer<QueueMutationResponse>();
      queueReconciles.push({ workspaceId, input, deferred });
      return deferred.promise;
    },
    getAnalyticsStudio: unused,
  };
  return {
    client,
    queueGets,
    queueClaims,
    queueRetries,
    queueReconciles,
    settingsGets,
    videoGets,
    targetGets,
    targetRevokes,
  };
}

async function resolveTargetLoad(controlled: ControlledClient): Promise<void> {
  const settingsGet = controlled.settingsGets.shift();
  const videoGet = controlled.videoGets.shift();
  const targetGet = controlled.targetGets.shift();
  assert.ok(settingsGet && videoGet && targetGet);
  settingsGet.deferred.resolve(settings());
  videoGet.deferred.resolve({
    videoState: videoState(JOB_ID),
    jobs: [job()],
    artifacts: [artifact()],
  });
  targetGet.deferred.resolve({ targets: [target()], approvals: [] });
  await flush();
}

function claimInput(overrides: Partial<ClaimPublishRequest> = {}): ClaimPublishRequest {
  return {
    targetId: TARGET_ID,
    expectedRevision: 2,
    confirmedBindingSha256: "b".repeat(64),
    idempotencyKey: KEY1,
    simulatedOutcome: "failed",
    ...overrides,
  };
}

describe("queue studio flow async coordination", () => {
  it("loads and sorts queue attempts, receipts, events and analytics from the SQLite-backed read", async () => {
    const controlled = createControlledClient();
    const flow = createQueueStudioFlow(controlled.client, "growth");
    const loading = flow.load();
    await flush();
    assert.equal(controlled.queueGets.length, 1);
    controlled.queueGets[0]?.deferred.resolve(queueData());
    assert.equal(await loading, true);
    const snapshot = flow.getSnapshot();
    assert.equal(snapshot.loading, false);
    assert.equal(snapshot.attempts.length, 1);
    assert.equal(snapshot.receipts.length, 1);
    assert.equal(snapshot.events.length, 1);
    assert.equal(snapshot.analytics?.totalReceipts, 1);
    flow.dispose();
  });

  it("re-reads the full queue view after an interleaving write completes during load and after remount", async () => {
    const controlled = createControlledClient();
    const flow = createQueueStudioFlow(controlled.client, "growth");
    const loading = flow.load();
    await flush();
    assert.equal(controlled.queueGets.length, 1);
    const pendingWrite = defer<void>();
    const tracked = trackQueueWrite(
      controlled.client,
      "growth",
      Symbol("other-flow"),
      pendingWrite.promise,
    );
    controlled.queueGets[0]?.deferred.resolve(queueData());
    await flush();
    assert.equal(flow.getSnapshot().loading, true, "stale read not committed while write pending");
    pendingWrite.resolve();
    await tracked;
    await flush();
    assert.equal(controlled.queueGets.length, 2);
    const freshData = queueData({
      analytics: analytics({
        totalReceipts: 2,
        totalRetries: 1,
        outcomes: { uploaded: 0, published: 1, "inbox-draft": 0, failed: 1, unknown: 0 },
      }),
    });
    controlled.queueGets[1]?.deferred.resolve(freshData);
    assert.equal(await loading, true);
    assert.equal(flow.getSnapshot().analytics?.totalReceipts, 2);
    assert.equal(flow.getSnapshot().analytics?.totalRetries, 1);

    controlled.queueGets.length = 0;
    flow.dispose();
    const writer = createQueueStudioFlow(controlled.client, "growth");
    const writerLoading = writer.load();
    await flush();
    assert.equal(controlled.queueGets.length, 1);
    controlled.queueGets[0]?.deferred.resolve(queueData());
    assert.equal(await writerLoading, true);
    const claim = writer.claimTarget(claimInput());
    await flush();
    assert.equal(controlled.queueClaims.length, 1);
    const pendingClaim = controlled.queueClaims[0];
    assert.ok(pendingClaim !== undefined);
    if (pendingClaim === undefined) return;
    controlled.queueGets.length = 0;
    const remounted = createQueueStudioFlow(controlled.client, "growth");
    const remountedLoad = remounted.load();
    await flush();
    assert.equal(controlled.queueGets.length, 1);
    controlled.queueGets[0]?.deferred.resolve(queueData());
    await flush();
    assert.equal(remounted.getSnapshot().loading, true);
    const retryAttempt = attempt({
      id: RETRY_ATTEMPT_ID,
      attemptNumber: 2,
      parentAttemptId: ATTEMPT_ID,
    });
    const retryReceipt = receipt({
      id: "rcp_22222222-2222-4222-8222-222222222222",
      attemptId: RETRY_ATTEMPT_ID,
      idempotencyKey: KEY2,
    });
    pendingClaim.deferred.resolve(
      mutationResponse({
        attempt: retryAttempt,
        receipt: retryReceipt,
        attempts: [retryAttempt, attempt()],
        receipts: [retryReceipt, receipt()],
        events: [event()],
      }),
    );
    assert.equal(await claim, true);
    assert.equal(writer.getSnapshot().attempts.length, 2);
    await flush();
    assert.equal(controlled.queueGets.length, 2);
    controlled.queueGets[1]?.deferred.resolve(
      queueData({
        attempts: [retryAttempt, attempt()],
        receipts: [retryReceipt, receipt()],
      }),
    );
    assert.equal(await remountedLoad, true);
    assert.equal(remounted.getSnapshot().attempts.length, 2);
    writer.dispose();
    remounted.dispose();
  });

  it("waits on prior other-flow writes and applies claim, retry and reconcile responses with notices and conflict recovery", async () => {
    const controlled = createControlledClient();
    const flow = createQueueStudioFlow(controlled.client, "growth");
    const loading = flow.load();
    await flush();
    controlled.queueGets[0]?.deferred.resolve(queueData());
    assert.equal(await loading, true);

    const priorWrite = defer<void>();
    const tracked = trackTargetWrite(
      controlled.client,
      "growth",
      Symbol("target-owner"),
      priorWrite.promise,
    );
    const claim = flow.claimTarget(claimInput());
    await flush();
    assert.equal(controlled.queueClaims.length, 0, "claim waits for prior tracked write");
    assert.equal(flow.getSnapshot().submitting, true);
    assert.equal(flow.getSnapshot().pendingAction, "claim");
    priorWrite.resolve();
    await tracked;
    await flush();
    assert.equal(controlled.queueClaims.length, 1);
    controlled.queueClaims[0]?.deferred.resolve(mutationResponse());
    assert.equal(await claim, true);
    assert.equal(
      flow.getSnapshot().actionNotice?.includes("시뮬레이션 게시 클레임") ?? false,
      true,
    );
    assert.equal(flow.getSnapshot().submitting, false);

    // Retry action maps conflict and reloadAfterConflict refreshes.
    const retry = flow.retryAttempt({
      attemptId: ATTEMPT_ID,
      expectedAttemptRevision: 1,
      idempotencyKey: KEY2,
      simulatedOutcome: "unknown",
    });
    await flush();
    assert.equal(controlled.queueRetries.length, 1);
    controlled.queueRetries[0]?.deferred.reject(
      new StudioClientError("conflict", "Stale receipt", ["reload"]),
    );
    assert.equal(await retry, false);
    assert.equal(flow.getSnapshot().actionProblem?.code, "conflict");
    assert.deepEqual(flow.getSnapshot().actionProblem?.issues, ["reload"]);
    const reloading = flow.reloadAfterConflict();
    await flush();
    assert.equal(controlled.queueGets.length, 2);
    controlled.queueGets[1]?.deferred.resolve(
      queueData({
        analytics: analytics({ totalReceipts: 3 }),
      }),
    );
    assert.equal(await reloading, true);
    assert.equal(flow.getSnapshot().analytics?.totalReceipts, 3);
    assert.equal(flow.getSnapshot().reloadProblem, null);

    // Reconcile action applies its response; replay notice mentions idempotency.
    const reconcile = flow.reconcileAttempt({
      attemptId: ATTEMPT_ID,
      expectedAttemptRevision: 1,
      idempotencyKey: "idem_reconcile_flow",
      resolvedOutcome: "published",
    });
    await flush();
    assert.equal(controlled.queueReconciles.length, 1);
    controlled.queueReconciles[0]?.deferred.resolve(
      mutationResponse({
        applied: false,
        attempt: attempt({
          status: "completed",
          revision: 2,
          updatedAt: NOW,
        }),
        receipt: receipt({
          outcome: "published",
          retryable: false,
          reconciledFromUnknown: true,
          reconciledAt: NOW,
          reconciliationIdempotencyKey: "idem_reconcile_flow",
          updatedAt: NOW,
        }),
      }),
    );
    assert.equal(await reconcile, true);
    assert.match(flow.getSnapshot().actionNotice ?? "", /멱등성 키/);

    // Own pending writes are excluded from drain and snapshot checks.
    const ownOwner = Symbol("own-flow");
    const ownPending = defer<void>();
    const ownTracked = trackQueueWrite(controlled.client, "growth", ownOwner, ownPending.promise);
    assert.equal(pendingQueueWriteDrain(controlled.client, "growth", ownOwner), null);
    assert.equal(queueWriteSnapshotForOwner(controlled.client, "growth", ownOwner).pending.size, 0);
    assert.equal(queueWriteSnapshotForOwner(controlled.client, "growth").pending.size, 1);
    ownPending.resolve();
    await ownTracked;
    flow.dispose();
  });

  it("avoids deadlocks between loaded target and queue flows in both action orders", async () => {
    const controlled = createControlledClient();
    const targetFlow = createTargetStudioFlow(controlled.client, "growth");
    const queueFlow = createQueueStudioFlow(controlled.client, "growth");
    const targetLoading = targetFlow.load();
    const queueLoading = queueFlow.load();
    await flush();
    await resolveTargetLoad(controlled);
    assert.equal(await targetLoading, true);
    controlled.queueGets.shift()?.deferred.resolve(queueData());
    assert.equal(await queueLoading, true);

    // Order 1: target action starts first; queue claim waits for it then proceeds.
    const targetRevoke = targetFlow.revokeTarget(TARGET_ID);
    await flush();
    assert.equal(controlled.targetRevokes.length, 1);
    const targetDeferred = controlled.targetRevokes[0]?.deferred;
    assert.ok(targetDeferred !== undefined);
    const queueClaim = queueFlow.claimTarget(claimInput({ idempotencyKey: KEY1 }));
    await flush();
    assert.equal(controlled.queueClaims.length, 0, "queue waits on in-flight target write");
    targetDeferred.resolve(targetMutation());
    assert.equal(await targetRevoke, true);
    await flush();
    assert.equal(controlled.queueClaims.length, 1);
    controlled.queueClaims[0]?.deferred.resolve(mutationResponse());
    assert.equal(await queueClaim, true);

    // Order 2: queue claim starts first; a freshly loaded target flow waits for
    // the queue write without the queue action waiting on the later target action.
    targetFlow.dispose();
    const targetFlow2 = createTargetStudioFlow(controlled.client, "growth");
    const targetLoading2 = targetFlow2.load();
    await flush();
    await resolveTargetLoad(controlled);
    assert.equal(await targetLoading2, true);
    const queueClaim2 = queueFlow.retryAttempt({
      attemptId: ATTEMPT_ID,
      expectedAttemptRevision: 1,
      idempotencyKey: KEY2,
    });
    await flush();
    assert.equal(controlled.queueRetries.length, 1);
    const queueDeferred = controlled.queueRetries[0]?.deferred;
    assert.ok(queueDeferred !== undefined);
    const targetRevoke2 = targetFlow2.revokeTarget(TARGET_ID);
    await flush();
    assert.equal(controlled.targetRevokes.length, 1, "target waits on in-flight queue write");
    queueDeferred.resolve(mutationResponse());
    assert.equal(await queueClaim2, true);
    await flush();
    assert.equal(controlled.targetRevokes.length, 2);
    controlled.targetRevokes[1]?.deferred.resolve(targetMutation());
    assert.equal(await targetRevoke2, true);
    targetFlow2.dispose();
    queueFlow.dispose();
  });
});
