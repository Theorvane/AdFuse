import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { TestContext } from "node:test";
import { describe, it } from "node:test";
import { applyMigrations, openStudioDatabase, STUDIO_MIGRATIONS } from "../server/database.ts";
import { createStudioService, type StudioService } from "../server/studio-service.ts";
import {
  BRAND_TONES,
  COST_ESTIMATE_TTL_MS,
  COST_FREE_PATH_KRW,
  COST_MOCK_LINE_ITEMS,
  COST_MOCK_TOTAL_KRW,
  isBudgetLedgerEntryId,
  isCostApprovalId,
  isCostEstimateId,
} from "../src/studio.ts";

function createTempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "adfuse-cost-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x01, 0x02, 0x03,
]);

interface CostJobFixture {
  readonly jobId: string;
  readonly jobRevision: number;
  readonly draftId: string;
  readonly draftRevision: number;
  readonly brandRevision: number;
}

function setupJob(service: StudioService, workspaceId: "growth" | "launch"): CostJobFixture {
  const source = service.saveSource(workspaceId, {
    input: {
      kind: "app",
      title: `${workspaceId} cost source`,
      content: "Cost approval binds estimates to an exact video render job snapshot.",
    },
  });
  assert.equal(source.ok, true);
  if (!source.ok) throw new Error("source creation failed");
  const created = service.saveDraft(workspaceId, {
    sourceId: source.source.id,
    name: `${workspaceId} cost storyboard`,
  });
  assert.equal(created.ok, true);
  if (!created.ok) throw new Error("draft creation failed");
  const job = service.createVideoJob(workspaceId, {
    draftId: created.draft.id,
    expectedDraftRevision: created.draft.revision,
    expectedBrandRevision: created.draft.brandSnapshot.brandRevision,
    format: "9:16",
    channel: "youtube",
  });
  assert.equal(job.ok, true);
  if (!job.ok) throw new Error("job creation failed");
  return {
    jobId: job.job.id,
    jobRevision: job.job.revision,
    draftId: job.job.draftId,
    draftRevision: job.job.draftRevision,
    brandRevision: job.job.brandRevision,
  };
}

function estimatePayload(job: CostJobFixture) {
  return {
    jobId: job.jobId,
    expectedJobRevision: job.jobRevision,
    expectedDraftRevision: job.draftRevision,
    expectedBrandRevision: job.brandRevision,
  };
}

describe("Phase 6 cost approval and budget ledger persistence", () => {
  it("upgrades a Phase 5 database without losing data, preserves workspace isolation, and survives restart", (t) => {
    const dir = createTempDir(t);
    const dbPath = join(dir, "upgrade.sqlite");
    const priorMigrations = STUDIO_MIGRATIONS.filter(
      (migration) => migration.id !== "006_cost_approval_ledger_schema",
    );
    const legacyDb = new DatabaseSync(dbPath);
    applyMigrations(legacyDb, priorMigrations);
    const legacyService = createStudioService(legacyDb);
    const legacySource = legacyService.saveSource("growth", {
      input: { kind: "manual", title: "Legacy Cost Source", content: "Legacy facts." },
    });
    assert.equal(legacySource.ok, true);
    if (!legacySource.ok) return;
    const legacyDraft = legacyService.saveDraft("growth", {
      sourceId: legacySource.source.id,
      name: "Legacy Cost Draft",
    });
    assert.equal(legacyDraft.ok, true);
    const legacyJob = legacyService.createVideoJob("growth", {
      draftId: legacyDraft.ok ? legacyDraft.draft.id : "",
      expectedDraftRevision: 1,
      expectedBrandRevision: 1,
      format: "9:16",
      channel: "youtube",
    });
    assert.equal(legacyJob.ok, true);
    legacyDb.close();

    const db = openStudioDatabase(dbPath);
    const service = createStudioService(db);
    const growthSources = service.listSources("growth");
    assert.equal(growthSources.ok, true);
    if (growthSources.ok) {
      assert.ok(growthSources.sources.some((source) => source.title === "Legacy Cost Source"));
    }
    const drafts = service.listDrafts("growth");
    assert.equal(drafts.ok, true);
    if (drafts.ok) assert.ok(drafts.drafts.some((draft) => draft.name === "Legacy Cost Draft"));
    const video = service.getVideoStudio("growth");
    assert.equal(video.ok, true);
    if (video.ok) assert.equal(video.jobs.length, 1);

    const growthCost = service.getCostStudio("growth");
    const launchCost = service.getCostStudio("launch");
    assert.equal(growthCost.ok, true);
    assert.equal(launchCost.ok, true);
    if (growthCost.ok && launchCost.ok) {
      assert.deepEqual(growthCost.estimates, []);
      assert.deepEqual(growthCost.approvals, []);
      assert.deepEqual(growthCost.ledger, []);
      assert.deepEqual(growthCost.budget, {
        workspaceId: "growth",
        monthlyBudgetKrw: 300000,
        spentKrw: 0,
        reservedKrw: 0,
        availableKrw: 300000,
        simulatedSpentKrw: 0,
        realSpentKrw: 0,
        currency: "KRW",
      });
      assert.deepEqual(launchCost.budget, {
        workspaceId: "launch",
        monthlyBudgetKrw: 300000,
        spentKrw: 0,
        reservedKrw: 0,
        availableKrw: 300000,
        simulatedSpentKrw: 0,
        realSpentKrw: 0,
        currency: "KRW",
      });
    }
    const migrated = db
      .prepare("SELECT id FROM schema_migrations ORDER BY id")
      .all() as unknown as { readonly id: string }[];
    assert.deepEqual(
      migrated.map((row) => row.id),
      STUDIO_MIGRATIONS.map((migration) => migration.id),
    );

    const job = setupJob(service, "growth");
    const created = service.createCostEstimate("growth", estimatePayload(job));
    assert.equal(created.ok, true);
    if (!created.ok) return;
    const approved = service.approveCostEstimate("growth", {
      estimateId: created.estimate.id,
      expectedRevision: 1,
      executionMode: "simulated",
      confirmedTotalKrw: COST_MOCK_TOTAL_KRW,
    });
    assert.equal(approved.ok, true);
    if (!approved.ok) return;
    assert.equal(approved.ledgerEntry.id.length > 0, true);
    db.close();

    const reopened = openStudioDatabase(dbPath);
    t.after(() => reopened.close());
    const reopenedService = createStudioService(reopened);
    const persisted = reopenedService.getCostStudio("growth");
    assert.equal(persisted.ok, true);
    if (persisted.ok) {
      assert.equal(persisted.estimates.length, 1);
      assert.equal(persisted.estimates[0]?.status, "approved");
      assert.equal(persisted.approvals.length, 1);
      assert.equal(persisted.approvals[0]?.status, "reserved");
      assert.equal(persisted.ledger.length, 1);
      assert.equal(persisted.budget.reservedKrw, COST_MOCK_TOTAL_KRW);
      assert.equal(persisted.budget.availableKrw, 300000 - COST_MOCK_TOTAL_KRW);
    }
    const launchPersisted = reopenedService.getCostStudio("launch");
    assert.equal(launchPersisted.ok, true);
    if (launchPersisted.ok) {
      assert.equal(launchPersisted.estimates.length, 0);
      assert.equal(launchPersisted.approvals.length, 0);
      assert.equal(launchPersisted.ledger.length, 0);
      assert.equal(launchPersisted.budget.reservedKrw, 0);
    }
  });

  it("creates deterministic itemized simulated estimates bound to exact job, draft, and brand snapshots", (t) => {
    const dir = createTempDir(t);
    const db = openStudioDatabase(join(dir, "estimates.sqlite"));
    t.after(() => db.close());
    const start = new Date("2026-12-31T00:00:00.000Z");
    let current = start;
    const service = createStudioService(db, { now: () => new Date(current.getTime()) });
    const job = setupJob(service, "growth");

    for (const payload of [null, [], "bad"]) {
      const result = service.createCostEstimate("growth", payload);
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.code, "invalid");
    }
    const invalidPayloads: unknown[] = [
      {},
      {
        jobId: "not-a-job",
        expectedJobRevision: 1,
        expectedDraftRevision: 1,
        expectedBrandRevision: 1,
      },
      {
        jobId: job.jobId,
        expectedJobRevision: 0,
        expectedDraftRevision: 1,
        expectedBrandRevision: 1,
      },
      {
        jobId: job.jobId,
        expectedJobRevision: 1,
        expectedDraftRevision: -1,
        expectedBrandRevision: 1,
      },
      {
        jobId: job.jobId,
        expectedJobRevision: 1,
        expectedDraftRevision: 1,
        expectedBrandRevision: "1",
      },
    ];
    for (const payload of invalidPayloads) {
      const result = service.createCostEstimate("growth", payload);
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.code, "invalid");
        assert.ok(result.issues && result.issues.length > 0);
      }
    }
    const unknownWorkspace = service.createCostEstimate("other", estimatePayload(job));
    assert.equal(unknownWorkspace.ok, false);
    if (!unknownWorkspace.ok) assert.equal(unknownWorkspace.code, "invalid");

    const staleJob = service.createCostEstimate("growth", {
      ...estimatePayload(job),
      expectedJobRevision: 2,
    });
    assert.equal(staleJob.ok, false);
    if (!staleJob.ok) assert.equal(staleJob.code, "conflict");
    const staleDraft = service.createCostEstimate("growth", {
      ...estimatePayload(job),
      expectedDraftRevision: 2,
    });
    assert.equal(staleDraft.ok, false);
    if (!staleDraft.ok) assert.equal(staleDraft.code, "conflict");
    const staleBrand = service.createCostEstimate("growth", {
      ...estimatePayload(job),
      expectedBrandRevision: 2,
    });
    assert.equal(staleBrand.ok, false);
    if (!staleBrand.ok) assert.equal(staleBrand.code, "conflict");
    const crossWorkspace = service.createCostEstimate("launch", estimatePayload(job));
    assert.equal(crossWorkspace.ok, false);
    if (!crossWorkspace.ok) assert.equal(crossWorkspace.code, "conflict");

    const created = service.createCostEstimate("growth", estimatePayload(job));
    assert.equal(created.ok, true);
    if (!created.ok) return;
    assert.equal(isCostEstimateId(created.estimate.id), true);
    assert.equal(created.estimate.workspaceId, "growth");
    assert.equal(created.estimate.jobId, job.jobId);
    assert.equal(created.estimate.jobRevision, job.jobRevision);
    assert.equal(created.estimate.draftId, job.draftId);
    assert.equal(created.estimate.draftRevision, job.draftRevision);
    assert.equal(created.estimate.brandRevision, job.brandRevision);
    assert.match(created.estimate.bindingSha256, /^[0-9a-f]{64}$/);
    assert.equal(created.estimate.executionMode, "simulated");
    assert.deepEqual(created.estimate.items, COST_MOCK_LINE_ITEMS);
    assert.equal(created.estimate.items.length, 3);
    assert.deepEqual(
      created.estimate.items.map((item) => [item.kind, item.amountKrw]),
      [
        ["video", 18000],
        ["speech", 6000],
        ["keyframes", 5000],
      ],
    );
    assert.equal(created.estimate.totalKrw, 29000);
    assert.equal(created.estimate.totalKrw, COST_MOCK_TOTAL_KRW);
    assert.equal(created.estimate.freePathKrw, COST_FREE_PATH_KRW);
    assert.equal(created.estimate.status, "pending");
    assert.equal(created.estimate.approvalId, null);
    assert.equal(created.estimate.revision, 1);
    assert.equal(created.estimate.createdAt, start.toISOString());
    assert.equal(
      created.estimate.expiresAt,
      new Date(start.getTime() + COST_ESTIMATE_TTL_MS).toISOString(),
    );
    assert.equal(created.estimates.length, 1);
    assert.equal(created.estimates[0]?.id, created.estimate.id);

    current = new Date(start.getTime() + 1000);
    const second = service.createCostEstimate("growth", estimatePayload(job));
    assert.equal(second.ok, true);
    if (!second.ok) return;
    assert.notEqual(second.estimate.id, created.estimate.id);
    assert.equal(second.estimate.createdAt, current.toISOString());
    assert.equal(second.estimates.length, 2);
    const launch = service.getCostStudio("launch");
    assert.equal(launch.ok, true);
    if (launch.ok) assert.equal(launch.estimates.length, 0);
  });

  it("reserves, consumes once, and releases simulated budget atomically with duplicate and conflict rejection", (t) => {
    const dir = createTempDir(t);
    const db = openStudioDatabase(join(dir, "ledger.sqlite"));
    t.after(() => db.close());
    const start = new Date("2026-12-31T01:00:00.000Z");
    interface ClockState {
      current: Date;
    }
    const clock: ClockState = { current: start };
    const service = createStudioService(db, { now: () => new Date(clock.current.getTime()) });
    const job = setupJob(service, "growth");

    const created = service.createCostEstimate("growth", estimatePayload(job));
    assert.equal(created.ok, true);
    if (!created.ok) return;
    const estimate = created.estimate;
    const badApprovalPayloads: unknown[] = [
      {},
      {
        estimateId: "bad",
        expectedRevision: 1,
        executionMode: "simulated",
        confirmedTotalKrw: 29000,
      },
      {
        estimateId: estimate.id,
        expectedRevision: 0,
        executionMode: "simulated",
        confirmedTotalKrw: 29000,
      },
      {
        estimateId: estimate.id,
        expectedRevision: 1,
        executionMode: "real",
        confirmedTotalKrw: 29000,
      },
      {
        estimateId: estimate.id,
        expectedRevision: 1,
        executionMode: "simulated",
        confirmedTotalKrw: -1,
      },
    ];
    for (const payload of badApprovalPayloads) {
      const invalid = service.approveCostEstimate("growth", payload);
      assert.equal(invalid.ok, false);
      if (!invalid.ok) assert.equal(invalid.code, "invalid");
    }
    const mismatch = service.approveCostEstimate("growth", {
      estimateId: estimate.id,
      expectedRevision: estimate.revision,
      executionMode: "simulated",
      confirmedTotalKrw: 28000,
    });
    assert.equal(mismatch.ok, false);
    if (!mismatch.ok) assert.equal(mismatch.code, "invalid");
    const staleApprove = service.approveCostEstimate("growth", {
      estimateId: estimate.id,
      expectedRevision: 2,
      executionMode: "simulated",
      confirmedTotalKrw: estimate.totalKrw,
    });
    assert.equal(staleApprove.ok, false);
    if (!staleApprove.ok) assert.equal(staleApprove.code, "conflict");
    const crossApprove = service.approveCostEstimate("launch", {
      estimateId: estimate.id,
      expectedRevision: 1,
      executionMode: "simulated",
      confirmedTotalKrw: estimate.totalKrw,
    });
    assert.equal(crossApprove.ok, false);
    if (!crossApprove.ok) assert.equal(crossApprove.code, "conflict");

    clock.current = new Date(start.getTime() + 60_000);
    const approved = service.approveCostEstimate("growth", {
      estimateId: estimate.id,
      expectedRevision: 1,
      executionMode: "simulated",
      confirmedTotalKrw: estimate.totalKrw,
    });
    assert.equal(approved.ok, true);
    if (!approved.ok) return;
    assert.equal(isCostApprovalId(approved.approval.id), true);
    assert.equal(isBudgetLedgerEntryId(approved.ledgerEntry.id), true);
    assert.equal(approved.approval.estimateId, estimate.id);
    assert.equal(approved.approval.workspaceId, "growth");
    assert.equal(approved.approval.status, "reserved");
    assert.equal(approved.approval.revision, 1);
    assert.equal(approved.approval.amountKrw, 29000);
    assert.equal(approved.approval.spendKind, "simulated");
    assert.equal(approved.approval.executionMode, "simulated");
    assert.equal(approved.approval.settledAt, null);
    assert.equal(approved.approval.bindingSha256, estimate.bindingSha256);
    assert.equal(approved.estimate.status, "approved");
    assert.equal(approved.estimate.approvalId, approved.approval.id);
    assert.equal(approved.estimate.revision, 2);
    assert.equal(approved.ledgerEntry.entryType, "reserve");
    assert.equal(approved.ledgerEntry.amountKrw, 29000);
    assert.equal(approved.ledgerEntry.spendKind, "simulated");
    assert.deepEqual(approved.budget, {
      workspaceId: "growth",
      monthlyBudgetKrw: 300000,
      spentKrw: 0,
      reservedKrw: 29000,
      availableKrw: 271000,
      simulatedSpentKrw: 0,
      realSpentKrw: 0,
      currency: "KRW",
    });
    assert.equal(approved.approvals.length, 1);
    assert.equal(approved.ledger.length, 1);

    const duplicateApprove = service.approveCostEstimate("growth", {
      estimateId: estimate.id,
      expectedRevision: 2,
      executionMode: "simulated",
      confirmedTotalKrw: estimate.totalKrw,
    });
    assert.equal(duplicateApprove.ok, false);
    if (!duplicateApprove.ok) assert.equal(duplicateApprove.code, "conflict");

    const badConsumePayloads: unknown[] = [
      {},
      { approvalId: "bad", expectedRevision: 1, executionMode: "simulated" },
      { approvalId: approved.approval.id, expectedRevision: 0, executionMode: "simulated" },
      { approvalId: approved.approval.id, expectedRevision: 1, executionMode: "real" },
    ];
    for (const payload of badConsumePayloads) {
      const invalid = service.consumeCostApproval("growth", payload);
      assert.equal(invalid.ok, false);
      if (!invalid.ok) assert.equal(invalid.code, "invalid");
    }
    const crossConsume = service.consumeCostApproval("launch", {
      approvalId: approved.approval.id,
      expectedRevision: 1,
      executionMode: "simulated",
    });
    assert.equal(crossConsume.ok, false);
    if (!crossConsume.ok) assert.equal(crossConsume.code, "conflict");
    const staleConsume = service.consumeCostApproval("growth", {
      approvalId: approved.approval.id,
      expectedRevision: 2,
      executionMode: "simulated",
    });
    assert.equal(staleConsume.ok, false);
    if (!staleConsume.ok) assert.equal(staleConsume.code, "conflict");

    const consumed = service.consumeCostApproval("growth", {
      approvalId: approved.approval.id,
      expectedRevision: 1,
      executionMode: "simulated",
    });
    assert.equal(consumed.ok, true);
    if (!consumed.ok) return;
    assert.equal(consumed.approval.status, "consumed");
    assert.equal(consumed.approval.revision, 2);
    assert.equal(consumed.approval.settledAt, clock.current.toISOString());
    assert.equal(consumed.estimate.status, "consumed");
    assert.equal(consumed.estimate.approvalId, approved.approval.id);
    assert.equal(consumed.ledgerEntry.entryType, "consume");
    assert.equal(consumed.ledgerEntry.amountKrw, 29000);
    assert.equal(consumed.ledgerEntry.spendKind, "simulated");
    assert.equal(consumed.ledger.length, 2);
    assert.deepEqual(consumed.budget, {
      workspaceId: "growth",
      monthlyBudgetKrw: 300000,
      spentKrw: 29000,
      reservedKrw: 0,
      availableKrw: 271000,
      simulatedSpentKrw: 29000,
      realSpentKrw: 0,
      currency: "KRW",
    });
    const duplicateConsume = service.consumeCostApproval("growth", {
      approvalId: approved.approval.id,
      expectedRevision: 2,
      executionMode: "simulated",
    });
    assert.equal(duplicateConsume.ok, false);
    if (!duplicateConsume.ok) assert.equal(duplicateConsume.code, "conflict");
    const releaseConsumed = service.releaseCostApproval("growth", {
      approvalId: approved.approval.id,
      expectedRevision: 2,
    });
    assert.equal(releaseConsumed.ok, false);
    if (!releaseConsumed.ok) assert.equal(releaseConsumed.code, "conflict");
    const afterDuplicates = service.getCostStudio("growth");
    assert.equal(afterDuplicates.ok, true);
    if (afterDuplicates.ok) {
      assert.equal(afterDuplicates.ledger.length, 2);
      assert.equal(afterDuplicates.budget.spentKrw, 29000);
    }

    // Release returns the reservation and supports declined/released dispositions.
    const secondEstimate = service.createCostEstimate("growth", estimatePayload(job));
    assert.equal(secondEstimate.ok, true);
    if (!secondEstimate.ok) return;
    const secondApprove = service.approveCostEstimate("growth", {
      estimateId: secondEstimate.estimate.id,
      expectedRevision: 1,
      executionMode: "simulated",
      confirmedTotalKrw: 29000,
    });
    assert.equal(secondApprove.ok, true);
    if (!secondApprove.ok) return;
    assert.equal(secondApprove.budget.reservedKrw, 29000);
    const invalidRelease = service.releaseCostApproval("growth", {
      approvalId: secondApprove.approval.id,
      expectedRevision: 1,
      disposition: "cancelled",
    });
    assert.equal(invalidRelease.ok, false);
    if (!invalidRelease.ok) assert.equal(invalidRelease.code, "invalid");
    const released = service.releaseCostApproval("growth", {
      approvalId: secondApprove.approval.id,
      expectedRevision: 1,
      disposition: "declined",
    });
    assert.equal(released.ok, true);
    if (!released.ok) return;
    assert.equal(released.approval.status, "declined");
    assert.equal(released.approval.settledAt, clock.current.toISOString());
    assert.equal(released.estimate.status, "declined");
    assert.equal(released.ledgerEntry.entryType, "release");
    assert.equal(released.ledgerEntry.note, "declined");
    assert.equal(released.budget.reservedKrw, 0);
    assert.equal(released.budget.availableKrw, 271000);
    assert.equal(released.ledger.length, 4);
    const duplicateRelease = service.releaseCostApproval("growth", {
      approvalId: secondApprove.approval.id,
      expectedRevision: 2,
      disposition: "declined",
    });
    assert.equal(duplicateRelease.ok, false);
    if (!duplicateRelease.ok) assert.equal(duplicateRelease.code, "conflict");
    const consumeDeclined = service.consumeCostApproval("growth", {
      approvalId: secondApprove.approval.id,
      expectedRevision: 2,
      executionMode: "simulated",
    });
    assert.equal(consumeDeclined.ok, false);
    if (!consumeDeclined.ok) assert.equal(consumeDeclined.code, "conflict");

    const thirdEstimate = service.createCostEstimate("growth", estimatePayload(job));
    assert.equal(thirdEstimate.ok, true);
    if (!thirdEstimate.ok) return;
    const thirdApprove = service.approveCostEstimate("growth", {
      estimateId: thirdEstimate.estimate.id,
      expectedRevision: 1,
      executionMode: "simulated",
      confirmedTotalKrw: 29000,
    });
    assert.equal(thirdApprove.ok, true);
    if (!thirdApprove.ok) return;
    const defaultRelease = service.releaseCostApproval("growth", {
      approvalId: thirdApprove.approval.id,
      expectedRevision: 1,
    });
    assert.equal(defaultRelease.ok, true);
    if (!defaultRelease.ok) return;
    assert.equal(defaultRelease.approval.status, "released");
    assert.equal(defaultRelease.estimate.status, "released");
    assert.equal(defaultRelease.ledgerEntry.note, "released");
    assert.equal(defaultRelease.budget.reservedKrw, 0);
    assert.equal(defaultRelease.budget.spentKrw, 29000);
  });

  it("rejects approvals when available budget is insufficient and keeps pending estimates unledgered", (t) => {
    const dir = createTempDir(t);
    const db = openStudioDatabase(join(dir, "budget.sqlite"));
    t.after(() => db.close());
    const service = createStudioService(db);
    const job = setupJob(service, "growth");

    const settings = service.getSettings("growth");
    assert.equal(settings.ok, true);
    if (!settings.ok) return;
    const lowered = service.saveSettings("growth", {
      expectedRevision: settings.settings.revision,
      input: {
        defaultFormats: settings.settings.defaultFormats,
        scheduleTimezone: "Asia/Seoul",
        scheduleSlotMinutes: settings.settings.scheduleSlotMinutes,
        connections: settings.settings.connections,
        monthlyBudgetKrw: 20000,
        externalHosting: false,
      },
    });
    assert.equal(lowered.ok, true);
    if (!lowered.ok) return;

    const estimate = service.createCostEstimate("growth", estimatePayload(job));
    assert.equal(estimate.ok, true);
    if (!estimate.ok) return;
    const insufficient = service.approveCostEstimate("growth", {
      estimateId: estimate.estimate.id,
      expectedRevision: 1,
      executionMode: "simulated",
      confirmedTotalKrw: 29000,
    });
    assert.equal(insufficient.ok, false);
    if (!insufficient.ok) assert.equal(insufficient.code, "conflict");
    const afterInsufficient = service.getCostStudio("growth");
    assert.equal(afterInsufficient.ok, true);
    if (afterInsufficient.ok) {
      assert.equal(afterInsufficient.estimates[0]?.status, "pending");
      assert.equal(afterInsufficient.estimates[0]?.revision, 1);
      assert.equal(afterInsufficient.approvals.length, 0);
      assert.equal(afterInsufficient.ledger.length, 0);
      assert.equal(afterInsufficient.budget.reservedKrw, 0);
      assert.equal(afterInsufficient.budget.availableKrw, 20000);
    }

    const raised = service.saveSettings("growth", {
      expectedRevision: lowered.settings.revision,
      input: {
        defaultFormats: lowered.settings.defaultFormats,
        scheduleTimezone: "Asia/Seoul",
        scheduleSlotMinutes: lowered.settings.scheduleSlotMinutes,
        connections: lowered.settings.connections,
        monthlyBudgetKrw: 29000,
        externalHosting: false,
      },
    });
    assert.equal(raised.ok, true);
    if (!raised.ok) return;
    const approved = service.approveCostEstimate("growth", {
      estimateId: estimate.estimate.id,
      expectedRevision: 1,
      executionMode: "simulated",
      confirmedTotalKrw: 29000,
    });
    assert.equal(approved.ok, true);
    if (!approved.ok) return;
    assert.equal(approved.budget.availableKrw, 0);

    const second = service.createCostEstimate("growth", estimatePayload(job));
    assert.equal(second.ok, true);
    if (!second.ok) return;
    const exhausted = service.approveCostEstimate("growth", {
      estimateId: second.estimate.id,
      expectedRevision: 1,
      executionMode: "simulated",
      confirmedTotalKrw: 29000,
    });
    assert.equal(exhausted.ok, false);
    if (!exhausted.ok) assert.equal(exhausted.code, "conflict");

    const released = service.releaseCostApproval("growth", {
      approvalId: approved.approval.id,
      expectedRevision: 1,
    });
    assert.equal(released.ok, true);
    const secondApproved = service.approveCostEstimate("growth", {
      estimateId: second.estimate.id,
      expectedRevision: 1,
      executionMode: "simulated",
      confirmedTotalKrw: 29000,
    });
    assert.equal(secondApproved.ok, true);
    if (secondApproved.ok) assert.equal(secondApproved.budget.availableKrw, 0);

    const zeroed = service.saveSettings("growth", {
      expectedRevision: raised.settings.revision,
      input: {
        defaultFormats: raised.settings.defaultFormats,
        scheduleTimezone: "Asia/Seoul",
        scheduleSlotMinutes: raised.settings.scheduleSlotMinutes,
        connections: raised.settings.connections,
        monthlyBudgetKrw: 0,
        externalHosting: false,
      },
    });
    assert.equal(zeroed.ok, true);
    const summary = service.getCostStudio("growth");
    assert.equal(summary.ok, true);
    if (summary.ok) {
      assert.equal(summary.budget.monthlyBudgetKrw, 0);
      assert.equal(summary.budget.reservedKrw, 29000);
      assert.equal(summary.budget.availableKrw, 0);
    }
    const launch = service.getCostStudio("launch");
    assert.equal(launch.ok, true);
    if (launch.ok) assert.equal(launch.budget.monthlyBudgetKrw, 300000);
  });

  it("expires stale estimates and invalidates approvals atomically on expiry or snapshot changes", (t) => {
    const dir = createTempDir(t);
    const db = openStudioDatabase(join(dir, "expiry.sqlite"));
    t.after(() => db.close());
    const start = new Date("2026-12-31T02:00:00.000Z");
    const clock: { current: Date } = { current: start };
    const service = createStudioService(db, { now: () => new Date(clock.current.getTime()) });
    const job = setupJob(service, "growth");

    // Pending estimate expires after 15 minutes without any ledger row.
    const pendingEstimate = service.createCostEstimate("growth", estimatePayload(job));
    assert.equal(pendingEstimate.ok, true);
    if (!pendingEstimate.ok) return;
    clock.current = new Date(start.getTime() + COST_ESTIMATE_TTL_MS + 1);
    const expiredPending = service.getCostStudio("growth");
    assert.equal(expiredPending.ok, true);
    if (expiredPending.ok) {
      const expired = expiredPending.estimates.find(
        (estimate) => estimate.id === pendingEstimate.estimate.id,
      );
      assert.equal(expired?.status, "expired");
      assert.equal(expired?.approvalId, null);
      assert.equal(expired?.revision, 2);
      assert.equal(expiredPending.ledger.length, 0);
      assert.equal(expiredPending.budget.reservedKrw, 0);
    }
    const approveExpired = service.approveCostEstimate("growth", {
      estimateId: pendingEstimate.estimate.id,
      expectedRevision: 2,
      executionMode: "simulated",
      confirmedTotalKrw: 29000,
    });
    assert.equal(approveExpired.ok, false);
    if (!approveExpired.ok) assert.equal(approveExpired.code, "conflict");

    // Approved reservation expires and releases atomically.
    clock.current = new Date(start.getTime() + 2 * COST_ESTIMATE_TTL_MS);
    const approvedEstimate = service.createCostEstimate("growth", estimatePayload(job));
    assert.equal(approvedEstimate.ok, true);
    if (!approvedEstimate.ok) return;
    const approved = service.approveCostEstimate("growth", {
      estimateId: approvedEstimate.estimate.id,
      expectedRevision: 1,
      executionMode: "simulated",
      confirmedTotalKrw: 29000,
    });
    assert.equal(approved.ok, true);
    if (!approved.ok) return;
    assert.equal(approved.budget.reservedKrw, 29000);
    clock.current = new Date(new Date(approvedEstimate.estimate.expiresAt).getTime() + 1);
    const consumeAfterExpiry = service.consumeCostApproval("growth", {
      approvalId: approved.approval.id,
      expectedRevision: 1,
      executionMode: "simulated",
    });
    assert.equal(consumeAfterExpiry.ok, false);
    if (!consumeAfterExpiry.ok) assert.equal(consumeAfterExpiry.code, "conflict");
    const afterExpiry = service.getCostStudio("growth");
    assert.equal(afterExpiry.ok, true);
    if (afterExpiry.ok) {
      assert.equal(
        afterExpiry.estimates.find((e) => e.id === approvedEstimate.estimate.id)?.status,
        "expired",
      );
      assert.equal(
        afterExpiry.approvals.find((a) => a.id === approved.approval.id)?.status,
        "expired",
      );
      assert.equal(
        afterExpiry.ledger.filter((entry) => entry.approvalId === approved.approval.id).length,
        2,
      );
      const release = afterExpiry.ledger.find(
        (entry) => entry.approvalId === approved.approval.id && entry.entryType === "release",
      );
      assert.equal(release?.note, "expired");
      assert.equal(afterExpiry.budget.reservedKrw, 0);
      assert.equal(afterExpiry.budget.availableKrw, 300000);
    }

    // Draft edits invalidate pending and reserved estimates and release reservations.
    clock.current = new Date(start.getTime() + 3 * COST_ESTIMATE_TTL_MS);
    const draftEditEstimate = service.createCostEstimate("growth", estimatePayload(job));
    assert.equal(draftEditEstimate.ok, true);
    if (!draftEditEstimate.ok) return;
    const draftEditApproval = service.approveCostEstimate("growth", {
      estimateId: draftEditEstimate.estimate.id,
      expectedRevision: 1,
      executionMode: "simulated",
      confirmedTotalKrw: 29000,
    });
    assert.equal(draftEditApproval.ok, true);
    if (!draftEditApproval.ok) return;
    const draft = service.listDrafts("growth");
    assert.equal(draft.ok, true);
    if (!draft.ok) return;
    const targetDraft = draft.drafts.find((item) => item.id === job.draftId);
    assert.ok(targetDraft);
    const draftSaved = service.saveDraft("growth", {
      draftId: job.draftId,
      expectedRevision: 1,
      input: {
        name: "Edited cost storyboard",
        tone: BRAND_TONES[0],
        scenes: targetDraft?.scenes ?? [],
        channelCopies: targetDraft?.channelCopies,
        captionsEnabled: true,
      },
    });
    assert.equal(draftSaved.ok, true);
    const afterDraftEdit = service.getCostStudio("growth");
    assert.equal(afterDraftEdit.ok, true);
    if (afterDraftEdit.ok) {
      assert.equal(
        afterDraftEdit.estimates.find((e) => e.id === draftEditEstimate.estimate.id)?.status,
        "invalidated",
      );
      assert.equal(
        afterDraftEdit.approvals.find((a) => a.id === draftEditApproval.approval.id)?.status,
        "invalidated",
      );
      assert.equal(
        afterDraftEdit.ledger.find(
          (entry) =>
            entry.approvalId === draftEditApproval.approval.id && entry.entryType === "release",
        )?.note,
        "invalidated",
      );
      assert.equal(afterDraftEdit.budget.reservedKrw, 0);
      assert.equal(afterDraftEdit.budget.availableKrw, 300000);
    }
    const consumeInvalidated = service.consumeCostApproval("growth", {
      approvalId: draftEditApproval.approval.id,
      expectedRevision: 1,
      executionMode: "simulated",
    });
    assert.equal(consumeInvalidated.ok, false);
    if (!consumeInvalidated.ok) assert.equal(consumeInvalidated.code, "conflict");
  });

  it("invalidates approvals when brand or job revisions change", (t) => {
    const dir = createTempDir(t);
    const db = openStudioDatabase(join(dir, "snapshot.sqlite"));
    t.after(() => db.close());
    const service = createStudioService(db);
    const job = setupJob(service, "growth");

    const first = service.createCostEstimate("growth", estimatePayload(job));
    assert.equal(first.ok, true);
    if (!first.ok) return;
    const firstApproved = service.approveCostEstimate("growth", {
      estimateId: first.estimate.id,
      expectedRevision: 1,
      executionMode: "simulated",
      confirmedTotalKrw: 29000,
    });
    assert.equal(firstApproved.ok, true);
    if (!firstApproved.ok) return;
    const brand = service.getBrandKit("growth");
    assert.equal(brand.ok, true);
    if (!brand.ok) return;
    const brandUpdated = service.saveBrandKit("growth", {
      expectedRevision: brand.brandKit.revision,
      input: {
        name: "Cost Brand Edit",
        accent: "#2468AC",
        ink: brand.brandKit.ink,
        paper: brand.brandKit.paper,
        tone: brand.brandKit.tone,
        mediaAssets: brand.brandKit.mediaAssets,
      },
    });
    assert.equal(brandUpdated.ok, true);
    const afterBrand = service.getCostStudio("growth");
    assert.equal(afterBrand.ok, true);
    if (afterBrand.ok) {
      assert.equal(
        afterBrand.estimates.find((e) => e.id === first.estimate.id)?.status,
        "invalidated",
      );
      assert.equal(afterBrand.budget.reservedKrw, 0);
    }
    const newBrand = service.getBrandKit("growth");
    assert.equal(newBrand.ok, true);
    if (!newBrand.ok) return;
    const reapply = service.saveDraft("growth", {
      draftId: job.draftId,
      expectedRevision: 1,
      reapplyBrand: true,
    });
    assert.equal(reapply.ok, true);
    if (!reapply.ok) return;
    const brandJob = service.createVideoJob("growth", {
      draftId: reapply.draft.id,
      expectedDraftRevision: reapply.draft.revision,
      expectedBrandRevision: newBrand.brandKit.revision,
      format: "16:9",
      channel: "instagram",
    });
    assert.equal(brandJob.ok, true);
    if (!brandJob.ok) return;
    const brandJobFixture: CostJobFixture = {
      jobId: brandJob.job.id,
      jobRevision: brandJob.job.revision,
      draftId: brandJob.job.draftId,
      draftRevision: brandJob.job.draftRevision,
      brandRevision: brandJob.job.brandRevision,
    };
    const second = service.createCostEstimate("growth", estimatePayload(brandJobFixture));
    assert.equal(second.ok, true);
    if (!second.ok) return;
    const secondApproved = service.approveCostEstimate("growth", {
      estimateId: second.estimate.id,
      expectedRevision: 1,
      executionMode: "simulated",
      confirmedTotalKrw: 29000,
    });
    assert.equal(secondApproved.ok, true);
    if (!secondApproved.ok) return;

    const artifact = service.saveVideoArtifact("growth", {
      jobId: brandJobFixture.jobId,
      expectedJobRevision: 1,
      kind: "preview-frame",
      filename: "preview-cost.png",
      mimeType: "image/png",
      bytesBase64: PNG_BYTES.toString("base64"),
    });
    assert.equal(artifact.ok, true);
    if (!artifact.ok) return;
    assert.equal(artifact.job.revision, 2);
    const afterJobChange = service.getCostStudio("growth");
    assert.equal(afterJobChange.ok, true);
    if (afterJobChange.ok) {
      assert.equal(
        afterJobChange.estimates.find((e) => e.id === second.estimate.id)?.status,
        "invalidated",
      );
      assert.equal(
        afterJobChange.approvals.find((a) => a.id === secondApproved.approval.id)?.status,
        "invalidated",
      );
      assert.equal(afterJobChange.budget.reservedKrw, 0);
    }
  });
});
