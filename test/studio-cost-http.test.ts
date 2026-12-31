import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { describe, it } from "node:test";
import { openStudioDatabase } from "../server/database.ts";
import { createStudioHttpServer } from "../server/http.ts";
import { createStudioService } from "../server/studio-service.ts";
import type {
  CostApprovalActionResponse,
  CostEstimateResponse,
  CostStudioData,
  CreateStoryboardDraftResponse,
  CreateVideoRenderJobResponse,
  StudioErrorResponse,
} from "../src/studio.ts";
import { COST_MOCK_TOTAL_KRW, isCostApprovalId, isCostEstimateId } from "../src/studio.ts";

function createTempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "adfuse-cost-http-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

interface RunningServer {
  readonly origin: string;
  readonly db: ReturnType<typeof openStudioDatabase>;
}

async function startServer(
  t: TestContext,
  dbPath: string,
  now?: () => Date,
): Promise<RunningServer> {
  const db = openStudioDatabase(dbPath);
  const service = createStudioService(db, now ? { now } : {});
  const server = createStudioHttpServer({ service });
  const { origin } = await server.listen(0);
  let closed = false;
  const stop = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    try {
      await server.close();
    } finally {
      db.close();
    }
  };
  t.after(stop);
  return { origin, db };
}

async function postJson<T>(
  url: string,
  origin: string,
  body: unknown,
  expectedStatus: number,
): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify(body),
  });
  assert.equal(response.status, expectedStatus, await response.clone().text());
  return (await response.json()) as T;
}

describe("local cost approval and budget ledger HTTP transport", () => {
  for (const scenario of ["expiry", "invalidation", "mixed invalidation", "damaged settlement"]) {
    it(`returns 409 without partial or duplicate settlement on ${scenario}`, async (t) => {
      let time = Date.parse("2026-12-01T00:00:00.000Z");
      const { db, origin } = await startServer(
        t,
        join(createTempDir(t), "sweep.sqlite"),
        () => new Date(time),
      );
      const base = `${origin}/api/workspaces/growth`;
      const { draft } = await postJson<CreateStoryboardDraftResponse>(
        `${base}/drafts`,
        origin,
        { sourceId: "seed-growth-manual", name: "Sweep" },
        201,
      );
      const { job } = await postJson<CreateVideoRenderJobResponse>(
        `${base}/video/jobs`,
        origin,
        {
          draftId: draft.id,
          expectedDraftRevision: 1,
          expectedBrandRevision: 1,
          format: "9:16",
          channel: "youtube",
        },
        201,
      );
      async function reserve() {
        const { estimate } = await postJson<CostEstimateResponse>(
          `${base}/cost/estimates`,
          origin,
          {
            jobId: job.id,
            expectedJobRevision: 1,
            expectedDraftRevision: 1,
            expectedBrandRevision: 1,
          },
          201,
        );
        return postJson<CostApprovalActionResponse>(
          `${base}/cost/approvals`,
          origin,
          {
            estimateId: estimate.id,
            expectedRevision: 1,
            executionMode: "simulated",
            confirmedTotalKrw: estimate.totalKrw,
          },
          200,
        );
      }
      const first = await reserve();
      time += 1000;
      if (scenario === "mixed invalidation") {
        await reserve();
        db.prepare("UPDATE budget_ledger_entries SET amount_krw = 1 WHERE id = ?").run(
          first.ledgerEntry.id,
        );
      } else if (scenario === "damaged settlement") {
        await postJson(
          `${base}/cost/consumptions`,
          origin,
          {
            approvalId: first.approval.id,
            expectedRevision: 1,
            executionMode: "simulated",
          },
          200,
        );
        await reserve();
        db.exec("UPDATE budget_ledger_entries SET amount_krw = 1 WHERE entry_type = 'consume'");
      } else {
        db.prepare(`INSERT INTO budget_ledger_entries
          SELECT 'led_11111111-1111-4111-8111-111111111111', workspace_id, estimate_id,
                 approval_id, job_id, 'consume', spend_kind, amount_krw, NULL, created_at
          FROM budget_ledger_entries WHERE id = ?`).run(first.ledgerEntry.id);
      }
      if (scenario === "expiry") time += 16 * 60_000;
      else db.exec("UPDATE brand_kits SET revision = revision + 1 WHERE workspace_id = 'growth'");
      const snapshot = () => [
        db.prepare("SELECT * FROM cost_estimates ORDER BY id").all(),
        db.prepare("SELECT * FROM cost_approvals ORDER BY id").all(),
        db.prepare("SELECT * FROM budget_ledger_entries ORDER BY id").all(),
      ];
      const before = snapshot();
      for (let attempt = 0; attempt < 2; attempt++) {
        const response = await fetch(`${base}/cost`);
        assert.equal(response.status, 409);
        assert.equal(((await response.json()) as StudioErrorResponse).error.code, "conflict");
        assert.deepEqual(snapshot(), before);
      }
    });
  }

  it("serves estimate, approval, consumption, and release endpoints with validation, conflicts, and isolation", async (t) => {
    const dir = createTempDir(t);
    const server = await startServer(t, join(dir, "cost-http.sqlite"));
    const costUrl = (workspaceId: string) => `${server.origin}/api/workspaces/${workspaceId}/cost`;

    const growthCost = await fetch(costUrl("growth"));
    assert.equal(growthCost.status, 200);
    const initial = (await growthCost.json()) as CostStudioData;
    assert.deepEqual(initial.estimates, []);
    assert.deepEqual(initial.approvals, []);
    assert.deepEqual(initial.ledger, []);
    assert.equal(initial.budget.workspaceId, "growth");
    assert.match(initial.budget.month, /^\d{4}-(0[1-9]|1[0-2])$/);
    assert.equal(initial.budget.monthlyBudgetKrw, 300000);
    assert.equal(initial.budget.availableKrw, 300000);

    const launchCost = await fetch(`${server.origin}/studio/api/workspaces/launch/cost`);
    assert.equal(launchCost.status, 200);
    const launchInitial = (await launchCost.json()) as CostStudioData;
    assert.equal(launchInitial.budget.workspaceId, "launch");
    assert.equal(launchInitial.budget.monthlyBudgetKrw, 300000);
    assert.deepEqual(launchInitial.estimates, []);

    const draftResponse = await postJson<CreateStoryboardDraftResponse>(
      `${server.origin}/api/workspaces/growth/drafts`,
      server.origin,
      { sourceId: "seed-growth-manual", name: "HTTP Cost Draft" },
      201,
    );
    const jobResponse = await postJson<CreateVideoRenderJobResponse>(
      `${server.origin}/api/workspaces/growth/video/jobs`,
      server.origin,
      {
        draftId: draftResponse.draft.id,
        expectedDraftRevision: 1,
        expectedBrandRevision: 1,
        format: "9:16",
        channel: "youtube",
      },
      201,
    );
    const estimateBody = {
      jobId: jobResponse.job.id,
      expectedJobRevision: 1,
      expectedDraftRevision: 1,
      expectedBrandRevision: 1,
    };

    const wrongMethod = await fetch(`${costUrl("growth")}/estimates`, {
      method: "GET",
      headers: { Origin: server.origin },
    });
    assert.equal(wrongMethod.status, 405);
    assert.equal(wrongMethod.headers.get("allow"), "POST");
    const wrongCostMethod = await fetch(costUrl("growth"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: "{}",
    });
    assert.equal(wrongCostMethod.status, 405);
    assert.equal(wrongCostMethod.headers.get("allow"), "GET");
    const wrongContentType = await fetch(`${costUrl("growth")}/estimates`, {
      method: "POST",
      headers: { "Content-Type": "text/plain", Origin: server.origin },
      body: JSON.stringify(estimateBody),
    });
    assert.equal(wrongContentType.status, 415);

    const invalidEstimate = await fetch(`${costUrl("growth")}/estimates`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({ jobId: jobResponse.job.id }),
    });
    assert.equal(invalidEstimate.status, 400);
    const invalidEstimateBody = (await invalidEstimate.json()) as StudioErrorResponse;
    assert.equal(invalidEstimateBody.error.code, "invalid");
    assert.ok(invalidEstimateBody.error.issues && invalidEstimateBody.error.issues.length > 0);

    const crossEstimate = await fetch(`${costUrl("launch")}/estimates`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify(estimateBody),
    });
    assert.equal(crossEstimate.status, 409);
    assert.equal(((await crossEstimate.json()) as StudioErrorResponse).error.code, "conflict");
    const staleEstimate = await fetch(`${costUrl("growth")}/estimates`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({ ...estimateBody, expectedJobRevision: 2 }),
    });
    assert.equal(staleEstimate.status, 409);

    const created = await postJson<CostEstimateResponse>(
      `${costUrl("growth")}/estimates`,
      server.origin,
      estimateBody,
      201,
    );
    assert.equal(isCostEstimateId(created.estimate.id), true);
    assert.equal(created.estimate.status, "pending");
    assert.equal(created.estimate.items.length, 3);
    assert.equal(created.estimate.totalKrw, COST_MOCK_TOTAL_KRW);
    assert.equal(created.estimate.freePathKrw, 0);
    assert.equal(created.estimates.length, 1);

    const studioAlias = await fetch(`${server.origin}/studio/api/workspaces/growth/cost`);
    assert.equal(studioAlias.status, 200);
    const aliasData = (await studioAlias.json()) as CostStudioData;
    assert.equal(aliasData.estimates[0]?.id, created.estimate.id);

    const approveBody = {
      estimateId: created.estimate.id,
      expectedRevision: 1,
      executionMode: "simulated",
      confirmedTotalKrw: COST_MOCK_TOTAL_KRW,
    };
    const realApproval = await fetch(`${costUrl("growth")}/approvals`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({ ...approveBody, executionMode: "real" }),
    });
    assert.equal(realApproval.status, 400);
    assert.equal(((await realApproval.json()) as StudioErrorResponse).error.code, "invalid");
    const crossApproval = await fetch(`${costUrl("launch")}/approvals`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify(approveBody),
    });
    assert.equal(crossApproval.status, 409);

    const approved = await postJson<CostApprovalActionResponse>(
      `${costUrl("growth")}/approvals`,
      server.origin,
      approveBody,
      200,
    );
    assert.equal(isCostApprovalId(approved.approval.id), true);
    assert.equal(approved.approval.status, "reserved");
    assert.equal(approved.approval.amountKrw, COST_MOCK_TOTAL_KRW);
    assert.equal(approved.ledgerEntry.entryType, "reserve");
    assert.equal(approved.estimate.status, "approved");
    assert.equal(approved.budget.reservedKrw, COST_MOCK_TOTAL_KRW);
    assert.equal(approved.budget.availableKrw, 300000 - COST_MOCK_TOTAL_KRW);

    const duplicateApproval = await fetch(`${costUrl("growth")}/approvals`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({ ...approveBody, expectedRevision: 2 }),
    });
    assert.equal(duplicateApproval.status, 409);

    const consumeBody = {
      approvalId: approved.approval.id,
      expectedRevision: 1,
      executionMode: "simulated",
    };
    const realConsumption = await fetch(`${costUrl("growth")}/consumptions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({ ...consumeBody, executionMode: "real" }),
    });
    assert.equal(realConsumption.status, 400);
    const crossConsumption = await fetch(`${costUrl("launch")}/consumptions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify(consumeBody),
    });
    assert.equal(crossConsumption.status, 409);

    const consumed = await postJson<CostApprovalActionResponse>(
      `${costUrl("growth")}/consumptions`,
      server.origin,
      consumeBody,
      200,
    );
    assert.equal(consumed.approval.status, "consumed");
    assert.equal(consumed.estimate.status, "consumed");
    assert.equal(consumed.ledgerEntry.entryType, "consume");
    assert.equal(consumed.budget.spentKrw, COST_MOCK_TOTAL_KRW);
    assert.equal(consumed.budget.reservedKrw, 0);
    assert.equal(consumed.budget.simulatedSpentKrw, COST_MOCK_TOTAL_KRW);
    assert.equal(consumed.budget.realSpentKrw, 0);
    assert.equal(consumed.ledger.length, 2);

    const duplicateConsumption = await fetch(`${costUrl("growth")}/consumptions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({ ...consumeBody, expectedRevision: 2 }),
    });
    assert.equal(duplicateConsumption.status, 409);
    const wrongCostConsumption = await fetch(`${costUrl("growth")}/consumptions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({
        approvalId: jobResponse.job.id,
        expectedRevision: 1,
        executionMode: "simulated",
      }),
    });
    assert.equal(wrongCostConsumption.status, 400);

    const secondEstimate = await postJson<CostEstimateResponse>(
      `${costUrl("growth")}/estimates`,
      server.origin,
      estimateBody,
      201,
    );
    const secondApproved = await postJson<CostApprovalActionResponse>(
      `${costUrl("growth")}/approvals`,
      server.origin,
      {
        ...approveBody,
        estimateId: secondEstimate.estimate.id,
      },
      200,
    );
    assert.equal(secondApproved.budget.reservedKrw, COST_MOCK_TOTAL_KRW);
    const released = await postJson<CostApprovalActionResponse>(
      `${costUrl("growth")}/releases`,
      server.origin,
      {
        approvalId: secondApproved.approval.id,
        expectedRevision: 1,
        disposition: "declined",
      },
      200,
    );
    assert.equal(released.approval.status, "declined");
    assert.equal(released.estimate.status, "declined");
    assert.equal(released.ledgerEntry.entryType, "release");
    assert.equal(released.ledgerEntry.note, "declined");
    assert.equal(released.budget.reservedKrw, 0);
    assert.equal(released.budget.availableKrw, 300000 - COST_MOCK_TOTAL_KRW);
    const releaseConsumed = await fetch(`${costUrl("growth")}/releases`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({ approvalId: approved.approval.id, expectedRevision: 2 }),
    });
    assert.equal(releaseConsumed.status, 409);
    const wrongReleaseMethod = await fetch(`${costUrl("growth")}/releases`, {
      method: "GET",
      headers: { Origin: server.origin },
    });
    assert.equal(wrongReleaseMethod.status, 405);
    assert.equal(wrongReleaseMethod.headers.get("allow"), "POST");

    const launchAfter = (await (await fetch(costUrl("launch"))).json()) as CostStudioData;
    assert.deepEqual(launchAfter.estimates, []);
    assert.deepEqual(launchAfter.approvals, []);
    assert.deepEqual(launchAfter.ledger, []);
    assert.equal(launchAfter.budget.spentKrw, 0);
    assert.equal(launchAfter.budget.reservedKrw, 0);
  });
});
