import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import { createAuthService } from "../server/auth.ts";
import { openStudioDatabase } from "../server/database.ts";
import { createStudioHttpServer } from "../server/http.ts";
import { createStudioService } from "../server/studio-service.ts";
import type {
  QueueMutationResponse,
  QueueStudioData,
  TargetInput,
  TargetMutationResponse,
} from "../src/studio.ts";
import { createAuthenticatedSession } from "./auth-fixture.ts";

const PNG = "iVBORw0KGgo=";
const APPROVED_AT = "2026-12-31T00:00:00.000Z";
const DUE_AT = "2027-01-02T05:00:00.000Z";

function input(artifactId: string, overrides: Partial<TargetInput> = {}): TargetInput {
  return {
    artifactId,
    format: "9:16",
    channel: "youtube",
    account: "@theorvane",
    title: "HTTP queue target",
    caption: "HTTP queue target caption",
    scheduledDate: "2027-01-02",
    scheduledTime: "10:30",
    ...overrides,
  };
}

async function setupHttp(t: TestContext) {
  const database = openStudioDatabase(":memory:");
  let now = APPROVED_AT;
  const service = createStudioService(database, { now: () => new Date(now) });
  const authService = createAuthService(database);
  const { cookie } = createAuthenticatedSession(authService, {
    email: "queue-http@example.com",
    password: "queue-http-password-1",
  });
  const server = createStudioHttpServer({ service, authService });
  const { origin } = await server.listen(0);
  t.after(async () => {
    await server.close();
    database.close();
  });
  async function api<T>(
    path: string,
    options: {
      readonly method?: string;
      readonly body?: unknown;
      readonly originHeader?: string;
      readonly contentType?: string;
      readonly rawBody?: string;
    } = {},
  ): Promise<{ readonly status: number; readonly body: T }> {
    const method = options.method ?? "GET";
    const headers: Record<string, string> = { Cookie: cookie };
    if (options.originHeader !== "omit") headers.Origin = options.originHeader ?? origin;
    if (options.body !== undefined || options.rawBody !== undefined) {
      headers["Content-Type"] = options.contentType ?? "application/json";
    }
    const response = await fetch(`${origin}${path}`, {
      method,
      headers,
      ...(options.rawBody !== undefined
        ? { body: options.rawBody }
        : options.body === undefined
          ? {}
          : { body: JSON.stringify(options.body) }),
    });
    return { status: response.status, body: (await response.json()) as T };
  }
  const sources = service.listSources("growth");
  assert.equal(sources.ok, true);
  if (!sources.ok) throw new Error("sources failed");
  const sourceId = sources.sources[0]?.id;
  assert.ok(sourceId !== undefined);
  if (sourceId === undefined) throw new Error("source missing");
  const draft = service.saveDraft("growth", { sourceId });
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
    filename: "http-queue.png",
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

  function createApprovedTarget(scheduledTime = "10:30"): TargetMutationResponse {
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
    database,
    service,
    origin,
    api,
    setNow: (iso: string) => {
      now = iso;
    },
    createApprovedTarget,
    target: createApprovedTarget("10:30"),
  };
}

describe("publish queue HTTP boundaries", () => {
  it("serves empty queue and analytics reads and claim/retry/reconcile mutations under /api and /studio/api", async (t) => {
    const ctx = await setupHttp(t);
    const emptyQueue = await ctx.api<QueueStudioData>("/api/workspaces/growth/queue");
    assert.equal(emptyQueue.status, 200);
    assert.deepEqual(emptyQueue.body.attempts, []);
    assert.deepEqual(emptyQueue.body.receipts, []);
    assert.deepEqual(emptyQueue.body.events, []);
    assert.equal(emptyQueue.body.analytics.totalReceipts, 0);
    const emptyAnalytics = await ctx.api<QueueStudioData>(
      "/studio/api/workspaces/growth/analytics",
    );
    assert.equal(emptyAnalytics.status, 200);
    assert.equal(emptyAnalytics.body.analytics.generatedAt, APPROVED_AT);

    const launch = await ctx.api<QueueStudioData>("/api/workspaces/launch/queue");
    assert.equal(launch.status, 200);
    assert.equal(launch.body.attempts.length, 0);

    const failedTarget = ctx.createApprovedTarget("11:00");
    ctx.setNow(DUE_AT);
    const failedClaim = await ctx.api<QueueMutationResponse>(
      "/studio/api/workspaces/growth/queue/claims",
      {
        method: "POST",
        body: {
          targetId: failedTarget.target.id,
          expectedRevision: failedTarget.target.revision,
          confirmedBindingSha256: failedTarget.target.bindingSha256,
          idempotencyKey: "idem_http_claim_failed",
          simulatedOutcome: "failed",
        },
      },
    );
    assert.equal(failedClaim.status, 201);
    assert.equal(failedClaim.body.applied, true);
    assert.equal(failedClaim.body.receipt.outcome, "failed");

    const retry = await ctx.api<QueueMutationResponse>("/api/workspaces/growth/queue/retries", {
      method: "POST",
      body: {
        attemptId: failedClaim.body.attempt.id,
        expectedAttemptRevision: failedClaim.body.attempt.revision,
        idempotencyKey: "idem_http_retry_1",
        simulatedOutcome: "unknown",
      },
    });
    assert.equal(retry.status, 201);
    assert.equal(retry.body.applied, true);
    assert.equal(retry.body.receipt.outcome, "unknown");
    assert.equal(retry.body.attempt.parentAttemptId, failedClaim.body.attempt.id);

    const reconcile = await ctx.api<QueueMutationResponse>(
      "/studio/api/workspaces/growth/queue/reconciliations",
      {
        method: "POST",
        body: {
          attemptId: retry.body.attempt.id,
          expectedAttemptRevision: retry.body.attempt.revision,
          idempotencyKey: "idem_http_reconcile_1",
          resolvedOutcome: "published",
        },
      },
    );
    assert.equal(reconcile.status, 200);
    assert.equal(reconcile.body.applied, true);
    assert.equal(reconcile.body.receipt.outcome, "published");
    assert.equal(reconcile.body.attempt.revision, 2);

    const reconcileReplay = await ctx.api<QueueMutationResponse>(
      "/studio/api/workspaces/growth/queue/reconciliations",
      {
        method: "POST",
        body: {
          attemptId: retry.body.attempt.id,
          expectedAttemptRevision: retry.body.attempt.revision,
          idempotencyKey: "idem_http_reconcile_1",
          resolvedOutcome: "published",
        },
      },
    );
    assert.equal(reconcileReplay.status, 200);
    assert.equal(reconcileReplay.body.applied, false);
    assert.equal(reconcileReplay.body.attempt.id, retry.body.attempt.id);

    const claim = await ctx.api<QueueMutationResponse>("/api/workspaces/growth/queue/claims", {
      method: "POST",
      body: {
        targetId: ctx.target.target.id,
        expectedRevision: ctx.target.target.revision,
        confirmedBindingSha256: ctx.target.target.bindingSha256,
        idempotencyKey: "idem_http_claim_default",
      },
    });
    assert.equal(claim.status, 201);
    assert.equal(claim.body.receipt.outcome, "published");
    const replay = await ctx.api<QueueMutationResponse>("/api/workspaces/growth/queue/claims", {
      method: "POST",
      body: {
        targetId: ctx.target.target.id,
        expectedRevision: ctx.target.target.revision,
        confirmedBindingSha256: ctx.target.target.bindingSha256,
        idempotencyKey: "idem_http_claim_default",
      },
    });
    assert.equal(replay.status, 200);
    assert.equal(replay.body.applied, false);
    assert.equal(replay.body.attempt.id, claim.body.attempt.id);

    const read = await ctx.api<QueueStudioData>("/api/workspaces/growth/queue");
    assert.equal(read.status, 200);
    assert.equal(read.body.attempts.length, 3);
    assert.equal(read.body.receipts.length, 3);
    assert.equal(read.body.events.length, 7);
    assert.equal(read.body.analytics.totalRetries, 1);
    assert.equal(read.body.analytics.totalReconciliations, 1);
  });

  it("rejects malformed queue payloads, cross-origin writes, wrong methods and workspace mismatches with strict statuses", async (t) => {
    const ctx = await setupHttp(t);
    ctx.setNow(DUE_AT);
    const invalid = await ctx.api<{ error: { code: string; issues?: string[] } }>(
      "/api/workspaces/growth/queue/claims",
      { method: "POST", body: { targetId: "bad", idempotencyKey: "short" } },
    );
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.error.code, "invalid");
    assert.ok((invalid.body.error.issues?.length ?? 0) >= 4);

    const crossOrigin = await ctx.api<{ error: { code: string } }>(
      "/api/workspaces/growth/queue/claims",
      {
        method: "POST",
        originHeader: "http://127.0.0.1:9",
        body: {
          targetId: ctx.target.target.id,
          expectedRevision: ctx.target.target.revision,
          confirmedBindingSha256: ctx.target.target.bindingSha256,
          idempotencyKey: "idem_cross_origin_1",
        },
      },
    );
    assert.equal(crossOrigin.status, 403);

    const missingOrigin = await ctx.api<{ error: { code: string } }>(
      "/api/workspaces/growth/queue/claims",
      {
        method: "POST",
        originHeader: "omit",
        body: {},
      },
    );
    assert.equal(missingOrigin.status, 403);

    const wrongMethod = await ctx.api<{ error: { code: string } }>(
      "/api/workspaces/growth/queue/claims",
    );
    assert.equal(wrongMethod.status, 405);
    const wrongMethodRead = await ctx.api<{ error: { code: string } }>(
      "/api/workspaces/growth/queue",
      { method: "POST", body: {} },
    );
    assert.equal(wrongMethodRead.status, 405);
    const wrongContentType = await ctx.api<{ error: { code: string } }>(
      "/api/workspaces/growth/queue/claims",
      { method: "POST", body: {}, contentType: "text/plain" },
    );
    assert.equal(wrongContentType.status, 415);
    const malformed = await ctx.api<{ error: { code: string } }>(
      "/api/workspaces/growth/queue/claims",
      { method: "POST", rawBody: "{" },
    );
    assert.equal(malformed.status, 400);
    const invalidWorkspace = await ctx.api<{ error: { code: string } }>(
      "/api/workspaces/evil/queue",
    );
    assert.equal(invalidWorkspace.status, 400);

    const wrongWorkspace = await ctx.api<{ error: { code: string } }>(
      "/api/workspaces/launch/queue/claims",
      {
        method: "POST",
        body: {
          targetId: ctx.target.target.id,
          expectedRevision: ctx.target.target.revision,
          confirmedBindingSha256: ctx.target.target.bindingSha256,
          idempotencyKey: "idem_wrong_ws_http_1",
        },
      },
    );
    assert.equal(wrongWorkspace.status, 409);
    assert.equal(wrongWorkspace.body.error.code, "conflict");
  });

  it("returns 409 conflict rather than 503 or partial writes when queue schema is damaged", async (t) => {
    const ctx = await setupHttp(t);
    ctx.setNow(DUE_AT);
    ctx.database.exec("DROP INDEX publish_receipts_workspace_created_idx");
    const read = await ctx.api<{ error: { code: string } }>("/api/workspaces/growth/queue");
    assert.equal(read.status, 409);
    assert.equal(read.body.error.code, "conflict");
    const analytics = await ctx.api<{ error: { code: string } }>(
      "/api/workspaces/growth/analytics",
    );
    assert.equal(analytics.status, 409);
    const claim = await ctx.api<{ error: { code: string } }>(
      "/api/workspaces/growth/queue/claims",
      {
        method: "POST",
        body: {
          targetId: ctx.target.target.id,
          expectedRevision: ctx.target.target.revision,
          confirmedBindingSha256: ctx.target.target.bindingSha256,
          idempotencyKey: "idem_http_damaged_1",
        },
      },
    );
    assert.equal(claim.status, 409);
    assert.equal(claim.body.error.code, "conflict");
    const rows = ctx.database.prepare("SELECT COUNT(*) AS count FROM publish_attempts").get() as
      | { readonly count?: number }
      | undefined;
    assert.equal(Number(rows?.count ?? -1), 0);
  });
});
