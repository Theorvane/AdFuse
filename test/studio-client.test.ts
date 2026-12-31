import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createStudioClient, StudioClientError } from "../frontend/src/sources/client.ts";
import type { SaveSourceOptions, Source } from "../src/studio.ts";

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

function source(overrides: Partial<Source> = {}): Source {
  return {
    id: "src_test",
    workspaceId: "growth",
    kind: "webpage",
    url: "https://example.com/product",
    title: "Example",
    content: "Pasted facts",
    provenance: "pasted",
    revision: 1,
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
    ...overrides,
  };
}

describe("StudioClient contract", () => {
  it("normalizes relative API bases against document.baseURI and encodes identifiers", async () => {
    const rootStub = createFetchStub([jsonResponse(200, { sources: [] })]);
    const rootClient = createStudioClient({
      fetch: rootStub.fetchFn,
      documentBase: "http://127.0.0.1:4173/",
    });
    assert.deepEqual(await rootClient.listSources("growth"), []);
    assert.equal(rootStub.calls[0]?.url, "http://127.0.0.1:4173/api/workspaces/growth/sources");
    assert.equal(rootStub.calls[0]?.init.method, "GET");
    assert.equal(rootStub.calls[0]?.init.credentials, "same-origin");

    const encodedStub = createFetchStub([jsonResponse(200, { sources: [] })]);
    const subpathClient = createStudioClient({
      fetch: encodedStub.fetchFn,
      apiBase: "./api",
      documentBase: "http://127.0.0.1:4173/studio/",
    });
    assert.deepEqual(await subpathClient.listSources("growth/one?x=1"), []);
    assert.equal(
      encodedStub.calls[0]?.url,
      "http://127.0.0.1:4173/studio/api/workspaces/growth%2Fone%3Fx%3D1/sources",
    );

    const customStub = createFetchStub([jsonResponse(200, { sources: [] })]);
    const customClient = createStudioClient({
      fetch: customStub.fetchFn,
      apiBase: "/custom-api",
      documentBase: "http://127.0.0.1:4173/studio/",
    });
    await customClient.listSources("launch");
    assert.equal(
      customStub.calls[0]?.url,
      "http://127.0.0.1:4173/custom-api/workspaces/launch/sources",
    );
  });

  it("rejects external, cross-origin, and malformed API bases", () => {
    const stub = createFetchStub([]);
    const documentBase = "http://127.0.0.1:4173/studio/";
    const invalidBases = [
      "",
      "   ",
      "https://example.invalid/api/",
      "//example.invalid/api/",
      "./api/?x=1",
      "./api/#hash",
      "\\\\example.invalid\\api\\",
      "javascript:alert(1)",
    ];
    for (const apiBase of invalidBases) {
      assert.throws(
        () => createStudioClient({ fetch: stub.fetchFn, apiBase, documentBase }),
        Error,
        apiBase,
      );
    }
    assert.throws(() =>
      createStudioClient({ fetch: stub.fetchFn, documentBase: "file:///tmp/index.html" }),
    );
    assert.throws(() => createStudioClient({ fetch: stub.fetchFn, documentBase: "not a url" }));
  });

  it("builds create and edit requests and returns validated sources", async () => {
    const created = source();
    const edited = source({ id: "src_edited", revision: 2, title: "Edited" });
    const stub = createFetchStub([
      jsonResponse(200, { sources: [created] }),
      jsonResponse(201, { source: created }),
      jsonResponse(200, { source: edited }),
    ]);
    const client = createStudioClient({
      fetch: stub.fetchFn,
      documentBase: "http://127.0.0.1:4173/",
    });

    assert.deepEqual(await client.listSources("growth"), [created]);

    const input = {
      kind: "webpage" as const,
      url: "https://example.com/product",
      content: "Pasted facts",
    };
    assert.deepEqual(await client.saveSource("growth", input), created);
    const createCall = stub.calls[1];
    assert.equal(createCall?.url, "http://127.0.0.1:4173/api/workspaces/growth/sources");
    assert.equal(createCall?.init.method, "POST");
    assert.equal(createCall?.init.credentials, "same-origin");
    assert.deepEqual(createCall?.init.headers, {
      Accept: "application/json",
      "Content-Type": "application/json",
    });
    assert.deepEqual(JSON.parse(String(createCall?.init.body)), { input });

    assert.deepEqual(
      await client.saveSource("growth", input, {
        sourceId: "src_edited",
        expectedRevision: 1,
        useSample: true,
      }),
      edited,
    );
    assert.deepEqual(JSON.parse(String(stub.calls[2]?.init.body)), {
      input,
      sourceId: "src_edited",
      expectedRevision: 1,
      useSample: true,
    });
  });

  it("rejects malformed success responses as unavailable errors", async () => {
    const invalidPayloads: unknown[] = [
      null,
      { sources: "not-an-array" },
      { sources: [null] },
      { sources: [source({ workspaceId: "launch" })] },
      { sources: [source({ content: "" })] },
      { sources: [source({ revision: 0 })] },
      { sources: [source({ revision: -1 })] },
      { sources: [source({ revision: 1.5 })] },
      { sources: [source({ revision: 2 ** 53 })] },
      { sources: [source({ revision: Number.MAX_VALUE })] },
      { sources: [source({ provenance: "fetched" as Source["provenance"] })] },
      { sources: [source({ url: 42 as unknown as string })] },
    ];
    for (const payload of invalidPayloads) {
      const stub = createFetchStub([jsonResponse(200, payload)]);
      const client = createStudioClient({
        fetch: stub.fetchFn,
        documentBase: "http://127.0.0.1:4173/",
      });
      await assert.rejects(
        async () => await client.listSources("growth"),
        (error: unknown) => {
          assert.ok(error instanceof StudioClientError);
          assert.equal(error.code, "unavailable");
          return true;
        },
      );
    }

    const savePayloads: unknown[] = [
      {},
      { source: null },
      { source: source({ workspaceId: "launch" }) },
    ];
    for (const payload of savePayloads) {
      const stub = createFetchStub([jsonResponse(200, payload)]);
      const client = createStudioClient({
        fetch: stub.fetchFn,
        documentBase: "http://127.0.0.1:4173/",
      });
      await assert.rejects(
        async () => await client.saveSource("growth", { kind: "manual", content: "Facts" }),
        (error: unknown) => {
          assert.ok(error instanceof StudioClientError);
          assert.equal(error.code, "unavailable");
          return true;
        },
      );
    }

    const invalidJsonStub = createFetchStub([new Response("not json", { status: 200 })]);
    const invalidJsonClient = createStudioClient({
      fetch: invalidJsonStub.fetchFn,
      documentBase: "http://127.0.0.1:4173/",
    });
    await assert.rejects(
      async () => await invalidJsonClient.listSources("growth"),
      (error: unknown) => {
        assert.ok(error instanceof StudioClientError);
        assert.equal(error.code, "unavailable");
        return true;
      },
    );
  });

  it("rejects edit responses with mismatched ids or unexpected revisions", async () => {
    const input = { kind: "manual" as const, content: "Facts" };
    const invalidEdits: Array<{ readonly payload: unknown; readonly options: SaveSourceOptions }> =
      [
        {
          payload: { source: source({ id: "src_other", revision: 2 }) },
          options: { sourceId: "src_edited", expectedRevision: 1 },
        },
        {
          payload: { source: source({ id: "src_edited", revision: 1 }) },
          options: { sourceId: "src_edited", expectedRevision: 1 },
        },
        {
          payload: { source: source({ id: "src_edited", revision: 3 }) },
          options: { sourceId: "src_edited", expectedRevision: 1 },
        },
        {
          payload: { source: source({ id: "src_edited", revision: 2 }) },
          options: { sourceId: "src_edited" },
        },
        {
          payload: { source: source({ id: "src_edited", revision: 2 }) },
          options: { expectedRevision: 1 },
        },
        {
          payload: { source: source({ id: "src_edited", workspaceId: "launch", revision: 2 }) },
          options: { sourceId: "src_edited", expectedRevision: 1 },
        },
        {
          payload: { source: source({ id: "src_edited", revision: 2 ** 53 }) },
          options: { sourceId: "src_edited", expectedRevision: 2 ** 53 },
        },
        {
          payload: { source: source({ id: "src_edited", revision: 1.5 }) },
          options: { sourceId: "src_edited", expectedRevision: 1.5 },
        },
        {
          payload: { source: source({ id: "src_edited", revision: Number.MAX_SAFE_INTEGER }) },
          options: { sourceId: "src_edited", expectedRevision: Number.MAX_SAFE_INTEGER },
        },
      ];

    for (const invalid of invalidEdits) {
      const stub = createFetchStub([jsonResponse(200, invalid.payload)]);
      const client = createStudioClient({
        fetch: stub.fetchFn,
        documentBase: "http://127.0.0.1:4173/",
      });
      await assert.rejects(
        async () => await client.saveSource("growth", input, invalid.options),
        (error: unknown) => {
          assert.ok(error instanceof StudioClientError);
          assert.equal(error.code, "unavailable");
          return true;
        },
      );
    }

    const edited = source({ id: "src_edited", revision: 2, title: "Edited" });
    const validStub = createFetchStub([jsonResponse(200, { source: edited })]);
    const validClient = createStudioClient({
      fetch: validStub.fetchFn,
      documentBase: "http://127.0.0.1:4173/",
    });
    assert.deepEqual(
      await validClient.saveSource("growth", input, {
        sourceId: "src_edited",
        expectedRevision: 1,
      }),
      edited,
    );
  });

  it("maps validation, conflict, server, and network failures", async () => {
    const cases: Array<{
      readonly response: Response | Error;
      readonly code: "invalid" | "conflict" | "unauthorized" | "forbidden" | "unavailable";
      readonly issues?: readonly string[];
    }> = [
      {
        response: jsonResponse(400, {
          error: { code: "invalid", message: "Bad input", issues: ["url must be valid"] },
        }),
        code: "invalid",
        issues: ["url must be valid"],
      },
      {
        response: jsonResponse(409, {
          error: { code: "conflict", message: "Revision conflict" },
        }),
        code: "conflict",
      },
      {
        response: jsonResponse(503, {
          error: { code: "unavailable", message: "Service unavailable" },
        }),
        code: "unavailable",
      },
      { response: new Response("boom", { status: 500 }), code: "unavailable" },
      { response: new Response("bad", { status: 400 }), code: "invalid" },
      {
        response: jsonResponse(401, {
          error: { code: "unauthorized", message: "로그인이 필요합니다." },
        }),
        code: "unauthorized",
      },
      {
        response: jsonResponse(403, {
          error: { code: "forbidden", message: "관리자 권한이 필요합니다." },
        }),
        code: "forbidden",
      },
      { response: new Response("unauthorized", { status: 401 }), code: "unauthorized" },
      { response: new Response("forbidden", { status: 403 }), code: "forbidden" },
      {
        response: jsonResponse(401, { error: { code: "weird", message: "unknown" } }),
        code: "unauthorized",
      },
      {
        response: jsonResponse(403, { error: { code: "weird", message: "unknown" } }),
        code: "forbidden",
      },
      { response: new TypeError("fetch failed"), code: "unavailable" },
      {
        response: jsonResponse(418, { error: { code: "weird", message: "unknown" } }),
        code: "invalid",
      },
    ];

    for (const testCase of cases) {
      const stub = createFetchStub([testCase.response]);
      const client = createStudioClient({
        fetch: stub.fetchFn,
        documentBase: "http://127.0.0.1:4173/",
      });
      await assert.rejects(
        async () => await client.saveSource("growth", { kind: "manual", content: "Facts" }),
        (error: unknown) => {
          assert.ok(error instanceof StudioClientError);
          assert.equal(error.name, "StudioClientError");
          assert.equal(error.code, testCase.code);
          if (testCase.issues !== undefined) assert.deepEqual(error.issues, testCase.issues);
          return true;
        },
      );
    }
  });

  it("invokes onUnauthorized for HTTP 401 only", async () => {
    let unauthorizedCalls = 0;
    const stub = createFetchStub([
      new Response("unauthorized", { status: 401 }),
      jsonResponse(403, { error: { code: "forbidden", message: "Forbidden" } }),
    ]);
    const client = createStudioClient({
      fetch: stub.fetchFn,
      documentBase: "http://127.0.0.1:4173/",
      onUnauthorized: () => {
        unauthorizedCalls += 1;
      },
    });
    await assert.rejects(
      () => client.saveSource("growth", { kind: "manual", content: "Facts" }),
      (error: unknown) => error instanceof StudioClientError && error.code === "unauthorized",
    );
    assert.equal(unauthorizedCalls, 1);
    await assert.rejects(
      () => client.saveSource("growth", { kind: "manual", content: "Facts" }),
      (error: unknown) => error instanceof StudioClientError && error.code === "forbidden",
    );
    assert.equal(unauthorizedCalls, 1);
  });
});
