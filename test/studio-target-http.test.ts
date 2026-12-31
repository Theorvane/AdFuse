import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { createAuthService } from "../server/auth.ts";
import { openStudioDatabase } from "../server/database.ts";
import { createStudioHttpServer } from "../server/http.ts";
import { createStudioService } from "../server/studio-service.ts";
import type { TargetInput, TargetMutationResponse, TargetStudioResponse } from "../src/studio.ts";
import { createAuthenticatedSession } from "./auth-fixture.ts";

const PNG = "iVBORw0KGgo=";

function input(artifactId: string, overrides: Partial<TargetInput> = {}): TargetInput {
  return {
    artifactId,
    format: "9:16",
    channel: "youtube",
    account: "@theorvane",
    title: "HTTP target",
    caption: "HTTP target caption",
    scheduledDate: "2027-01-02",
    scheduledTime: "10:30",
    ...overrides,
  };
}

async function setupHttp(t: TestContext) {
  const database = openStudioDatabase(":memory:");
  const service = createStudioService(database, {
    now: () => new Date("2026-12-31T00:00:00.000Z"),
  });
  const authService = createAuthService(database);
  const { cookie } = createAuthenticatedSession(authService, {
    email: "target-http@example.com",
    password: "target-http-password-1",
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
    } = {},
  ): Promise<{ readonly status: number; readonly body: T }> {
    const method = options.method ?? "GET";
    const headers: Record<string, string> = { Cookie: cookie };
    if (options.originHeader !== "omit") headers.Origin = options.originHeader ?? origin;
    if (options.body !== undefined) headers["Content-Type"] = "application/json";
    const response = await fetch(`${origin}${path}`, {
      method,
      headers,
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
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
    filename: "http.png",
    mimeType: "image/png",
    bytesBase64: PNG,
  });
  assert.equal(artifact.ok, true);
  if (!artifact.ok) throw new Error("artifact failed");
  const createRequest = {
    jobId: job.job.id,
    expectedJobRevision: artifact.job.revision,
    expectedDraftRevision: draft.draft.revision,
    expectedBrandRevision: draft.draft.brandSnapshot.brandRevision,
    input: input(artifact.artifact.id),
  };
  return {
    database,
    service,
    server,
    origin,
    api,
    createRequest,
    job: artifact.job,
    draft: draft.draft,
    artifact: artifact.artifact,
  };
}

describe("target review HTTP boundaries", () => {
  it("serves target CRUD, approval and revocation under /api and /studio/api with correct statuses", async (t) => {
    const ctx = await setupHttp(t);
    const empty = await ctx.api<TargetStudioResponse>("/api/workspaces/growth/targets");
    assert.equal(empty.status, 200);
    assert.deepEqual(empty.body, { targets: [], approvals: [] });

    const created = await ctx.api<TargetMutationResponse>("/studio/api/workspaces/growth/targets", {
      method: "POST",
      body: ctx.createRequest,
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.target.status, "draft");
    assert.equal(created.body.target.revision, 1);

    const conflictSlot = await ctx.api<{ error: { code: string } }>(
      "/api/workspaces/growth/targets",
      { method: "POST", body: ctx.createRequest },
    );
    assert.equal(conflictSlot.status, 409);
    assert.equal(conflictSlot.body.error.code, "conflict");

    const invalidBody = await ctx.api<{ error: { code: string } }>(
      "/api/workspaces/growth/targets",
      {
        method: "POST",
        body: { ...ctx.createRequest, input: input(ctx.artifact.id, { account: "bad account" }) },
      },
    );
    assert.equal(invalidBody.status, 400);
    assert.equal(invalidBody.body.error.code, "invalid");

    const wrongMethod = await ctx.api<{ error: { code: string } }>(
      "/api/workspaces/growth/targets/approvals",
      { method: "GET" },
    );
    assert.equal(wrongMethod.status, 405);
    assert.equal(wrongMethod.body.error.code, "invalid");

    const approve = await ctx.api<TargetMutationResponse>(
      "/api/workspaces/growth/targets/approvals",
      {
        method: "POST",
        body: {
          targetId: created.body.target.id,
          expectedRevision: 1,
          confirmedBindingSha256: created.body.target.bindingSha256,
        },
      },
    );
    assert.equal(approve.status, 200);
    assert.equal(approve.body.target.status, "approved");
    assert.equal(approve.body.target.revision, 2);
    assert.equal(approve.body.approval?.status, "approved");

    const stale = await ctx.api<{ error: { code: string } }>(
      "/api/workspaces/growth/targets/revocations",
      {
        method: "POST",
        body: { targetId: created.body.target.id, expectedRevision: 1 },
      },
    );
    assert.equal(stale.status, 409);
    assert.equal(stale.body.error.code, "conflict");

    const revoked = await ctx.api<TargetMutationResponse>(
      "/api/workspaces/growth/targets/revocations",
      {
        method: "POST",
        body: { targetId: created.body.target.id, expectedRevision: 2 },
      },
    );
    assert.equal(revoked.status, 200);
    assert.equal(revoked.body.target.status, "revoked");
    assert.equal(revoked.body.target.revokedReason, "manual");

    const updated = await ctx.api<TargetMutationResponse>("/api/workspaces/growth/targets", {
      method: "POST",
      body: {
        targetId: created.body.target.id,
        expectedRevision: 3,
        input: input(ctx.artifact.id, { title: "Edited after revoke", scheduledTime: "11:00" }),
      },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.target.title, "Edited after revoke");
    assert.equal(updated.body.target.revision, 4);
    assert.equal(updated.body.target.status, "revoked");

    const launch = await ctx.api<TargetStudioResponse>("/api/workspaces/launch/targets");
    assert.equal(launch.status, 200);
    assert.equal(launch.body.targets.length, 0);

    const badWorkspace = await ctx.api<{ error: { code: string } }>(
      "/api/workspaces/other/targets",
    );
    assert.equal(badWorkspace.status, 400);
  });

  it("returns 409 conflict rather than 503 for damaged target rows on reads and mutations", async (t) => {
    const ctx = await setupHttp(t);
    const created = await ctx.api<TargetMutationResponse>("/api/workspaces/growth/targets", {
      method: "POST",
      body: ctx.createRequest,
    });
    assert.equal(created.status, 201);
    const approved = await ctx.api<TargetMutationResponse>(
      "/api/workspaces/growth/targets/approvals",
      {
        method: "POST",
        body: {
          targetId: created.body.target.id,
          expectedRevision: 1,
          confirmedBindingSha256: created.body.target.bindingSha256,
        },
      },
    );
    assert.equal(approved.status, 200);
    const approvalId = approved.body.approval?.id;
    assert.ok(approvalId !== undefined);
    ctx.database
      .prepare("UPDATE target_approvals SET binding_sha256 = ? WHERE id = ?")
      .run("d".repeat(64), approvalId);

    const read = await ctx.api<{ error: { code: string } }>("/api/workspaces/growth/targets");
    assert.equal(read.status, 409);
    assert.equal(read.body.error.code, "conflict");
    const create = await ctx.api<{ error: { code: string } }>("/api/workspaces/growth/targets", {
      method: "POST",
      body: {
        ...ctx.createRequest,
        input: input(ctx.artifact.id, { scheduledTime: "10:45" }),
      },
    });
    assert.equal(create.status, 409);
    const approveAgain = await ctx.api<{ error: { code: string } }>(
      "/api/workspaces/growth/targets/approvals",
      {
        method: "POST",
        body: {
          targetId: created.body.target.id,
          expectedRevision: 2,
          confirmedBindingSha256: created.body.target.bindingSha256,
        },
      },
    );
    assert.equal(approveAgain.status, 409);
    const revoke = await ctx.api<{ error: { code: string } }>(
      "/api/workspaces/growth/targets/revocations",
      {
        method: "POST",
        body: { targetId: created.body.target.id, expectedRevision: 2 },
      },
    );
    assert.equal(revoke.status, 409);
    const row = ctx.database
      .prepare("SELECT status, revision FROM review_targets WHERE id = ?")
      .get(created.body.target.id) as unknown as
      | { readonly status: string; readonly revision: number }
      | undefined;
    assert.equal(row?.status, "approved");
    assert.equal(row?.revision, 2);
  });

  it("returns 409 conflict rather than 503 when SQLite is locked during target HTTP operations", async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "adfuse-target-http-lock-"));
    const dbPath = join(dir, "lock.sqlite");
    const database = openStudioDatabase(dbPath);
    database.exec("PRAGMA busy_timeout = 0;");
    const service = createStudioService(database, {
      now: () => new Date("2026-12-31T00:00:00.000Z"),
    });
    const authService = createAuthService(database);
    const { cookie } = createAuthenticatedSession(authService, {
      email: "target-lock@example.com",
      password: "target-lock-password-1",
    });
    const server = createStudioHttpServer({ service, authService });
    const { origin } = await server.listen(0);
    const locker = openStudioDatabase(dbPath);
    t.after(async () => {
      await server.close();
      try {
        database.exec("ROLLBACK");
      } catch {
        // Not in a transaction.
      }
      locker.close();
      database.close();
      rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    });
    locker.exec("BEGIN IMMEDIATE");
    const response = await fetch(`${origin}/api/workspaces/growth/targets`, {
      headers: { Origin: origin, Cookie: cookie },
    });
    assert.equal(response.status, 409);
    const payload = (await response.json()) as { readonly error: { readonly code: string } };
    assert.equal(payload.error.code, "conflict");
    locker.exec("ROLLBACK");
    const ok = await fetch(`${origin}/api/workspaces/growth/targets`, {
      headers: { Origin: origin, Cookie: cookie },
    });
    assert.equal(ok.status, 200);
  });
});
