import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createStudioClient, StudioClientError } from "../frontend/src/sources/client.ts";
import {
  type BudgetLedgerEntry,
  COST_MOCK_LINE_ITEMS,
  COST_MOCK_TOTAL_KRW,
  type CostApproval,
  type CostBudgetSummary,
  type CostEstimate,
  type CostStudioData,
} from "../src/studio.ts";

const ESTIMATE_ID = "est_11111111-1111-4111-8111-111111111111";
const SECOND_ESTIMATE_ID = "est_55555555-5555-4555-8555-555555555555";
const APPROVAL_ID = "apr_22222222-2222-4222-8222-222222222222";
const RESERVE_ID = "led_33333333-3333-4333-8333-333333333333";
const CONSUME_ID = "led_44444444-4444-4444-8444-444444444444";
const RELEASE_ID = "led_66666666-6666-4666-8666-666666666666";
const JOB_ID = "job_77777777-7777-4777-8777-777777777777";
const BINDING = "a".repeat(64);
const CREATED = "2026-12-31T00:00:00.000Z";
const EXPIRES = "2026-12-31T00:15:00.000Z";
const SETTLED = "2026-12-31T00:05:00.000Z";

interface RecordedCall {
  readonly url: string;
  readonly init: RequestInit;
}

function createFetchStub(responses: readonly (Response | Error)[]): {
  readonly fetchFn: typeof fetch;
  readonly calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];
  let index = 0;
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({ url, init: init ?? {} });
    const response = responses[index];
    index += 1;
    if (response === undefined) throw new Error("Unexpected fetch call in test");
    if (response instanceof Error) throw response;
    return response;
  }) as typeof fetch;
  return { fetchFn, calls };
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function estimate(overrides: Partial<CostEstimate> = {}): CostEstimate {
  return {
    id: ESTIMATE_ID,
    workspaceId: "growth",
    jobId: JOB_ID,
    jobRevision: 1,
    draftId: "drf_test",
    draftRevision: 1,
    brandRevision: 1,
    bindingSha256: BINDING,
    executionMode: "simulated",
    items: COST_MOCK_LINE_ITEMS,
    totalKrw: COST_MOCK_TOTAL_KRW,
    freePathKrw: 0,
    status: "pending",
    approvalId: null,
    revision: 1,
    expiresAt: EXPIRES,
    createdAt: CREATED,
    updatedAt: CREATED,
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
    draftId: "drf_test",
    draftRevision: 1,
    brandRevision: 1,
    bindingSha256: BINDING,
    executionMode: "simulated",
    spendKind: "simulated",
    amountKrw: COST_MOCK_TOTAL_KRW,
    status: "reserved",
    revision: 1,
    expiresAt: EXPIRES,
    approvedAt: SETTLED,
    settledAt: null,
    createdAt: SETTLED,
    updatedAt: SETTLED,
    ...overrides,
  };
}

function ledgerEntry(
  entryType: BudgetLedgerEntry["entryType"],
  overrides: Partial<BudgetLedgerEntry> = {},
): BudgetLedgerEntry {
  const id =
    entryType === "reserve" ? RESERVE_ID : entryType === "consume" ? CONSUME_ID : RELEASE_ID;
  return {
    id,
    workspaceId: "growth",
    estimateId: ESTIMATE_ID,
    approvalId: APPROVAL_ID,
    jobId: JOB_ID,
    entryType,
    spendKind: "simulated",
    amountKrw: COST_MOCK_TOTAL_KRW,
    note: entryType === "release" ? "released" : null,
    createdAt: SETTLED,
    ...overrides,
  };
}

function budget(overrides: Partial<CostBudgetSummary> = {}): CostBudgetSummary {
  return {
    workspaceId: "growth",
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

function emptyData(): CostStudioData {
  return { estimates: [], approvals: [], ledger: [], budget: budget() };
}

describe("StudioClient cost approval and ledger contract", () => {
  it("reads cost studio data and sends estimate, approval, consumption, and release requests", async () => {
    const pendingEstimate = estimate();
    const approvedEstimate = estimate({
      status: "approved",
      approvalId: APPROVAL_ID,
      revision: 2,
      updatedAt: SETTLED,
    });
    const reservedApproval = approval();
    const reserveEntry = ledgerEntry("reserve");
    const approvedBudget = budget({ reservedKrw: 29000, availableKrw: 271000 });

    const consumedApproval = approval({
      status: "consumed",
      revision: 2,
      settledAt: SETTLED,
      updatedAt: SETTLED,
    });
    const consumedEstimate = estimate({
      status: "consumed",
      approvalId: APPROVAL_ID,
      revision: 3,
      updatedAt: SETTLED,
    });
    const consumeEntry = ledgerEntry("consume");
    const consumedBudget = budget({
      spentKrw: 29000,
      reservedKrw: 0,
      availableKrw: 271000,
      simulatedSpentKrw: 29000,
    });

    const releasedApproval = approval({
      status: "released",
      revision: 2,
      settledAt: SETTLED,
      updatedAt: SETTLED,
    });
    const releasedEstimate = estimate({
      status: "released",
      approvalId: APPROVAL_ID,
      revision: 3,
      updatedAt: SETTLED,
    });
    const releaseEntry = ledgerEntry("release");
    const releasedBudget = budget({ reservedKrw: 0, availableKrw: 300000 });

    const secondEstimate = estimate({
      id: SECOND_ESTIMATE_ID,
      status: "expired",
      revision: 2,
      updatedAt: SETTLED,
    });

    const stub = createFetchStub([
      jsonResponse(200, emptyData()),
      jsonResponse(201, {
        ...emptyData(),
        estimate: pendingEstimate,
        estimates: [pendingEstimate],
      }),
      jsonResponse(200, {
        estimates: [approvedEstimate],
        approvals: [reservedApproval],
        ledger: [reserveEntry],
        budget: approvedBudget,
        estimate: approvedEstimate,
        approval: reservedApproval,
        ledgerEntry: reserveEntry,
      }),
      jsonResponse(200, {
        estimates: [consumedEstimate],
        approvals: [consumedApproval],
        ledger: [reserveEntry, consumeEntry],
        budget: consumedBudget,
        estimate: consumedEstimate,
        approval: consumedApproval,
        ledgerEntry: consumeEntry,
      }),
      jsonResponse(200, {
        estimates: [releasedEstimate],
        approvals: [releasedApproval],
        ledger: [reserveEntry, releaseEntry],
        budget: releasedBudget,
        estimate: releasedEstimate,
        approval: releasedApproval,
        ledgerEntry: releaseEntry,
      }),
      jsonResponse(200, {
        estimates: [secondEstimate, pendingEstimate],
        approvals: [],
        ledger: [],
        budget: budget(),
      }),
    ]);
    const client = createStudioClient({
      fetch: stub.fetchFn,
      apiBase: "./api/",
      documentBase: "http://127.0.0.1:4173/studio/",
    });

    const initial = await client.getCostStudio("growth");
    assert.deepEqual(initial.estimates, []);
    assert.equal(initial.budget.availableKrw, 300000);
    assert.equal(stub.calls[0]?.url, "http://127.0.0.1:4173/studio/api/workspaces/growth/cost");
    assert.equal(stub.calls[0]?.init.method, "GET");

    const created = await client.createCostEstimate("growth", {
      jobId: JOB_ID,
      expectedJobRevision: 1,
      expectedDraftRevision: 1,
      expectedBrandRevision: 1,
    });
    assert.equal(created.estimate.id, ESTIMATE_ID);
    assert.equal(created.estimate.status, "pending");
    assert.equal(
      stub.calls[1]?.url,
      "http://127.0.0.1:4173/studio/api/workspaces/growth/cost/estimates",
    );
    assert.equal(stub.calls[1]?.init.method, "POST");
    assert.deepEqual(JSON.parse(String(stub.calls[1]?.init.body)), {
      jobId: JOB_ID,
      expectedJobRevision: 1,
      expectedDraftRevision: 1,
      expectedBrandRevision: 1,
    });

    const approved = await client.approveCostEstimate("growth", {
      estimateId: ESTIMATE_ID,
      expectedRevision: 1,
      executionMode: "simulated",
      confirmedTotalKrw: COST_MOCK_TOTAL_KRW,
    });
    assert.equal(approved.approval.status, "reserved");
    assert.equal(approved.estimate.revision, 2);
    assert.equal(
      stub.calls[2]?.url,
      "http://127.0.0.1:4173/studio/api/workspaces/growth/cost/approvals",
    );
    assert.deepEqual(JSON.parse(String(stub.calls[2]?.init.body)), {
      estimateId: ESTIMATE_ID,
      expectedRevision: 1,
      executionMode: "simulated",
      confirmedTotalKrw: COST_MOCK_TOTAL_KRW,
    });

    const consumed = await client.consumeCostApproval("growth", {
      approvalId: APPROVAL_ID,
      expectedRevision: 1,
      executionMode: "simulated",
    });
    assert.equal(consumed.approval.status, "consumed");
    assert.equal(consumed.budget.spentKrw, 29000);
    assert.equal(
      stub.calls[3]?.url,
      "http://127.0.0.1:4173/studio/api/workspaces/growth/cost/consumptions",
    );
    assert.deepEqual(JSON.parse(String(stub.calls[3]?.init.body)), {
      approvalId: APPROVAL_ID,
      expectedRevision: 1,
      executionMode: "simulated",
    });

    const released = await client.releaseCostApproval("growth", {
      approvalId: APPROVAL_ID,
      expectedRevision: 1,
    });
    assert.equal(released.approval.status, "released");
    assert.equal(released.estimate.status, "released");
    assert.equal(
      stub.calls[4]?.url,
      "http://127.0.0.1:4173/studio/api/workspaces/growth/cost/releases",
    );
    assert.deepEqual(JSON.parse(String(stub.calls[4]?.init.body)), {
      approvalId: APPROVAL_ID,
      expectedRevision: 1,
    });

    const withExpired = await client.getCostStudio("growth");
    assert.equal(withExpired.estimates.length, 2);
    assert.equal(withExpired.estimates[0]?.status, "expired");
  });

  it("rejects real execution modes locally without issuing any fetch", async () => {
    const stub = createFetchStub([]);
    const client = createStudioClient({
      fetch: stub.fetchFn,
      apiBase: "./api/",
      documentBase: "http://127.0.0.1:4173/",
    });
    await assert.rejects(
      () =>
        client.approveCostEstimate("growth", {
          estimateId: ESTIMATE_ID,
          expectedRevision: 1,
          executionMode: "real" as unknown as "simulated",
          confirmedTotalKrw: COST_MOCK_TOTAL_KRW,
        }),
      (error: unknown) => error instanceof StudioClientError && error.code === "invalid",
    );
    await assert.rejects(
      () =>
        client.consumeCostApproval("growth", {
          approvalId: APPROVAL_ID,
          expectedRevision: 1,
          executionMode: "real" as unknown as "simulated",
        }),
      (error: unknown) => error instanceof StudioClientError && error.code === "invalid",
    );
    assert.equal(stub.calls.length, 0);
  });

  it("maps conflict and invalid server errors and rejects malformed or inconsistent full data", async () => {
    const conflictStub = createFetchStub([
      jsonResponse(409, {
        error: { code: "conflict", message: "Cost estimate is stale." },
      }),
      jsonResponse(400, {
        error: { code: "invalid", message: "Cost request is invalid.", issues: ["bad field"] },
      }),
    ]);
    const conflictClient = createStudioClient({
      fetch: conflictStub.fetchFn,
      apiBase: "./api/",
      documentBase: "http://127.0.0.1:4173/",
    });
    await assert.rejects(
      () =>
        conflictClient.approveCostEstimate("growth", {
          estimateId: ESTIMATE_ID,
          expectedRevision: 1,
          executionMode: "simulated",
          confirmedTotalKrw: COST_MOCK_TOTAL_KRW,
        }),
      (error: unknown) => error instanceof StudioClientError && error.code === "conflict",
    );
    await assert.rejects(
      () =>
        conflictClient.createCostEstimate("growth", {
          jobId: JOB_ID,
          expectedJobRevision: 1,
          expectedDraftRevision: 1,
          expectedBrandRevision: 1,
        }),
      (error: unknown) =>
        error instanceof StudioClientError &&
        error.code === "invalid" &&
        error.issues?.[0] === "bad field",
    );

    const pending = estimate();
    const malformedResponses: unknown[] = [
      // Budget available does not match budget - spent - reserved.
      { ...emptyData(), budget: budget({ availableKrw: 1 }) },
      // Approval does not match its estimate binding.
      {
        estimates: [estimate({ status: "approved", approvalId: APPROVAL_ID, revision: 2 })],
        approvals: [approval({ bindingSha256: "b".repeat(64) })],
        ledger: [ledgerEntry("reserve")],
        budget: budget({ reservedKrw: 29000, availableKrw: 271000 }),
      },
      // Reserved approval has a release ledger row.
      {
        estimates: [estimate({ status: "approved", approvalId: APPROVAL_ID, revision: 2 })],
        approvals: [approval()],
        ledger: [ledgerEntry("reserve"), ledgerEntry("release")],
        budget: budget({ reservedKrw: 0, availableKrw: 271000 }),
      },
      // Consumed approval is missing its consume ledger row.
      {
        estimates: [estimate({ status: "consumed", approvalId: APPROVAL_ID, revision: 3 })],
        approvals: [approval({ status: "consumed", revision: 2, settledAt: SETTLED })],
        ledger: [ledgerEntry("reserve")],
        budget: budget({ spentKrw: 29000, availableKrw: 271000, simulatedSpentKrw: 29000 }),
      },
      // Estimate total or items do not match the deterministic mock estimate.
      { ...emptyData(), estimates: [estimate({ totalKrw: 1 })] },
      // Duplicate estimate id.
      {
        ...emptyData(),
        estimates: [pending, estimate()],
      },
    ];
    for (const body of malformedResponses) {
      const stub = createFetchStub([jsonResponse(200, body)]);
      const client = createStudioClient({
        fetch: stub.fetchFn,
        apiBase: "./api/",
        documentBase: "http://127.0.0.1:4173/",
      });
      await assert.rejects(
        () => client.getCostStudio("growth"),
        (error: unknown) =>
          error instanceof StudioClientError &&
          error.code === "unavailable" &&
          error.message.includes("Unexpected response"),
      );
    }

    // A response whose estimate does not match the submitted job/revisions is rejected.
    const mismatchedStub = createFetchStub([
      jsonResponse(201, {
        ...emptyData(),
        estimate: estimate({ jobRevision: 2 }),
        estimates: [estimate({ jobRevision: 2 })],
      }),
    ]);
    const mismatchedClient = createStudioClient({
      fetch: mismatchedStub.fetchFn,
      apiBase: "./api/",
      documentBase: "http://127.0.0.1:4173/",
    });
    await assert.rejects(
      () =>
        mismatchedClient.createCostEstimate("growth", {
          jobId: JOB_ID,
          expectedJobRevision: 1,
          expectedDraftRevision: 1,
          expectedBrandRevision: 1,
        }),
      (error: unknown) => error instanceof StudioClientError && error.code === "unavailable",
    );
  });
});
