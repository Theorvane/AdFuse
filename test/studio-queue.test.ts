import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, it, type TestContext } from "node:test";
import { applyMigrations, openStudioDatabase, STUDIO_MIGRATIONS } from "../server/database.ts";
import { createStudioService, type StudioService } from "../server/studio-service.ts";
import type {
  CreateVideoRenderJobResponse,
  PublishAnalytics,
  PublishOutcome,
  SaveVideoArtifactResponse,
  TargetInput,
  TargetMutationResponse,
} from "../src/studio.ts";

const PNG_BASE64 = "iVBORw0KGgo=";
const APPROVED_AT = "2026-12-31T00:00:00.000Z";
const DUE_AT = "2027-01-02T01:30:00.000Z";

function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("missing fixture");
  return value;
}

function targetInput(artifactId: string, overrides: Partial<TargetInput> = {}): TargetInput {
  return {
    artifactId,
    format: "9:16",
    channel: "youtube",
    account: "@theorvane",
    title: "Queue target title",
    caption: "Queue target caption",
    scheduledDate: "2027-01-02",
    scheduledTime: "10:30",
    ...overrides,
  };
}

interface Fixture {
  readonly db: ReturnType<typeof openStudioDatabase>;
  readonly service: StudioService;
  readonly close: () => void;
  readonly setNow: (iso: string) => void;
  readonly job: CreateVideoRenderJobResponse;
  readonly artifact: SaveVideoArtifactResponse;
  readonly draftId: string;
  readonly draftRevision: number;
  readonly brandRevision: number;
  readonly target: TargetMutationResponse;
}

async function setup(
  workspaceId: "growth" | "launch" = "growth",
  channel: "youtube" | "instagram" | "tiktok" = "youtube",
): Promise<Fixture> {
  const db = openStudioDatabase(":memory:");
  let now = APPROVED_AT;
  const service = createStudioService(db, { now: () => new Date(now) });
  const sources = service.listSources(workspaceId);
  assert.equal(sources.ok, true);
  if (!sources.ok) throw new Error("sources failed");
  let sourceId = sources.sources[0]?.id;
  if (sourceId === undefined) {
    const created = service.saveSource(workspaceId, {
      input: { kind: "manual", title: "Queue manual", content: "Offline queue facts." },
    });
    assert.equal(created.ok, true);
    if (!created.ok) throw new Error("source create failed");
    sourceId = created.source.id;
  }
  const draftResult = service.saveDraft(workspaceId, { sourceId });
  assert.equal(draftResult.ok, true);
  if (!draftResult.ok) throw new Error("draft failed");
  const draft = draftResult.draft;
  if (channel === "tiktok") {
    const settings = service.getSettings(workspaceId);
    assert.equal(settings.ok, true);
    if (!settings.ok) throw new Error("settings failed");
    const saved = service.saveSettings(workspaceId, {
      expectedRevision: settings.settings.revision,
      input: {
        defaultFormats: settings.settings.defaultFormats,
        scheduleTimezone: "Asia/Seoul",
        scheduleSlotMinutes: settings.settings.scheduleSlotMinutes,
        connections: { youtube: true, instagram: true, tiktok: true },
        monthlyBudgetKrw: settings.settings.monthlyBudgetKrw,
        externalHosting: false,
      },
    });
    assert.equal(saved.ok, true, saved.ok ? "" : saved.message);
  }
  const jobResult = service.createVideoJob(workspaceId, {
    draftId: draft.id,
    expectedDraftRevision: draft.revision,
    expectedBrandRevision: draft.brandSnapshot.brandRevision,
    format: "9:16",
    channel,
  });
  assert.equal(jobResult.ok, true, jobResult.ok ? "" : jobResult.message);
  if (!jobResult.ok) throw new Error("job failed");
  const artifactResult = service.saveVideoArtifact(workspaceId, {
    jobId: jobResult.job.id,
    expectedJobRevision: jobResult.job.revision,
    kind: "fallback-image",
    filename: "queue-media.png",
    mimeType: "image/png",
    bytesBase64: PNG_BASE64,
  });
  assert.equal(artifactResult.ok, true, artifactResult.ok ? "" : artifactResult.message);
  if (!artifactResult.ok) throw new Error("artifact failed");
  const created = service.createTarget(workspaceId, {
    jobId: artifactResult.job.id,
    expectedJobRevision: artifactResult.job.revision,
    expectedDraftRevision: draft.revision,
    expectedBrandRevision: draft.brandSnapshot.brandRevision,
    input: targetInput(artifactResult.artifact.id, { channel }),
  });
  assert.equal(created.ok, true, created.ok ? "" : created.message);
  if (!created.ok) throw new Error("target failed");
  const approved = service.approveTarget(workspaceId, {
    targetId: created.target.id,
    expectedRevision: created.target.revision,
    confirmedBindingSha256: created.target.bindingSha256,
  });
  assert.equal(approved.ok, true, approved.ok ? "" : approved.message);
  if (!approved.ok) throw new Error("approve failed");
  return {
    db,
    service,
    close: () => db.close(),
    setNow: (iso) => {
      now = iso;
    },
    job: { job: artifactResult.job, videoState: jobResult.videoState },
    artifact: { artifact: artifactResult.artifact, job: artifactResult.job },
    draftId: draft.id,
    draftRevision: draft.revision,
    brandRevision: draft.brandSnapshot.brandRevision,
    target: {
      target: approved.target,
      approval: approved.approval,
      targets: approved.targets,
      approvals: approved.approvals,
    },
  };
}

function claim(
  fixture: Fixture,
  key: string,
  options: {
    readonly workspaceId?: "growth" | "launch";
    readonly target?: TargetMutationResponse["target"];
    readonly simulatedOutcome?: PublishOutcome;
    readonly expectedRevision?: number;
    readonly confirmedBindingSha256?: string;
  } = {},
) {
  const workspaceId = options.workspaceId ?? "growth";
  const target = options.target ?? fixture.target.target;
  return fixture.service.claimPublishTarget(workspaceId, {
    targetId: target.id,
    expectedRevision: options.expectedRevision ?? target.revision,
    confirmedBindingSha256: options.confirmedBindingSha256 ?? target.bindingSha256,
    idempotencyKey: key,
    ...(options.simulatedOutcome === undefined
      ? {}
      : { simulatedOutcome: options.simulatedOutcome }),
  });
}

function countRows(db: ReturnType<typeof openStudioDatabase>, table: string): number {
  const row = db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as
    | { readonly count?: number }
    | undefined;
  return Number(row?.count ?? 0);
}

function assertZeroQueueRows(db: ReturnType<typeof openStudioDatabase>, label: string): void {
  assert.equal(countRows(db, "publish_attempts"), 0, `${label}: attempts unchanged`);
  assert.equal(countRows(db, "publish_receipts"), 0, `${label}: receipts unchanged`);
  assert.equal(countRows(db, "publish_events"), 0, `${label}: events unchanged`);
}

function assertNoExternalHosting(
  service: StudioService,
  workspaceId: "growth" | "launch" = "growth",
) {
  const settings = service.getSettings(workspaceId);
  assert.equal(settings.ok, true);
  if (settings.ok) assert.equal(settings.settings.externalHosting, false);
}

describe("Migration 008 publish queue schema and upgrades", () => {
  it("upgrades a Phase 7 database to Migration 008 preserving all Phases 2-7 data across restarts", async (t: TestContext) => {
    const dir = mkdtempSync(join(tmpdir(), "adfuse-queue-upgrade-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const dbPath = join(dir, "studio.sqlite");
    const legacy = new DatabaseSync(dbPath);
    legacy.exec("PRAGMA foreign_keys = ON;");
    applyMigrations(legacy, STUDIO_MIGRATIONS.slice(0, 7));
    const legacyService = createStudioService(legacy, { now: () => new Date(APPROVED_AT) });
    const sources = legacyService.listSources("growth");
    assert.equal(sources.ok, true);
    if (!sources.ok) throw new Error("sources failed");
    const sourceId = sources.sources[0]?.id;
    assert.ok(sourceId !== undefined);
    if (sourceId === undefined) throw new Error("source missing");
    const draft = legacyService.saveDraft("growth", { sourceId });
    assert.equal(draft.ok, true);
    if (!draft.ok) throw new Error("draft failed");
    const job = legacyService.createVideoJob("growth", {
      draftId: draft.draft.id,
      expectedDraftRevision: draft.draft.revision,
      expectedBrandRevision: draft.draft.brandSnapshot.brandRevision,
      format: "9:16",
      channel: "youtube",
    });
    assert.equal(job.ok, true);
    if (!job.ok) throw new Error("job failed");
    const artifact = legacyService.saveVideoArtifact("growth", {
      jobId: job.job.id,
      expectedJobRevision: job.job.revision,
      kind: "fallback-image",
      filename: "legacy.png",
      mimeType: "image/png",
      bytesBase64: PNG_BASE64,
    });
    assert.equal(artifact.ok, true);
    if (!artifact.ok) throw new Error("artifact failed");
    const target = legacyService.createTarget("growth", {
      jobId: artifact.job.id,
      expectedJobRevision: artifact.job.revision,
      expectedDraftRevision: draft.draft.revision,
      expectedBrandRevision: draft.draft.brandSnapshot.brandRevision,
      input: targetInput(artifact.artifact.id),
    });
    assert.equal(target.ok, true);
    if (!target.ok) throw new Error("target failed");
    const approved = legacyService.approveTarget("growth", {
      targetId: target.target.id,
      expectedRevision: target.target.revision,
      confirmedBindingSha256: target.target.bindingSha256,
    });
    assert.equal(approved.ok, true);
    if (!approved.ok) throw new Error("approve failed");
    legacy.close();

    let now = APPROVED_AT;
    const db = openStudioDatabase(dbPath);
    const service = createStudioService(db, { now: () => new Date(now) });
    const tablesBefore = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all() as Array<{ readonly name: string }>;
    assert.equal(
      tablesBefore.some((row) => row.name === "publish_attempts"),
      true,
      "migration 008 applied",
    );
    assert.equal(
      tablesBefore.some((row) => row.name === "publish_receipts"),
      true,
      "receipts table applied",
    );
    assert.equal(
      tablesBefore.some((row) => row.name === "publish_events"),
      true,
      "events table applied",
    );
    const applied = db
      .prepare("SELECT id FROM schema_migrations WHERE id = ?")
      .get("008_publish_queue_receipts_analytics_schema");
    assert.ok(applied !== undefined);
    const targetsAfter = service.getTargetStudio("growth");
    assert.equal(targetsAfter.ok, true);
    if (targetsAfter.ok) {
      assert.equal(targetsAfter.targets.length, 1);
      assert.equal(targetsAfter.targets[0]?.id, approved.target.id);
      assert.equal(targetsAfter.targets[0]?.status, "approved");
    }
    const queueEmpty = service.getQueueStudio("growth");
    assert.equal(queueEmpty.ok, true);
    if (queueEmpty.ok) {
      assert.deepEqual(queueEmpty.attempts, []);
      assert.equal(queueEmpty.analytics.totalReceipts, 0);
    }
    const sourcesAfter = service.listSources("growth");
    assert.equal(sourcesAfter.ok, true);
    if (sourcesAfter.ok) assert.equal(sourcesAfter.sources.length, sources.sources.length);
    db.close();

    const restarted = openStudioDatabase(dbPath);
    now = DUE_AT;
    const restartedService = createStudioService(restarted, { now: () => new Date(now) });
    const claimed = restartedService.claimPublishTarget("growth", {
      targetId: approved.target.id,
      expectedRevision: approved.target.revision,
      confirmedBindingSha256: approved.target.bindingSha256,
      idempotencyKey: "idem_upgrade_claim_1",
      simulatedOutcome: "published",
    });
    assert.equal(claimed.ok, true, claimed.ok ? "" : claimed.message);
    if (claimed.ok) assert.equal(claimed.applied, true);
    restarted.close();

    const restartedAgain = openStudioDatabase(dbPath);
    const restartedAgainService = createStudioService(restartedAgain, {
      now: () => new Date(DUE_AT),
    });
    const persisted = restartedAgainService.getQueueStudio("growth");
    assert.equal(persisted.ok, true);
    if (persisted.ok) {
      assert.equal(persisted.attempts.length, 1);
      assert.equal(persisted.receipts.length, 1);
      assert.equal(persisted.events.length, 2);
      assert.equal(persisted.analytics.outcomes.published, 1);
    }
    const launch = restartedAgainService.getQueueStudio("launch");
    assert.equal(launch.ok, true);
    if (launch.ok) {
      assert.equal(launch.attempts.length, 0);
      assert.equal(launch.analytics.totalReceipts, 0);
    }
    restartedAgain.close();
  });

  it("fails closed with conflict and zero partial mutations when Migration 008 schema is damaged", async (t: TestContext) => {
    const fixture = await setup();
    t.after(() => fixture.close());
    fixture.setNow(DUE_AT);
    fixture.db.exec("DROP INDEX publish_attempts_workspace_created_idx");
    const read = fixture.service.getQueueStudio("growth");
    assert.equal(read.ok, false);
    if (!read.ok) {
      assert.equal(read.code, "conflict");
      assert.match(read.message, /schema failed integrity validation/i);
    }
    const attempted = claim(fixture, "idem_damaged_schema_1");
    assert.equal(attempted.ok, false);
    if (!attempted.ok) {
      assert.equal(attempted.code, "conflict");
      assert.match(attempted.message, /schema failed integrity validation/i);
    }
    assertZeroQueueRows(fixture.db, "damaged schema");
    const targets = fixture.service.getTargetStudio("growth");
    assert.equal(targets.ok, true);
    if (targets.ok) {
      assert.equal(targets.targets.length, 1);
      assert.equal(targets.targets[0]?.status, "approved");
    }
  });

  it("rejects a damaged receipt row and unexpected attempt status without writing queue rows", async (t: TestContext) => {
    const fixture = await setup();
    t.after(() => fixture.close());
    fixture.setNow(DUE_AT);
    const first = claim(fixture, "idem_row_integrity_1", { simulatedOutcome: "failed" });
    assert.equal(first.ok, true);
    if (!first.ok) throw new Error("queue fixture operation failed");
    // Tamper receipt outcome without the required attempt state transition.
    fixture.db
      .prepare("UPDATE publish_receipts SET outcome = 'published', retryable = 0 WHERE id = ?")
      .run(first.receipt.id);
    const read = fixture.service.getQueueStudio("growth");
    assert.equal(read.ok, false);
    if (!read.ok) assert.equal(read.code, "conflict");
    const retry = fixture.service.retryPublishAttempt("growth", {
      attemptId: first.attempt.id,
      expectedAttemptRevision: first.attempt.revision,
      idempotencyKey: "idem_row_integrity_2",
    });
    assert.equal(retry.ok, false);
    if (!retry.ok) assert.equal(retry.code, "conflict");
    assert.equal(countRows(fixture.db, "publish_attempts"), 1);
    assert.equal(countRows(fixture.db, "publish_receipts"), 1);
    assert.equal(countRows(fixture.db, "publish_events"), 2);
  });
});

describe("simulated publish claims and idempotency", () => {
  it("claims an approved due target atomically with deterministic channel outcomes and idempotent replay", async (t: TestContext) => {
    const fixture = await setup();
    t.after(() => fixture.close());
    fixture.setNow(DUE_AT);
    const first = claim(fixture, "idem_claim_default_1");
    assert.equal(first.ok, true, first.ok ? "" : first.message);
    if (!first.ok) throw new Error("queue fixture operation failed");
    assert.equal(first.applied, true);
    assert.equal(first.receipt.outcome, "published");
    assert.equal(first.attempt.attemptNumber, 1);
    assert.equal(first.attempt.parentAttemptId, null);
    assert.equal(first.attempt.revision, 1);
    assert.equal(first.attempt.status, "completed");
    assert.equal(first.receipt.retryable, false);
    assert.equal(first.receipt.simulatedOnly, true);
    assert.equal(first.attempt.simulatedOnly, true);
    assert.equal(first.attempts.length, 1);
    assert.equal(first.receipts.length, 1);
    assert.equal(first.events.length, 2);
    assert.equal(first.analytics.totalReceipts, 1);
    assert.equal(first.analytics.outcomes.published, 1);
    assertNoExternalHosting(fixture.service);

    const replay = claim(fixture, "idem_claim_default_1");
    assert.equal(replay.ok, true);
    if (!replay.ok) throw new Error("queue fixture operation failed");
    assert.equal(replay.applied, false);
    assert.equal(replay.attempt.id, first.attempt.id);
    assert.equal(replay.receipt.id, first.receipt.id);
    assert.equal(countRows(fixture.db, "publish_attempts"), 1);
    assert.equal(countRows(fixture.db, "publish_events"), 2);

    const reused = claim(fixture, "idem_claim_default_1", {
      simulatedOutcome: "unknown",
    });
    assert.equal(reused.ok, false);
    if (!reused.ok) assert.equal(reused.code, "conflict");
    const duplicateRevision = claim(fixture, "idem_claim_duplicate_2");
    assert.equal(duplicateRevision.ok, false);
    if (!duplicateRevision.ok) {
      assert.equal(duplicateRevision.code, "conflict");
      assert.match(duplicateRevision.message, /already has a durable publish attempt/i);
    }
    assert.equal(countRows(fixture.db, "publish_attempts"), 1);
    assert.equal(countRows(fixture.db, "publish_receipts"), 1);
  });

  it("maps channel defaults and explicit simulated outcomes to distinct durable receipts", async (t: TestContext) => {
    const instagram = await setup("growth", "instagram");
    t.after(() => instagram.close());
    instagram.setNow(DUE_AT);
    const ig = claim(instagram, "idem_ig_default_1");
    assert.equal(ig.ok, true);
    if (ig.ok) {
      assert.equal(ig.receipt.outcome, "uploaded");
      assert.equal(ig.attempt.channel, "instagram");
    }
    const tiktok = await setup("growth", "tiktok");
    t.after(() => tiktok.close());
    tiktok.setNow(DUE_AT);
    const tt = claim(tiktok, "idem_tt_default_1");
    assert.equal(tt.ok, true);
    if (tt.ok) {
      assert.equal(tt.receipt.outcome, "inbox-draft");
      assert.equal(tt.attempt.channel, "tiktok");
    }
    for (const outcome of ["uploaded", "published", "inbox-draft", "failed", "unknown"] as const) {
      const fixture = await setup();
      t.after(() => fixture.close());
      fixture.setNow(DUE_AT);
      const result = claim(fixture, `idem_outcome_${outcome}`, { simulatedOutcome: outcome });
      assert.equal(result.ok, true, `${outcome}: ${result.ok ? "" : result.message}`);
      if (result.ok) {
        assert.equal(result.receipt.outcome, outcome);
        assert.equal(
          result.attempt.status,
          outcome === "unknown" ? "unknown" : outcome === "failed" ? "failed" : "completed",
        );
      }
    }
  });

  it("rejects unapproved, revoked, ineligible, stale-snapshot, wrong-workspace and not-due targets with zero queue mutations", async (t: TestContext) => {
    const fixture = await setup();
    t.after(() => fixture.close());
    // Not due yet.
    const early = claim(fixture, "idem_not_due_1");
    assert.equal(early.ok, false);
    if (!early.ok) {
      assert.equal(early.code, "conflict");
      assert.match(early.message, /not due yet/i);
    }
    assertZeroQueueRows(fixture.db, "not due");

    fixture.setNow(DUE_AT);
    const wrongWorkspace = claim(fixture, "idem_wrong_workspace_1", { workspaceId: "launch" });
    assert.equal(wrongWorkspace.ok, false);
    if (!wrongWorkspace.ok) assert.equal(wrongWorkspace.code, "conflict");
    assertZeroQueueRows(fixture.db, "wrong workspace");
    const launchQueue = fixture.service.getQueueStudio("launch");
    assert.equal(launchQueue.ok, true);
    if (launchQueue.ok) assert.equal(launchQueue.analytics.totalReceipts, 0);

    const wrongBinding = claim(fixture, "idem_wrong_binding_1", {
      confirmedBindingSha256: "f".repeat(64),
    });
    assert.equal(wrongBinding.ok, false);
    if (!wrongBinding.ok) assert.equal(wrongBinding.code, "conflict");
    const wrongRevision = claim(fixture, "idem_wrong_revision_1", {
      expectedRevision: fixture.target.target.revision + 1,
    });
    assert.equal(wrongRevision.ok, false);
    if (!wrongRevision.ok) assert.equal(wrongRevision.code, "conflict");
    assertZeroQueueRows(fixture.db, "stale binding/revision");

    // Draft target rejected.
    const sources = fixture.service.listSources("growth");
    assert.equal(sources.ok, true);
    if (!sources.ok) throw new Error("sources failed");
    const draft = fixture.service.saveDraft("growth", { sourceId: must(sources.sources[0]).id });
    assert.equal(draft.ok, true);
    if (!draft.ok) throw new Error("draft failed");
    const draftJob = fixture.service.createVideoJob("growth", {
      draftId: draft.draft.id,
      expectedDraftRevision: draft.draft.revision,
      expectedBrandRevision: draft.draft.brandSnapshot.brandRevision,
      format: "9:16",
      channel: "instagram",
    });
    assert.equal(draftJob.ok, true);
    if (!draftJob.ok) throw new Error("job failed");
    const draftArtifact = fixture.service.saveVideoArtifact("growth", {
      jobId: draftJob.job.id,
      expectedJobRevision: draftJob.job.revision,
      kind: "fallback-image",
      filename: "draft-media.png",
      mimeType: "image/png",
      bytesBase64: PNG_BASE64,
    });
    assert.equal(draftArtifact.ok, true);
    if (!draftArtifact.ok) throw new Error("artifact failed");
    const draftTarget = fixture.service.createTarget("growth", {
      jobId: draftArtifact.job.id,
      expectedJobRevision: draftArtifact.job.revision,
      expectedDraftRevision: draft.draft.revision,
      expectedBrandRevision: draft.draft.brandSnapshot.brandRevision,
      input: targetInput(draftArtifact.artifact.id, {
        channel: "instagram",
        scheduledTime: "10:45",
      }),
    });
    assert.equal(draftTarget.ok, true);
    if (!draftTarget.ok) throw new Error("target failed");
    const draftClaim = fixture.service.claimPublishTarget("growth", {
      targetId: draftTarget.target.id,
      expectedRevision: draftTarget.target.revision,
      confirmedBindingSha256: draftTarget.target.bindingSha256,
      idempotencyKey: "idem_draft_target_1",
    });
    assert.equal(draftClaim.ok, false);
    if (!draftClaim.ok) assert.equal(draftClaim.code, "conflict");
    assertZeroQueueRows(fixture.db, "draft target");

    // Revoked approved target rejected.
    const revoked = fixture.service.revokeTarget("growth", {
      targetId: fixture.target.target.id,
      expectedRevision: fixture.target.target.revision,
    });
    assert.equal(revoked.ok, true);
    if (!revoked.ok) throw new Error("revoke failed");
    const revokedClaim = claim(fixture, "idem_revoked_target_1");
    assert.equal(revokedClaim.ok, false);
    if (!revokedClaim.ok) assert.equal(revokedClaim.code, "conflict");
    assertZeroQueueRows(fixture.db, "revoked target");
  });

  it("rejects a stale brand snapshot target without sweeping or partially mutating targets or queue rows", async (t: TestContext) => {
    const fixture = await setup();
    t.after(() => fixture.close());
    fixture.setNow(DUE_AT);
    const brand = fixture.service.getBrandKit("growth");
    assert.equal(brand.ok, true);
    if (!brand.ok) throw new Error("brand failed");
    const saved = fixture.service.saveBrandKit("growth", {
      expectedRevision: brand.brandKit.revision,
      input: {
        name: brand.brandKit.name,
        accent: brand.brandKit.accent,
        ink: brand.brandKit.ink,
        paper: brand.brandKit.paper,
        tone: brand.brandKit.tone,
        mediaAssets: brand.brandKit.mediaAssets,
      },
    });
    assert.equal(saved.ok, true, saved.ok ? "" : saved.message);
    const stale = claim(fixture, "idem_stale_snapshot_1");
    assert.equal(stale.ok, false);
    if (!stale.ok) {
      assert.equal(stale.code, "conflict");
      assert.match(stale.message, /snapshot is no longer current/i);
    }
    assertZeroQueueRows(fixture.db, "stale snapshot");
    const untouched = fixture.db
      .prepare("SELECT status FROM review_targets WHERE id = ?")
      .get(fixture.target.target.id) as { readonly status?: string } | undefined;
    assert.equal(untouched?.status, "approved", "queue failure leaves target row untouched");
  });

  it("keeps queue claims strictly isolated per workspace", async (t: TestContext) => {
    const fixture = await setup("growth");
    t.after(() => fixture.close());
    fixture.setNow(DUE_AT);
    const claimed = claim(fixture, "idem_growth_isolation_1");
    assert.equal(claimed.ok, true);
    if (!claimed.ok) throw new Error("queue fixture operation failed");
    const growth = fixture.service.getQueueStudio("growth");
    const launch = fixture.service.getQueueStudio("launch");
    assert.equal(growth.ok, true);
    assert.equal(launch.ok, true);
    if (growth.ok && launch.ok) {
      assert.equal(growth.attempts.length, 1);
      assert.equal(growth.analytics.totalReceipts, 1);
      assert.equal(launch.attempts.length, 0);
      assert.equal(launch.receipts.length, 0);
      assert.equal(launch.events.length, 0);
      assert.equal(launch.analytics.totalReceipts, 0);
      assert.equal(
        launch.analytics.channels.every((entry) => entry.totalReceipts === 0),
        true,
      );
    }
  });
});

describe("bounded retries and unknown reconciliation", () => {
  it("retries failed receipts up to the bound and records parent links and events idempotently", async (t: TestContext) => {
    const fixture = await setup();
    t.after(() => fixture.close());
    fixture.setNow(DUE_AT);
    const first = claim(fixture, "idem_retry_chain_1", { simulatedOutcome: "failed" });
    assert.equal(first.ok, true);
    if (!first.ok) throw new Error("queue fixture operation failed");
    const retry1 = fixture.service.retryPublishAttempt("growth", {
      attemptId: first.attempt.id,
      expectedAttemptRevision: first.attempt.revision,
      idempotencyKey: "idem_retry_chain_2",
      simulatedOutcome: "failed",
    });
    assert.equal(retry1.ok, true, retry1.ok ? "" : retry1.message);
    if (!retry1.ok) throw new Error("queue fixture operation failed");
    assert.equal(retry1.applied, true);
    assert.equal(retry1.attempt.attemptNumber, 2);
    assert.equal(retry1.attempt.parentAttemptId, first.attempt.id);
    assert.equal(retry1.receipt.outcome, "failed");
    assert.equal(retry1.analytics.totalRetries, 1);
    const replayRetry = fixture.service.retryPublishAttempt("growth", {
      attemptId: first.attempt.id,
      expectedAttemptRevision: first.attempt.revision,
      idempotencyKey: "idem_retry_chain_2",
      simulatedOutcome: "failed",
    });
    assert.equal(replayRetry.ok, true);
    if (replayRetry.ok) {
      assert.equal(replayRetry.applied, false);
      assert.equal(replayRetry.attempt.id, retry1.attempt.id);
    }
    const retry2 = fixture.service.retryPublishAttempt("growth", {
      attemptId: retry1.attempt.id,
      expectedAttemptRevision: retry1.attempt.revision,
      idempotencyKey: "idem_retry_chain_3",
      simulatedOutcome: "failed",
    });
    assert.equal(retry2.ok, true, retry2.ok ? "" : retry2.message);
    if (!retry2.ok) throw new Error("queue fixture operation failed");
    assert.equal(retry2.attempt.attemptNumber, 3);
    const retry3 = fixture.service.retryPublishAttempt("growth", {
      attemptId: retry2.attempt.id,
      expectedAttemptRevision: retry2.attempt.revision,
      idempotencyKey: "idem_retry_chain_4",
      simulatedOutcome: "failed",
    });
    assert.equal(retry3.ok, false);
    if (!retry3.ok) {
      assert.equal(retry3.code, "conflict");
      assert.match(retry3.message, /bounded retry limit/i);
    }
    assert.equal(countRows(fixture.db, "publish_attempts"), 3);
    assert.equal(countRows(fixture.db, "publish_receipts"), 3);
    assert.equal(countRows(fixture.db, "publish_events"), 6);
  });

  it("requires unknown reconciliation before retry and supports reconciled success and reconciled failure retries", async (t: TestContext) => {
    const fixture = await setup();
    t.after(() => fixture.close());
    fixture.setNow(DUE_AT);
    const unknown = claim(fixture, "idem_unknown_1", { simulatedOutcome: "unknown" });
    assert.equal(unknown.ok, true);
    if (!unknown.ok) throw new Error("queue fixture operation failed");
    assert.equal(unknown.attempt.status, "unknown");
    assert.equal(unknown.receipt.retryable, false);
    assert.equal(unknown.analytics.pendingUnknown, 1);
    const blockedRetry = fixture.service.retryPublishAttempt("growth", {
      attemptId: unknown.attempt.id,
      expectedAttemptRevision: unknown.attempt.revision,
      idempotencyKey: "idem_unknown_retry_1",
    });
    assert.equal(blockedRetry.ok, false);
    if (!blockedRetry.ok) {
      assert.equal(blockedRetry.code, "conflict");
      assert.match(blockedRetry.message, /reconciled before/i);
    }
    const reconciled = fixture.service.reconcilePublishAttempt("growth", {
      attemptId: unknown.attempt.id,
      expectedAttemptRevision: unknown.attempt.revision,
      idempotencyKey: "idem_unknown_reconcile_1",
      resolvedOutcome: "failed",
    });
    assert.equal(reconciled.ok, true, reconciled.ok ? "" : reconciled.message);
    if (!reconciled.ok) throw new Error("queue fixture operation failed");
    assert.equal(reconciled.applied, true);
    assert.equal(reconciled.attempt.revision, 2);
    assert.equal(reconciled.attempt.status, "failed");
    assert.equal(reconciled.receipt.outcome, "failed");
    assert.equal(reconciled.receipt.retryable, true);
    assert.equal(reconciled.receipt.reconciledFromUnknown, true);
    assert.equal(reconciled.receipt.reconciledAt, DUE_AT);
    assert.equal(reconciled.receipt.reconciliationIdempotencyKey, "idem_unknown_reconcile_1");
    assert.equal(reconciled.events.length, 3);
    assert.equal(reconciled.analytics.totalReconciliations, 1);
    assert.equal(reconciled.analytics.pendingUnknown, 0);
    const replay = fixture.service.reconcilePublishAttempt("growth", {
      attemptId: unknown.attempt.id,
      expectedAttemptRevision: 1,
      idempotencyKey: "idem_unknown_reconcile_1",
      resolvedOutcome: "failed",
    });
    assert.equal(replay.ok, true);
    if (replay.ok) {
      assert.equal(replay.applied, false);
      assert.equal(replay.receipt.id, reconciled.receipt.id);
    }
    const reuseKey = fixture.service.reconcilePublishAttempt("growth", {
      attemptId: unknown.attempt.id,
      expectedAttemptRevision: 2,
      idempotencyKey: "idem_unknown_reconcile_1",
      resolvedOutcome: "published",
    });
    assert.equal(reuseKey.ok, false);
    if (!reuseKey.ok) assert.equal(reuseKey.code, "conflict");
    const retry = fixture.service.retryPublishAttempt("growth", {
      attemptId: unknown.attempt.id,
      expectedAttemptRevision: reconciled.attempt.revision,
      idempotencyKey: "idem_unknown_retry_2",
      simulatedOutcome: "published",
    });
    assert.equal(retry.ok, true, retry.ok ? "" : retry.message);
    if (retry.ok) {
      assert.equal(retry.attempt.attemptNumber, 2);
      assert.equal(retry.receipt.outcome, "published");
      assert.equal(retry.analytics.outcomes.failed, 1);
      assert.equal(retry.analytics.outcomes.published, 1);
    }

    const second = await setup();
    t.after(() => second.close());
    second.setNow(DUE_AT);
    const unknownSuccess = claim(second, "idem_unknown_success_1", {
      simulatedOutcome: "unknown",
    });
    assert.equal(unknownSuccess.ok, true);
    if (!unknownSuccess.ok) throw new Error("queue fixture operation failed");
    const resolved = second.service.reconcilePublishAttempt("growth", {
      attemptId: unknownSuccess.attempt.id,
      expectedAttemptRevision: unknownSuccess.attempt.revision,
      idempotencyKey: "idem_unknown_success_2",
      resolvedOutcome: "published",
    });
    assert.equal(resolved.ok, true);
    if (resolved.ok) {
      assert.equal(resolved.attempt.status, "completed");
      assert.equal(resolved.receipt.outcome, "published");
      assert.equal(resolved.receipt.retryable, false);
      const retrySuccess = second.service.retryPublishAttempt("growth", {
        attemptId: unknownSuccess.attempt.id,
        expectedAttemptRevision: resolved.attempt.revision,
        idempotencyKey: "idem_unknown_success_3",
      });
      assert.equal(retrySuccess.ok, false);
      if (!retrySuccess.ok) assert.equal(retrySuccess.code, "conflict");
    }
  });

  it("rejects stale attempt revisions, non-unknown reconciliation and revoked-target retries without partial writes", async (t: TestContext) => {
    const fixture = await setup();
    t.after(() => fixture.close());
    fixture.setNow(DUE_AT);
    const failed = claim(fixture, "idem_invalid_ops_1", { simulatedOutcome: "failed" });
    assert.equal(failed.ok, true);
    if (!failed.ok) throw new Error("queue fixture operation failed");
    const staleRetry = fixture.service.retryPublishAttempt("growth", {
      attemptId: failed.attempt.id,
      expectedAttemptRevision: 2,
      idempotencyKey: "idem_invalid_ops_2",
    });
    assert.equal(staleRetry.ok, false);
    if (!staleRetry.ok) assert.equal(staleRetry.code, "conflict");
    const nonUnknownReconcile = fixture.service.reconcilePublishAttempt("growth", {
      attemptId: failed.attempt.id,
      expectedAttemptRevision: failed.attempt.revision,
      idempotencyKey: "idem_invalid_ops_3",
      resolvedOutcome: "published",
    });
    assert.equal(nonUnknownReconcile.ok, false);
    if (!nonUnknownReconcile.ok) assert.equal(nonUnknownReconcile.code, "conflict");
    assert.equal(countRows(fixture.db, "publish_attempts"), 1);
    assert.equal(countRows(fixture.db, "publish_receipts"), 1);
    // Revoke target and ensure retry/reconcile conflict without writes.
    const revoked = fixture.service.revokeTarget("growth", {
      targetId: fixture.target.target.id,
      expectedRevision: fixture.target.target.revision,
    });
    assert.equal(revoked.ok, true);
    if (!revoked.ok) throw new Error("revoke failed");
    const retryRevoked = fixture.service.retryPublishAttempt("growth", {
      attemptId: failed.attempt.id,
      expectedAttemptRevision: failed.attempt.revision,
      idempotencyKey: "idem_invalid_ops_4",
    });
    assert.equal(retryRevoked.ok, false);
    if (!retryRevoked.ok) assert.equal(retryRevoked.code, "conflict");
    const unknownFixture = await setup();
    t.after(() => unknownFixture.close());
    unknownFixture.setNow(DUE_AT);
    const unknown = claim(unknownFixture, "idem_invalid_ops_5", {
      simulatedOutcome: "unknown",
    });
    assert.equal(unknown.ok, true);
    if (!unknown.ok) throw new Error("queue fixture operation failed");
    const revokedUnknownTarget = unknownFixture.service.revokeTarget("growth", {
      targetId: unknownFixture.target.target.id,
      expectedRevision: unknownFixture.target.target.revision,
    });
    assert.equal(revokedUnknownTarget.ok, true);
    if (!revokedUnknownTarget.ok) throw new Error("revoke failed");
    const reconcileRevoked = unknownFixture.service.reconcilePublishAttempt("growth", {
      attemptId: unknown.attempt.id,
      expectedAttemptRevision: unknown.attempt.revision,
      idempotencyKey: "idem_invalid_ops_6",
      resolvedOutcome: "published",
    });
    assert.equal(reconcileRevoked.ok, false);
    if (!reconcileRevoked.ok) assert.equal(reconcileRevoked.code, "conflict");
    assert.equal(countRows(unknownFixture.db, "publish_events"), 2);
  });
});

describe("local analytics, locking and workspace isolation", () => {
  it("derives analytics exclusively from local receipts and events with KST daily and channel series", async (t: TestContext) => {
    const fixture = await setup();
    t.after(() => fixture.close());
    fixture.setNow(DUE_AT);
    const first = claim(fixture, "idem_analytics_1", { simulatedOutcome: "failed" });
    assert.equal(first.ok, true);
    if (!first.ok) throw new Error("queue fixture operation failed");
    const retry = fixture.service.retryPublishAttempt("growth", {
      attemptId: first.attempt.id,
      expectedAttemptRevision: first.attempt.revision,
      idempotencyKey: "idem_analytics_2",
      simulatedOutcome: "unknown",
    });
    assert.equal(retry.ok, true);
    if (!retry.ok) throw new Error("queue fixture operation failed");
    const reconciled = fixture.service.reconcilePublishAttempt("growth", {
      attemptId: retry.attempt.id,
      expectedAttemptRevision: retry.attempt.revision,
      idempotencyKey: "idem_analytics_3",
      resolvedOutcome: "published",
    });
    assert.equal(reconciled.ok, true);
    if (!reconciled.ok) throw new Error("queue fixture operation failed");
    const data = fixture.service.getAnalyticsStudio("growth");
    assert.equal(data.ok, true);
    if (!data.ok) throw new Error("queue fixture operation failed");
    const analytics: PublishAnalytics = data.analytics;
    assert.equal(analytics.workspaceId, "growth");
    assert.equal(analytics.generatedAt, DUE_AT);
    assert.equal(analytics.seriesBasis, "receipt-created-at-kst-date");
    assert.equal(analytics.totalAttempts, 2);
    assert.equal(analytics.totalReceipts, 2);
    assert.equal(analytics.totalRetries, 1);
    assert.equal(analytics.totalReconciliations, 1);
    assert.equal(analytics.pendingUnknown, 0);
    assert.deepEqual(analytics.outcomes, {
      uploaded: 0,
      published: 1,
      "inbox-draft": 0,
      failed: 1,
      unknown: 0,
    });
    assert.deepEqual(
      analytics.channels.map((entry) => [entry.channel, entry.totalReceipts, entry.totalAttempts]),
      [
        ["youtube", 2, 2],
        ["instagram", 0, 0],
        ["tiktok", 0, 0],
      ],
    );
    assert.equal(analytics.series.length, 1);
    assert.equal(analytics.series[0]?.date, "2027-01-02");
    assert.equal(analytics.series[0]?.channel, "youtube");
    assert.equal(analytics.series[0]?.totalReceipts, 2);
    assert.equal(analytics.series[0]?.totalRetries, 1);
    assert.equal(analytics.series[0]?.totalReconciliations, 1);
    assert.deepEqual(analytics.series[0]?.outcomes, {
      uploaded: 0,
      published: 1,
      "inbox-draft": 0,
      failed: 1,
      unknown: 0,
    });
    // Tampering with an event invalidates the full analytics read.
    fixture.db
      .prepare(
        "UPDATE publish_events SET outcome = 'uploaded' WHERE attempt_id = ? AND kind = 'attempt-claimed'",
      )
      .run(first.attempt.id);
    const damaged = fixture.service.getAnalyticsStudio("growth");
    assert.equal(damaged.ok, false);
    if (!damaged.ok) assert.equal(damaged.code, "conflict");
  });

  it("fails fast with conflict and zero partial mutations when the SQLite write transaction is locked", async (t: TestContext) => {
    const dir = mkdtempSync(join(tmpdir(), "adfuse-queue-lock-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const dbPath = join(dir, "studio.sqlite");
    const db = openStudioDatabase(dbPath);
    t.after(() => db.close());
    let now = APPROVED_AT;
    const service = createStudioService(db, { now: () => new Date(now) });
    const source = service.listSources("growth");
    assert.equal(source.ok, true);
    if (!source.ok) throw new Error("sources failed");
    const draft = service.saveDraft("growth", { sourceId: must(source.sources[0]).id });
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
      filename: "lock.png",
      mimeType: "image/png",
      bytesBase64: PNG_BASE64,
    });
    assert.equal(artifact.ok, true);
    if (!artifact.ok) throw new Error("artifact failed");
    const target = service.createTarget("growth", {
      jobId: artifact.job.id,
      expectedJobRevision: artifact.job.revision,
      expectedDraftRevision: draft.draft.revision,
      expectedBrandRevision: draft.draft.brandSnapshot.brandRevision,
      input: targetInput(artifact.artifact.id),
    });
    assert.equal(target.ok, true);
    if (!target.ok) throw new Error("target failed");
    const approved = service.approveTarget("growth", {
      targetId: target.target.id,
      expectedRevision: target.target.revision,
      confirmedBindingSha256: target.target.bindingSha256,
    });
    assert.equal(approved.ok, true);
    if (!approved.ok) throw new Error("approve failed");
    now = DUE_AT;
    db.exec("PRAGMA busy_timeout = 0;");
    const blocker = new DatabaseSync(dbPath);
    blocker.exec("BEGIN IMMEDIATE");
    const locked = service.claimPublishTarget("growth", {
      targetId: approved.target.id,
      expectedRevision: approved.target.revision,
      confirmedBindingSha256: approved.target.bindingSha256,
      idempotencyKey: "idem_locked_claim_1",
    });
    blocker.exec("ROLLBACK");
    blocker.close();
    assert.equal(locked.ok, false);
    if (!locked.ok) {
      assert.equal(locked.code, "conflict");
      assert.match(locked.message, /busy/i);
    }
    assert.equal(countRows(db, "publish_attempts"), 0);
    assert.equal(countRows(db, "publish_receipts"), 0);
    assert.equal(countRows(db, "publish_events"), 0);
  });
});

describe("review regression invariants for queue receipts and reconciliation", () => {
  it("replays the third bounded retry attempt idempotently without incrementing attempts", async (t: TestContext) => {
    const fixture = await setup();
    t.after(() => fixture.close());
    fixture.setNow(DUE_AT);
    const first = claim(fixture, "idem_third_retry_1", { simulatedOutcome: "failed" });
    assert.equal(first.ok, true);
    if (!first.ok) throw new Error("queue fixture operation failed");
    const second = fixture.service.retryPublishAttempt("growth", {
      attemptId: first.attempt.id,
      expectedAttemptRevision: first.attempt.revision,
      idempotencyKey: "idem_third_retry_2",
      simulatedOutcome: "failed",
    });
    assert.equal(second.ok, true);
    if (!second.ok) throw new Error("queue fixture operation failed");
    const third = fixture.service.retryPublishAttempt("growth", {
      attemptId: second.attempt.id,
      expectedAttemptRevision: second.attempt.revision,
      idempotencyKey: "idem_third_retry_3",
      simulatedOutcome: "failed",
    });
    assert.equal(third.ok, true);
    if (!third.ok) throw new Error("queue fixture operation failed");
    assert.equal(third.attempt.attemptNumber, 3);
    const replay = fixture.service.retryPublishAttempt("growth", {
      attemptId: second.attempt.id,
      expectedAttemptRevision: second.attempt.revision,
      idempotencyKey: "idem_third_retry_3",
      simulatedOutcome: "failed",
    });
    assert.equal(replay.ok, true);
    if (!replay.ok) throw new Error("replay of third attempt must succeed");
    assert.equal(replay.applied, false);
    assert.equal(replay.attempt.id, third.attempt.id);
    assert.equal(replay.receipt.id, third.receipt.id);
    assert.equal(replay.attempt.attemptNumber, 3);
    assert.equal(countRows(fixture.db, "publish_attempts"), 3);
    assert.equal(countRows(fixture.db, "publish_receipts"), 3);
    assert.equal(countRows(fixture.db, "publish_events"), 6);
    const mismatch = fixture.service.retryPublishAttempt("growth", {
      attemptId: second.attempt.id,
      expectedAttemptRevision: second.attempt.revision,
      idempotencyKey: "idem_third_retry_3",
      simulatedOutcome: "published",
    });
    assert.equal(mismatch.ok, false);
    if (!mismatch.ok) assert.equal(mismatch.code, "conflict");
    assert.equal(countRows(fixture.db, "publish_attempts"), 3);
  });

  it("rejects reconciled attempts whose title or metadata no longer matches the approved target snapshot", async (t: TestContext) => {
    const fixture = await setup();
    t.after(() => fixture.close());
    fixture.setNow(DUE_AT);
    const unknown = claim(fixture, "idem_wrong_title_1", { simulatedOutcome: "unknown" });
    assert.equal(unknown.ok, true);
    if (!unknown.ok) throw new Error("queue fixture operation failed");
    fixture.db
      .prepare("UPDATE publish_attempts SET title = ? WHERE id = ?")
      .run("Tampered reconciled title", unknown.attempt.id);
    fixture.db
      .prepare("UPDATE publish_receipts SET title = ? WHERE id = ?")
      .run("Tampered reconciled title", unknown.receipt.id);
    const reconciled = fixture.service.reconcilePublishAttempt("growth", {
      attemptId: unknown.attempt.id,
      expectedAttemptRevision: unknown.attempt.revision,
      idempotencyKey: "idem_wrong_title_2",
      resolvedOutcome: "published",
    });
    assert.equal(reconciled.ok, false);
    if (!reconciled.ok) assert.equal(reconciled.code, "conflict");
    const read = fixture.service.getQueueStudio("growth");
    assert.equal(read.ok, false);
    if (!read.ok) assert.equal(read.code, "conflict");
    const receiptRow = fixture.db
      .prepare("SELECT outcome, reconciled_from_unknown FROM publish_receipts WHERE id = ?")
      .get(unknown.receipt.id) as
      | { readonly outcome?: string; readonly reconciled_from_unknown?: number }
      | undefined;
    assert.equal(receiptRow?.outcome, "unknown");
    assert.equal(receiptRow?.reconciled_from_unknown, 0);
    assert.equal(countRows(fixture.db, "publish_events"), 2);
  });

  it("fails closed on impossible attempt revisions such as 99 for reads, replay and reconciliation mutations", async (t: TestContext) => {
    const fixture = await setup();
    t.after(() => fixture.close());
    fixture.setNow(DUE_AT);
    const unknown = claim(fixture, "idem_rev99_1", { simulatedOutcome: "unknown" });
    assert.equal(unknown.ok, true);
    if (!unknown.ok) throw new Error("queue fixture operation failed");
    const impossibleNew = fixture.service.reconcilePublishAttempt("growth", {
      attemptId: unknown.attempt.id,
      expectedAttemptRevision: 99,
      idempotencyKey: "idem_rev99_2",
      resolvedOutcome: "published",
    });
    assert.equal(impossibleNew.ok, false);
    if (!impossibleNew.ok) assert.equal(impossibleNew.code, "conflict");
    assert.equal(countRows(fixture.db, "publish_events"), 2);
    const reconciled = fixture.service.reconcilePublishAttempt("growth", {
      attemptId: unknown.attempt.id,
      expectedAttemptRevision: unknown.attempt.revision,
      idempotencyKey: "idem_rev99_3",
      resolvedOutcome: "published",
    });
    assert.equal(reconciled.ok, true);
    if (!reconciled.ok) throw new Error("queue fixture operation failed");
    const impossibleReplay = fixture.service.reconcilePublishAttempt("growth", {
      attemptId: unknown.attempt.id,
      expectedAttemptRevision: 99,
      idempotencyKey: "idem_rev99_3",
      resolvedOutcome: "published",
    });
    assert.equal(impossibleReplay.ok, false);
    if (!impossibleReplay.ok) assert.equal(impossibleReplay.code, "conflict");
    fixture.db
      .prepare("UPDATE publish_attempts SET revision = 99 WHERE id = ?")
      .run(unknown.attempt.id);
    const damagedRead = fixture.service.getQueueStudio("growth");
    assert.equal(damagedRead.ok, false);
    if (!damagedRead.ok) assert.equal(damagedRead.code, "conflict");

    const retryFixture = await setup();
    t.after(() => retryFixture.close());
    retryFixture.setNow(DUE_AT);
    const failed = claim(retryFixture, "idem_rev99_4", { simulatedOutcome: "failed" });
    assert.equal(failed.ok, true);
    if (!failed.ok) throw new Error("queue fixture operation failed");
    const retried = retryFixture.service.retryPublishAttempt("growth", {
      attemptId: failed.attempt.id,
      expectedAttemptRevision: failed.attempt.revision,
      idempotencyKey: "idem_rev99_5",
      simulatedOutcome: "failed",
    });
    assert.equal(retried.ok, true);
    if (!retried.ok) throw new Error("queue fixture operation failed");
    const impossibleRetryReplay = retryFixture.service.retryPublishAttempt("growth", {
      attemptId: failed.attempt.id,
      expectedAttemptRevision: 99,
      idempotencyKey: "idem_rev99_5",
      simulatedOutcome: "failed",
    });
    assert.equal(impossibleRetryReplay.ok, false);
    if (!impossibleRetryReplay.ok) assert.equal(impossibleRetryReplay.code, "conflict");
    assert.equal(countRows(retryFixture.db, "publish_attempts"), 2);
  });

  it("forbids retrying an unreconciled unknown attempt and allows retry only after a settled failed reconciliation", async (t: TestContext) => {
    const fixture = await setup();
    t.after(() => fixture.close());
    fixture.setNow(DUE_AT);
    const unknown = claim(fixture, "idem_before_reconcile_1", { simulatedOutcome: "unknown" });
    assert.equal(unknown.ok, true);
    if (!unknown.ok) throw new Error("queue fixture operation failed");
    const blocked = fixture.service.retryPublishAttempt("growth", {
      attemptId: unknown.attempt.id,
      expectedAttemptRevision: unknown.attempt.revision,
      idempotencyKey: "idem_before_reconcile_2",
      simulatedOutcome: "published",
    });
    assert.equal(blocked.ok, false);
    if (!blocked.ok) {
      assert.equal(blocked.code, "conflict");
      assert.match(blocked.message, /reconciled/i);
    }
    assert.equal(countRows(fixture.db, "publish_attempts"), 1);
    assert.equal(countRows(fixture.db, "publish_receipts"), 1);
    assert.equal(countRows(fixture.db, "publish_events"), 2);
    const settled = fixture.service.reconcilePublishAttempt("growth", {
      attemptId: unknown.attempt.id,
      expectedAttemptRevision: unknown.attempt.revision,
      idempotencyKey: "idem_before_reconcile_3",
      resolvedOutcome: "failed",
    });
    assert.equal(settled.ok, true);
    if (!settled.ok) throw new Error("queue fixture operation failed");
    const retried = fixture.service.retryPublishAttempt("growth", {
      attemptId: settled.attempt.id,
      expectedAttemptRevision: settled.attempt.revision,
      idempotencyKey: "idem_before_reconcile_4",
      simulatedOutcome: "published",
    });
    assert.equal(retried.ok, true);
    if (!retried.ok) throw new Error("queue fixture operation failed");
    assert.equal(retried.attempt.parentAttemptId, unknown.attempt.id);
    assert.equal(retried.attempt.attemptNumber, 2);
    assert.equal(
      Date.parse(retried.attempt.createdAt) >=
        Date.parse(settled.receipt.reconciledAt ?? settled.receipt.updatedAt),
      true,
    );
  });
});
