import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createStudioClient, StudioClientError } from "../frontend/src/sources/client.ts";
import type {
  BrandSnapshot,
  ComposerState,
  ComposerStateInput,
  StoryboardDraft,
  StoryboardDraftInput,
  StoryboardScene,
  StoryboardValueProposition,
} from "../src/studio.ts";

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

function brandSnapshot(overrides: Partial<BrandSnapshot> = {}): BrandSnapshot {
  return {
    brandRevision: 1,
    preset: "theorvane",
    name: "Theorvane",
    accent: "#EA1C6F",
    ink: "#17131A",
    paper: "#F7F3EC",
    tone: "단정하고 단호한 에디토리얼",
    mediaAssets: [{ kind: "logo", label: "Logo", filename: "logo.svg" }],
    ...overrides,
  };
}

function scene(
  role: StoryboardScene["role"],
  overrides: Partial<StoryboardScene> = {},
): StoryboardScene {
  return {
    role,
    title: `${role} title`,
    script: `${role} script`,
    caption: `${role} caption`,
    durationSeconds: 5,
    ...overrides,
  };
}

function draft(overrides: Partial<StoryboardDraft> = {}): StoryboardDraft {
  const base: StoryboardDraft = {
    id: "drf_test",
    workspaceId: "growth",
    sourceId: "src_seed_manual",
    sourceKind: "manual",
    sourceTitle: "Seed Manual",
    name: "Test Storyboard",
    tone: "단정하고 단호한 에디토리얼",
    valuePropositions: [
      { title: "한 소스, 네 채널", body: "소스의 사실을 네 장면으로 재구성합니다." },
      { title: "승인 전에는 비용 0원", body: "승인 뒤에만 생성을 시작합니다." },
      { title: "흔들리지 않는 브랜드", body: "팔레트와 톤을 일관되게 적용합니다." },
    ],
    scenes: [
      scene("hook", { durationSeconds: 3 }),
      scene("problem", { durationSeconds: 6 }),
      scene("demo", { durationSeconds: 8 }),
      scene("cta", { durationSeconds: 6 }),
    ],
    channelCopies: {
      youtube: { title: "Story | YouTube", caption: "Hook #Shorts" },
      instagram: { title: "Story | Reels", caption: "Hook #Reels" },
      tiktok: { title: "Story | TikTok", caption: "Hook #TikTok" },
    },
    captionsEnabled: true,
    brandSnapshot: brandSnapshot(),
    brandSnapshotStale: false,
    revision: 1,
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
  };
  return { ...base, ...overrides };
}

function composerState(overrides: Partial<ComposerState> = {}): ComposerState {
  return {
    workspaceId: "growth",
    activeDraftId: "drf_test",
    previewFormat: "9:16",
    previewChannel: "youtube",
    selectedSceneRole: "hook",
    revision: 2,
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
    ...overrides,
  };
}

const draftInput: StoryboardDraftInput = {
  name: "Edited Storyboard",
  tone: "친근하고 명확한 설명형",
  scenes: [
    scene("cta", { durationSeconds: 7 }),
    scene("hook", { durationSeconds: 4 }),
    scene("problem", { durationSeconds: 5 }),
    scene("demo", { durationSeconds: 9 }),
  ],
  channelCopies: {
    youtube: { title: "Edited YouTube", caption: "Edited YouTube caption" },
    instagram: { title: "Edited Reels", caption: "Edited Reels caption" },
    tiktok: { title: "Edited TikTok", caption: "Edited TikTok caption" },
  },
  captionsEnabled: false,
};

const stateInput: ComposerStateInput = {
  activeDraftId: "drf_test",
  previewFormat: "4:5",
  previewChannel: "tiktok",
  selectedSceneRole: "cta",
};

describe("StudioClient storyboard and composer contract", () => {
  it("reads drafts and creates, saves, and reapplies them with strict response validation", async () => {
    const created = draft();
    const saved = draft({
      name: "Edited Storyboard",
      tone: "친근하고 명확한 설명형",
      scenes: draftInput.scenes,
      channelCopies: draftInput.channelCopies,
      captionsEnabled: false,
      revision: 2,
      brandSnapshotStale: true,
    });
    const reapplied = draft({
      name: "Edited Storyboard",
      tone: "친근하고 명확한 설명형",
      scenes: draftInput.scenes,
      channelCopies: draftInput.channelCopies,
      captionsEnabled: false,
      revision: 3,
      brandSnapshot: brandSnapshot({ brandRevision: 2 }),
      brandSnapshotStale: false,
    });
    const stub = createFetchStub([
      jsonResponse(200, { drafts: [created] }),
      jsonResponse(201, { draft: created, composerState: composerState() }),
      jsonResponse(200, { draft: saved }),
      jsonResponse(200, { draft: reapplied }),
    ]);
    const client = createStudioClient({
      fetch: stub.fetchFn,
      apiBase: "./api/",
      documentBase: "http://127.0.0.1:4173/studio/",
    });

    assert.deepEqual(await client.listDrafts("growth"), [created]);
    assert.equal(stub.calls[0]?.url, "http://127.0.0.1:4173/studio/api/workspaces/growth/drafts");
    assert.equal(stub.calls[0]?.init.method, "GET");

    const createResponse = await client.createDraft("growth", { sourceId: "src_seed_manual" });
    assert.deepEqual(createResponse, { draft: created, composerState: composerState() });
    assert.equal(stub.calls[1]?.url, "http://127.0.0.1:4173/studio/api/workspaces/growth/drafts");
    assert.equal(stub.calls[1]?.init.method, "POST");
    assert.deepEqual(JSON.parse(String(stub.calls[1]?.init.body)), {
      sourceId: "src_seed_manual",
    });

    assert.deepEqual(
      await client.saveDraft("growth", draftInput, { draftId: "drf_test", expectedRevision: 1 }),
      saved,
    );
    assert.deepEqual(JSON.parse(String(stub.calls[2]?.init.body)), {
      draftId: "drf_test",
      expectedRevision: 1,
      input: draftInput,
    });

    assert.deepEqual(
      await client.reapplyDraftBrand("growth", { draftId: "drf_test", expectedRevision: 2 }),
      reapplied,
    );
    assert.deepEqual(JSON.parse(String(stub.calls[3]?.init.body)), {
      draftId: "drf_test",
      expectedRevision: 2,
      reapplyBrand: true,
    });
  });

  it("reads and saves composer state with expected revision checks", async () => {
    const initial = composerState({ activeDraftId: null, revision: 1, previewChannel: "youtube" });
    const saved = composerState({
      activeDraftId: "drf_test",
      previewFormat: "4:5",
      previewChannel: "tiktok",
      selectedSceneRole: "cta",
      revision: 2,
    });
    const stub = createFetchStub([
      jsonResponse(200, { composerState: initial }),
      jsonResponse(200, { composerState: saved }),
    ]);
    const client = createStudioClient({
      fetch: stub.fetchFn,
      documentBase: "http://127.0.0.1:4173/",
    });
    assert.deepEqual(await client.getComposerState("growth"), initial);
    assert.equal(stub.calls[0]?.url, "http://127.0.0.1:4173/api/workspaces/growth/composer");
    assert.deepEqual(
      await client.saveComposerState("growth", stateInput, { expectedRevision: 1 }),
      saved,
    );
    assert.equal(stub.calls[1]?.init.method, "POST");
    assert.deepEqual(JSON.parse(String(stub.calls[1]?.init.body)), {
      expectedRevision: 1,
      input: stateInput,
    });
  });

  it("rejects malformed storyboard draft responses and invalid media/revision metadata", async () => {
    const badValueProps: StoryboardValueProposition[] = [
      { title: "one", body: "body" },
      { title: "two", body: "body" },
    ];
    const invalidPayloads: unknown[] = [
      null,
      {},
      { drafts: [draft({ workspaceId: "launch" })] },
      { drafts: [draft({ id: " " })] },
      { drafts: [draft({ sourceId: "" })] },
      { drafts: [draft({ sourceKind: "podcast" as StoryboardDraft["sourceKind"] })] },
      { drafts: [draft({ name: "bad\u0001name" })] },
      { drafts: [draft({ name: "x".repeat(61) })] },
      { drafts: [draft({ tone: "unknown" as StoryboardDraft["tone"] })] },
      { drafts: [draft({ valuePropositions: badValueProps })] },
      {
        drafts: [
          draft({
            valuePropositions: [
              { title: "a", body: "b" },
              { title: "c", body: "d" },
              { title: "e", body: "x".repeat(181) },
            ],
          }),
        ],
      },
      { drafts: [draft({ scenes: draftInput.scenes.slice(0, 3) })] },
      {
        drafts: [
          draft({
            scenes: draftInput.scenes.map((item, index) =>
              index === 1 ? { ...item, role: "cta" as const } : item,
            ),
          }),
        ],
      },
      {
        drafts: [
          draft({
            scenes: draftInput.scenes.map((item, index) =>
              index === 0 ? { ...item, durationSeconds: 31 } : item,
            ),
          }),
        ],
      },
      {
        drafts: [
          draft({
            channelCopies: {
              ...draft().channelCopies,
              instagram: { title: "bad", caption: "x".repeat(301) },
            },
          }),
        ],
      },
      {
        drafts: [
          draft({
            brandSnapshot: brandSnapshot({
              mediaAssets: [{ kind: "logo", label: "Bad", filename: "../escape.svg" }],
            }),
          }),
        ],
      },
      {
        drafts: [
          draft({
            brandSnapshot: brandSnapshot({
              mediaAssets: [
                { kind: "logo", label: "Dup", filename: "a.svg" },
                { kind: "logo", label: "Dup2", filename: "A.SVG" },
              ],
            }),
          }),
        ],
      },
      { drafts: [draft({ brandSnapshotStale: "no" as unknown as boolean })] },
      { drafts: [draft({ brandSnapshot: brandSnapshot({ brandRevision: 2 ** 53 }) })] },
      { drafts: [draft({ revision: 1.5 })] },
      { drafts: [draft({ revision: 2 ** 53 })] },
    ];
    for (const payload of invalidPayloads) {
      const stub = createFetchStub([jsonResponse(200, payload)]);
      const client = createStudioClient({
        fetch: stub.fetchFn,
        documentBase: "http://127.0.0.1:4173/",
      });
      await assert.rejects(
        async () => await client.listDrafts("growth"),
        (error: unknown) => {
          assert.ok(error instanceof StudioClientError);
          assert.equal(error.code, "unavailable");
          return true;
        },
      );
    }

    const invalidCreates: unknown[] = [
      { draft: draft({ sourceId: "src_other" }), composerState: composerState() },
      { draft: draft({ revision: 2 }), composerState: composerState() },
      { draft: draft(), composerState: composerState({ activeDraftId: "drf_other" }) },
      { draft: draft() },
    ];
    for (const payload of invalidCreates) {
      const stub = createFetchStub([jsonResponse(201, payload)]);
      const client = createStudioClient({
        fetch: stub.fetchFn,
        documentBase: "http://127.0.0.1:4173/",
      });
      await assert.rejects(
        async () => await client.createDraft("growth", { sourceId: "src_seed_manual" }),
        (error: unknown) => {
          assert.ok(error instanceof StudioClientError);
          assert.equal(error.code, "unavailable");
          return true;
        },
      );
    }
  });

  it("rejects mismatched draft ids, workspaces, and unsafe expected/returned revisions", async () => {
    const saveCases: Array<{
      payload: unknown;
      options: { draftId: string; expectedRevision: number };
    }> = [
      {
        payload: { draft: draft({ id: "drf_other", revision: 2 }) },
        options: { draftId: "drf_test", expectedRevision: 1 },
      },
      {
        payload: { draft: draft({ revision: 2 }) },
        options: { draftId: "drf_test", expectedRevision: 2 },
      },
      {
        payload: { draft: draft({ workspaceId: "launch", revision: 2 }) },
        options: { draftId: "drf_test", expectedRevision: 1 },
      },
      {
        payload: { draft: draft({ revision: 2 ** 53 }) },
        options: { draftId: "drf_test", expectedRevision: 2 ** 53 },
      },
      {
        payload: { draft: draft({ revision: Number.MAX_SAFE_INTEGER }) },
        options: { draftId: "drf_test", expectedRevision: Number.MAX_SAFE_INTEGER },
      },
    ];
    for (const testCase of saveCases) {
      const stub = createFetchStub([jsonResponse(200, testCase.payload)]);
      const client = createStudioClient({
        fetch: stub.fetchFn,
        documentBase: "http://127.0.0.1:4173/",
      });
      await assert.rejects(
        async () => await client.saveDraft("growth", draftInput, testCase.options),
        (error: unknown) => {
          assert.ok(error instanceof StudioClientError);
          assert.equal(error.code, "unavailable");
          return true;
        },
      );
    }

    const reapplyCases: Array<{
      payload: unknown;
      options: { draftId: string; expectedRevision: number };
    }> = [
      {
        payload: { draft: draft({ revision: 2 }) },
        options: { draftId: "drf_test", expectedRevision: 2 },
      },
      {
        payload: { draft: draft({ id: "drf_other", revision: 3 }) },
        options: { draftId: "drf_test", expectedRevision: 2 },
      },
      {
        payload: { draft: draft({ revision: 2 ** 53 }) },
        options: { draftId: "drf_test", expectedRevision: 2 ** 53 },
      },
    ];
    for (const testCase of reapplyCases) {
      const stub = createFetchStub([jsonResponse(200, testCase.payload)]);
      const client = createStudioClient({
        fetch: stub.fetchFn,
        documentBase: "http://127.0.0.1:4173/",
      });
      await assert.rejects(
        async () => await client.reapplyDraftBrand("growth", testCase.options),
        (error: unknown) => {
          assert.ok(error instanceof StudioClientError);
          assert.equal(error.code, "unavailable");
          return true;
        },
      );
    }
  });

  it("rejects malformed composer state and revision mismatches", async () => {
    const invalidValues: unknown[] = [
      null,
      { composerState: null },
      { composerState: composerState({ workspaceId: "launch" }) },
      { composerState: composerState({ activeDraftId: " " }) },
      { composerState: composerState({ previewFormat: "3:4" as ComposerState["previewFormat"] }) },
      {
        composerState: composerState({
          previewChannel: "threads" as ComposerState["previewChannel"],
        }),
      },
      {
        composerState: composerState({
          selectedSceneRole: "intro" as ComposerState["selectedSceneRole"],
        }),
      },
      { composerState: composerState({ revision: 0 }) },
      { composerState: composerState({ revision: 1.5 }) },
      { composerState: composerState({ revision: 2 ** 53 }) },
    ];
    for (const payload of invalidValues) {
      const stub = createFetchStub([jsonResponse(200, payload)]);
      const client = createStudioClient({
        fetch: stub.fetchFn,
        documentBase: "http://127.0.0.1:4173/",
      });
      await assert.rejects(
        async () => await client.getComposerState("growth"),
        (error: unknown) => {
          assert.ok(error instanceof StudioClientError);
          assert.equal(error.code, "unavailable");
          return true;
        },
      );
    }

    const validSelection = {
      revision: 2,
      activeDraftId: "drf_test",
      previewFormat: "4:5" as const,
      previewChannel: "tiktok" as const,
      selectedSceneRole: "cta" as const,
    };
    const invalidSaves = [
      composerState({ revision: 1 }),
      composerState({ revision: 3 }),
      composerState({ workspaceId: "launch", revision: 2 }),
      composerState({ ...validSelection, activeDraftId: "drf_other" }),
      composerState({ ...validSelection, activeDraftId: null }),
      composerState({ ...validSelection, previewFormat: "16:9" }),
      composerState({ ...validSelection, previewChannel: "youtube" }),
      composerState({ ...validSelection, selectedSceneRole: "hook" }),
    ];
    for (const responseState of invalidSaves) {
      const stub = createFetchStub([jsonResponse(200, { composerState: responseState })]);
      const client = createStudioClient({
        fetch: stub.fetchFn,
        documentBase: "http://127.0.0.1:4173/",
      });
      await assert.rejects(
        async () => await client.saveComposerState("growth", stateInput, { expectedRevision: 1 }),
        (error: unknown) => {
          assert.ok(error instanceof StudioClientError);
          assert.equal(error.code, "unavailable");
          return true;
        },
      );
    }

    const overflow = createFetchStub([
      jsonResponse(200, { composerState: composerState({ revision: 2 ** 53 }) }),
    ]);
    const overflowClient = createStudioClient({
      fetch: overflow.fetchFn,
      documentBase: "http://127.0.0.1:4173/",
    });
    await assert.rejects(
      async () =>
        await overflowClient.saveComposerState("growth", stateInput, {
          expectedRevision: 2 ** 53,
        }),
      (error: unknown) => {
        assert.ok(error instanceof StudioClientError);
        assert.equal(error.code, "unavailable");
        return true;
      },
    );
  });

  it("maps conflict errors for draft and composer state endpoints", async () => {
    for (const run of [
      async (client: ReturnType<typeof createStudioClient>) =>
        await client.saveDraft("growth", draftInput, { draftId: "drf_test", expectedRevision: 1 }),
      async (client: ReturnType<typeof createStudioClient>) =>
        await client.reapplyDraftBrand("growth", { draftId: "drf_test", expectedRevision: 1 }),
      async (client: ReturnType<typeof createStudioClient>) =>
        await client.saveComposerState("growth", stateInput, { expectedRevision: 1 }),
    ]) {
      const stub = createFetchStub([
        jsonResponse(409, { error: { code: "conflict", message: "Revision conflict" } }),
      ]);
      const client = createStudioClient({
        fetch: stub.fetchFn,
        documentBase: "http://127.0.0.1:4173/",
      });
      await assert.rejects(
        async () => await run(client),
        (error: unknown) => {
          assert.ok(error instanceof StudioClientError);
          assert.equal(error.code, "conflict");
          return true;
        },
      );
    }
  });
});
