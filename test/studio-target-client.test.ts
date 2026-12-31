import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createStudioClient, StudioClientError } from "../frontend/src/sources/client.ts";
import { openStudioDatabase } from "../server/database.ts";
import { createStudioService, type StudioService } from "../server/studio-service.ts";
import type {
  CreateTargetRequest,
  ReviewTarget,
  SaveTargetRequest,
  TargetApproval,
  TargetInput,
  TargetMutationResponse,
} from "../src/studio.ts";

type Mutable<T> = T extends readonly (infer U)[]
  ? Mutable<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: Mutable<T[K]> }
    : T;

const PNG = "iVBORw0KGgo=";

function baseInput(artifactId: string, overrides: Partial<TargetInput> = {}): TargetInput {
  return {
    artifactId,
    format: "9:16",
    channel: "youtube",
    account: "@theorvane",
    title: "Target client title",
    caption: "Target client caption",
    scheduledDate: "2027-01-02",
    scheduledTime: "10:30",
    ...overrides,
  };
}

interface ServiceFixture {
  readonly service: StudioService;
  readonly jobId: string;
  readonly artifactId: string;
  readonly draftRevision: number;
  readonly brandRevision: number;
  readonly jobRevision: number;
}

function setup(workspaceId: "growth" | "launch" = "growth"): ServiceFixture {
  const db = openStudioDatabase(":memory:");
  const service = createStudioService(db, { now: () => new Date("2026-12-31T00:00:00.000Z") });
  let sourceId = service.listSources(workspaceId).ok
    ? (service.listSources(workspaceId) as { sources: Array<{ id: string }> }).sources[0]?.id
    : undefined;
  if (sourceId === undefined) {
    const created = service.saveSource(workspaceId, {
      input: { kind: "manual", title: "Client manual", content: "Offline facts." },
    });
    assert.equal(created.ok, true);
    if (!created.ok) throw new Error("fixture operation failed");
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
  const artifactResult = service.saveVideoArtifact(workspaceId, {
    jobId: jobResult.job.id,
    expectedJobRevision: jobResult.job.revision,
    kind: "fallback-image",
    filename: "client-media.png",
    mimeType: "image/png",
    bytesBase64: PNG,
  });
  assert.equal(artifactResult.ok, true);
  if (!artifactResult.ok) throw new Error("fixture operation failed");
  return {
    service,
    jobId: artifactResult.job.id,
    artifactId: artifactResult.artifact.id,
    draftRevision: draft.revision,
    brandRevision: draft.brandSnapshot.brandRevision,
    jobRevision: artifactResult.job.revision,
  };
}

function clone<T>(value: T): Mutable<T> {
  return JSON.parse(JSON.stringify(value)) as Mutable<T>;
}

function responseFetch(
  responder: (
    url: string,
    init: RequestInit | undefined,
  ) => {
    readonly status?: number;
    readonly body: unknown;
  },
): {
  readonly fetch: typeof fetch;
  readonly calls: Array<{ readonly url: string; readonly init: RequestInit | undefined }>;
} {
  const calls: Array<{ readonly url: string; readonly init: RequestInit | undefined }> = [];
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({ url, init });
    const result = responder(url, init);
    return new Response(JSON.stringify(result.body), {
      status: result.status ?? 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
  return { fetch: fetchFn, calls };
}

function mutationBody(response: TargetMutationResponse): Mutable<TargetMutationResponse> {
  return clone(response);
}

function expectUnexpected(promise: Promise<unknown>, message?: string): Promise<void> {
  return assert.rejects(promise, (error: unknown) => {
    assert.equal(error instanceof StudioClientError, true, message);
    assert.equal((error as StudioClientError).code, "unavailable", message);
    return true;
  });
}

function expectInvalid(promise: Promise<unknown>, message?: string): Promise<void> {
  return assert.rejects(promise, (error: unknown) => {
    assert.equal(error instanceof StudioClientError, true, message);
    assert.equal((error as StudioClientError).code, "invalid", message);
    return true;
  });
}

describe("StudioClient target reads", () => {
  it("validates and returns full target studio data with KST and UTC consistency", async () => {
    const fixture = setup();
    const targetResult = fixture.service.createTarget("growth", {
      jobId: fixture.jobId,
      expectedJobRevision: fixture.jobRevision,
      expectedDraftRevision: fixture.draftRevision,
      expectedBrandRevision: fixture.brandRevision,
      input: baseInput(fixture.artifactId),
    });
    assert.equal(targetResult.ok, true);
    if (!targetResult.ok) throw new Error("fixture operation failed");
    const approved = fixture.service.approveTarget("growth", {
      targetId: targetResult.target.id,
      expectedRevision: targetResult.target.revision,
      confirmedBindingSha256: targetResult.target.bindingSha256,
    });
    assert.equal(approved.ok, true);
    if (!approved.ok) throw new Error("fixture operation failed");
    const read = fixture.service.getTargetStudio("growth");
    assert.equal(read.ok, true);
    if (!read.ok) throw new Error("fixture operation failed");
    const data = clone({ targets: read.targets, approvals: read.approvals });
    const mock = responseFetch(() => ({ body: data }));
    const client = createStudioClient({
      fetch: mock.fetch,
      apiBase: "./api/",
      documentBase: "http://127.0.0.1:4317/studio/",
    });
    const loaded = await client.getTargetStudio("growth");
    assert.equal(mock.calls[0]?.url, "http://127.0.0.1:4317/studio/api/workspaces/growth/targets");
    assert.equal(loaded.targets.length, 1);
    assert.equal(loaded.targets[0]?.scheduledAt, "2027-01-02T01:30:00.000Z");
    assert.equal(loaded.targets[0]?.scheduledTimezone, "Asia/Seoul");
    assert.equal(loaded.approvals.length, 1);
    assert.equal(loaded.targets[0]?.status, "approved");
  });

  it("rejects mismatched target identities, snapshots, schedules, timestamps and approval links on full reads", async () => {
    const fixture = setup();
    const targetResult = fixture.service.createTarget("growth", {
      jobId: fixture.jobId,
      expectedJobRevision: fixture.jobRevision,
      expectedDraftRevision: fixture.draftRevision,
      expectedBrandRevision: fixture.brandRevision,
      input: baseInput(fixture.artifactId),
    });
    assert.equal(targetResult.ok, true);
    if (!targetResult.ok) throw new Error("fixture operation failed");
    const approved = fixture.service.approveTarget("growth", {
      targetId: targetResult.target.id,
      expectedRevision: targetResult.target.revision,
      confirmedBindingSha256: targetResult.target.bindingSha256,
    });
    assert.equal(approved.ok, true);
    if (!approved.ok) throw new Error("fixture operation failed");
    const base = {
      targets: [clone(approved.target)],
      approvals: [clone(approved.approval)],
    } satisfies {
      readonly targets: ReviewTarget[];
      readonly approvals: Array<TargetApproval | null>;
    };

    const tampers: Array<(value: Mutable<typeof base>) => void> = [
      (value) => {
        if (value.targets[0]) value.targets[0] = { ...value.targets[0], workspaceId: "launch" };
      },
      (value) => {
        if (value.targets[0]) value.targets[0] = { ...value.targets[0], id: "tgt_bad" };
      },
      (value) => {
        if (value.targets[0]) value.targets[0] = { ...value.targets[0], jobId: "job_bad" };
      },
      (value) => {
        if (value.targets[0]) value.targets[0] = { ...value.targets[0], revision: 0 };
      },
      (value) => {
        if (value.targets[0])
          value.targets[0] = { ...value.targets[0], format: "4:3" as ReviewTarget["format"] };
      },
      (value) => {
        if (value.targets[0])
          value.targets[0] = { ...value.targets[0], channel: "x" as ReviewTarget["channel"] };
      },
      (value) => {
        if (value.targets[0]) value.targets[0] = { ...value.targets[0], account: "bad account" };
      },
      (value) => {
        if (value.targets[0]) value.targets[0] = { ...value.targets[0], title: "" };
      },
      (value) => {
        if (value.targets[0])
          value.targets[0] = {
            ...value.targets[0],
            caption: "Changed caption with original digest",
          };
      },
      (value) => {
        if (value.targets[0])
          value.targets[0] = {
            ...value.targets[0],
            title: "Changed title with original digest",
          };
      },
      (value) => {
        if (value.targets[0])
          value.targets[0] = {
            ...value.targets[0],
            account: "@changed_account",
          };
      },
      (value) => {
        if (value.targets[0]) value.targets[0] = { ...value.targets[0], caption: "bad\ncaption" };
      },
      (value) => {
        if (value.targets[0])
          value.targets[0] = { ...value.targets[0], mediaSha256: "a".repeat(63) };
      },
      (value) => {
        if (value.targets[0]) value.targets[0] = { ...value.targets[0], mediaByteSize: 0 };
      },
      (value) => {
        if (value.targets[0])
          value.targets[0] = { ...value.targets[0], mediaFilename: "../evil.png" };
      },
      (value) => {
        if (value.targets[0]) value.targets[0] = { ...value.targets[0], mediaKind: "video-export" };
      },
      (value) => {
        if (value.targets[0])
          value.targets[0] = { ...value.targets[0], mediaMimeType: "video/mp4" };
      },
      (value) => {
        if (value.targets[0])
          value.targets[0] = { ...value.targets[0], scheduledDate: "2027-01-03" };
      },
      (value) => {
        if (value.targets[0]) value.targets[0] = { ...value.targets[0], scheduledTime: "10:45" };
      },
      (value) => {
        if (value.targets[0])
          value.targets[0] = { ...value.targets[0], scheduledAt: "2027-01-02T01:45:00.000Z" };
      },
      (value) => {
        if (value.targets[0])
          value.targets[0] = {
            ...value.targets[0],
            scheduledTime: "10:37",
            scheduledAt: "2027-01-02T01:37:00.000Z",
          };
      },
      (value) => {
        if (value.targets[0])
          value.targets[0] = {
            ...value.targets[0],
            scheduledTimezone: "UTC" as ReviewTarget["scheduledTimezone"],
          };
      },
      (value) => {
        if (value.targets[0])
          value.targets[0] = { ...value.targets[0], bindingSha256: "A".repeat(64) };
      },
      (value) => {
        if (value.targets[0])
          value.targets[0] = {
            ...value.targets[0],
            status: "draft",
            approvalId: null,
            approvedAt: null,
            revokedAt: null,
            revokedReason: null,
          };
      },
      (value) => {
        if (value.targets[0])
          value.targets[0] = { ...value.targets[0], updatedAt: "2027-01-01T00:00:00.000Z" };
      },
      (value) => {
        if (value.approvals[0])
          value.approvals[0] = { ...value.approvals[0], workspaceId: "growth", id: "tap_bad" };
      },
      (value) => {
        if (value.approvals[0] && value.targets[0]) {
          value.approvals[0] = {
            ...value.approvals[0],
            targetId: value.targets[0].id,
            targetRevision: 1,
          };
        }
      },
      (value) => {
        if (value.approvals[0] && value.targets[0]) {
          value.approvals[0] = { ...value.approvals[0], bindingSha256: "b".repeat(64) };
        }
      },
      (value) => {
        if (value.targets[0] && value.approvals[0]) {
          value.targets[0] = {
            ...value.targets[0],
            approvalId: "tap_99999999-9999-4999-8999-999999999999",
          };
        }
      },
      (value) => {
        value.targets.push({ ...value.targets[0], id: value.targets[0]?.id ?? "" } as ReviewTarget);
      },
    ];
    for (const [index, tamper] of tampers.entries()) {
      const copy = clone(base);
      tamper(copy);
      const mock = responseFetch(() => ({ body: copy }));
      const client = createStudioClient({
        fetch: mock.fetch,
        documentBase: "http://127.0.0.1:4317/",
      });
      await expectUnexpected(client.getTargetStudio("growth"), `tamper ${index}`);
    }
  });

  it("rejects revoked approval revisions that do not predate the current target revision", async () => {
    const fixture = setup();
    const created = fixture.service.createTarget("growth", {
      jobId: fixture.jobId,
      expectedJobRevision: fixture.jobRevision,
      expectedDraftRevision: fixture.draftRevision,
      expectedBrandRevision: fixture.brandRevision,
      input: baseInput(fixture.artifactId),
    });
    assert.equal(created.ok, true);
    if (!created.ok) throw new Error("fixture operation failed");
    const approved = fixture.service.approveTarget("growth", {
      targetId: created.target.id,
      expectedRevision: 1,
      confirmedBindingSha256: created.target.bindingSha256,
    });
    assert.equal(approved.ok, true);
    if (!approved.ok) throw new Error("fixture operation failed");
    const revoked = fixture.service.revokeTarget("growth", {
      targetId: created.target.id,
      expectedRevision: 2,
    });
    assert.equal(revoked.ok, true);
    if (!revoked.ok) throw new Error("fixture operation failed");
    const validData = clone({ targets: revoked.targets, approvals: revoked.approvals });
    const validMock = responseFetch(() => ({ body: validData }));
    const validClient = createStudioClient({
      fetch: validMock.fetch,
      documentBase: "http://127.0.0.1:4317/",
    });
    const loaded = await validClient.getTargetStudio("growth");
    assert.equal(loaded.approvals[0]?.targetRevision, 2);
    assert.equal(loaded.targets[0]?.revision, 3);
    const tampered = clone(validData);
    if (tampered.approvals[0])
      tampered.approvals[0] = { ...tampered.approvals[0], targetRevision: 3 };
    const tamperedMock = responseFetch(() => ({ body: tampered }));
    const tamperedClient = createStudioClient({
      fetch: tamperedMock.fetch,
      documentBase: "http://127.0.0.1:4317/",
    });
    await expectUnexpected(
      tamperedClient.getTargetStudio("growth"),
      "revoked revision equal target",
    );
  });
});

describe("StudioClient target mutations", () => {
  it("creates, saves, approves and revokes targets with exact request snapshots and responses", async () => {
    const fixture = setup();
    const draft = fixture.service.createTarget("growth", {
      jobId: fixture.jobId,
      expectedJobRevision: fixture.jobRevision,
      expectedDraftRevision: fixture.draftRevision,
      expectedBrandRevision: fixture.brandRevision,
      input: baseInput(fixture.artifactId),
    });
    assert.equal(draft.ok, true);
    if (!draft.ok) throw new Error("fixture operation failed");
    const createResponse = mutationBody({
      target: draft.target,
      approval: draft.approval,
      targets: draft.targets,
      approvals: draft.approvals,
    });
    const createRequest: CreateTargetRequest = {
      jobId: fixture.jobId,
      expectedJobRevision: fixture.jobRevision,
      expectedDraftRevision: fixture.draftRevision,
      expectedBrandRevision: fixture.brandRevision,
      input: baseInput(fixture.artifactId),
    };
    const createMock = responseFetch(() => ({ status: 201, body: createResponse }));
    const client = createStudioClient({
      fetch: createMock.fetch,
      documentBase: "http://127.0.0.1:4317/",
    });
    const created = await client.createTarget("growth", createRequest);
    assert.equal(created.target.id, draft.target.id);
    assert.equal(createMock.calls[0]?.url, "http://127.0.0.1:4317/api/workspaces/growth/targets");
    assert.equal(createMock.calls[0]?.init?.method, "POST");
    assert.deepEqual(JSON.parse(String(createMock.calls[0]?.init?.body)), createRequest);

    const savedResult = fixture.service.saveTarget("growth", {
      targetId: draft.target.id,
      expectedRevision: draft.target.revision,
      input: baseInput(fixture.artifactId, { title: "Saved title", scheduledTime: "11:00" }),
    });
    assert.equal(savedResult.ok, true);
    if (!savedResult.ok) throw new Error("fixture operation failed");
    const saveResponse = mutationBody({
      target: savedResult.target,
      approval: savedResult.approval,
      targets: savedResult.targets,
      approvals: savedResult.approvals,
    });
    const saveRequest: SaveTargetRequest = {
      targetId: draft.target.id,
      expectedRevision: draft.target.revision,
      input: baseInput(fixture.artifactId, { title: "Saved title", scheduledTime: "11:00" }),
    };
    const saveMock = responseFetch(() => ({ body: saveResponse }));
    const saveClient = createStudioClient({
      fetch: saveMock.fetch,
      documentBase: "http://127.0.0.1:4317/",
    });
    const saved = await saveClient.saveTarget("growth", saveRequest);
    assert.equal(saved.target.revision, 2);
    assert.equal(saved.target.title, "Saved title");

    const approvedResult = fixture.service.approveTarget("growth", {
      targetId: savedResult.target.id,
      expectedRevision: savedResult.target.revision,
      confirmedBindingSha256: savedResult.target.bindingSha256,
    });
    assert.equal(approvedResult.ok, true);
    if (!approvedResult.ok) throw new Error("fixture operation failed");
    const approveResponse = mutationBody({
      target: approvedResult.target,
      approval: approvedResult.approval,
      targets: approvedResult.targets,
      approvals: approvedResult.approvals,
    });
    const approveMock = responseFetch(() => ({ body: approveResponse }));
    const approveClient = createStudioClient({
      fetch: approveMock.fetch,
      documentBase: "http://127.0.0.1:4317/",
    });
    const approved = await approveClient.approveTarget("growth", {
      targetId: savedResult.target.id,
      expectedRevision: savedResult.target.revision,
      confirmedBindingSha256: savedResult.target.bindingSha256,
    });
    assert.equal(approved.target.status, "approved");
    assert.equal(approved.approval?.bindingSha256, savedResult.target.bindingSha256);

    const revokedResult = fixture.service.revokeTarget("growth", {
      targetId: approvedResult.target.id,
      expectedRevision: approvedResult.target.revision,
    });
    assert.equal(revokedResult.ok, true);
    if (!revokedResult.ok) throw new Error("fixture operation failed");
    const revokeResponse = mutationBody({
      target: revokedResult.target,
      approval: revokedResult.approval,
      targets: revokedResult.targets,
      approvals: revokedResult.approvals,
    });
    const revokeMock = responseFetch(() => ({ body: revokeResponse }));
    const revokeClient = createStudioClient({
      fetch: revokeMock.fetch,
      documentBase: "http://127.0.0.1:4317/",
    });
    const revoked = await revokeClient.revokeTarget("growth", {
      targetId: approvedResult.target.id,
      expectedRevision: approvedResult.target.revision,
    });
    assert.equal(revoked.target.status, "revoked");
    assert.equal(revoked.approval?.revokeReason, "manual");
  });

  it("rejects mismatched mutation request/response ids, revisions, snapshots, bindings and timestamps", async () => {
    const fixture = setup();
    const created = fixture.service.createTarget("growth", {
      jobId: fixture.jobId,
      expectedJobRevision: fixture.jobRevision,
      expectedDraftRevision: fixture.draftRevision,
      expectedBrandRevision: fixture.brandRevision,
      input: baseInput(fixture.artifactId),
    });
    assert.equal(created.ok, true);
    if (!created.ok) throw new Error("fixture operation failed");
    const approved = fixture.service.approveTarget("growth", {
      targetId: created.target.id,
      expectedRevision: created.target.revision,
      confirmedBindingSha256: created.target.bindingSha256,
    });
    assert.equal(approved.ok, true);
    if (!approved.ok) throw new Error("fixture operation failed");
    const createBase = mutationBody({
      target: created.target,
      approval: created.approval,
      targets: created.targets,
      approvals: created.approvals,
    });
    const createTamperCases: Array<(response: Mutable<TargetMutationResponse>) => void> = [
      (response) => {
        response.target = { ...response.target, jobId: "job_99999999-9999-4999-8999-999999999999" };
        response.targets = [response.target];
      },
      (response) => {
        response.target = { ...response.target, title: "Mismatched title" };
        response.targets = [response.target];
      },
      (response) => {
        response.target = {
          ...response.target,
          scheduledTime: "11:00",
          scheduledAt: "2027-01-02T02:00:00.000Z",
        };
        response.targets = [response.target];
      },
      (response) => {
        response.target = { ...response.target, status: "approved" };
        response.targets = [response.target];
      },
      (response) => {
        response.target = { ...response.target, revision: 2 };
        response.targets = [response.target];
      },
      (response) => {
        response.target = { ...response.target, caption: "Changed copy with original digest" };
        response.targets = [response.target];
      },
      (response) => {
        response.approval = clone(approved.approval);
      },
    ];
    for (const [index, mutate] of createTamperCases.entries()) {
      const copy = clone(createBase);
      mutate(copy);
      const mock = responseFetch(() => ({ status: 201, body: copy }));
      const client = createStudioClient({
        fetch: mock.fetch,
        documentBase: "http://127.0.0.1:4317/",
      });
      await expectUnexpected(
        client.createTarget("growth", {
          jobId: fixture.jobId,
          expectedJobRevision: fixture.jobRevision,
          expectedDraftRevision: fixture.draftRevision,
          expectedBrandRevision: fixture.brandRevision,
          input: baseInput(fixture.artifactId),
        }),
        `create tamper ${index}`,
      );
    }

    const saveBase = mutationBody({
      target: created.target,
      approval: null,
      targets: [created.target],
      approvals: [],
    });
    const saveTamperCases: Array<(response: Mutable<TargetMutationResponse>) => void> = [
      (response) => {
        response.target = { ...response.target, id: "tgt_99999999-9999-4999-8999-999999999999" };
        response.targets = [response.target];
      },
      (response) => {
        response.target = { ...response.target, revision: 3 };
        response.targets = [response.target];
      },
      (response) => {
        response.target = { ...response.target, artifactId: fixture.artifactId };
        // artifact id matches request by default; set title mismatch instead
        response.target = { ...response.target, title: "Other title" };
        response.targets = [response.target];
      },
      (response) => {
        response.target = { ...response.target, status: "approved" };
        response.targets = [response.target];
      },
      (response) => {
        response.target = { ...response.target, account: "@other" };
        response.targets = [response.target];
      },
    ];
    for (const [index, mutate] of saveTamperCases.entries()) {
      const copy = clone(saveBase);
      mutate(copy);
      const mock = responseFetch(() => ({ body: copy }));
      const client = createStudioClient({
        fetch: mock.fetch,
        documentBase: "http://127.0.0.1:4317/",
      });
      await expectUnexpected(
        client.saveTarget("growth", {
          targetId: created.target.id,
          expectedRevision: 1,
          input: baseInput(fixture.artifactId, { title: "Saved title", scheduledTime: "11:00" }),
        }),
        `save tamper ${index}`,
      );
    }

    const approveBase = mutationBody({
      target: approved.target,
      approval: approved.approval,
      targets: approved.targets,
      approvals: approved.approvals,
    });
    const validApproveMock = responseFetch(() => ({ body: clone(approveBase) }));
    const validApproveClient = createStudioClient({
      fetch: validApproveMock.fetch,
      documentBase: "http://127.0.0.1:4317/",
    });
    const acceptedApproval = await validApproveClient.approveTarget("growth", {
      targetId: approved.target.id,
      expectedRevision: approved.target.revision - 1,
      confirmedBindingSha256: approved.target.bindingSha256,
    });
    assert.equal(acceptedApproval.target.status, "approved");
    assert.equal(acceptedApproval.target.revision, approved.target.revision);
    assert.equal(acceptedApproval.approval?.id, approved.approval?.id);
    const approveTamperCases: Array<(response: Mutable<TargetMutationResponse>) => void> = [
      (response) => {
        if (response.target) response.target = { ...response.target, revision: 4 };
        response.targets = response.target ? [response.target] : [];
      },
      (response) => {
        if (response.target) response.target = { ...response.target, status: "draft" };
        response.targets = response.target ? [response.target] : [];
      },
      (response) => {
        if (response.target && response.approval) {
          response.approval = { ...response.approval, bindingSha256: "c".repeat(64) };
        }
        response.approvals = response.approval ? [response.approval] : [];
      },
      (response) => {
        if (response.target && response.approval) {
          response.approval = { ...response.approval, targetRevision: 1 };
        }
        response.approvals = response.approval ? [response.approval] : [];
      },
      (response) => {
        if (response.target && response.approval) {
          response.target = { ...response.target, id: "tgt_99999999-9999-4999-8999-999999999999" };
          response.targets = [response.target];
          response.approval = { ...response.approval, targetId: response.target.id };
          response.approvals = [response.approval];
        }
      },
      (response) => {
        if (response.target) {
          response.target = {
            ...response.target,
            caption: "Changed copy under original binding",
          };
          response.targets = [response.target];
        }
      },
      (response) => {
        response.approval = null;
      },
    ];
    for (const [index, mutate] of approveTamperCases.entries()) {
      const copy = clone(approveBase);
      mutate(copy);
      const mock = responseFetch(() => ({ body: copy }));
      const client = createStudioClient({
        fetch: mock.fetch,
        documentBase: "http://127.0.0.1:4317/",
      });
      await expectUnexpected(
        client.approveTarget("growth", {
          targetId: approved.target.id,
          expectedRevision: approved.target.revision - 1,
          confirmedBindingSha256: approved.target.bindingSha256,
        }),
        `approve tamper ${index}`,
      );
    }

    const revoked = fixture.service.revokeTarget("growth", {
      targetId: approved.target.id,
      expectedRevision: approved.target.revision,
    });
    assert.equal(revoked.ok, true);
    if (!revoked.ok) throw new Error("fixture operation failed");
    const revokeBase = mutationBody({
      target: revoked.target,
      approval: revoked.approval,
      targets: revoked.targets,
      approvals: revoked.approvals,
    });
    const revokeTamperCases: Array<(response: Mutable<TargetMutationResponse>) => void> = [
      (response) => {
        if (response.target) response.target = { ...response.target, status: "approved" };
        response.targets = response.target ? [response.target] : [];
      },
      (response) => {
        if (response.target) response.target = { ...response.target, revokedReason: "changed" };
        response.targets = response.target ? [response.target] : [];
      },
      (response) => {
        if (response.approval)
          response.approval = { ...response.approval, revokeReason: "changed" };
        response.approvals = response.approval ? [response.approval] : [];
      },
      (response) => {
        if (response.target) response.target = { ...response.target, revision: 5 };
        response.targets = response.target ? [response.target] : [];
      },
      (response) => {
        if (response.target && response.approval) {
          response.approval = { ...response.approval, revokedAt: "2027-01-01T00:00:00.000Z" };
        }
        response.approvals = response.approval ? [response.approval] : [];
      },
      (response) => {
        if (response.target) {
          response.target = {
            ...response.target,
            title: "Changed revoked copy under original digest",
          };
          response.targets = [response.target];
        }
      },
    ];
    for (const [index, mutate] of revokeTamperCases.entries()) {
      const copy = clone(revokeBase);
      mutate(copy);
      const mock = responseFetch(() => ({ body: copy }));
      const client = createStudioClient({
        fetch: mock.fetch,
        documentBase: "http://127.0.0.1:4317/",
      });
      await expectUnexpected(
        client.revokeTarget("growth", {
          targetId: approved.target.id,
          expectedRevision: approved.target.revision,
        }),
        `revoke tamper ${index}`,
      );
    }
  });

  it("rejects changed copy that keeps the original snapshot digest on create and save mutations even when the response copy matches the request", async () => {
    const fixture = setup();
    const created = fixture.service.createTarget("growth", {
      jobId: fixture.jobId,
      expectedJobRevision: fixture.jobRevision,
      expectedDraftRevision: fixture.draftRevision,
      expectedBrandRevision: fixture.brandRevision,
      input: baseInput(fixture.artifactId),
    });
    assert.equal(created.ok, true);
    if (!created.ok) throw new Error("fixture operation failed");
    const tamperedCreate = mutationBody({
      target: { ...created.target, caption: "Request matching changed copy" },
      approval: null,
      targets: [{ ...created.target, caption: "Request matching changed copy" }],
      approvals: [],
    });
    const createMock = responseFetch(() => ({ status: 201, body: tamperedCreate }));
    const createClient = createStudioClient({
      fetch: createMock.fetch,
      documentBase: "http://127.0.0.1:4317/",
    });
    await expectUnexpected(
      createClient.createTarget("growth", {
        jobId: fixture.jobId,
        expectedJobRevision: fixture.jobRevision,
        expectedDraftRevision: fixture.draftRevision,
        expectedBrandRevision: fixture.brandRevision,
        input: baseInput(fixture.artifactId, { caption: "Request matching changed copy" }),
      }),
      "create copy mismatch keeps digest",
    );
    const tamperedSaveTarget = {
      ...created.target,
      revision: 2,
      title: "Request matching changed title",
      scheduledTime: "11:00",
      scheduledAt: "2027-01-02T02:00:00.000Z",
    };
    const tamperedSave = mutationBody({
      target: tamperedSaveTarget,
      approval: null,
      targets: [tamperedSaveTarget],
      approvals: [],
    });
    const saveMock = responseFetch(() => ({ body: tamperedSave }));
    const saveClient = createStudioClient({
      fetch: saveMock.fetch,
      documentBase: "http://127.0.0.1:4317/",
    });
    await expectUnexpected(
      saveClient.saveTarget("growth", {
        targetId: created.target.id,
        expectedRevision: 1,
        input: baseInput(fixture.artifactId, {
          title: "Request matching changed title",
          scheduledTime: "11:00",
        }),
      }),
      "save copy mismatch keeps digest",
    );
  });

  it("accepts released draft responses without approvals and rejects mismatched released draft transformations", async () => {
    const fixture = setup();
    const created = fixture.service.createTarget("growth", {
      jobId: fixture.jobId,
      expectedJobRevision: fixture.jobRevision,
      expectedDraftRevision: fixture.draftRevision,
      expectedBrandRevision: fixture.brandRevision,
      input: baseInput(fixture.artifactId),
    });
    assert.equal(created.ok, true);
    if (!created.ok) throw new Error("fixture operation failed");
    const released = fixture.service.revokeTarget("growth", {
      targetId: created.target.id,
      expectedRevision: 1,
    });
    assert.equal(released.ok, true);
    if (!released.ok) throw new Error("fixture operation failed");
    assert.equal(released.approval, null);
    assert.equal(released.target.status, "revoked");
    assert.equal(released.target.revokedReason, "manual");
    assert.equal(released.target.approvalId, null);
    const validResponse = mutationBody({
      target: released.target,
      approval: null,
      targets: [released.target],
      approvals: [],
    });
    const validMock = responseFetch(() => ({ body: validResponse }));
    const validClient = createStudioClient({
      fetch: validMock.fetch,
      documentBase: "http://127.0.0.1:4317/",
    });
    const result = await validClient.revokeTarget("growth", {
      targetId: created.target.id,
      expectedRevision: 1,
    });
    assert.equal(result.target.status, "revoked");
    assert.equal(result.approval, null);
    const tampered = clone(validResponse);
    tampered.target = { ...tampered.target, revokedReason: "changed" };
    tampered.targets = [tampered.target];
    const tamperedMock = responseFetch(() => ({ body: tampered }));
    const tamperedClient = createStudioClient({
      fetch: tamperedMock.fetch,
      documentBase: "http://127.0.0.1:4317/",
    });
    await expectUnexpected(
      tamperedClient.revokeTarget("growth", {
        targetId: created.target.id,
        expectedRevision: 1,
      }),
      "draft release reason mismatch",
    );
  });

  it("rejects consecutive approval revisions per target on reads and approval responses while accepting separated history", async () => {
    const fixture = setup();
    const created = fixture.service.createTarget("growth", {
      jobId: fixture.jobId,
      expectedJobRevision: fixture.jobRevision,
      expectedDraftRevision: fixture.draftRevision,
      expectedBrandRevision: fixture.brandRevision,
      input: baseInput(fixture.artifactId),
    });
    assert.equal(created.ok, true);
    if (!created.ok) throw new Error("fixture operation failed");
    const first = fixture.service.approveTarget("growth", {
      targetId: created.target.id,
      expectedRevision: 1,
      confirmedBindingSha256: created.target.bindingSha256,
    });
    assert.equal(first.ok, true);
    if (!first.ok) throw new Error("fixture operation failed");
    const revoked = fixture.service.revokeTarget("growth", {
      targetId: created.target.id,
      expectedRevision: 2,
    });
    assert.equal(revoked.ok, true);
    if (!revoked.ok) throw new Error("fixture operation failed");
    const second = fixture.service.approveTarget("growth", {
      targetId: created.target.id,
      expectedRevision: 3,
      confirmedBindingSha256: created.target.bindingSha256,
    });
    assert.equal(second.ok, true);
    if (!second.ok) throw new Error("fixture operation failed");
    const validReadData = {
      targets: clone(second.targets),
      approvals: clone(second.approvals),
    };
    const validReadMock = responseFetch(() => ({ body: validReadData }));
    const validReadClient = createStudioClient({
      fetch: validReadMock.fetch,
      documentBase: "http://127.0.0.1:4317/",
    });
    const loaded = await validReadClient.getTargetStudio("growth");
    assert.deepEqual(
      loaded.approvals.map((approval) => `${approval.status}:${approval.targetRevision}`).sort(),
      ["approved:4", "revoked:2"],
    );

    const tamperedRead = clone(validReadData);
    const revokedReadApproval = tamperedRead.approvals.find(
      (approval) => approval.status === "revoked",
    );
    assert.ok(revokedReadApproval !== undefined);
    if (revokedReadApproval === undefined) throw new Error("fixture operation failed");
    revokedReadApproval.targetRevision = 3;
    const tamperedReadMock = responseFetch(() => ({ body: tamperedRead }));
    const tamperedReadClient = createStudioClient({
      fetch: tamperedReadMock.fetch,
      documentBase: "http://127.0.0.1:4317/",
    });
    await expectUnexpected(
      tamperedReadClient.getTargetStudio("growth"),
      "consecutive approval revisions on read",
    );

    const validApproveBase = mutationBody({
      target: second.target,
      approval: second.approval ?? null,
      targets: second.targets,
      approvals: second.approvals,
    });
    const validApproveMock = responseFetch(() => ({ body: clone(validApproveBase) }));
    const validApproveClient = createStudioClient({
      fetch: validApproveMock.fetch,
      documentBase: "http://127.0.0.1:4317/",
    });
    const accepted = await validApproveClient.approveTarget("growth", {
      targetId: created.target.id,
      expectedRevision: 3,
      confirmedBindingSha256: created.target.bindingSha256,
    });
    assert.equal(accepted.target.revision, 4);
    assert.equal(accepted.approval?.targetRevision, 4);
    assert.equal(accepted.approvals.length, 2);

    const tamperedApprove = clone(validApproveBase);
    const revokedMutationApproval = tamperedApprove.approvals.find(
      (approval) => approval.status === "revoked",
    );
    assert.ok(revokedMutationApproval !== undefined);
    if (revokedMutationApproval === undefined) throw new Error("fixture operation failed");
    revokedMutationApproval.targetRevision = 3;
    const tamperedApproveMock = responseFetch(() => ({ body: tamperedApprove }));
    const tamperedApproveClient = createStudioClient({
      fetch: tamperedApproveMock.fetch,
      documentBase: "http://127.0.0.1:4317/",
    });
    await expectUnexpected(
      tamperedApproveClient.approveTarget("growth", {
        targetId: created.target.id,
        expectedRevision: 3,
        confirmedBindingSha256: created.target.bindingSha256,
      }),
      "consecutive approval revisions on mutation response",
    );
  });

  it("validates request fields locally before fetch and surfaces server error codes", async () => {
    const fixture = setup();
    const mock = responseFetch(() => ({ body: {} }));
    const client = createStudioClient({
      fetch: mock.fetch,
      documentBase: "http://127.0.0.1:4317/",
    });
    const base = {
      jobId: fixture.jobId,
      expectedJobRevision: fixture.jobRevision,
      expectedDraftRevision: fixture.draftRevision,
      expectedBrandRevision: fixture.brandRevision,
      input: baseInput(fixture.artifactId),
    };
    const invalidInputs: Array<Partial<TargetInput>> = [
      { account: "bad account" },
      { title: "" },
      { title: "x".repeat(101) },
      { caption: "x".repeat(501) },
      { caption: "line\nbreak" },
      { format: "4:3" as ReviewTarget["format"] as TargetInput["format"] },
      { channel: "x" as ReviewTarget["channel"] as TargetInput["channel"] },
      { artifactId: "art_bad" },
      { scheduledDate: "2027-02-30" },
      { scheduledTime: "10:07" },
    ];
    for (const patch of invalidInputs) {
      await expectInvalid(
        client.createTarget("growth", { ...base, input: { ...base.input, ...patch } }),
      );
    }
    await expectInvalid(client.createTarget("growth", { ...base, expectedJobRevision: 0 }));
    await expectInvalid(client.createTarget("growth", { ...base, jobId: "job_bad" }));
    await expectInvalid(
      client.saveTarget("growth", { targetId: "tgt_bad", expectedRevision: 1, input: base.input }),
    );
    await expectInvalid(
      client.approveTarget("growth", {
        targetId: createdId(),
        expectedRevision: 1,
        confirmedBindingSha256: "bad",
      }),
    );
    await expectInvalid(
      client.revokeTarget("growth", { targetId: createdId(), expectedRevision: 0 }),
    );
    assert.equal(mock.calls.length, 0);

    const conflictMock = responseFetch(() => ({
      status: 409,
      body: { error: { code: "conflict", message: "Target slot conflict." } },
    }));
    const conflictClient = createStudioClient({
      fetch: conflictMock.fetch,
      documentBase: "http://127.0.0.1:4317/",
    });
    await assert.rejects(conflictClient.createTarget("growth", base), (error: unknown) => {
      assert.equal(error instanceof StudioClientError, true);
      assert.equal((error as StudioClientError).code, "conflict");
      return true;
    });
  });
});

function createdId(): string {
  return "tgt_11111111-1111-4111-8111-111111111111";
}
