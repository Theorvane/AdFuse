import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  bumpAuthEpoch,
  getAuthEpoch,
  notifyUnauthorized,
  subscribeUnauthorized,
} from "../frontend/src/auth/auth-actions.ts";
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

  it("rejects mismatched ids, snapshot bindings, and inconsistent expiry timestamps", async () => {
    const OTHER_APPROVAL_ID = "apr_88888888-8888-4888-8888-888888888888";
    const OTHER_JOB_ID = "job_99999999-9999-4999-8999-999999999999";
    const approvedEstimate = estimate({
      status: "approved",
      approvalId: APPROVAL_ID,
      revision: 2,
      updatedAt: SETTLED,
    });
    const reservedApproval = approval();
    const reserveEntry = ledgerEntry("reserve");
    const approvedBudget = budget({ reservedKrw: 29000, availableKrw: 271000 });
    const validApproved: CostStudioData = {
      estimates: [approvedEstimate],
      approvals: [reservedApproval],
      ledger: [reserveEntry],
      budget: approvedBudget,
    };
    const consumedEstimate = estimate({
      status: "consumed",
      approvalId: APPROVAL_ID,
      revision: 3,
      updatedAt: SETTLED,
    });
    const consumedApproval = approval({
      status: "consumed",
      revision: 2,
      settledAt: SETTLED,
      updatedAt: SETTLED,
    });
    const consumeEntry = ledgerEntry("consume");
    const validConsumed: CostStudioData = {
      estimates: [consumedEstimate],
      approvals: [consumedApproval],
      ledger: [reserveEntry, consumeEntry],
      budget: budget({
        spentKrw: 29000,
        availableKrw: 271000,
        simulatedSpentKrw: 29000,
      }),
    };
    const expiredEstimate = estimate({
      status: "expired",
      approvalId: APPROVAL_ID,
      revision: 3,
      updatedAt: "2026-12-31T00:16:00.000Z",
    });
    const expiredApproval = approval({
      status: "expired",
      revision: 2,
      settledAt: "2026-12-31T00:16:00.000Z",
      updatedAt: "2026-12-31T00:16:00.000Z",
    });
    const releaseEntry = ledgerEntry("release", { note: "expired" });
    const validExpired: CostStudioData = {
      estimates: [expiredEstimate],
      approvals: [expiredApproval],
      ledger: [reserveEntry, releaseEntry],
      budget: budget(),
    };

    const malformed: readonly CostStudioData[] = [
      // Approval points at a different estimate id.
      {
        ...validApproved,
        approvals: [approval({ estimateId: SECOND_ESTIMATE_ID })],
      },
      // Estimate points at a different approval id.
      {
        ...validApproved,
        estimates: [{ ...approvedEstimate, approvalId: OTHER_APPROVAL_ID }],
      },
      // Approval snapshot binding or job id does not match its estimate.
      {
        ...validApproved,
        approvals: [approval({ bindingSha256: "b".repeat(64) })],
      },
      {
        ...validApproved,
        approvals: [approval({ jobId: OTHER_JOB_ID })],
      },
      {
        ...validApproved,
        approvals: [approval({ draftRevision: 2 })],
      },
      // Approval expiry does not match estimate expiry.
      {
        ...validApproved,
        approvals: [approval({ expiresAt: "2026-12-31T00:20:00.000Z" })],
      },
      // Invalid / impossible estimate expiry timestamps.
      {
        ...validApproved,
        estimates: [{ ...approvedEstimate, expiresAt: "not-a-timestamp" }],
      },
      {
        estimates: [{ ...estimate(), expiresAt: "2026-12-30T23:59:00.000Z" }],
        approvals: [],
        ledger: [],
        budget: budget(),
      },
      // Invalid approval expiry and reserved approval with a settled timestamp.
      {
        ...validApproved,
        approvals: [approval({ expiresAt: "2026-13-99T99:99:99.999Z" })],
      },
      {
        ...validApproved,
        approvals: [approval({ settledAt: SETTLED })],
      },
      // Consumed approval settled at/after expiry and expired approval settled before expiry.
      {
        ...validConsumed,
        approvals: [
          {
            ...consumedApproval,
            settledAt: EXPIRES,
            updatedAt: EXPIRES,
          },
        ],
      },
      {
        ...validExpired,
        approvals: [
          {
            ...expiredApproval,
            settledAt: SETTLED,
            updatedAt: SETTLED,
          },
        ],
      },
      // Ledger row timestamp and budget month inconsistencies.
      {
        ...validConsumed,
        ledger: [reserveEntry, { ...consumeEntry, createdAt: "2026-12-31 00:05:00" }],
      },
      {
        ...validConsumed,
        budget: budget({ month: "2026-13" }),
      },
      {
        // Ledger reserve row is in December 2026, so a January budget must have 0 spent.
        ...validConsumed,
        budget: budget({
          month: "2027-01",
          spentKrw: 29000,
          availableKrw: 271000,
          simulatedSpentKrw: 29000,
        }),
      },
    ];
    for (const body of malformed) {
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

    // A valid January summary accepts December lifetime ledger history and reports fresh month totals.
    const januaryStub = createFetchStub([jsonResponse(200, validConsumed)]);
    const januaryClient = createStudioClient({
      fetch: januaryStub.fetchFn,
      apiBase: "./api/",
      documentBase: "http://127.0.0.1:4173/",
    });
    const januaryData = await januaryClient.getCostStudio("growth");
    assert.equal(januaryData.budget.month, "2026-12");
    assert.equal(januaryData.budget.spentKrw, 29000);
    const freshJanuaryStub = createFetchStub([
      jsonResponse(200, {
        ...validConsumed,
        budget: budget({ month: "2027-01" }),
      }),
    ]);
    const freshJanuaryClient = createStudioClient({
      fetch: freshJanuaryStub.fetchFn,
      apiBase: "./api/",
      documentBase: "http://127.0.0.1:4173/",
    });
    const freshJanuary = await freshJanuaryClient.getCostStudio("growth");
    assert.deepEqual(freshJanuary.budget, budget({ month: "2027-01" }));

    // Action response payloads must cross-bind approval, estimate, and ledger ids.
    for (const invalidResponse of [
      {
        ...validApproved,
        estimate: approvedEstimate,
        approval: { ...reservedApproval, estimateId: SECOND_ESTIMATE_ID },
        ledgerEntry: reserveEntry,
      },
      {
        ...validApproved,
        estimate: approvedEstimate,
        approval: { ...reservedApproval, id: OTHER_APPROVAL_ID },
        ledgerEntry: reserveEntry,
      },
      {
        ...validApproved,
        estimate: approvedEstimate,
        approval: reservedApproval,
        ledgerEntry: { ...reserveEntry, approvalId: OTHER_APPROVAL_ID },
      },
    ]) {
      const stub = createFetchStub([jsonResponse(200, invalidResponse)]);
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
            executionMode: "simulated",
            confirmedTotalKrw: COST_MOCK_TOTAL_KRW,
          }),
        (error: unknown) =>
          error instanceof StudioClientError &&
          error.code === "unavailable" &&
          error.message.includes("Unexpected response"),
      );
    }
  });

  it("rejects aliased approval ids and inconsistent settlement times during full-read and mutation validation", async () => {
    const approvedEstimate = estimate({
      status: "approved",
      approvalId: APPROVAL_ID,
      revision: 2,
      updatedAt: SETTLED,
    });
    const reservedApproval = approval();
    const reserveEntry = ledgerEntry("reserve");
    const approvedBudget = budget({ reservedKrw: 29000, availableKrw: 271000 });
    const validApproved: CostStudioData = {
      estimates: [approvedEstimate],
      approvals: [reservedApproval],
      ledger: [reserveEntry],
      budget: approvedBudget,
    };
    const consumedEstimate = estimate({
      status: "consumed",
      approvalId: APPROVAL_ID,
      revision: 3,
      updatedAt: SETTLED,
    });
    const consumedApproval = approval({
      status: "consumed",
      revision: 2,
      settledAt: SETTLED,
      updatedAt: SETTLED,
    });
    const consumeEntry = ledgerEntry("consume");
    const validConsumed: CostStudioData = {
      estimates: [consumedEstimate],
      approvals: [consumedApproval],
      ledger: [reserveEntry, consumeEntry],
      budget: budget({
        spentKrw: 29000,
        availableKrw: 271000,
        simulatedSpentKrw: 29000,
      }),
    };
    const invalidatedEstimate = estimate({
      status: "invalidated",
      approvalId: APPROVAL_ID,
      revision: 3,
      updatedAt: EXPIRES,
    });
    const invalidatedApproval = approval({
      status: "invalidated",
      revision: 2,
      settledAt: EXPIRES,
      updatedAt: EXPIRES,
    });
    const declinedEstimate = estimate({
      status: "declined",
      approvalId: APPROVAL_ID,
      revision: 3,
      updatedAt: SETTLED,
    });
    const declinedApproval = approval({
      status: "declined",
      revision: 2,
      settledAt: SETTLED,
      updatedAt: SETTLED,
    });

    const malformed: readonly CostStudioData[] = [
      // Two estimates alias the same approval id; only the approval's owner may reference it.
      {
        ...validApproved,
        estimates: [approvedEstimate, { ...approvedEstimate, id: SECOND_ESTIMATE_ID }],
      },
      // Reserved approval updated time does not match its creation/approval time.
      {
        ...validApproved,
        approvals: [{ ...reservedApproval, updatedAt: "2026-12-31T00:06:00.000Z" }],
      },
      // Approval creation and approval time are inconsistent.
      {
        ...validApproved,
        approvals: [{ ...reservedApproval, approvedAt: "2026-12-31T00:04:00.000Z" }],
      },
      // Consumed approval updated time does not match settledAt.
      {
        ...validConsumed,
        approvals: [{ ...consumedApproval, updatedAt: "2026-12-31T00:06:00.000Z" }],
      },
      // Consumed estimate updated time does not match approval settledAt.
      {
        ...validConsumed,
        estimates: [{ ...consumedEstimate, updatedAt: "2026-12-31T00:06:00.000Z" }],
      },
      // Consume ledger row time does not match approval settledAt.
      {
        ...validConsumed,
        ledger: [reserveEntry, { ...consumeEntry, createdAt: "2026-12-31T00:06:00.000Z" }],
      },
      // Invalidated approval cannot settle at or after its expiry timestamp.
      {
        estimates: [invalidatedEstimate],
        approvals: [invalidatedApproval],
        ledger: [reserveEntry, ledgerEntry("release", { note: "invalidated", createdAt: EXPIRES })],
        budget: budget(),
      },
      // Release ledger note must match the settled approval status.
      {
        estimates: [declinedEstimate],
        approvals: [declinedApproval],
        ledger: [reserveEntry, ledgerEntry("release", { note: "released" })],
        budget: budget(),
      },
      // Reserve ledger row must not carry a note.
      {
        ...validApproved,
        ledger: [{ ...reserveEntry, note: "unexpected" }],
      },
    ];
    for (const body of malformed) {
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

    // Mutation responses use the same strict full-read validation.
    const badSettlementEstimate = {
      ...consumedEstimate,
      updatedAt: "2026-12-31T00:06:00.000Z",
    };
    const badConsumeResponse = {
      ...validConsumed,
      estimates: [badSettlementEstimate],
      estimate: badSettlementEstimate,
      approval: consumedApproval,
      ledgerEntry: consumeEntry,
    };
    const consumeStub = createFetchStub([jsonResponse(200, badConsumeResponse)]);
    const consumeClient = createStudioClient({
      fetch: consumeStub.fetchFn,
      apiBase: "./api/",
      documentBase: "http://127.0.0.1:4173/",
    });
    await assert.rejects(
      () =>
        consumeClient.consumeCostApproval("growth", {
          approvalId: APPROVAL_ID,
          expectedRevision: 1,
          executionMode: "simulated",
        }),
      (error: unknown) =>
        error instanceof StudioClientError &&
        error.code === "unavailable" &&
        error.message.includes("Unexpected response"),
    );

    const aliasedEstimate = { ...approvedEstimate, id: SECOND_ESTIMATE_ID };
    const aliasedApproveResponse = {
      ...validApproved,
      estimates: [approvedEstimate, aliasedEstimate],
      estimate: approvedEstimate,
      approval: reservedApproval,
      ledgerEntry: reserveEntry,
    };
    const approveStub = createFetchStub([jsonResponse(200, aliasedApproveResponse)]);
    const approveClient = createStudioClient({
      fetch: approveStub.fetchFn,
      apiBase: "./api/",
      documentBase: "http://127.0.0.1:4173/",
    });
    await assert.rejects(
      () =>
        approveClient.approveCostEstimate("growth", {
          estimateId: ESTIMATE_ID,
          expectedRevision: 1,
          executionMode: "simulated",
          confirmedTotalKrw: COST_MOCK_TOTAL_KRW,
        }),
      (error: unknown) =>
        error instanceof StudioClientError &&
        error.code === "unavailable" &&
        error.message.includes("Unexpected response"),
    );
  });

  it("rejects matching estimate and approval timestamps with an improper extended lifetime", async () => {
    const extendedExpiry = "2026-12-31T00:30:00.000Z";
    const extendedEstimate = estimate({
      status: "approved",
      approvalId: APPROVAL_ID,
      revision: 2,
      expiresAt: extendedExpiry,
      updatedAt: SETTLED,
    });
    const extendedApproval = approval({ expiresAt: extendedExpiry });
    const reserveEntry = ledgerEntry("reserve");
    const extendedData = {
      estimates: [extendedEstimate],
      approvals: [extendedApproval],
      ledger: [reserveEntry],
      budget: budget({ reservedKrw: 29000, availableKrw: 271000 }),
    };
    const readStub = createFetchStub([jsonResponse(200, extendedData)]);
    const readClient = createStudioClient({
      fetch: readStub.fetchFn,
      apiBase: "./api/",
      documentBase: "http://127.0.0.1:4173/",
    });
    await assert.rejects(
      () => readClient.getCostStudio("growth"),
      (error: unknown) =>
        error instanceof StudioClientError &&
        error.code === "unavailable" &&
        error.message.includes("Unexpected response"),
    );

    const mutateStub = createFetchStub([
      jsonResponse(200, {
        ...extendedData,
        estimate: extendedEstimate,
        approval: extendedApproval,
        ledgerEntry: reserveEntry,
      }),
    ]);
    const mutateClient = createStudioClient({
      fetch: mutateStub.fetchFn,
      apiBase: "./api/",
      documentBase: "http://127.0.0.1:4173/",
    });
    await assert.rejects(
      () =>
        mutateClient.approveCostEstimate("growth", {
          estimateId: ESTIMATE_ID,
          expectedRevision: 1,
          executionMode: "simulated",
          confirmedTotalKrw: COST_MOCK_TOTAL_KRW,
        }),
      (error: unknown) =>
        error instanceof StudioClientError &&
        error.code === "unavailable" &&
        error.message.includes("Unexpected response"),
    );
  });

  it("preserves unauthorized and forbidden codes and invokes onUnauthorized for cost requests", async () => {
    let unauthorizedCalls = 0;
    const stub = createFetchStub([
      jsonResponse(401, { error: { code: "unauthorized", message: "로그인이 필요합니다." } }),
      jsonResponse(403, { error: { code: "forbidden", message: "관리자 권한이 필요합니다." } }),
      new Response("unauthorized", { status: 401 }),
    ]);
    const client = createStudioClient({
      fetch: stub.fetchFn,
      apiBase: "./api/",
      documentBase: "http://127.0.0.1:4173/",
      onUnauthorized: () => {
        unauthorizedCalls += 1;
      },
    });
    await assert.rejects(
      () => client.getCostStudio("growth"),
      (error: unknown) => error instanceof StudioClientError && error.code === "unauthorized",
    );
    await assert.rejects(
      () => client.getCostStudio("growth"),
      (error: unknown) => error instanceof StudioClientError && error.code === "forbidden",
    );
    await assert.rejects(
      () =>
        client.createCostEstimate("growth", {
          jobId: JOB_ID,
          expectedJobRevision: 1,
          expectedDraftRevision: 1,
          expectedBrandRevision: 1,
        }),
      (error: unknown) => error instanceof StudioClientError && error.code === "unauthorized",
    );
    assert.equal(unauthorizedCalls, 2);
  });

  it("ignores stale 401 notifications from an older auth epoch for cost requests", async () => {
    let notifications = 0;
    const unsubscribe = subscribeUnauthorized(() => {
      notifications += 1;
    });
    let resolveCost: (response: Response) => void = () => {
      throw new Error("delayed cost response was not captured");
    };
    let fetchCalls = 0;
    const delayedFetch = (() => {
      fetchCalls += 1;
      return new Promise<Response>((resolve) => {
        resolveCost = resolve;
      });
    }) as typeof fetch;
    const client = createStudioClient({
      fetch: delayedFetch,
      apiBase: "./api/",
      documentBase: "http://127.0.0.1:4173/",
      getAuthEpoch,
      onUnauthorized: notifyUnauthorized,
    });
    const staleCostRequest = client.getCostStudio("growth");
    bumpAuthEpoch();
    resolveCost(jsonResponse(401, { error: { code: "unauthorized", message: "expired" } }));
    await assert.rejects(
      staleCostRequest,
      (error: unknown) => error instanceof StudioClientError && error.code === "unauthorized",
    );
    assert.equal(notifications, 0, "stale cost 401 must not re-open re-authentication");
    assert.equal(fetchCalls, 1, "stale cost 401 must not replay writes");

    const freshClient = createStudioClient({
      fetch: createFetchStub([
        jsonResponse(401, { error: { code: "unauthorized", message: "expired" } }),
      ]).fetchFn,
      apiBase: "./api/",
      documentBase: "http://127.0.0.1:4173/",
      getAuthEpoch,
      onUnauthorized: notifyUnauthorized,
    });
    await assert.rejects(
      () => freshClient.getCostStudio("growth"),
      (error: unknown) => error instanceof StudioClientError && error.code === "unauthorized",
    );
    assert.equal(notifications, 1, "fresh cost 401 must re-open re-authentication");
    unsubscribe();
  });
});
