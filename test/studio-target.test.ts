import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";
import { applyMigrations, openStudioDatabase, STUDIO_MIGRATIONS } from "../server/database.ts";
import type { TargetStudioServiceResult } from "../server/studio-service.ts";
import { createStudioService, type StudioService } from "../server/studio-service.ts";
import type {
  CreateVideoRenderJobResponse,
  ReviewTarget,
  SaveVideoArtifactResponse,
  TargetApproval,
  TargetInput,
  TargetMutationResponse,
} from "../src/studio.ts";

const PNG_BASE64 = "iVBORw0KGgo=";

function targetInput(overrides: Partial<TargetInput> = {}): TargetInput {
  return {
    artifactId: "",
    format: "9:16",
    channel: "youtube",
    account: "@theorvane",
    title: "Launch target title",
    caption: "Launch target caption",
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
  readonly jobId: string;
  readonly artifactId: string;
  readonly draftId: string;
}

async function setup(workspaceId: "growth" | "launch" = "growth"): Promise<Fixture> {
  const db = openStudioDatabase(":memory:");
  let now = "2026-12-31T00:00:00.000Z";
  const service = createStudioService(db, { now: () => new Date(now) });
  const sources = service.listSources(workspaceId);
  assert.equal(sources.ok, true);
  if (!sources.ok) throw new Error("sources failed");
  let sourceId = sources.sources[0]?.id;
  if (sourceId === undefined) {
    const created = service.saveSource(workspaceId, {
      input: { kind: "manual", title: "Launch manual", content: "Offline manual facts." },
    });
    assert.equal(created.ok, true);
    if (!created.ok) throw new Error("source create failed");
    sourceId = created.source.id;
  }
  const draftResult = service.saveDraft(workspaceId, { sourceId });
  assert.equal(draftResult.ok, true);
  if (!draftResult.ok) throw new Error("fixture operation failed");
  const draft = draftResult.draft;
  const jobResult = service.createVideoJob(workspaceId, {
    draftId: draft.id,
    expectedDraftRevision: draft.revision,
    expectedBrandRevision: draft.brandSnapshot.brandRevision,
    format: "9:16",
    channel: "youtube",
  });
  assert.equal(jobResult.ok, true);
  if (!jobResult.ok) throw new Error("fixture operation failed");
  const job = { job: jobResult.job, videoState: jobResult.videoState };
  const artifactResult = service.saveVideoArtifact(workspaceId, {
    jobId: job.job.id,
    expectedJobRevision: job.job.revision,
    kind: "fallback-image",
    filename: "target-media.png",
    mimeType: "image/png",
    bytesBase64: PNG_BASE64,
  });
  assert.equal(artifactResult.ok, true);
  if (!artifactResult.ok) throw new Error("fixture operation failed");
  const artifact = { artifact: artifactResult.artifact, job: artifactResult.job };
  // After attaching the media artifact the render job revision advances, so
  // target creation binds to the post-artifact job revision.
  const currentJob = { job: artifactResult.job, videoState: jobResult.videoState };
  return {
    db,
    service,
    close: () => db.close(),
    setNow: (iso) => {
      now = iso;
    },
    job: currentJob,
    artifact,
    jobId: currentJob.job.id,
    artifactId: artifact.artifact.id,
    draftId: draft.id,
  };
}

function createTarget(
  fixture: Fixture,
  workspaceId: "growth" | "launch" = "growth",
  inputOverrides: Partial<TargetInput> = {},
  jobResponse: CreateVideoRenderJobResponse = fixture.job,
  artifactResponse: SaveVideoArtifactResponse = fixture.artifact,
): TargetMutationResponse {
  const input = targetInput({
    artifactId: artifactResponse.artifact.id,
    ...inputOverrides,
  });
  const result = fixture.service.createTarget(workspaceId, {
    jobId: jobResponse.job.id,
    expectedJobRevision: jobResponse.job.revision,
    expectedDraftRevision: jobResponse.job.draftRevision,
    expectedBrandRevision: jobResponse.job.brandRevision,
    input,
  });
  assert.equal(result.ok, true, result.ok ? "" : result.message);
  if (!result.ok) throw new Error("fixture operation failed");
  return {
    target: result.target,
    approval: result.approval,
    targets: result.targets,
    approvals: result.approvals,
  };
}

function createSecondJob(
  fixture: Fixture,
  workspaceId: "growth" | "launch" = "growth",
  format: "9:16" | "16:9" = "9:16",
  channel: "youtube" | "instagram" | "tiktok" = "youtube",
): { readonly job: CreateVideoRenderJobResponse; readonly artifact: SaveVideoArtifactResponse } {
  const draftListing = fixture.service.listDrafts(workspaceId);
  assert.equal(draftListing.ok, true);
  if (!draftListing.ok) throw new Error("draft listing failed");
  const draft = draftListing.drafts[0];
  assert.ok(draft !== undefined);
  if (draft === undefined) throw new Error("draft missing");
  const jobResult = fixture.service.createVideoJob(workspaceId, {
    draftId: draft.id,
    expectedDraftRevision: draft.revision,
    expectedBrandRevision: draft.brandSnapshot.brandRevision,
    format,
    channel,
  });
  assert.equal(jobResult.ok, true, jobResult.ok ? "" : jobResult.message);
  if (!jobResult.ok) throw new Error("fixture operation failed");
  const job = { job: jobResult.job, videoState: jobResult.videoState };
  const artifactResult = fixture.service.saveVideoArtifact(workspaceId, {
    jobId: job.job.id,
    expectedJobRevision: job.job.revision,
    kind: "fallback-image",
    filename: "second-media.png",
    mimeType: "image/png",
    bytesBase64: PNG_BASE64,
  });
  assert.equal(artifactResult.ok, true, artifactResult.ok ? "" : artifactResult.message);
  if (!artifactResult.ok) throw new Error("fixture operation failed");
  return {
    job: { job: artifactResult.job, videoState: jobResult.videoState },
    artifact: { artifact: artifactResult.artifact, job: artifactResult.job },
  };
}

function recreateMigration007Schema(
  db: ReturnType<typeof openStudioDatabase>,
  transform: (statement: string) => string,
): void {
  const migration = STUDIO_MIGRATIONS.find(
    (item) => item.id === "007_target_review_scheduling_schema",
  );
  assert.ok(migration !== undefined);
  if (migration === undefined) throw new Error("migration missing");
  const statements = migration.sql
    .split(";")
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);
  db.exec("PRAGMA foreign_keys = OFF;");
  db.exec("DROP TABLE IF EXISTS target_approvals; DROP TABLE IF EXISTS review_targets;");
  for (const statement of statements) {
    db.exec(transform(statement));
  }
  db.exec("PRAGMA foreign_keys = ON;");
}

function assertTargetStudioOk(result: TargetStudioServiceResult): {
  readonly targets: readonly ReviewTarget[];
  readonly approvals: readonly TargetApproval[];
} {
  assert.equal(result.ok, true, result.ok ? "" : result.message);
  if (!result.ok) throw new Error("fixture operation failed");
  return { targets: result.targets, approvals: result.approvals };
}

describe("target review and scheduling persistence", () => {
  it("applies migration 007 over phase 2-6 data, preserves rows and seeds isolated empty target state", () => {
    const db = openStudioDatabase(":memory:");
    assert.deepEqual(
      STUDIO_MIGRATIONS.map((migration) => migration.id),
      [
        "001_studio_sources_schema",
        "002_seed_demo_sources_once",
        "003_studio_brand_settings_schema",
        "004_storyboard_composer_schema",
        "005_local_video_studio_schema",
        "006_cost_approval_ledger_schema",
        "007_target_review_scheduling_schema",
        "008_publish_queue_receipts_analytics_schema",
        "009_auth_accounts_schema",
      ],
    );
    db.close();

    const dir = mkdtempSync(join(tmpdir(), "adfuse-target-migration-"));
    try {
      const legacyMigrations = STUDIO_MIGRATIONS.filter(
        (migration) =>
          migration.id.startsWith("001_") ||
          migration.id.startsWith("002_") ||
          migration.id.startsWith("003_") ||
          migration.id.startsWith("004_") ||
          migration.id.startsWith("005_") ||
          migration.id.startsWith("006_"),
      );
      const legacyPath = join(dir, "phase6.sqlite");
      const raw = new DatabaseSync(legacyPath);
      raw.exec("PRAGMA foreign_keys = ON;");
      applyMigrations(raw, legacyMigrations);
      raw
        .prepare(
          "INSERT INTO sources (id, workspace_id, kind, url, title, content, provenance, revision, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .run(
          "src_legacy_target",
          "growth",
          "manual",
          null,
          "Legacy manual",
          "Legacy content preserved",
          "pasted",
          3,
          "2026-12-01T00:00:00.000Z",
          "2026-12-02T00:00:00.000Z",
        );
      raw.close();
      const reopened = openStudioDatabase(legacyPath);
      const sources = reopened
        .prepare("SELECT id, revision, content FROM sources WHERE id = ?")
        .get("src_legacy_target") as unknown as
        | { readonly id: string; readonly revision: number; readonly content: string }
        | undefined;
      assert.equal(sources?.revision, 3);
      assert.equal(sources?.content, "Legacy content preserved");
      assert.equal(
        (
          reopened.prepare("SELECT count(*) AS count FROM review_targets").get() as unknown as {
            readonly count: number;
          }
        ).count,
        0,
      );
      const service = createStudioService(reopened, {
        now: () => new Date("2026-12-31T00:00:00.000Z"),
      });
      const growth = assertTargetStudioOk(service.getTargetStudio("growth"));
      const launch = assertTargetStudioOk(service.getTargetStudio("launch"));
      assert.equal(growth.targets.length, 0);
      assert.equal(launch.targets.length, 0);
      reopened.close();
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    }
  });

  it("persists workspace-isolated targets with KST/UTC scheduling and restart recovery", () => {
    const dir = mkdtempSync(join(tmpdir(), "adfuse-target-restart-"));
    try {
      const dbPath = join(dir, "targets.sqlite");
      const db = openStudioDatabase(dbPath);
      let now = "2026-12-31T00:00:00.000Z";
      const service = createStudioService(db, { now: () => new Date(now) });
      const sources = service.listSources("growth");
      assert.equal(sources.ok, true);
      if (!sources.ok) throw new Error("sources failed");
      const sourceId = sources.sources[0]?.id;
      assert.ok(sourceId !== undefined);
      if (sourceId === undefined) throw new Error("source missing");
      const draftResult = service.saveDraft("growth", { sourceId });
      assert.equal(draftResult.ok, true);
      if (!draftResult.ok) throw new Error("fixture operation failed");
      const draft = draftResult.draft;
      const jobResult = service.createVideoJob("growth", {
        draftId: draft.id,
        expectedDraftRevision: draft.revision,
        expectedBrandRevision: draft.brandSnapshot.brandRevision,
        format: "9:16",
        channel: "instagram",
      });
      assert.equal(jobResult.ok, true);
      if (!jobResult.ok) throw new Error("fixture operation failed");
      const artifactResult = service.saveVideoArtifact("growth", {
        jobId: jobResult.job.id,
        expectedJobRevision: jobResult.job.revision,
        kind: "fallback-image",
        filename: "restart.png",
        mimeType: "image/png",
        bytesBase64: PNG_BASE64,
      });
      assert.equal(artifactResult.ok, true);
      if (!artifactResult.ok) throw new Error("fixture operation failed");
      const input = targetInput({
        artifactId: artifactResult.artifact.id,
        format: "9:16",
        channel: "instagram",
        scheduledDate: "2027-01-02",
        scheduledTime: "10:30",
      });
      const created = service.createTarget("growth", {
        jobId: jobResult.job.id,
        expectedJobRevision: artifactResult.job.revision,
        expectedDraftRevision: draft.revision,
        expectedBrandRevision: draft.brandSnapshot.brandRevision,
        input,
      });
      assert.equal(created.ok, true);
      if (!created.ok) throw new Error("fixture operation failed");
      assert.equal(created.target.scheduledDate, "2027-01-02");
      assert.equal(created.target.scheduledTime, "10:30");
      assert.equal(created.target.scheduledTimezone, "Asia/Seoul");
      assert.equal(created.target.scheduledAt, "2027-01-02T01:30:00.000Z");
      assert.equal(created.target.status, "draft");
      assert.equal(created.target.revision, 1);
      assert.match(created.target.bindingSha256, /^[0-9a-f]{64}$/);
      const approved = service.approveTarget("growth", {
        targetId: created.target.id,
        expectedRevision: 1,
        confirmedBindingSha256: created.target.bindingSha256,
      });
      assert.equal(approved.ok, true);
      if (!approved.ok) throw new Error("fixture operation failed");
      assert.equal(approved.target.status, "approved");
      assert.equal(approved.target.revision, 2);
      assert.equal(approved.approval?.status, "approved");
      assert.equal(approved.approval?.bindingSha256, created.target.bindingSha256);
      assert.equal(approved.approval?.targetRevision, 2);
      const launch = service.getTargetStudio("launch");
      assert.equal(launch.ok, true);
      if (launch.ok) {
        assert.equal(launch.targets.length, 0);
        assert.equal(launch.approvals.length, 0);
      }
      db.close();
      const reopened = openStudioDatabase(dbPath);
      const service2 = createStudioService(reopened, { now: () => new Date(now) });
      const restored = service2.getTargetStudio("growth");
      assert.equal(restored.ok, true);
      if (!restored.ok) throw new Error("fixture operation failed");
      assert.equal(restored.targets.length, 1);
      assert.equal(restored.targets[0]?.id, created.target.id);
      assert.equal(restored.targets[0]?.status, "approved");
      assert.equal(restored.targets[0]?.scheduledAt, "2027-01-02T01:30:00.000Z");
      assert.equal(restored.approvals.length, 1);
      assert.equal(restored.approvals[0]?.status, "approved");
      now = "2026-12-31T00:00:00.000Z";
      reopened.close();
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    }
  });
});

describe("target validation, approval and revocation", () => {
  it("validates format, channel, account, copy, artifact, revisions, future KST slot alignment and slot conflicts atomically", async () => {
    const fixture = await setup();
    try {
      const base = {
        jobId: fixture.jobId,
        expectedJobRevision: fixture.job.job.revision,
        expectedDraftRevision: fixture.job.job.draftRevision,
        expectedBrandRevision: fixture.job.job.brandRevision,
      };
      const validInput = targetInput({ artifactId: fixture.artifactId });
      const invalidCases: Array<{
        readonly label: string;
        readonly input: TargetInput;
        readonly expectedCode: "invalid" | "conflict";
      }> = [
        {
          label: "account",
          input: { ...validInput, account: "bad account!" },
          expectedCode: "invalid",
        },
        { label: "empty title", input: { ...validInput, title: "   " }, expectedCode: "invalid" },
        {
          label: "long caption",
          input: { ...validInput, caption: "x".repeat(501) },
          expectedCode: "invalid",
        },
        {
          label: "control copy",
          input: { ...validInput, caption: "bad\u0007copy" },
          expectedCode: "invalid",
        },
        {
          label: "format mismatch",
          input: { ...validInput, format: "16:9" },
          expectedCode: "invalid",
        },
        {
          label: "channel mismatch",
          input: { ...validInput, channel: "instagram" },
          expectedCode: "invalid",
        },
        {
          label: "past slot",
          input: { ...validInput, scheduledDate: "2026-12-30", scheduledTime: "10:30" },
          expectedCode: "invalid",
        },
        {
          label: "misaligned slot",
          input: { ...validInput, scheduledTime: "10:07" },
          expectedCode: "invalid",
        },
        {
          label: "invalid date",
          input: { ...validInput, scheduledDate: "2027-02-30" },
          expectedCode: "invalid",
        },
        {
          label: "bad artifact id",
          input: { ...validInput, artifactId: "art_missing" },
          expectedCode: "invalid",
        },
      ];
      for (const testCase of invalidCases) {
        const result = fixture.service.createTarget("growth", { ...base, input: testCase.input });
        assert.equal(result.ok, false, testCase.label);
        if (!result.ok) assert.equal(result.code, testCase.expectedCode, testCase.label);
      }
      const staleJob = fixture.service.createTarget("growth", {
        ...base,
        expectedJobRevision: fixture.job.job.revision - 1,
        input: validInput,
      });
      assert.equal(staleJob.ok, false);
      if (!staleJob.ok)
        assert.equal(
          staleJob.code,
          "conflict",
          JSON.stringify({ staleJob, rev: fixture.job.job.revision }),
        );

      const wrongArtifactJob = fixture.service.createTarget("growth", {
        ...base,
        jobId: fixture.jobId,
        expectedBrandRevision: fixture.job.job.brandRevision + 1,
        input: validInput,
      });
      assert.equal(wrongArtifactJob.ok, false);

      const before = assertTargetStudioOk(fixture.service.getTargetStudio("growth"));
      assert.equal(before.targets.length, 0);

      const created = createTarget(fixture);
      assert.equal(created.target.format, "9:16");
      assert.equal(created.target.channel, "youtube");

      const duplicateSlot = fixture.service.createTarget("growth", {
        ...base,
        input: validInput,
      });
      assert.equal(duplicateSlot.ok, false);
      if (!duplicateSlot.ok) assert.equal(duplicateSlot.code, "conflict");
      const afterDuplicate = assertTargetStudioOk(fixture.service.getTargetStudio("growth"));
      assert.equal(afterDuplicate.targets.length, 1);

      const second = createSecondJob(fixture);
      const otherSlot = createTarget(
        fixture,
        "growth",
        {
          artifactId: second.artifact.artifact.id,
          scheduledDate: "2027-01-02",
          scheduledTime: "10:45",
        },
        second.job,
        second.artifact,
      );
      assert.equal(otherSlot.target.status, "draft");

      // Disconnect a channel and ensure creation is blocked atomically.
      const settings = fixture.service.getSettings("growth");
      assert.equal(settings.ok, true);
      if (!settings.ok) throw new Error("settings missing");
      const disconnected = fixture.service.saveSettings("growth", {
        expectedRevision: settings.settings.revision,
        input: {
          ...settings.settings,
          connections: { ...settings.settings.connections, youtube: false },
        },
      });
      assert.equal(disconnected.ok, true);
      const blocked = fixture.service.createTarget("growth", {
        ...base,
        input: { ...validInput, scheduledDate: "2027-01-03", scheduledTime: "10:30" },
      });
      assert.equal(blocked.ok, false);
      if (!blocked.ok) assert.equal(blocked.code, "conflict");
    } finally {
      fixture.close();
    }
  });

  it("requires exact confirmed binding, prevents stale/double approval, and revokes on edit and manual revoke", async () => {
    const fixture = await setup();
    try {
      const created = createTarget(fixture);
      const target = created.target;
      const badConfirm = fixture.service.approveTarget("growth", {
        targetId: target.id,
        expectedRevision: target.revision,
        confirmedBindingSha256: "0".repeat(64),
      });
      assert.equal(badConfirm.ok, false);
      if (!badConfirm.ok) assert.equal(badConfirm.code, "invalid");
      const unchanged = assertTargetStudioOk(fixture.service.getTargetStudio("growth"));
      assert.equal(unchanged.targets[0]?.status, "draft");
      assert.equal(unchanged.targets[0]?.revision, 1);

      const missing = fixture.service.approveTarget("launch", {
        targetId: target.id,
        expectedRevision: target.revision,
        confirmedBindingSha256: target.bindingSha256,
      });
      assert.equal(missing.ok, false);
      if (!missing.ok) assert.equal(missing.code, "conflict");

      const approved = fixture.service.approveTarget("growth", {
        targetId: target.id,
        expectedRevision: 1,
        confirmedBindingSha256: target.bindingSha256,
      });
      assert.equal(approved.ok, true);
      if (!approved.ok) throw new Error("fixture operation failed");
      assert.equal(approved.target.status, "approved");
      assert.equal(approved.target.revision, 2);
      const approvalId = approved.approval?.id;
      assert.ok(approvalId !== undefined);

      const doubleApprove = fixture.service.approveTarget("growth", {
        targetId: target.id,
        expectedRevision: 2,
        confirmedBindingSha256: target.bindingSha256,
      });
      assert.equal(doubleApprove.ok, false);
      if (!doubleApprove.ok) assert.equal(doubleApprove.code, "conflict");

      const staleEdit = fixture.service.saveTarget("growth", {
        targetId: target.id,
        expectedRevision: 1,
        input: targetInput({ artifactId: fixture.artifactId, title: "Changed title" }),
      });
      assert.equal(staleEdit.ok, false);
      if (!staleEdit.ok) assert.equal(staleEdit.code, "conflict");

      const edited = fixture.service.saveTarget("growth", {
        targetId: target.id,
        expectedRevision: 2,
        input: targetInput({ artifactId: fixture.artifactId, title: "Changed title" }),
      });
      assert.equal(edited.ok, true);
      if (!edited.ok) throw new Error("fixture operation failed");
      assert.equal(edited.target.status, "revoked");
      assert.equal(edited.target.revokedReason, "changed");
      assert.equal(edited.target.revision, 3);
      assert.notEqual(edited.target.bindingSha256, target.bindingSha256);
      assert.equal(edited.approval?.id, approvalId);
      assert.equal(edited.approval?.status, "revoked");
      assert.equal(edited.approval?.revokeReason, "changed");
      const stored = assertTargetStudioOk(fixture.service.getTargetStudio("growth"));
      assert.equal(stored.approvals.length, 1);
      assert.equal(stored.approvals[0]?.status, "revoked");

      const reapproved = fixture.service.approveTarget("growth", {
        targetId: target.id,
        expectedRevision: 3,
        confirmedBindingSha256: edited.target.bindingSha256,
      });
      assert.equal(reapproved.ok, true);
      if (!reapproved.ok) throw new Error("fixture operation failed");
      assert.equal(reapproved.target.status, "approved");
      assert.equal(reapproved.target.revision, 4);
      assert.notEqual(reapproved.approval?.id, approvalId);
      const allApprovals = assertTargetStudioOk(fixture.service.getTargetStudio("growth"));
      assert.equal(allApprovals.approvals.length, 2);

      const revoked = fixture.service.revokeTarget("growth", {
        targetId: target.id,
        expectedRevision: 4,
      });
      assert.equal(revoked.ok, true);
      if (!revoked.ok) throw new Error("fixture operation failed");
      assert.equal(revoked.target.status, "revoked");
      assert.equal(revoked.target.revokedReason, "manual");
      assert.equal(revoked.target.revision, 5);
      assert.equal(revoked.approval?.status, "revoked");
      assert.equal(revoked.approval?.revokeReason, "manual");

      const secondRevoke = fixture.service.revokeTarget("growth", {
        targetId: target.id,
        expectedRevision: 5,
      });
      assert.equal(secondRevoke.ok, false);
      if (!secondRevoke.ok) assert.equal(secondRevoke.code, "conflict");
    } finally {
      fixture.close();
    }
  });

  it("revokes approvals automatically on channel disconnect, reset, brand change, draft change and job change", async () => {
    const fixture = await setup();
    try {
      const targetA = createTarget(fixture).target;
      const second = createSecondJob(fixture);
      const targetB = createTarget(
        fixture,
        "growth",
        {
          artifactId: second.artifact.artifact.id,
          scheduledDate: "2027-01-02",
          scheduledTime: "10:45",
        },
        second.job,
        second.artifact,
      ).target;
      for (const target of [targetA, targetB]) {
        const approved = fixture.service.approveTarget("growth", {
          targetId: target.id,
          expectedRevision: target.revision,
          confirmedBindingSha256: target.bindingSha256,
        });
        assert.equal(approved.ok, true, approved.ok ? "" : approved.message);
      }

      // Advance targetA's render job revision to make only targetA stale.
      const artifactAgain = fixture.service.saveVideoArtifact("growth", {
        jobId: fixture.jobId,
        expectedJobRevision: fixture.artifact.job.revision,
        kind: "fallback-image",
        filename: "target-media.png",
        mimeType: "image/png",
        bytesBase64: PNG_BASE64,
      });
      assert.equal(artifactAgain.ok, true);
      // An invalid approval action rolls back the sweep that revoked targetA
      // earlier in the same BEGIN IMMEDIATE transaction.
      const rollbackAttempt = fixture.service.approveTarget("growth", {
        targetId: targetB.id,
        expectedRevision: targetB.revision + 1,
        confirmedBindingSha256: "0".repeat(64),
      });
      assert.equal(rollbackAttempt.ok, false);
      if (!rollbackAttempt.ok) assert.equal(rollbackAttempt.code, "conflict");
      const rawAfterRollback = fixture.db
        .prepare("SELECT status FROM review_targets WHERE id = ?")
        .get(targetA.id) as unknown as { readonly status: string } | undefined;
      assert.equal(rawAfterRollback?.status, "approved");
      const swept = assertTargetStudioOk(fixture.service.getTargetStudio("growth"));
      const staleA = swept.targets.find((item) => item.id === targetA.id);
      const freshB = swept.targets.find((item) => item.id === targetB.id);
      assert.equal(staleA?.status, "revoked");
      assert.equal(staleA?.revokedReason, "changed");
      assert.equal(freshB?.status, "approved");
      assert.ok(freshB !== undefined);
      if (freshB === undefined) return;

      // Disconnect youtube in settings: approved targetB is revoked atomically
      // inside the same settings transaction.
      const currentSettings = fixture.service.getSettings("growth");
      assert.equal(currentSettings.ok, true);
      if (!currentSettings.ok) throw new Error("settings missing");
      const disconnected = fixture.service.saveSettings("growth", {
        expectedRevision: currentSettings.settings.revision,
        input: {
          ...currentSettings.settings,
          connections: { ...currentSettings.settings.connections, youtube: false },
        },
      });
      assert.equal(disconnected.ok, true, disconnected.ok ? "" : disconnected.message);
      if (!disconnected.ok) throw new Error("fixture operation failed");
      const afterDisconnect = assertTargetStudioOk(fixture.service.getTargetStudio("growth"));
      const revokedB = afterDisconnect.targets.find((item) => item.id === targetB.id);
      assert.equal(revokedB?.status, "revoked");
      assert.equal(revokedB?.revokedReason, "channel-disconnected");
      assert.ok(revokedB !== undefined);
      if (revokedB === undefined) return;

      // Reconnect youtube, reapprove targetB, then change the brand to verify
      // the read sweep revokes approvals bound to the previous brand revision.
      const disconnectedSettings = fixture.service.getSettings("growth");
      assert.equal(disconnectedSettings.ok, true);
      if (!disconnectedSettings.ok) throw new Error("settings missing");
      const reconnected = fixture.service.saveSettings("growth", {
        expectedRevision: disconnectedSettings.settings.revision,
        input: {
          ...disconnectedSettings.settings,
          connections: { ...disconnectedSettings.settings.connections, youtube: true },
        },
      });
      assert.equal(reconnected.ok, true);
      const reapproved = fixture.service.approveTarget("growth", {
        targetId: revokedB.id,
        expectedRevision: revokedB.revision,
        confirmedBindingSha256: revokedB.bindingSha256,
      });
      assert.equal(reapproved.ok, true, reapproved.ok ? "" : reapproved.message);
      const brand = fixture.service.getBrandKit("growth");
      assert.equal(brand.ok, true);
      if (!brand.ok) throw new Error("brand missing");
      const brandSaved = fixture.service.saveBrandKit("growth", {
        expectedRevision: brand.brandKit.revision,
        input: {
          name: "Changed Brand",
          accent: "#123456",
          ink: brand.brandKit.ink,
          paper: brand.brandKit.paper,
          tone: brand.brandKit.tone,
          mediaAssets: brand.brandKit.mediaAssets,
        },
      });
      assert.equal(brandSaved.ok, true);
      const afterBrand = assertTargetStudioOk(fixture.service.getTargetStudio("growth"));
      const staleB = afterBrand.targets.find((item) => item.id === targetB.id);
      assert.equal(staleB?.status, "revoked");
      assert.equal(staleB?.revokedReason, "changed");

      // Damaged target rows reject settings disconnect and scoped reset
      // atomically before any mutation, returning conflict without partial writes.
      fixture.db
        .prepare("UPDATE review_targets SET binding_sha256 = ? WHERE id = ?")
        .run("f".repeat(64), targetA.id);
      const settingsBefore = fixture.service.getSettings("growth");
      assert.equal(settingsBefore.ok, true);
      if (!settingsBefore.ok) throw new Error("settings missing");
      const conflictSettings = fixture.service.saveSettings("growth", {
        expectedRevision: settingsBefore.settings.revision,
        input: {
          ...settingsBefore.settings,
          monthlyBudgetKrw: 123456,
        },
      });
      assert.equal(conflictSettings.ok, false);
      if (!conflictSettings.ok) assert.equal(conflictSettings.code, "conflict");
      const settingsAfter = fixture.service.getSettings("growth");
      assert.equal(settingsAfter.ok, true);
      if (settingsAfter.ok) {
        assert.equal(
          settingsAfter.settings.monthlyBudgetKrw,
          settingsBefore.settings.monthlyBudgetKrw,
        );
        assert.equal(settingsAfter.settings.revision, settingsBefore.settings.revision);
      }
      const brandBeforeReset = fixture.service.getBrandKit("growth");
      const reset = fixture.service.resetWorkspaceConfig("growth", {
        expectedBrandRevision: brandBeforeReset.ok ? brandBeforeReset.brandKit.revision : 1,
        expectedSettingsRevision: settingsBefore.settings.revision,
      });
      assert.equal(reset.ok, false);
      if (!reset.ok) assert.equal(reset.code, "conflict");
    } finally {
      fixture.close();
    }
  });

  it("revokes on draft and job artifact snapshot change and isolates workspaces", async () => {
    const fixture = await setup();
    try {
      const target = createTarget(fixture).target;
      const approved = fixture.service.approveTarget("growth", {
        targetId: target.id,
        expectedRevision: target.revision,
        confirmedBindingSha256: target.bindingSha256,
      });
      assert.equal(approved.ok, true);
      // Saving the same artifact again advances the render job revision.
      const artifactAgain = fixture.service.saveVideoArtifact("growth", {
        jobId: fixture.jobId,
        expectedJobRevision: fixture.artifact.job.revision,
        kind: "fallback-image",
        filename: "target-media.png",
        mimeType: "image/png",
        bytesBase64: PNG_BASE64,
      });
      assert.equal(artifactAgain.ok, true);
      const swept = assertTargetStudioOk(fixture.service.getTargetStudio("growth"));
      assert.equal(swept.targets[0]?.status, "revoked");
      assert.equal(swept.targets[0]?.revokedReason, "changed");

      // Approvals and targets for the other workspace remain isolated.
      const launchSource = fixture.service.saveSource("launch", {
        input: { kind: "manual", title: "Launch", content: "Launch facts only." },
      });
      assert.equal(launchSource.ok, true);
      if (!launchSource.ok) throw new Error("launch source failed");
      const launchDraft = fixture.service.saveDraft("launch", {
        sourceId: launchSource.source.id,
      });
      assert.equal(launchDraft.ok, true);
      if (!launchDraft.ok) throw new Error("fixture operation failed");
      const launchJob = fixture.service.createVideoJob("launch", {
        draftId: launchDraft.draft.id,
        expectedDraftRevision: launchDraft.draft.revision,
        expectedBrandRevision: launchDraft.draft.brandSnapshot.brandRevision,
        format: "9:16",
        channel: "youtube",
      });
      assert.equal(launchJob.ok, true);
      if (!launchJob.ok) throw new Error("fixture operation failed");
      const launchArtifact = fixture.service.saveVideoArtifact("launch", {
        jobId: launchJob.job.id,
        expectedJobRevision: launchJob.job.revision,
        kind: "fallback-image",
        filename: "launch.png",
        mimeType: "image/png",
        bytesBase64: PNG_BASE64,
      });
      assert.equal(launchArtifact.ok, true);
      if (!launchArtifact.ok) throw new Error("fixture operation failed");
      const launchTarget = createTarget(
        fixture,
        "launch",
        { artifactId: launchArtifact.artifact.id },
        { job: launchArtifact.job, videoState: launchJob.videoState },
        { artifact: launchArtifact.artifact, job: launchArtifact.job },
      );
      assert.equal(launchTarget.target.workspaceId, "launch");
      const crossApprove = fixture.service.approveTarget("growth", {
        targetId: launchTarget.target.id,
        expectedRevision: 1,
        confirmedBindingSha256: launchTarget.target.bindingSha256,
      });
      assert.equal(crossApprove.ok, false);
      if (!crossApprove.ok) assert.equal(crossApprove.code, "conflict");
      const growthData = assertTargetStudioOk(fixture.service.getTargetStudio("growth"));
      const launchData = assertTargetStudioOk(fixture.service.getTargetStudio("launch"));
      assert.equal(
        growthData.targets.some((item) => item.id === launchTarget.target.id),
        false,
      );
      assert.equal(launchData.targets.length, 1);
      assert.equal(launchData.targets[0]?.status, "draft");
      const launchSettings = fixture.service.getSettings("launch");
      assert.equal(launchSettings.ok, true);
      if (launchSettings.ok) {
        const settingsInput = {
          defaultFormats: launchSettings.settings.defaultFormats,
          scheduleTimezone: launchSettings.settings.scheduleTimezone,
          scheduleSlotMinutes: launchSettings.settings.scheduleSlotMinutes,
          connections: { ...launchSettings.settings.connections, youtube: false },
          monthlyBudgetKrw: launchSettings.settings.monthlyBudgetKrw,
          externalHosting: false as const,
        };
        const saved = fixture.service.saveSettings("launch", {
          expectedRevision: launchSettings.settings.revision,
          input: settingsInput,
        });
        assert.equal(saved.ok, true);
      }
      const growthStill = assertTargetStudioOk(fixture.service.getTargetStudio("growth"));
      const launchStill = assertTargetStudioOk(fixture.service.getTargetStudio("launch"));
      assert.equal(growthStill.targets[0]?.status, "revoked");
      assert.equal(launchStill.targets[0]?.revokedReason, null);
    } finally {
      fixture.close();
    }
  });

  it("rejects damaged stored targets and approvals atomically with conflict and never partial writes", async () => {
    const fixture = await setup();
    try {
      const target = createTarget(fixture).target;
      const approved = fixture.service.approveTarget("growth", {
        targetId: target.id,
        expectedRevision: target.revision,
        confirmedBindingSha256: target.bindingSha256,
      });
      assert.equal(approved.ok, true);
      if (!approved.ok) throw new Error("fixture operation failed");
      const approvalId = approved.approval?.id;
      assert.ok(approvalId !== undefined);
      fixture.db
        .prepare("UPDATE target_approvals SET binding_sha256 = ? WHERE id = ?")
        .run("a".repeat(64), approvalId);
      const beforeCounts = fixture.db
        .prepare(
          "SELECT (SELECT count(*) FROM review_targets) AS targets, (SELECT count(*) FROM target_approvals) AS approvals",
        )
        .get() as unknown as { readonly targets: number; readonly approvals: number };
      const read = fixture.service.getTargetStudio("growth");
      assert.equal(read.ok, false);
      if (!read.ok) assert.equal(read.code, "conflict");
      const create = fixture.service.createTarget("growth", {
        jobId: fixture.jobId,
        expectedJobRevision: fixture.job.job.revision,
        expectedDraftRevision: fixture.job.job.draftRevision,
        expectedBrandRevision: fixture.job.job.brandRevision,
        input: targetInput({
          artifactId: fixture.artifactId,
          scheduledDate: "2027-01-03",
          scheduledTime: "10:30",
        }),
      });
      assert.equal(create.ok, false);
      if (!create.ok) assert.equal(create.code, "conflict");
      const revoke = fixture.service.revokeTarget("growth", {
        targetId: target.id,
        expectedRevision: 2,
      });
      assert.equal(revoke.ok, false);
      if (!revoke.ok) assert.equal(revoke.code, "conflict");
      const afterCounts = fixture.db
        .prepare(
          "SELECT (SELECT count(*) FROM review_targets) AS targets, (SELECT count(*) FROM target_approvals) AS approvals",
        )
        .get() as unknown as { readonly targets: number; readonly approvals: number };
      assert.deepEqual(afterCounts, beforeCounts);
    } finally {
      fixture.close();
    }
  });

  it("returns conflict instead of throwing when SQLite is locked during target operations", async () => {
    const dir = mkdtempSync(join(tmpdir(), "adfuse-target-lock-"));
    try {
      const dbPath = join(dir, "lock.sqlite");
      const db = openStudioDatabase(dbPath);
      const now = "2026-12-31T00:00:00.000Z";
      const service = createStudioService(db, { now: () => new Date(now) });
      const sources = service.listSources("growth");
      assert.equal(sources.ok, true);
      if (!sources.ok) throw new Error("sources failed");
      const sourceId = sources.sources[0]?.id;
      if (sourceId === undefined) throw new Error("source missing");
      const draft = service.saveDraft("growth", { sourceId });
      assert.equal(draft.ok, true);
      if (!draft.ok) throw new Error("fixture operation failed");
      const job = service.createVideoJob("growth", {
        draftId: draft.draft.id,
        expectedDraftRevision: draft.draft.revision,
        expectedBrandRevision: draft.draft.brandSnapshot.brandRevision,
        format: "9:16",
        channel: "youtube",
      });
      assert.equal(job.ok, true);
      if (!job.ok) throw new Error("fixture operation failed");
      const artifact = service.saveVideoArtifact("growth", {
        jobId: job.job.id,
        expectedJobRevision: job.job.revision,
        kind: "fallback-image",
        filename: "lock.png",
        mimeType: "image/png",
        bytesBase64: PNG_BASE64,
      });
      assert.equal(artifact.ok, true);
      if (!artifact.ok) throw new Error("fixture operation failed");
      const created = service.createTarget("growth", {
        jobId: artifact.job.id,
        expectedJobRevision: artifact.job.revision,
        expectedDraftRevision: draft.draft.revision,
        expectedBrandRevision: draft.draft.brandSnapshot.brandRevision,
        input: targetInput({ artifactId: artifact.artifact.id }),
      });
      assert.equal(created.ok, true, created.ok ? "" : created.message);
      if (!created.ok) throw new Error("fixture operation failed");
      const second = openStudioDatabase(dbPath);
      second.exec("PRAGMA busy_timeout = 0;");
      const secondService = createStudioService(second, { now: () => new Date(now) });
      // Hold an exclusive write transaction on the first connection.
      db.exec("BEGIN IMMEDIATE");
      try {
        const readLocked = secondService.getTargetStudio("growth");
        assert.equal(readLocked.ok, false);
        if (!readLocked.ok) assert.equal(readLocked.code, "conflict");
        const createLocked = secondService.createTarget("growth", {
          jobId: artifact.job.id,
          expectedJobRevision: artifact.job.revision,
          expectedDraftRevision: draft.draft.revision,
          expectedBrandRevision: draft.draft.brandSnapshot.brandRevision,
          input: targetInput({
            artifactId: artifact.artifact.id,
            scheduledDate: "2027-01-03",
            scheduledTime: "10:30",
          }),
        });
        assert.equal(createLocked.ok, false);
        if (!createLocked.ok) assert.equal(createLocked.code, "conflict");
        const approveLocked = secondService.approveTarget("growth", {
          targetId: created.target.id,
          expectedRevision: created.target.revision,
          confirmedBindingSha256: created.target.bindingSha256,
        });
        assert.equal(approveLocked.ok, false);
        if (!approveLocked.ok) assert.equal(approveLocked.code, "conflict");
      } finally {
        db.exec("ROLLBACK");
      }
      second.close();
      db.close();
      assert.equal(now, "2026-12-31T00:00:00.000Z");
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    }
  });

  it("revokes approvals after storyboard draft revision changes and scoped workspace config reset", async () => {
    const fixture = await setup();
    try {
      const first = createTarget(fixture).target;
      const approved = fixture.service.approveTarget("growth", {
        targetId: first.id,
        expectedRevision: first.revision,
        confirmedBindingSha256: first.bindingSha256,
      });
      assert.equal(approved.ok, true);
      if (!approved.ok) throw new Error("fixture operation failed");
      const drafts = fixture.service.listDrafts("growth");
      assert.equal(drafts.ok, true);
      if (!drafts.ok) throw new Error("fixture operation failed");
      const draft = drafts.drafts[0];
      assert.ok(draft !== undefined);
      if (draft === undefined) throw new Error("draft missing");
      const savedDraft = fixture.service.saveDraft("growth", {
        draftId: draft.id,
        expectedRevision: draft.revision,
        input: {
          name: `${draft.name} edited`,
          tone: draft.tone,
          scenes: draft.scenes,
          channelCopies: draft.channelCopies,
          captionsEnabled: draft.captionsEnabled,
        },
      });
      assert.equal(savedDraft.ok, true);
      if (!savedDraft.ok) throw new Error("fixture operation failed");
      const afterDraftChange = assertTargetStudioOk(fixture.service.getTargetStudio("growth"));
      assert.equal(afterDraftChange.targets[0]?.status, "revoked");
      assert.equal(afterDraftChange.targets[0]?.revokedReason, "changed");
      assert.equal(afterDraftChange.approvals[0]?.status, "revoked");

      const secondFixture = await setup("launch");
      try {
        const target = createTarget(secondFixture, "launch").target;
        const approvedTarget = secondFixture.service.approveTarget("launch", {
          targetId: target.id,
          expectedRevision: target.revision,
          confirmedBindingSha256: target.bindingSha256,
        });
        assert.equal(approvedTarget.ok, true);
        if (!approvedTarget.ok) throw new Error("fixture operation failed");
        const brand = secondFixture.service.getBrandKit("launch");
        const settings = secondFixture.service.getSettings("launch");
        assert.equal(brand.ok, true);
        assert.equal(settings.ok, true);
        if (!brand.ok || !settings.ok) throw new Error("config missing");
        const reset = secondFixture.service.resetWorkspaceConfig("launch", {
          expectedBrandRevision: brand.brandKit.revision,
          expectedSettingsRevision: settings.settings.revision,
        });
        assert.equal(reset.ok, true, reset.ok ? "" : reset.message);
        if (!reset.ok) throw new Error("fixture operation failed");
        const afterReset = assertTargetStudioOk(secondFixture.service.getTargetStudio("launch"));
        assert.equal(afterReset.targets[0]?.status, "revoked");
        assert.equal(afterReset.targets[0]?.revokedReason, "changed");
        assert.equal(afterReset.approvals[0]?.status, "revoked");
      } finally {
        secondFixture.close();
      }
    } finally {
      fixture.close();
    }
  });

  it("allows stale draft targets to be edited or moved to a valid future KST slot with the current job revision", async () => {
    const fixture = await setup();
    try {
      const original = createTarget(fixture).target;
      assert.equal(original.status, "draft");
      assert.equal(original.jobRevision, 2);
      const secondArtifact = fixture.service.saveVideoArtifact("growth", {
        jobId: fixture.jobId,
        expectedJobRevision: fixture.artifact.job.revision,
        kind: "fallback-image",
        filename: "second-target-media.png",
        mimeType: "image/png",
        bytesBase64: PNG_BASE64,
      });
      assert.equal(secondArtifact.ok, true);
      if (!secondArtifact.ok) throw new Error("fixture operation failed");
      assert.equal(secondArtifact.job.revision, 3);
      const edited = fixture.service.saveTarget("growth", {
        targetId: original.id,
        expectedRevision: 1,
        input: targetInput({
          artifactId: secondArtifact.artifact.id,
          scheduledDate: "2027-01-02",
          scheduledTime: "11:00",
          title: "Rescheduled stale draft",
        }),
      });
      assert.equal(edited.ok, true, edited.ok ? "" : edited.message);
      if (!edited.ok) throw new Error("fixture operation failed");
      assert.equal(edited.target.status, "draft");
      assert.equal(edited.target.revision, 2);
      assert.equal(edited.target.jobRevision, 3);
      assert.equal(edited.target.artifactId, secondArtifact.artifact.id);
      assert.equal(edited.target.scheduledTime, "11:00");
      assert.equal(edited.target.scheduledAt, "2027-01-02T02:00:00.000Z");
      assert.equal(edited.target.approvalId, null);
      assert.equal(edited.target.revokedAt, null);
      assert.equal(edited.approval, null);
      assert.equal(edited.approvals.length, 0);
      const updatedData = assertTargetStudioOk(fixture.service.getTargetStudio("growth"));
      assert.equal(updatedData.targets[0]?.status, "draft");
      assert.equal(updatedData.targets[0]?.jobRevision, 3);
      assert.equal(updatedData.targets[0]?.scheduledTime, "11:00");
      const approvedEdited = fixture.service.approveTarget("growth", {
        targetId: edited.target.id,
        expectedRevision: 2,
        confirmedBindingSha256: edited.target.bindingSha256,
      });
      assert.equal(approvedEdited.ok, true, approvedEdited.ok ? "" : approvedEdited.message);
      if (!approvedEdited.ok) throw new Error("fixture operation failed");
      assert.equal(approvedEdited.target.status, "approved");
      assert.equal(approvedEdited.target.revision, 3);
      assert.equal(approvedEdited.approval?.targetRevision, 3);

      const replacement = fixture.service.createTarget("growth", {
        jobId: fixture.jobId,
        expectedJobRevision: secondArtifact.job.revision,
        expectedDraftRevision: fixture.job.job.draftRevision,
        expectedBrandRevision: fixture.job.job.brandRevision,
        input: targetInput({
          artifactId: fixture.artifactId,
          scheduledDate: "2027-01-02",
          scheduledTime: "10:30",
          title: "Replacement in original slot",
        }),
      });
      assert.equal(replacement.ok, true, replacement.ok ? "" : replacement.message);
      if (!replacement.ok) throw new Error("fixture operation failed");
      assert.equal(replacement.target.status, "draft");
      assert.equal(replacement.target.scheduledTime, "10:30");
    } finally {
      fixture.close();
    }
  });

  it("auto-releases stale drafts on snapshot change and allows releasing or replacing stale draft slots", async () => {
    const releaseFixture = await setup();
    try {
      const draft = createTarget(releaseFixture).target;
      const newArtifact = releaseFixture.service.saveVideoArtifact("growth", {
        jobId: releaseFixture.jobId,
        expectedJobRevision: releaseFixture.artifact.job.revision,
        kind: "fallback-image",
        filename: "second-target-media.png",
        mimeType: "image/png",
        bytesBase64: PNG_BASE64,
      });
      assert.equal(newArtifact.ok, true);
      if (!newArtifact.ok) throw new Error("fixture operation failed");
      const released = releaseFixture.service.revokeTarget("growth", {
        targetId: draft.id,
        expectedRevision: 1,
      });
      assert.equal(released.ok, true, released.ok ? "" : released.message);
      if (!released.ok) throw new Error("fixture operation failed");
      assert.equal(released.target.status, "revoked");
      assert.equal(released.target.revokedReason, "manual");
      assert.equal(released.target.approvalId, null);
      assert.equal(released.target.approvedAt, null);
      assert.equal(released.target.revision, 2);
      assert.equal(released.approval, null);
      const replacement = releaseFixture.service.createTarget("growth", {
        jobId: releaseFixture.jobId,
        expectedJobRevision: newArtifact.job.revision,
        expectedDraftRevision: releaseFixture.job.job.draftRevision,
        expectedBrandRevision: releaseFixture.job.job.brandRevision,
        input: targetInput({
          artifactId: newArtifact.artifact.id,
          scheduledDate: "2027-01-02",
          scheduledTime: "10:30",
          title: "Replacement after release",
        }),
      });
      assert.equal(replacement.ok, true, replacement.ok ? "" : replacement.message);
    } finally {
      releaseFixture.close();
    }
    const replaceFixture = await setup();
    try {
      const stale = createTarget(replaceFixture).target;
      const newArtifact = replaceFixture.service.saveVideoArtifact("growth", {
        jobId: replaceFixture.jobId,
        expectedJobRevision: replaceFixture.artifact.job.revision,
        kind: "fallback-image",
        filename: "replace-target-media.png",
        mimeType: "image/png",
        bytesBase64: PNG_BASE64,
      });
      assert.equal(newArtifact.ok, true);
      if (!newArtifact.ok) throw new Error("fixture operation failed");
      const replacement = replaceFixture.service.createTarget("growth", {
        jobId: replaceFixture.jobId,
        expectedJobRevision: newArtifact.job.revision,
        expectedDraftRevision: replaceFixture.job.job.draftRevision,
        expectedBrandRevision: replaceFixture.job.job.brandRevision,
        input: targetInput({
          artifactId: newArtifact.artifact.id,
          scheduledDate: "2027-01-02",
          scheduledTime: "10:30",
          title: "Replacement after auto release",
        }),
      });
      assert.equal(replacement.ok, true, replacement.ok ? "" : replacement.message);
      if (!replacement.ok) throw new Error("fixture operation failed");
      const data = assertTargetStudioOk(replaceFixture.service.getTargetStudio("growth"));
      const released = data.targets.find((target) => target.id === stale.id);
      assert.equal(released?.status, "revoked");
      assert.equal(released?.revokedReason, "changed");
      assert.equal(released?.approvalId, null);
      assert.equal(released?.revision, 2);
      assert.equal(data.approvals.length, 0);
      assert.equal(
        data.targets.some((target) => target.id === replacement.target.id),
        true,
      );
    } finally {
      replaceFixture.close();
    }
  });

  it("rejects approval when the current workspace slot interval no longer aligns the target slot", async () => {
    const fixture = await setup();
    try {
      const created = createTarget(fixture).target;
      const settings = fixture.service.getSettings("growth");
      assert.equal(settings.ok, true);
      if (!settings.ok) throw new Error("fixture operation failed");
      const changed = fixture.service.saveSettings("growth", {
        expectedRevision: settings.settings.revision,
        input: { ...settings.settings, scheduleSlotMinutes: 60 },
      });
      assert.equal(changed.ok, true);
      const rejected = fixture.service.approveTarget("growth", {
        targetId: created.id,
        expectedRevision: 1,
        confirmedBindingSha256: created.bindingSha256,
      });
      assert.equal(rejected.ok, false);
      if (!rejected.ok) assert.equal(rejected.code, "conflict");
      const rows = fixture.db
        .prepare(
          "SELECT (SELECT count(*) FROM target_approvals) AS approvals, (SELECT status FROM review_targets WHERE id = ?) AS status, (SELECT revision FROM review_targets WHERE id = ?) AS revision",
        )
        .get(created.id, created.id) as unknown as {
        readonly approvals: number;
        readonly status: string;
        readonly revision: number;
      };
      assert.deepEqual({ ...rows }, { approvals: 0, status: "draft", revision: 1 });
      const rescheduled = fixture.service.saveTarget("growth", {
        targetId: created.id,
        expectedRevision: 1,
        input: targetInput({
          artifactId: fixture.artifactId,
          scheduledDate: "2027-01-02",
          scheduledTime: "10:00",
        }),
      });
      assert.equal(rescheduled.ok, true, rescheduled.ok ? "" : rescheduled.message);
      if (!rescheduled.ok) throw new Error("fixture operation failed");
      const approved = fixture.service.approveTarget("growth", {
        targetId: rescheduled.target.id,
        expectedRevision: 2,
        confirmedBindingSha256: rescheduled.target.bindingSha256,
      });
      assert.equal(approved.ok, true, approved.ok ? "" : approved.message);
      if (approved.ok) assert.equal(approved.target.status, "approved");
    } finally {
      fixture.close();
    }
  });

  it("fails closed when stored artifact blob bytes or blob metadata do not match target metadata", async () => {
    const fixture = await setup();
    try {
      const created = createTarget(fixture).target;
      const sha = fixture.artifact.artifact.sha256;
      fixture.db
        .prepare("UPDATE video_artifact_blobs SET bytes = ? WHERE workspace_id = ? AND sha256 = ?")
        .run(Buffer.alloc(fixture.artifact.artifact.byteSize, 0), "growth", sha);
      const read = fixture.service.getTargetStudio("growth");
      assert.equal(read.ok, false);
      if (!read.ok) assert.equal(read.code, "conflict");
      const approve = fixture.service.approveTarget("growth", {
        targetId: created.id,
        expectedRevision: 1,
        confirmedBindingSha256: created.bindingSha256,
      });
      assert.equal(approve.ok, false);
      if (!approve.ok) assert.equal(approve.code, "conflict");
      const create = fixture.service.createTarget("growth", {
        jobId: fixture.jobId,
        expectedJobRevision: fixture.job.job.revision,
        expectedDraftRevision: fixture.job.job.draftRevision,
        expectedBrandRevision: fixture.job.job.brandRevision,
        input: targetInput({
          artifactId: fixture.artifactId,
          scheduledDate: "2027-01-02",
          scheduledTime: "11:00",
        }),
      });
      assert.equal(create.ok, false);
      if (!create.ok) assert.equal(create.code, "conflict");
      const rows = fixture.db
        .prepare(
          "SELECT (SELECT count(*) FROM review_targets) AS targets, (SELECT count(*) FROM target_approvals) AS approvals, (SELECT status FROM review_targets WHERE id = ?) AS status, (SELECT revision FROM review_targets WHERE id = ?) AS revision",
        )
        .get(created.id, created.id) as unknown as {
        readonly targets: number;
        readonly approvals: number;
        readonly status: string;
        readonly revision: number;
      };
      assert.deepEqual({ ...rows }, { targets: 1, approvals: 0, status: "draft", revision: 1 });

      // Restore bytes but corrupt blob-length metadata; validation must still fail closed.
      fixture.db
        .prepare("UPDATE video_artifact_blobs SET bytes = ? WHERE workspace_id = ? AND sha256 = ?")
        .run(Buffer.from(PNG_BASE64, "base64"), "growth", sha);
      fixture.db
        .prepare(
          "UPDATE video_artifact_blobs SET byte_size = ? WHERE workspace_id = ? AND sha256 = ?",
        )
        .run(999, "growth", sha);
      const corruptMetadata = fixture.service.getTargetStudio("growth");
      assert.equal(corruptMetadata.ok, false);
      if (!corruptMetadata.ok) assert.equal(corruptMetadata.code, "conflict");
      const approveAgain = fixture.service.approveTarget("growth", {
        targetId: created.id,
        expectedRevision: 1,
        confirmedBindingSha256: created.bindingSha256,
      });
      assert.equal(approveAgain.ok, false);
      if (!approveAgain.ok) assert.equal(approveAgain.code, "conflict");
    } finally {
      fixture.close();
    }
  });

  it("rejects impossible revoked approval revisions across reads and mutations atomically", async () => {
    const fixture = await setup();
    try {
      const created = createTarget(fixture).target;
      const approved = fixture.service.approveTarget("growth", {
        targetId: created.id,
        expectedRevision: 1,
        confirmedBindingSha256: created.bindingSha256,
      });
      assert.equal(approved.ok, true);
      if (!approved.ok) throw new Error("fixture operation failed");
      const revoked = fixture.service.revokeTarget("growth", {
        targetId: created.id,
        expectedRevision: 2,
      });
      assert.equal(revoked.ok, true);
      if (!revoked.ok) throw new Error("fixture operation failed");
      const approvalId = revoked.approval?.id;
      assert.ok(approvalId !== undefined);
      if (approvalId === undefined) throw new Error("fixture operation failed");
      fixture.db
        .prepare("UPDATE target_approvals SET target_revision = 3 WHERE id = ?")
        .run(approvalId);
      const read = fixture.service.getTargetStudio("growth");
      assert.equal(read.ok, false);
      if (!read.ok) assert.equal(read.code, "conflict");
      const create = fixture.service.createTarget("growth", {
        jobId: fixture.jobId,
        expectedJobRevision: fixture.job.job.revision,
        expectedDraftRevision: fixture.job.job.draftRevision,
        expectedBrandRevision: fixture.job.job.brandRevision,
        input: targetInput({
          artifactId: fixture.artifactId,
          scheduledDate: "2027-01-02",
          scheduledTime: "11:00",
        }),
      });
      assert.equal(create.ok, false);
      if (!create.ok) assert.equal(create.code, "conflict");
      const settingsBefore = fixture.service.getSettings("growth");
      assert.equal(settingsBefore.ok, true);
      if (!settingsBefore.ok) throw new Error("fixture operation failed");
      const saveSettings = fixture.service.saveSettings("growth", {
        expectedRevision: settingsBefore.settings.revision,
        input: { ...settingsBefore.settings, monthlyBudgetKrw: 123456 },
      });
      assert.equal(saveSettings.ok, false);
      if (!saveSettings.ok) assert.equal(saveSettings.code, "conflict");
      const settingsAfter = fixture.service.getSettings("growth");
      assert.equal(settingsAfter.ok, true);
      if (settingsAfter.ok) {
        assert.equal(
          settingsAfter.settings.monthlyBudgetKrw,
          settingsBefore.settings.monthlyBudgetKrw,
        );
        assert.equal(settingsAfter.settings.revision, settingsBefore.settings.revision);
      }
      const brandBefore = fixture.service.getBrandKit("growth");
      assert.equal(brandBefore.ok, true);
      if (!brandBefore.ok) throw new Error("fixture operation failed");
      const reset = fixture.service.resetWorkspaceConfig("growth", {
        expectedBrandRevision: brandBefore.brandKit.revision,
        expectedSettingsRevision: settingsBefore.settings.revision,
      });
      assert.equal(reset.ok, false);
      if (!reset.ok) assert.equal(reset.code, "conflict");
      const counts = fixture.db
        .prepare(
          "SELECT (SELECT count(*) FROM review_targets) AS targets, (SELECT count(*) FROM target_approvals) AS approvals",
        )
        .get() as unknown as { readonly targets: number; readonly approvals: number };
      assert.deepEqual({ ...counts }, { targets: 1, approvals: 1 });
    } finally {
      fixture.close();
    }
  });

  it("fails closed on damaged migration 007 schema while preserving genuine pre-007 settings saves", () => {
    const dir = mkdtempSync(join(tmpdir(), "adfuse-target-schema-"));
    try {
      const legacyPath = join(dir, "phase6.sqlite");
      const legacyMigrations = STUDIO_MIGRATIONS.filter(
        (migration) => !migration.id.startsWith("007_"),
      );
      const legacyDb = new DatabaseSync(legacyPath);
      legacyDb.exec("PRAGMA foreign_keys = ON;");
      applyMigrations(legacyDb, legacyMigrations);
      const legacyService = createStudioService(legacyDb, {
        now: () => new Date("2026-12-31T00:00:00.000Z"),
      });
      const legacySettings = legacyService.getSettings("growth");
      assert.equal(legacySettings.ok, true);
      if (!legacySettings.ok) throw new Error("fixture operation failed");
      const legacySaved = legacyService.saveSettings("growth", {
        expectedRevision: legacySettings.settings.revision,
        input: { ...legacySettings.settings, monthlyBudgetKrw: 250000 },
      });
      assert.equal(legacySaved.ok, true, legacySaved.ok ? "" : legacySaved.message);
      legacyDb.close();
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    }

    const fixture = { current: null as ReturnType<typeof openStudioDatabase> | null };
    return (async () => {
      const db = openStudioDatabase(":memory:");
      fixture.current = db;
      try {
        const service = createStudioService(db, {
          now: () => new Date("2026-12-31T00:00:00.000Z"),
        });
        const sources = service.listSources("growth");
        assert.equal(sources.ok, true);
        if (!sources.ok) throw new Error("fixture operation failed");
        const sourceId = sources.sources[0]?.id;
        if (sourceId === undefined) throw new Error("fixture operation failed");
        const draft = service.saveDraft("growth", { sourceId });
        assert.equal(draft.ok, true);
        if (!draft.ok) throw new Error("fixture operation failed");
        const job = service.createVideoJob("growth", {
          draftId: draft.draft.id,
          expectedDraftRevision: draft.draft.revision,
          expectedBrandRevision: draft.draft.brandSnapshot.brandRevision,
          format: "9:16",
          channel: "youtube",
        });
        assert.equal(job.ok, true);
        if (!job.ok) throw new Error("fixture operation failed");
        const artifact = service.saveVideoArtifact("growth", {
          jobId: job.job.id,
          expectedJobRevision: job.job.revision,
          kind: "fallback-image",
          filename: "schema-media.png",
          mimeType: "image/png",
          bytesBase64: PNG_BASE64,
        });
        assert.equal(artifact.ok, true);
        if (!artifact.ok) throw new Error("fixture operation failed");
        const created = service.createTarget("growth", {
          jobId: job.job.id,
          expectedJobRevision: artifact.job.revision,
          expectedDraftRevision: draft.draft.revision,
          expectedBrandRevision: draft.draft.brandSnapshot.brandRevision,
          input: targetInput({
            artifactId: artifact.artifact.id,
            scheduledDate: "2027-01-02",
            scheduledTime: "10:30",
          }),
        });
        assert.equal(created.ok, true);
        if (!created.ok) throw new Error("fixture operation failed");
        const approved = service.approveTarget("growth", {
          targetId: created.target.id,
          expectedRevision: 1,
          confirmedBindingSha256: created.target.bindingSha256,
        });
        assert.equal(approved.ok, true);
        if (!approved.ok) throw new Error("fixture operation failed");
        const settingsBefore = service.getSettings("growth");
        const brandBefore = service.getBrandKit("growth");
        assert.equal(settingsBefore.ok, true);
        assert.equal(brandBefore.ok, true);
        if (!settingsBefore.ok || !brandBefore.ok) throw new Error("fixture operation failed");

        db.exec("DROP TABLE target_approvals");
        const damagedRead = service.getTargetStudio("growth");
        assert.equal(damagedRead.ok, false);
        if (!damagedRead.ok) assert.equal(damagedRead.code, "conflict");
        const damagedSettings = service.saveSettings("growth", {
          expectedRevision: settingsBefore.settings.revision,
          input: { ...settingsBefore.settings, monthlyBudgetKrw: 111111 },
        });
        assert.equal(damagedSettings.ok, false);
        if (!damagedSettings.ok) assert.equal(damagedSettings.code, "conflict");
        const damagedReset = service.resetWorkspaceConfig("growth", {
          expectedBrandRevision: brandBefore.brandKit.revision,
          expectedSettingsRevision: settingsBefore.settings.revision,
        });
        assert.equal(damagedReset.ok, false);
        if (!damagedReset.ok) assert.equal(damagedReset.code, "conflict");
        const settingsAfterDamage = service.getSettings("growth");
        assert.equal(settingsAfterDamage.ok, true);
        if (settingsAfterDamage.ok) {
          assert.equal(
            settingsAfterDamage.settings.monthlyBudgetKrw,
            settingsBefore.settings.monthlyBudgetKrw,
          );
          assert.equal(settingsAfterDamage.settings.revision, settingsBefore.settings.revision);
        }
        const rawApproved = db
          .prepare("SELECT status, revision FROM review_targets WHERE id = ?")
          .get(created.target.id) as unknown as
          | { readonly status: string; readonly revision: number }
          | undefined;
        assert.equal(rawApproved?.status, "approved");
        assert.equal(rawApproved?.revision, 2);

        db.exec(
          "CREATE TABLE target_approvals (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, target_id TEXT NOT NULL, target_revision INTEGER NOT NULL, binding_sha256 TEXT NOT NULL, status TEXT NOT NULL, revoke_reason TEXT, approved_at TEXT NOT NULL, revoked_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)",
        );
        const incompleteSettings = service.saveSettings("growth", {
          expectedRevision: settingsBefore.settings.revision,
          input: { ...settingsBefore.settings, monthlyBudgetKrw: 222222 },
        });
        assert.equal(incompleteSettings.ok, false);
        if (!incompleteSettings.ok) assert.equal(incompleteSettings.code, "conflict");
        const incompleteReset = service.resetWorkspaceConfig("growth", {
          expectedBrandRevision: brandBefore.brandKit.revision,
          expectedSettingsRevision: settingsBefore.settings.revision,
        });
        assert.equal(incompleteReset.ok, false);
        if (!incompleteReset.ok) assert.equal(incompleteReset.code, "conflict");
      } finally {
        db.close();
      }
    })();
  });

  it("rejects editing a stale draft after a brand change without a silent release on the next read", async () => {
    const fixture = await setup();
    try {
      const draft = createTarget(fixture).target;
      assert.equal(draft.status, "draft");
      assert.equal(draft.scheduledTime, "10:30");
      const brand = fixture.service.getBrandKit("growth");
      assert.equal(brand.ok, true);
      if (!brand.ok) throw new Error("fixture operation failed");
      const savedBrand = fixture.service.saveBrandKit("growth", {
        expectedRevision: brand.brandKit.revision,
        input: {
          name: "Brand Changed",
          accent: "#123456",
          ink: brand.brandKit.ink,
          paper: brand.brandKit.paper,
          tone: brand.brandKit.tone,
          mediaAssets: brand.brandKit.mediaAssets,
        },
      });
      assert.equal(savedBrand.ok, true);
      const afterBrand = assertTargetStudioOk(fixture.service.getTargetStudio("growth"));
      const released = afterBrand.targets.find((target) => target.id === draft.id);
      assert.equal(released?.status, "revoked");
      assert.equal(released?.revokedReason, "changed");
      assert.equal(released?.revision, 2);
      assert.equal(released?.scheduledTime, "10:30");
      assert.equal(released?.approvalId, null);
      assert.ok(released !== undefined);
      if (released === undefined) throw new Error("fixture operation failed");
      const edited = fixture.service.saveTarget("growth", {
        targetId: released.id,
        expectedRevision: released.revision,
        input: targetInput({
          artifactId: fixture.artifactId,
          scheduledDate: "2027-01-02",
          scheduledTime: "11:00",
          title: "Should not silently save stale brand",
        }),
      });
      assert.equal(edited.ok, false);
      if (!edited.ok) assert.equal(edited.code, "conflict");
      const afterRejectedEdit = assertTargetStudioOk(fixture.service.getTargetStudio("growth"));
      const retained = afterRejectedEdit.targets.find((target) => target.id === draft.id);
      assert.equal(retained?.status, "revoked");
      assert.equal(retained?.revokedReason, "changed");
      assert.equal(retained?.revision, 2);
      assert.equal(retained?.scheduledTime, "10:30");
      assert.equal(retained?.title, draft.title);
      assert.equal(retained?.approvalId, null);
      assert.equal(afterRejectedEdit.approvals.length, 0);
      const readAgain = assertTargetStudioOk(fixture.service.getTargetStudio("growth"));
      const retainedAgain = readAgain.targets.find((target) => target.id === draft.id);
      assert.equal(retainedAgain?.revision, 2);
      assert.equal(retainedAgain?.status, "revoked");
      assert.equal(retainedAgain?.scheduledTime, "10:30");
      assert.equal(retainedAgain?.title, draft.title);
    } finally {
      fixture.close();
    }
  });

  it("rejects editing a stale draft directly after brand change with conflict before mutation", async () => {
    const fixture = await setup();
    try {
      const draft = createTarget(fixture).target;
      const brand = fixture.service.getBrandKit("growth");
      assert.equal(brand.ok, true);
      if (!brand.ok) throw new Error("fixture operation failed");
      const savedBrand = fixture.service.saveBrandKit("growth", {
        expectedRevision: brand.brandKit.revision,
        input: {
          name: "Direct Brand Change",
          accent: "#654321",
          ink: brand.brandKit.ink,
          paper: brand.brandKit.paper,
          tone: brand.brandKit.tone,
          mediaAssets: brand.brandKit.mediaAssets,
        },
      });
      assert.equal(savedBrand.ok, true);
      const edited = fixture.service.saveTarget("growth", {
        targetId: draft.id,
        expectedRevision: draft.revision,
        input: targetInput({
          artifactId: fixture.artifactId,
          scheduledDate: "2027-01-02",
          scheduledTime: "11:15",
          title: "Direct stale brand edit",
        }),
      });
      assert.equal(edited.ok, false);
      if (!edited.ok) assert.equal(edited.code, "conflict");
      const raw = fixture.db
        .prepare("SELECT status, revision, scheduled_time, title FROM review_targets WHERE id = ?")
        .get(draft.id) as unknown as
        | {
            readonly status: string;
            readonly revision: number;
            readonly scheduled_time: string;
            readonly title: string;
          }
        | undefined;
      assert.equal(raw?.status, "draft");
      assert.equal(raw?.revision, 1);
      assert.equal(raw?.scheduled_time, "10:30");
      assert.equal(raw?.title, draft.title);
      const afterRead = assertTargetStudioOk(fixture.service.getTargetStudio("growth"));
      const released = afterRead.targets.find((target) => target.id === draft.id);
      assert.equal(released?.status, "revoked");
      assert.equal(released?.revision, 2);
      assert.equal(released?.scheduledTime, "10:30");
      assert.equal(released?.title, draft.title);
    } finally {
      fixture.close();
    }
  });

  it("rejects consecutive approval revisions without an intervening revocation or edit revision", async () => {
    const fixture = await setup();
    try {
      const created = createTarget(fixture).target;
      const firstApproval = fixture.service.approveTarget("growth", {
        targetId: created.id,
        expectedRevision: 1,
        confirmedBindingSha256: created.bindingSha256,
      });
      assert.equal(firstApproval.ok, true);
      if (!firstApproval.ok) throw new Error("fixture operation failed");
      const firstApprovalId = firstApproval.approval?.id;
      assert.ok(firstApprovalId !== undefined);
      if (firstApprovalId === undefined) throw new Error("fixture operation failed");
      const revoked = fixture.service.revokeTarget("growth", {
        targetId: created.id,
        expectedRevision: 2,
      });
      assert.equal(revoked.ok, true);
      if (!revoked.ok) throw new Error("fixture operation failed");
      const secondApproval = fixture.service.approveTarget("growth", {
        targetId: created.id,
        expectedRevision: 3,
        confirmedBindingSha256: created.bindingSha256,
      });
      assert.equal(secondApproval.ok, true, secondApproval.ok ? "" : secondApproval.message);
      if (!secondApproval.ok) throw new Error("fixture operation failed");
      assert.equal(secondApproval.target.revision, 4);
      const valid = assertTargetStudioOk(fixture.service.getTargetStudio("growth"));
      assert.equal(valid.approvals.length, 2);
      assert.deepEqual(
        valid.approvals.map((approval) => `${approval.status}:${approval.targetRevision}`).sort(),
        ["approved:4", "revoked:2"],
      );
      fixture.db
        .prepare("UPDATE target_approvals SET target_revision = 3 WHERE id = ?")
        .run(firstApprovalId);
      const read = fixture.service.getTargetStudio("growth");
      assert.equal(read.ok, false);
      if (!read.ok) assert.equal(read.code, "conflict");
      const create = fixture.service.createTarget("growth", {
        jobId: fixture.jobId,
        expectedJobRevision: fixture.job.job.revision,
        expectedDraftRevision: fixture.job.job.draftRevision,
        expectedBrandRevision: fixture.job.job.brandRevision,
        input: targetInput({
          artifactId: fixture.artifactId,
          scheduledDate: "2027-01-02",
          scheduledTime: "11:00",
        }),
      });
      assert.equal(create.ok, false);
      if (!create.ok) assert.equal(create.code, "conflict");
      const settingsBefore = fixture.service.getSettings("growth");
      assert.equal(settingsBefore.ok, true);
      if (!settingsBefore.ok) throw new Error("fixture operation failed");
      const settingsSave = fixture.service.saveSettings("growth", {
        expectedRevision: settingsBefore.settings.revision,
        input: { ...settingsBefore.settings, monthlyBudgetKrw: 123456 },
      });
      assert.equal(settingsSave.ok, false);
      if (!settingsSave.ok) assert.equal(settingsSave.code, "conflict");
      const settingsAfter = fixture.service.getSettings("growth");
      assert.equal(settingsAfter.ok, true);
      if (settingsAfter.ok) {
        assert.equal(
          settingsAfter.settings.monthlyBudgetKrw,
          settingsBefore.settings.monthlyBudgetKrw,
        );
        assert.equal(settingsAfter.settings.revision, settingsBefore.settings.revision);
      }
      const brandBefore = fixture.service.getBrandKit("growth");
      assert.equal(brandBefore.ok, true);
      if (!brandBefore.ok) throw new Error("fixture operation failed");
      const reset = fixture.service.resetWorkspaceConfig("growth", {
        expectedBrandRevision: brandBefore.brandKit.revision,
        expectedSettingsRevision: settingsBefore.settings.revision,
      });
      assert.equal(reset.ok, false);
      if (!reset.ok) assert.equal(reset.code, "conflict");
    } finally {
      fixture.close();
    }
  });

  it("fails closed on malformed migration 007 index, CHECK constraint and foreign-key action definitions", () => {
    const malformed = [
      {
        name: "malformed unique slot index",
        transform: (statement: string) =>
          statement.includes("review_targets_slot_idx")
            ? "CREATE UNIQUE INDEX review_targets_slot_idx ON review_targets (workspace_id)"
            : statement,
      },
      {
        name: "malformed lowercase timezone check literal",
        transform: (statement: string) =>
          statement.includes("CREATE TABLE review_targets")
            ? statement.replace(
                "scheduled_timezone = 'Asia/Seoul'",
                "scheduled_timezone = 'asia/seoul'",
              )
            : statement,
      },
      {
        name: "malformed widened format check",
        transform: (statement: string) =>
          statement.includes("CREATE TABLE review_targets")
            ? statement.replace(
                "format IN ('9:16', '16:9', '1:1', '4:5')",
                "format IN ('9:16', '16:9', '1:1', '4:5') OR format = 'other'",
              )
            : statement,
      },
      {
        name: "malformed foreign key update action",
        transform: (statement: string) =>
          statement.includes("CREATE TABLE target_approvals")
            ? statement.replace(
                "REFERENCES review_targets(id) ON DELETE RESTRICT",
                "REFERENCES review_targets(id) ON DELETE RESTRICT ON UPDATE CASCADE",
              )
            : statement,
      },
    ];
    for (const testCase of malformed) {
      const db = openStudioDatabase(":memory:");
      try {
        recreateMigration007Schema(db, testCase.transform);
        const service = createStudioService(db, {
          now: () => new Date("2026-12-31T00:00:00.000Z"),
        });
        const settingsBefore = service.getSettings("growth");
        assert.equal(settingsBefore.ok, true, testCase.name);
        if (!settingsBefore.ok) throw new Error("fixture operation failed");
        const brandBefore = service.getBrandKit("growth");
        assert.equal(brandBefore.ok, true, testCase.name);
        if (!brandBefore.ok) throw new Error("fixture operation failed");
        const read = service.getTargetStudio("growth");
        assert.equal(read.ok, false, testCase.name);
        if (!read.ok) assert.equal(read.code, "conflict", testCase.name);
        const saved = service.saveSettings("growth", {
          expectedRevision: settingsBefore.settings.revision,
          input: { ...settingsBefore.settings, monthlyBudgetKrw: 222222 },
        });
        assert.equal(saved.ok, false, testCase.name);
        if (!saved.ok) assert.equal(saved.code, "conflict", testCase.name);
        const reset = service.resetWorkspaceConfig("growth", {
          expectedBrandRevision: brandBefore.brandKit.revision,
          expectedSettingsRevision: settingsBefore.settings.revision,
        });
        assert.equal(reset.ok, false, testCase.name);
        if (!reset.ok) assert.equal(reset.code, "conflict", testCase.name);
        const settingsAfter = service.getSettings("growth");
        assert.equal(settingsAfter.ok, true, testCase.name);
        if (settingsAfter.ok) {
          assert.equal(
            settingsAfter.settings.monthlyBudgetKrw,
            settingsBefore.settings.monthlyBudgetKrw,
            testCase.name,
          );
          assert.equal(
            settingsAfter.settings.revision,
            settingsBefore.settings.revision,
            testCase.name,
          );
        }
      } finally {
        db.close();
      }
    }
  });

  it("validates brand snapshot defaults and supports 60-minute slot alignment", async () => {
    const fixture = await setup();
    try {
      const settings = fixture.service.getSettings("growth");
      assert.equal(settings.ok, true);
      if (!settings.ok) throw new Error("settings missing");
      const saved = fixture.service.saveSettings("growth", {
        expectedRevision: settings.settings.revision,
        input: {
          ...settings.settings,
          scheduleSlotMinutes: 60,
        },
      });
      assert.equal(saved.ok, true);
      const misaligned = fixture.service.createTarget("growth", {
        jobId: fixture.jobId,
        expectedJobRevision: fixture.job.job.revision,
        expectedDraftRevision: fixture.job.job.draftRevision,
        expectedBrandRevision: fixture.job.job.brandRevision,
        input: targetInput({ artifactId: fixture.artifactId, scheduledTime: "10:15" }),
      });
      assert.equal(misaligned.ok, false);
      if (!misaligned.ok) assert.equal(misaligned.code, "invalid");
      const aligned = fixture.service.createTarget("growth", {
        jobId: fixture.jobId,
        expectedJobRevision: fixture.job.job.revision,
        expectedDraftRevision: fixture.job.job.draftRevision,
        expectedBrandRevision: fixture.job.job.brandRevision,
        input: targetInput({ artifactId: fixture.artifactId, scheduledTime: "10:00" }),
      });
      assert.equal(aligned.ok, true);
    } finally {
      fixture.close();
    }
  });
});
