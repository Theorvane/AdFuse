import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createStudioClient, StudioClientError } from "../frontend/src/sources/client.ts";
import { openStudioDatabase } from "../server/database.ts";
import { createStudioService, type StudioService } from "../server/studio-service.ts";
import type {
  PublishOutcome,
  QueueMutationResponse,
  QueueStudioData,
  TargetInput,
  TargetMutationResponse,
} from "../src/studio.ts";

type Mutable<T> = T extends readonly (infer U)[]
  ? Mutable<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: Mutable<T[K]> }
    : T;

const PNG = "iVBORw0KGgo=";
const APPROVED_AT = "2026-12-31T00:00:00.000Z";
const DUE_AT = "2027-01-02T05:00:00.000Z";

function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("missing fixture");
  return value;
}

function input(artifactId: string, overrides: Partial<TargetInput> = {}): TargetInput {
  return {
    artifactId,
    format: "9:16",
    channel: "youtube",
    account: "@theorvane",
    title: "Client queue target",
    caption: "Client queue caption",
    scheduledDate: "2027-01-02",
    scheduledTime: "10:30",
    ...overrides,
  };
}

interface ServiceFixture {
  readonly service: StudioService;
  readonly setNow: (iso: string) => void;
  readonly createApprovedTarget: (scheduledTime: string) => TargetMutationResponse;
  readonly target: TargetMutationResponse;
}

function setup(): ServiceFixture {
  const db = openStudioDatabase(":memory:");
  let now = APPROVED_AT;
  const service = createStudioService(db, { now: () => new Date(now) });
  const sources = service.listSources("growth");
  assert.equal(sources.ok, true);
  if (!sources.ok) throw new Error("sources failed");
  const draft = service.saveDraft("growth", { sourceId: must(sources.sources[0]).id });
  assert.equal(draft.ok, true);
  if (!draft.ok) throw new Error("draft failed");
  const job = service.createVideoJob("growth", {
    draftId: draft.draft.id,
    expectedDraftRevision: draft.draft.revision,
    expectedBrandRevision: draft.draft.brandSnapshot.brandRevision,
    format: "9:16",
    channel: "youtube",
  });
  assert.equal(job.ok, true);
  if (!job.ok) throw new Error("job failed");
  const artifact = service.saveVideoArtifact("growth", {
    jobId: job.job.id,
    expectedJobRevision: job.job.revision,
    kind: "fallback-image",
    filename: "client-queue.png",
    mimeType: "image/png",
    bytesBase64: PNG,
  });
  assert.equal(artifact.ok, true);
  if (!artifact.ok) throw new Error("artifact failed");
  const savedJobId = job.job.id;
  const savedJobRevision = artifact.job.revision;
  const savedDraftRevision = draft.draft.revision;
  const savedBrandRevision = draft.draft.brandSnapshot.brandRevision;
  const savedArtifact = artifact.artifact;
  function createApprovedTarget(scheduledTime: string): TargetMutationResponse {
    const created = service.createTarget("growth", {
      jobId: savedJobId,
      expectedJobRevision: savedJobRevision,
      expectedDraftRevision: savedDraftRevision,
      expectedBrandRevision: savedBrandRevision,
      input: input(savedArtifact.id, { scheduledTime }),
    });
    assert.equal(created.ok, true, created.ok ? "" : created.message);
    if (!created.ok) throw new Error("target failed");
    const approved = service.approveTarget("growth", {
      targetId: created.target.id,
      expectedRevision: created.target.revision,
      confirmedBindingSha256: created.target.bindingSha256,
    });
    assert.equal(approved.ok, true, approved.ok ? "" : approved.message);
    if (!approved.ok) throw new Error("approve failed");
    return {
      target: approved.target,
      approval: approved.approval,
      targets: approved.targets,
      approvals: approved.approvals,
    };
  }
  return {
    service,
    setNow: (iso) => {
      now = iso;
    },
    createApprovedTarget,
    target: createApprovedTarget("10:30"),
  };
}

function clone<T>(value: T): Mutable<T> {
  return JSON.parse(JSON.stringify(value)) as Mutable<T>;
}

function responseFetch(responder: () => { readonly status?: number; readonly body: unknown }): {
  readonly fetch: typeof fetch;
  readonly calls: Array<{ readonly url: string; readonly init: RequestInit | undefined }>;
} {
  const calls: Array<{ readonly url: string; readonly init: RequestInit | undefined }> = [];
  const fetchFn = (async (inputValue: string | URL | Request, init?: RequestInit) => {
    const url =
      typeof inputValue === "string"
        ? inputValue
        : inputValue instanceof URL
          ? inputValue.toString()
          : inputValue.url;
    calls.push({ url, init });
    const result = responder();
    return new Response(JSON.stringify(result.body), {
      status: result.status ?? 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
  return { fetch: fetchFn, calls };
}

function makeClient(fetchFn: typeof fetch) {
  return createStudioClient({
    fetch: fetchFn,
    apiBase: "./api/",
    documentBase: "http://127.0.0.1:4317/studio/",
  });
}

function expectUnexpected(promise: Promise<unknown>, message?: string): Promise<void> {
  return assert.rejects(
    promise,
    (error: unknown) => {
      assert.equal(error instanceof StudioClientError, true, message);
      assert.equal((error as StudioClientError).code, "unavailable", message);
      return true;
    },
    message,
  );
}

function expectInvalid(promise: Promise<unknown>, message?: string): Promise<void> {
  return assert.rejects(
    promise,
    (error: unknown) => {
      assert.equal(error instanceof StudioClientError, true, message);
      assert.equal((error as StudioClientError).code, "invalid", message);
      return true;
    },
    message,
  );
}

function queueData(fixture: ServiceFixture, outcome: PublishOutcome = "failed"): QueueStudioData {
  fixture.setNow(DUE_AT);
  const claimed = fixture.service.claimPublishTarget("growth", {
    targetId: fixture.target.target.id,
    expectedRevision: fixture.target.target.revision,
    confirmedBindingSha256: fixture.target.target.bindingSha256,
    idempotencyKey: "idem_client_base_claim",
    simulatedOutcome: outcome,
  });
  assert.equal(claimed.ok, true, claimed.ok ? "" : claimed.message);
  if (!claimed.ok) throw new Error("claim failed");
  return {
    attempts: claimed.attempts,
    receipts: claimed.receipts,
    events: claimed.events,
    analytics: claimed.analytics,
  };
}

function mutation(
  fixture: ServiceFixture,
  outcome: PublishOutcome = "failed",
): QueueMutationResponse {
  fixture.setNow(DUE_AT);
  const claimed = fixture.service.claimPublishTarget("growth", {
    targetId: fixture.target.target.id,
    expectedRevision: fixture.target.target.revision,
    confirmedBindingSha256: fixture.target.target.bindingSha256,
    idempotencyKey: `idem_client_mutation_${outcome}`,
    simulatedOutcome: outcome,
  });
  assert.equal(claimed.ok, true, claimed.ok ? "" : claimed.message);
  if (!claimed.ok) throw new Error("claim failed");
  return {
    applied: claimed.applied,
    attempt: claimed.attempt,
    receipt: claimed.receipt,
    attempts: claimed.attempts,
    receipts: claimed.receipts,
    events: claimed.events,
    analytics: claimed.analytics,
  };
}

describe("StudioClient publish queue reads", () => {
  it("validates and returns full queue and analytics reads from both queue and analytics routes", async () => {
    const fixture = setup();
    const data = queueData(fixture);
    const mock = responseFetch(() => ({ body: data }));
    const client = makeClient(mock.fetch);
    const loaded = await client.getQueueStudio("growth");
    assert.equal(mock.calls[0]?.url, "http://127.0.0.1:4317/studio/api/workspaces/growth/queue");
    assert.equal(mock.calls[0]?.init?.method, "GET");
    assert.equal(loaded.attempts.length, 1);
    assert.equal(loaded.receipts.length, 1);
    assert.equal(loaded.events.length, 2);
    assert.equal(loaded.analytics.outcomes.failed, 1);
    const analyticsMock = responseFetch(() => ({ body: data }));
    const analyticsClient = makeClient(analyticsMock.fetch);
    const analytics = await analyticsClient.getAnalyticsStudio("growth");
    assert.equal(
      analyticsMock.calls[0]?.url,
      "http://127.0.0.1:4317/studio/api/workspaces/growth/analytics",
    );
    assert.deepEqual(analytics.analytics, loaded.analytics);
  });

  it("rejects tampered analytics totals, outcomes, channels, series and non-canonical timestamps", async () => {
    const fixture = setup();
    const data = queueData(fixture);
    const cases: Array<[string, (tampered: Mutable<QueueStudioData>) => void]> = [
      ["totalReceipts", (value) => (value.analytics.totalReceipts += 1)],
      ["outcome count", (value) => (value.analytics.outcomes.failed += 1)],
      ["channel count", (value) => (must(value.analytics.channels[0]).totalReceipts = 9)],
      ["series outcome", (value) => (must(value.analytics.series[0]).outcomes.failed = 4)],
      ["workspace", (value) => (value.analytics.workspaceId = "launch")],
      ["generatedAt", (value) => (value.analytics.generatedAt = "not-a-timestamp")],
      [
        "series basis",
        (value) => {
          (value.analytics as { seriesBasis: string }).seriesBasis = "event-created-at-kst-date";
        },
      ],
      ["extra analytics key", (value) => Object.assign(value.analytics, { injected: true })],
    ];
    for (const [label, tamper] of cases) {
      const tampered = clone(data);
      tamper(tampered);
      const mock = responseFetch(() => ({ body: tampered }));
      await expectUnexpected(makeClient(mock.fetch).getQueueStudio("growth"), label);
    }
  });

  it("rejects tampered attempt, receipt, event, revision, parent and idempotency invariants", async () => {
    const fixture = setup();
    const failed = queueData(fixture, "failed");
    const cases: Array<[string, (tampered: Mutable<QueueStudioData>) => void]> = [
      [
        "attempt status mismatch",
        (value) => {
          must(value.attempts[0]).status = "completed";
        },
      ],
      [
        "receipt outcome mismatch",
        (value) => {
          must(value.receipts[0]).outcome = "published";
          must(value.receipts[0]).retryable = false;
        },
      ],
      [
        "receipt retryable mismatch",
        (value) => {
          must(value.receipts[0]).retryable = false;
        },
      ],
      [
        "receipt idempotency key mismatch",
        (value) => {
          must(value.receipts[0]).idempotencyKey = "idem_other_0001";
        },
      ],
      [
        "receipt title mismatch",
        (value) => {
          must(value.receipts[0]).title = "Mismatched receipt title";
        },
      ],
      [
        "attempt title mismatch",
        (value) => {
          must(value.attempts[0]).title = "Mismatched attempt title";
        },
      ],
      [
        "impossible attempt revision 99",
        (value) => {
          must(value.attempts[0]).revision = 99;
        },
      ],
      [
        "attempt binding mismatch",
        (value) => {
          must(value.attempts[0]).bindingSha256 = "f".repeat(64);
        },
      ],
      [
        "attempt workspace mismatch",
        (value) => {
          must(value.attempts[0]).workspaceId = "launch";
        },
      ],
      [
        "event outcome mismatch",
        (value) => {
          must(value.events[0]).outcome = "published";
        },
      ],
      [
        "event target mismatch",
        (value) => {
          must(value.events[0]).targetId = "tgt_00000000-0000-4000-8000-000000000000";
        },
      ],
      [
        "event occurred timestamp mismatch",
        (value) => {
          must(value.events[0]).occurredAt = "2027-01-02T05:00:01.000Z";
        },
      ],
      [
        "attempt revision mismatch",
        (value) => {
          must(value.attempts[0]).revision = 2;
        },
      ],
      [
        "attempt updated timestamp mismatch",
        (value) => {
          must(value.attempts[0]).updatedAt = "2027-01-02T06:00:00.000Z";
        },
      ],
      [
        "parent mismatch",
        (value) => {
          must(value.attempts[0]).parentAttemptId = "att_00000000-0000-4000-8000-000000000000";
        },
      ],
      [
        "duplicate attempt key",
        (value) => {
          const second = clone(must(value.attempts[0]));
          second.id = "att_00000000-0000-4000-8000-000000000000";
          value.attempts.push(second);
        },
      ],
      [
        "missing receipt",
        (value) => {
          value.receipts = [];
        },
      ],
      [
        "simulatedOnly false",
        (value) => {
          (value.attempts[0] as { simulatedOnly: boolean }).simulatedOnly = false;
        },
      ],
    ];
    for (const [label, tamper] of cases) {
      const tampered = clone(failed);
      tamper(tampered);
      const mock = responseFetch(() => ({ body: tampered }));
      await expectUnexpected(makeClient(mock.fetch).getQueueStudio("growth"), label);
    }
  });

  it("rejects tampered reconciled receipt, retry chain and analytics after reconciliation", async () => {
    const fixture = setup();
    const unknown = queueData(fixture, "unknown");
    const attemptId = must(unknown.attempts[0]).id;
    const reconciled = fixture.service.reconcilePublishAttempt("growth", {
      attemptId,
      expectedAttemptRevision: 1,
      idempotencyKey: "idem_client_reconcile_1",
      resolvedOutcome: "failed",
    });
    assert.equal(reconciled.ok, true);
    if (!reconciled.ok) throw new Error("reconcile failed");
    const retried = fixture.service.retryPublishAttempt("growth", {
      attemptId,
      expectedAttemptRevision: 2,
      idempotencyKey: "idem_client_retry_1",
      simulatedOutcome: "published",
    });
    assert.equal(retried.ok, true);
    if (!retried.ok) throw new Error("retry failed");
    const data: QueueStudioData = {
      attempts: retried.attempts,
      receipts: retried.receipts,
      events: retried.events,
      analytics: retried.analytics,
    };
    const validMock = responseFetch(() => ({ body: data }));
    const valid = await makeClient(validMock.fetch).getQueueStudio("growth");
    assert.equal(valid.attempts.length, 2);
    assert.equal(valid.analytics.totalReconciliations, 1);
    assert.equal(valid.analytics.totalRetries, 1);

    const reversedParent = clone(data);
    const child = must(reversedParent.attempts.find((item) => item.attemptNumber === 2));
    child.parentAttemptId = "att_00000000-0000-4000-8000-000000000000";
    await expectUnexpected(
      makeClient(responseFetch(() => ({ body: reversedParent })).fetch).getQueueStudio("growth"),
    );

    const impossibleReconciledRevision = clone(data);
    const reconciledAttemptRecord = must(
      impossibleReconciledRevision.attempts.find((item) =>
        impossibleReconciledRevision.receipts.some(
          (receipt) => receipt.attemptId === item.id && receipt.reconciledFromUnknown,
        ),
      ),
    );
    reconciledAttemptRecord.revision = 99;
    await expectUnexpected(
      makeClient(
        responseFetch(() => ({ body: impossibleReconciledRevision })).fetch,
      ).getQueueStudio("growth"),
      "impossible reconciled revision 99",
    );

    const preReconciliationRetry = clone(data);
    const childAttempt = must(
      preReconciliationRetry.attempts.find((item) => item.attemptNumber === 2),
    );
    const childReceipt = must(
      preReconciliationRetry.receipts.find((item) => item.attemptId === childAttempt.id),
    );
    const earlier = "2027-01-02T04:59:00.000Z";
    childAttempt.createdAt = earlier;
    childAttempt.updatedAt = earlier;
    childReceipt.createdAt = earlier;
    childReceipt.updatedAt = earlier;
    for (const item of preReconciliationRetry.events) {
      if (item.attemptId === childAttempt.id) item.occurredAt = earlier;
    }
    await expectUnexpected(
      makeClient(responseFetch(() => ({ body: preReconciliationRetry })).fetch).getQueueStudio(
        "growth",
      ),
      "retry before reconciliation timestamp ordering",
    );

    const missingReconcileKey = clone(data);
    const reconciledReceipt = must(
      missingReconcileKey.receipts.find((item) => item.reconciledFromUnknown),
    );
    reconciledReceipt.reconciliationIdempotencyKey = null;
    await expectUnexpected(
      makeClient(responseFetch(() => ({ body: missingReconcileKey })).fetch).getQueueStudio(
        "growth",
      ),
    );

    const missingReconcileEvent = clone(data);
    missingReconcileEvent.events = missingReconcileEvent.events.filter(
      (event) => event.kind !== "receipt-reconciled",
    );
    await expectUnexpected(
      makeClient(responseFetch(() => ({ body: missingReconcileEvent })).fetch).getQueueStudio(
        "growth",
      ),
    );
  });
});

describe("StudioClient queue target-revision chain grouping", () => {
  it("accepts distinct revisions 2 and 4 and rejects duplicate initial claims on one revision across queue, analytics, and claim responses", async () => {
    const fixture = setup();
    fixture.setNow(DUE_AT);
    const revisionTwo = fixture.target.target;
    assert.equal(revisionTwo.revision, 2);
    const claimedTwo = fixture.service.claimPublishTarget("growth", {
      targetId: revisionTwo.id,
      expectedRevision: revisionTwo.revision,
      confirmedBindingSha256: revisionTwo.bindingSha256,
      idempotencyKey: "idem_client_history_rev2",
      simulatedOutcome: "failed",
    });
    assert.equal(claimedTwo.ok, true, claimedTwo.ok ? "" : claimedTwo.message);
    if (!claimedTwo.ok) throw new Error("revision 2 claim failed");
    const updated = fixture.service.saveTarget("growth", {
      targetId: revisionTwo.id,
      expectedRevision: revisionTwo.revision,
      input: input(revisionTwo.artifactId, {
        title: "Updated revision four target",
        scheduledDate: "2027-01-03",
        scheduledTime: "10:30",
      }),
    });
    assert.equal(updated.ok, true, updated.ok ? "" : updated.message);
    if (!updated.ok) throw new Error("target update failed");
    assert.equal(updated.target.revision, 3);
    const approvedFour = fixture.service.approveTarget("growth", {
      targetId: updated.target.id,
      expectedRevision: updated.target.revision,
      confirmedBindingSha256: updated.target.bindingSha256,
    });
    assert.equal(approvedFour.ok, true, approvedFour.ok ? "" : approvedFour.message);
    if (!approvedFour.ok) throw new Error("revision 4 approval failed");
    assert.equal(approvedFour.target.revision, 4);
    assert.notEqual(approvedFour.target.bindingSha256, revisionTwo.bindingSha256);
    fixture.setNow("2027-01-03T05:00:00.000Z");
    const claimedFour = fixture.service.claimPublishTarget("growth", {
      targetId: approvedFour.target.id,
      expectedRevision: approvedFour.target.revision,
      confirmedBindingSha256: approvedFour.target.bindingSha256,
      idempotencyKey: "idem_client_history_rev4",
      simulatedOutcome: "failed",
    });
    assert.equal(claimedFour.ok, true, claimedFour.ok ? "" : claimedFour.message);
    if (!claimedFour.ok) throw new Error("revision 4 claim failed");
    assert.equal(claimedFour.attempts.length, 2);
    assert.deepEqual(
      claimedFour.attempts.map((attempt) => attempt.targetRevision).sort((a, b) => a - b),
      [2, 4],
    );
    const data: QueueStudioData = {
      attempts: claimedFour.attempts,
      receipts: claimedFour.receipts,
      events: claimedFour.events,
      analytics: claimedFour.analytics,
    };
    const validQueue = await makeClient(responseFetch(() => ({ body: data })).fetch).getQueueStudio(
      "growth",
    );
    assert.equal(validQueue.attempts.length, 2);
    assert.notEqual(
      validQueue.attempts.find((attempt) => attempt.targetRevision === 2)?.bindingSha256,
      validQueue.attempts.find((attempt) => attempt.targetRevision === 4)?.bindingSha256,
    );
    const validAnalytics = await makeClient(
      responseFetch(() => ({ body: data })).fetch,
    ).getAnalyticsStudio("growth");
    assert.equal(validAnalytics.attempts.length, 2);
    assert.equal(validAnalytics.analytics.totalAttempts, 2);
    const validClaimResponse: QueueMutationResponse = {
      applied: claimedFour.applied,
      attempt: claimedFour.attempt,
      receipt: claimedFour.receipt,
      attempts: claimedFour.attempts,
      receipts: claimedFour.receipts,
      events: claimedFour.events,
      analytics: claimedFour.analytics,
    };
    const claimInput = {
      targetId: approvedFour.target.id,
      expectedRevision: approvedFour.target.revision,
      confirmedBindingSha256: approvedFour.target.bindingSha256,
      idempotencyKey: "idem_client_history_rev4",
      simulatedOutcome: "failed" as const,
    };
    const validClaim = await makeClient(
      responseFetch(() => ({ status: 201, body: validClaimResponse })).fetch,
    ).claimPublishTarget("growth", claimInput);
    assert.equal(validClaim.attempts.length, 2);

    const tampered = clone(data);
    const oldAttempt = must(tampered.attempts.find((attempt) => attempt.targetRevision === 2));
    const oldReceipt = must(
      tampered.receipts.find((receipt) => receipt.attemptId === oldAttempt.id),
    );
    const newAttempt = must(tampered.attempts.find((attempt) => attempt.targetRevision === 4));
    assert.notEqual(oldAttempt.bindingSha256, newAttempt.bindingSha256);
    oldAttempt.targetRevision = 4;
    oldReceipt.targetRevision = 4;
    await expectUnexpected(
      makeClient(responseFetch(() => ({ body: tampered })).fetch).getQueueStudio("growth"),
      "duplicate initial claims on revision 4 queue",
    );
    await expectUnexpected(
      makeClient(responseFetch(() => ({ body: tampered })).fetch).getAnalyticsStudio("growth"),
      "duplicate initial claims on revision 4 analytics",
    );
    const tamperedClaimResponse: QueueMutationResponse = {
      applied: true,
      attempt: must(tampered.attempts.find((attempt) => attempt.id === claimedFour.attempt.id)),
      receipt: must(tampered.receipts.find((receipt) => receipt.id === claimedFour.receipt.id)),
      attempts: tampered.attempts,
      receipts: tampered.receipts,
      events: tampered.events,
      analytics: tampered.analytics,
    };
    await expectUnexpected(
      makeClient(
        responseFetch(() => ({ status: 201, body: tamperedClaimResponse })).fetch,
      ).claimPublishTarget("growth", claimInput),
      "duplicate initial claims on revision 4 claim response",
    );
  });
});

describe("StudioClient publish queue mutations", () => {
  it("validates local claim/retry/reconcile inputs before any fetch", async () => {
    const mock = responseFetch(() => ({ body: {} }));
    const client = makeClient(mock.fetch);
    const validClaim = {
      targetId: "tgt_11111111-1111-4111-8111-111111111111",
      expectedRevision: 2,
      confirmedBindingSha256: "a".repeat(64),
      idempotencyKey: "idem_validkey_1",
      simulatedOutcome: "published" as PublishOutcome,
    };
    await expectInvalid(client.claimPublishTarget("growth", { ...validClaim, targetId: "bad" }));
    await expectInvalid(
      client.claimPublishTarget("growth", { ...validClaim, expectedRevision: 0 }),
    );
    await expectInvalid(
      client.claimPublishTarget("growth", { ...validClaim, confirmedBindingSha256: "xyz" }),
    );
    await expectInvalid(
      client.claimPublishTarget("growth", { ...validClaim, idempotencyKey: "short" }),
    );
    await expectInvalid(
      client.claimPublishTarget("growth", {
        ...validClaim,
        simulatedOutcome: "real" as PublishOutcome,
      }),
    );
    const validRetry = {
      attemptId: "att_11111111-1111-4111-8111-111111111111",
      expectedAttemptRevision: 1,
      idempotencyKey: "idem_validkey_2",
      simulatedOutcome: "failed" as PublishOutcome,
    };
    await expectInvalid(client.retryPublishAttempt("growth", { ...validRetry, attemptId: "x" }));
    await expectInvalid(
      client.retryPublishAttempt("growth", { ...validRetry, expectedAttemptRevision: 0 }),
    );
    await expectInvalid(
      client.retryPublishAttempt("growth", { ...validRetry, idempotencyKey: "nope" }),
    );
    await expectInvalid(
      client.retryPublishAttempt("growth", {
        ...validRetry,
        simulatedOutcome: "bad" as PublishOutcome,
      }),
    );
    await expectInvalid(
      client.retryPublishAttempt("growth", { ...validRetry, expectedAttemptRevision: 99 }),
    );
    const validReconcile = {
      attemptId: "att_11111111-1111-4111-8111-111111111111",
      expectedAttemptRevision: 1,
      idempotencyKey: "idem_validkey_3",
      resolvedOutcome: "published" as const,
    };
    await expectInvalid(
      client.reconcilePublishAttempt("growth", { ...validReconcile, attemptId: "x" }),
    );
    await expectInvalid(
      client.reconcilePublishAttempt("growth", { ...validReconcile, idempotencyKey: "bad key" }),
    );
    await expectInvalid(
      client.reconcilePublishAttempt("growth", {
        ...validReconcile,
        resolvedOutcome: "unknown" as never,
      }),
    );
    await expectInvalid(
      client.reconcilePublishAttempt("growth", {
        ...validReconcile,
        expectedAttemptRevision: 0,
      }),
    );
    await expectInvalid(
      client.reconcilePublishAttempt("growth", {
        ...validReconcile,
        expectedAttemptRevision: 99,
      }),
    );
    assert.equal(mock.calls.length, 0);
  });

  it("sends strict claim requests and validates the returned claim or idempotent replay", async () => {
    const fresh = setup();
    const data = mutation(fresh);
    const mock = responseFetch(() => ({ status: 201, body: data }));
    const client = makeClient(mock.fetch);
    const response = await client.claimPublishTarget("growth", {
      targetId: fresh.target.target.id,
      expectedRevision: fresh.target.target.revision,
      confirmedBindingSha256: fresh.target.target.bindingSha256,
      idempotencyKey: "idem_client_mutation_failed",
      simulatedOutcome: "failed",
    });
    assert.equal(
      mock.calls[0]?.url,
      "http://127.0.0.1:4317/studio/api/workspaces/growth/queue/claims",
    );
    assert.equal(mock.calls[0]?.init?.method, "POST");
    assert.deepEqual(JSON.parse(String(mock.calls[0]?.init?.body)), {
      targetId: fresh.target.target.id,
      expectedRevision: fresh.target.target.revision,
      confirmedBindingSha256: fresh.target.target.bindingSha256,
      idempotencyKey: "idem_client_mutation_failed",
      simulatedOutcome: "failed",
    });
    assert.equal(response.applied, true);
    assert.equal(response.receipt.outcome, "failed");

    const tamperCases: Array<[string, (tampered: Mutable<QueueMutationResponse>) => void]> = [
      [
        "target id",
        (value) => (value.attempt.targetId = "tgt_00000000-0000-4000-8000-000000000000"),
      ],
      ["target revision", (value) => (value.attempt.targetRevision += 1)],
      [
        "binding sha",
        (value) => {
          value.attempt.bindingSha256 = "f".repeat(64);
        },
      ],
      ["idempotency key", (value) => (value.attempt.idempotencyKey = "idem_other_123")],
      ["attempt status", (value) => (value.attempt.status = "completed")],
      ["attempt title", (value) => (value.attempt.title = "Tampered attempt title")],
      ["attempt timestamp", (value) => (value.attempt.updatedAt = "2027-01-02T06:00:00.000Z")],
      ["attempt revision 99", (value) => (value.attempt.revision = 99)],
      ["attempt number", (value) => (value.attempt.attemptNumber = 2)],
      ["parent attempt", (value) => (value.attempt.parentAttemptId = value.attempt.id)],
      ["outcome mismatch", (value) => (value.receipt.outcome = "published")],
      [
        "receipt attempt mismatch",
        (value) => {
          value.receipt.attemptId = "att_00000000-0000-4000-8000-000000000000";
        },
      ],
      [
        "applied revision",
        (value) => {
          value.attempt.revision = 2;
        },
      ],
      [
        "applied reconciled",
        (value) => {
          value.receipt.reconciledFromUnknown = true;
          value.receipt.reconciledAt = value.receipt.updatedAt;
          value.receipt.reconciliationIdempotencyKey = "idem_other_123";
        },
      ],
    ];
    for (const [label, tamper] of tamperCases) {
      const tampered = clone(data);
      tamper(tampered);
      await expectUnexpected(
        makeClient(responseFetch(() => ({ status: 201, body: tampered })).fetch).claimPublishTarget(
          "growth",
          {
            targetId: fresh.target.target.id,
            expectedRevision: fresh.target.target.revision,
            confirmedBindingSha256: fresh.target.target.bindingSha256,
            idempotencyKey: "idem_client_mutation_failed",
            simulatedOutcome: "failed",
          },
        ),
        label,
      );
    }
  });

  it("sends strict retry requests and rejects tampered parent, number, outcome or applied responses", async () => {
    const fresh = setup();
    fresh.setNow(DUE_AT);
    const failed = fresh.service.claimPublishTarget("growth", {
      targetId: fresh.target.target.id,
      expectedRevision: fresh.target.target.revision,
      confirmedBindingSha256: fresh.target.target.bindingSha256,
      idempotencyKey: "idem_client_retry_base",
      simulatedOutcome: "failed",
    });
    assert.equal(failed.ok, true);
    if (!failed.ok) throw new Error("claim failed");
    const retried = fresh.service.retryPublishAttempt("growth", {
      attemptId: failed.attempt.id,
      expectedAttemptRevision: failed.attempt.revision,
      idempotencyKey: "idem_client_retry_valid",
      simulatedOutcome: "published",
    });
    assert.equal(retried.ok, true);
    if (!retried.ok) throw new Error("retry failed");
    const body: QueueMutationResponse = {
      applied: retried.applied,
      attempt: retried.attempt,
      receipt: retried.receipt,
      attempts: retried.attempts,
      receipts: retried.receipts,
      events: retried.events,
      analytics: retried.analytics,
    };
    const mock = responseFetch(() => ({ status: 201, body }));
    const client = makeClient(mock.fetch);
    const inputValue = {
      attemptId: failed.attempt.id,
      expectedAttemptRevision: failed.attempt.revision,
      idempotencyKey: "idem_client_retry_valid",
      simulatedOutcome: "published" as const,
    };
    const response = await client.retryPublishAttempt("growth", inputValue);
    assert.equal(
      mock.calls[0]?.url,
      "http://127.0.0.1:4317/studio/api/workspaces/growth/queue/retries",
    );
    assert.deepEqual(JSON.parse(String(mock.calls[0]?.init?.body)), inputValue);
    assert.equal(response.attempt.attemptNumber, 2);
    const tamperCases: Array<[string, (tampered: Mutable<QueueMutationResponse>) => void]> = [
      [
        "parent",
        (value) => (value.attempt.parentAttemptId = "att_00000000-0000-4000-8000-000000000000"),
      ],
      ["number", (value) => (value.attempt.attemptNumber = 3)],
      ["key", (value) => (value.attempt.idempotencyKey = "idem_client_retry_other")],
      ["outcome", (value) => (value.receipt.outcome = "failed")],
      ["attempt status", (value) => (value.attempt.status = "failed")],
      ["attempt title", (value) => (value.attempt.title = "Tampered retry title")],
      ["attempt timestamp", (value) => (value.attempt.updatedAt = "2027-01-02T06:00:00.000Z")],
      [
        "applied revision",
        (value) => {
          value.attempt.revision = 2;
        },
      ],
      [
        "impossible revision",
        (value) => {
          value.attempt.revision = 99;
        },
      ],
    ];
    for (const [label, tamper] of tamperCases) {
      const tampered = clone(body);
      tamper(tampered);
      await expectUnexpected(
        makeClient(
          responseFetch(() => ({ status: 201, body: tampered })).fetch,
        ).retryPublishAttempt("growth", inputValue),
        label,
      );
    }
  });

  it("sends strict reconciliation requests and rejects tampered ids, outcomes, keys or revisions", async () => {
    const fresh = setup();
    fresh.setNow(DUE_AT);
    const unknown = fresh.service.claimPublishTarget("growth", {
      targetId: fresh.target.target.id,
      expectedRevision: fresh.target.target.revision,
      confirmedBindingSha256: fresh.target.target.bindingSha256,
      idempotencyKey: "idem_client_reconcile_base",
      simulatedOutcome: "unknown",
    });
    assert.equal(unknown.ok, true);
    if (!unknown.ok) throw new Error("claim failed");
    const reconciled = fresh.service.reconcilePublishAttempt("growth", {
      attemptId: unknown.attempt.id,
      expectedAttemptRevision: unknown.attempt.revision,
      idempotencyKey: "idem_client_reconcile_valid",
      resolvedOutcome: "published",
    });
    assert.equal(reconciled.ok, true);
    if (!reconciled.ok) throw new Error("reconcile failed");
    const body: QueueMutationResponse = {
      applied: reconciled.applied,
      attempt: reconciled.attempt,
      receipt: reconciled.receipt,
      attempts: reconciled.attempts,
      receipts: reconciled.receipts,
      events: reconciled.events,
      analytics: reconciled.analytics,
    };
    const mock = responseFetch(() => ({ status: 200, body }));
    const client = makeClient(mock.fetch);
    const inputValue = {
      attemptId: unknown.attempt.id,
      expectedAttemptRevision: unknown.attempt.revision,
      idempotencyKey: "idem_client_reconcile_valid",
      resolvedOutcome: "published" as const,
    };
    const response = await client.reconcilePublishAttempt("growth", inputValue);
    assert.equal(
      mock.calls[0]?.url,
      "http://127.0.0.1:4317/studio/api/workspaces/growth/queue/reconciliations",
    );
    assert.deepEqual(JSON.parse(String(mock.calls[0]?.init?.body)), inputValue);
    assert.equal(response.attempt.revision, 2);
    const tamperCases: Array<[string, (tampered: Mutable<QueueMutationResponse>) => void]> = [
      ["attempt id", (value) => (value.attempt.id = "att_00000000-0000-4000-8000-000000000000")],
      ["outcome", (value) => (value.receipt.outcome = "failed")],
      [
        "reconciliation key",
        (value) => {
          value.receipt.reconciliationIdempotencyKey = "idem_client_reconcile_other";
        },
      ],
      [
        "revision",
        (value) => {
          value.attempt.revision = 3;
        },
      ],
      [
        "reconciled timestamp",
        (value) => {
          value.receipt.reconciledAt = "2027-01-02T06:00:00.000Z";
        },
      ],
      ["attempt title", (value) => (value.attempt.title = "Tampered recon title")],
      [
        "impossible revision",
        (value) => {
          value.attempt.revision = 99;
        },
      ],
      [
        "attempt timestamp",
        (value) => {
          value.attempt.updatedAt = "2027-01-02T06:00:00.000Z";
        },
      ],
    ];
    for (const [label, tamper] of tamperCases) {
      const tampered = clone(body);
      tamper(tampered);
      await expectUnexpected(
        makeClient(
          responseFetch(() => ({ status: 200, body: tampered })).fetch,
        ).reconcilePublishAttempt("growth", inputValue),
        label,
      );
    }
  });

  it("maps HTTP conflict responses to typed StudioClientError conflicts", async () => {
    const fetchFn = (async () =>
      new Response(
        JSON.stringify({
          error: { code: "conflict", message: "Publish target is stale.", issues: ["retry"] },
        }),
        { status: 409, headers: { "Content-Type": "application/json" } },
      )) as typeof fetch;
    const client = makeClient(fetchFn);
    await assert.rejects(
      client.claimPublishTarget("growth", {
        targetId: "tgt_11111111-1111-4111-8111-111111111111",
        expectedRevision: 2,
        confirmedBindingSha256: "a".repeat(64),
        idempotencyKey: "idem_client_conflict_1",
      }),
      (error: unknown) => {
        assert.equal(error instanceof StudioClientError, true);
        assert.equal((error as StudioClientError).code, "conflict");
        assert.equal((error as StudioClientError).message, "Publish target is stale.");
        assert.deepEqual((error as StudioClientError).issues, ["retry"]);
        return true;
      },
    );
  });
});
