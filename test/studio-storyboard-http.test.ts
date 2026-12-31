import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { describe, it } from "node:test";
import { createStudioClient, StudioClientError } from "../frontend/src/sources/client.ts";
import { createAuthService, SESSION_COOKIE_NAME } from "../server/auth.ts";
import { openStudioDatabase } from "../server/database.ts";
import { createStudioHttpServer, type StudioHttpServer } from "../server/http.ts";
import { createStudioService } from "../server/studio-service.ts";
import type {
  BrandKitInput,
  BrandKitResponse,
  ComposerStateResponse,
  CreateStoryboardDraftResponse,
  ListSourcesResponse,
  ListStoryboardDraftsResponse,
  StoryboardDraftInput,
  StoryboardDraftResponse,
  StudioErrorResponse,
} from "../src/studio.ts";
import { BRAND_TONES } from "../src/studio.ts";

function createTempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "adfuse-storyboard-http-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

interface RunningServer {
  readonly origin: string;
  readonly db: ReturnType<typeof openStudioDatabase>;
  readonly cookie: string;
  authFetch: typeof fetch;
  stop(): Promise<void>;
}

const TEST_EMAIL = "owner@example.com";
const TEST_PASSWORD = "test-owner-password-1";

async function startServer(t: TestContext, dbPath: string): Promise<RunningServer> {
  const db = openStudioDatabase(dbPath);
  const service = createStudioService(db);
  const authService = createAuthService(db);
  const reg = authService.register({ email: TEST_EMAIL, password: TEST_PASSWORD });
  const token = reg.ok
    ? reg.token
    : authService.login({ email: TEST_EMAIL, password: TEST_PASSWORD });
  const sessionToken = typeof token === "string" ? token : token.ok ? token.token : "";
  const cookie = `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionToken)}`;
  const server: StudioHttpServer = createStudioHttpServer({ service, authService });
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
  const authFetch: RunningServer["authFetch"] = (input, init) => {
    const headers = new Headers(init?.headers);
    if (!headers.has("Cookie")) headers.set("Cookie", cookie);
    return fetch(input, { ...init, headers });
  };
  t.after(stop);
  return { origin, db, cookie, authFetch, stop };
}

describe("storyboard and composer HTTP transport", () => {
  it("serves draft/composer endpoints with validation, conflicts, isolation, and explicit brand reapply", async (t) => {
    const dir = createTempDir(t);
    const server = await startServer(t, join(dir, "studio.sqlite"));
    const draftsUrl = (workspaceId: string) =>
      `${server.origin}/api/workspaces/${workspaceId}/drafts`;
    const composerUrl = (workspaceId: string) =>
      `${server.origin}/api/workspaces/${workspaceId}/composer`;
    const sourcesResponse = await server.authFetch(
      `${server.origin}/api/workspaces/growth/sources`,
    );
    const sources = (await sourcesResponse.json()) as ListSourcesResponse;
    const source = sources.sources[0];
    assert.ok(source);
    if (source === undefined) return;

    const launchDrafts = await server.authFetch(draftsUrl("launch"));
    assert.equal(launchDrafts.status, 200);
    assert.deepEqual(((await launchDrafts.json()) as ListStoryboardDraftsResponse).drafts, []);
    const launchState = await server.authFetch(
      `${server.origin}/studio/api/workspaces/launch/composer`,
    );
    assert.equal(launchState.status, 200);
    assert.equal(
      ((await launchState.json()) as ComposerStateResponse).composerState.activeDraftId,
      null,
    );

    const create = await server.authFetch(draftsUrl("growth"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({ sourceId: source.id, name: "HTTP Story" }),
    });
    assert.equal(create.status, 201);
    const created = (await create.json()) as CreateStoryboardDraftResponse;
    assert.equal(created.draft.name, "HTTP Story");
    assert.equal(created.draft.revision, 1);
    assert.equal(created.draft.scenes.length, 4);
    assert.equal(created.draft.brandSnapshot.brandRevision, 1);
    assert.equal(created.composerState.activeDraftId, created.draft.id);
    assert.equal(created.composerState.revision, 2);

    const draftInput: StoryboardDraftInput = {
      name: "Edited HTTP Story",
      tone: BRAND_TONES[1],
      scenes: created.draft.scenes.map((scene, index) =>
        index === 0 ? { ...scene, title: "Edited Hook", durationSeconds: 4 } : scene,
      ),
      channelCopies: {
        ...created.draft.channelCopies,
        youtube: { title: "HTTP YouTube", caption: "HTTP caption" },
      },
      captionsEnabled: false,
    };
    const save = await server.authFetch(draftsUrl("growth"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({
        draftId: created.draft.id,
        expectedRevision: 1,
        input: draftInput,
      }),
    });
    assert.equal(save.status, 200);
    const saved = (await save.json()) as StoryboardDraftResponse;
    assert.equal(saved.draft.revision, 2);
    assert.equal(saved.draft.name, "Edited HTTP Story");

    const stale = await server.authFetch(draftsUrl("growth"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({
        draftId: created.draft.id,
        expectedRevision: 1,
        input: draftInput,
      }),
    });
    assert.equal(stale.status, 409);
    assert.equal(((await stale.json()) as StudioErrorResponse).error.code, "conflict");

    const invalid = await server.authFetch(draftsUrl("growth"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({
        draftId: created.draft.id,
        expectedRevision: 2,
        input: { ...draftInput, scenes: draftInput.scenes.slice(0, 3) },
      }),
    });
    assert.equal(invalid.status, 400);
    const invalidBody = (await invalid.json()) as StudioErrorResponse;
    assert.equal(invalidBody.error.code, "invalid");
    assert.ok(invalidBody.error.issues?.some((issue) => issue.includes("scenes")));

    const crossCreate = await server.authFetch(draftsUrl("launch"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({ sourceId: source.id }),
    });
    assert.equal(crossCreate.status, 400);
    assert.equal(((await crossCreate.json()) as StudioErrorResponse).error.code, "invalid");

    const crossUpdate = await server.authFetch(draftsUrl("launch"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({
        draftId: created.draft.id,
        expectedRevision: 2,
        input: draftInput,
      }),
    });
    assert.equal(crossUpdate.status, 409);
    assert.equal(((await crossUpdate.json()) as StudioErrorResponse).error.code, "conflict");

    const brandInput: BrandKitInput = {
      name: "HTTP Story Brand",
      accent: "#123456",
      ink: "#111111",
      paper: "#FFFFFF",
      tone: BRAND_TONES[2],
      mediaAssets: [],
    };
    const brandResponse = await server.authFetch(`${server.origin}/api/workspaces/growth/brand`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({ expectedRevision: 1, input: brandInput }),
    });
    assert.equal(brandResponse.status, 200);
    assert.equal(((await brandResponse.json()) as BrandKitResponse).brandKit.revision, 2);

    const draftsAfterBrand = await server.authFetch(draftsUrl("growth"));
    const draftList = (await draftsAfterBrand.json()) as ListStoryboardDraftsResponse;
    const staleSnapshotDraft = draftList.drafts.find((draft) => draft.id === created.draft.id);
    assert.equal(staleSnapshotDraft?.brandSnapshotStale, true);
    assert.equal(staleSnapshotDraft?.brandSnapshot.brandRevision, 1);

    const reapply = await server.authFetch(draftsUrl("growth"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({
        draftId: created.draft.id,
        expectedRevision: 2,
        reapplyBrand: true,
      }),
    });
    assert.equal(reapply.status, 200);
    const reapplied = (await reapply.json()) as StoryboardDraftResponse;
    assert.equal(reapplied.draft.revision, 3);
    assert.equal(reapplied.draft.brandSnapshotStale, false);
    assert.equal(reapplied.draft.brandSnapshot.brandRevision, 2);
    assert.equal(reapplied.draft.brandSnapshot.name, "HTTP Story Brand");

    const saveState = await server.authFetch(composerUrl("growth"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({
        expectedRevision: 2,
        input: {
          activeDraftId: created.draft.id,
          previewFormat: "16:9",
          previewChannel: "instagram",
          selectedSceneRole: "demo",
        },
      }),
    });
    assert.equal(saveState.status, 200);
    const stateBody = (await saveState.json()) as ComposerStateResponse;
    assert.equal(stateBody.composerState.revision, 3);
    assert.equal(stateBody.composerState.previewFormat, "16:9");
    assert.equal(stateBody.composerState.previewChannel, "instagram");
    assert.equal(stateBody.composerState.selectedSceneRole, "demo");

    const staleState = await server.authFetch(composerUrl("growth"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({
        expectedRevision: 2,
        input: {
          activeDraftId: created.draft.id,
          previewFormat: "9:16",
          previewChannel: "youtube",
          selectedSceneRole: "hook",
        },
      }),
    });
    assert.equal(staleState.status, 409);
    assert.equal(((await staleState.json()) as StudioErrorResponse).error.code, "conflict");

    const invalidState = await server.authFetch(composerUrl("growth"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({
        expectedRevision: 3,
        input: {
          activeDraftId: "drf_missing",
          previewFormat: "9:16",
          previewChannel: "youtube",
          selectedSceneRole: "hook",
        },
      }),
    });
    assert.equal(invalidState.status, 400);
    assert.equal(((await invalidState.json()) as StudioErrorResponse).error.code, "invalid");

    const wrongMethod = await server.authFetch(draftsUrl("growth"), {
      method: "DELETE",
      headers: { Origin: server.origin },
    });
    assert.equal(wrongMethod.status, 405);
    assert.equal(wrongMethod.headers.get("allow"), "GET, POST");
    const wrongComposerMethod = await server.authFetch(composerUrl("growth"), {
      method: "DELETE",
      headers: { Origin: server.origin },
    });
    assert.equal(wrongComposerMethod.status, 405);
    assert.equal(wrongComposerMethod.headers.get("allow"), "GET, POST");

    const launchAfter = await server.authFetch(draftsUrl("launch"));
    assert.deepEqual(((await launchAfter.json()) as ListStoryboardDraftsResponse).drafts, []);
  });

  it("runs the injected StudioClient storyboard/composer contract against real HTTP", async (t) => {
    const dir = createTempDir(t);
    const server = await startServer(t, join(dir, "studio.sqlite"));
    const browserLikeFetch: typeof fetch = (input, init) => {
      const method = (init?.method ?? "GET").toUpperCase();
      const headers = new Headers(init?.headers);
      if (method !== "GET" && method !== "HEAD") headers.set("Origin", server.origin);
      return server.authFetch(input, { ...init, headers });
    };
    const client = createStudioClient({
      fetch: browserLikeFetch,
      apiBase: "./api/",
      documentBase: `${server.origin}/`,
    });

    const growthSources = await client.listSources("growth");
    const source = growthSources[0];
    assert.ok(source);
    if (source === undefined) return;
    assert.deepEqual(await client.listDrafts("launch"), []);
    const initial = await client.getComposerState("growth");
    assert.equal(initial.activeDraftId, null);
    assert.equal(initial.revision, 1);

    const created = await client.createDraft("growth", { sourceId: source.id });
    assert.equal(created.draft.revision, 1);
    assert.equal(created.composerState.activeDraftId, created.draft.id);
    assert.equal(created.composerState.revision, 2);
    assert.deepEqual(await client.listDrafts("growth"), [created.draft]);

    const saved = await client.saveDraft(
      "growth",
      {
        name: "Client Story",
        tone: BRAND_TONES[2],
        scenes: created.draft.scenes.map((scene, index) =>
          index === 3 ? { ...scene, caption: "Client CTA caption" } : scene,
        ),
        channelCopies: created.draft.channelCopies,
        captionsEnabled: false,
      },
      { draftId: created.draft.id, expectedRevision: 1 },
    );
    assert.equal(saved.revision, 2);
    assert.equal(saved.name, "Client Story");
    assert.equal(saved.scenes[3]?.caption, "Client CTA caption");

    await assert.rejects(
      async () =>
        await client.saveDraft(
          "growth",
          {
            name: "Stale Client Story",
            tone: BRAND_TONES[2],
            scenes: saved.scenes,
            channelCopies: saved.channelCopies,
            captionsEnabled: false,
          },
          { draftId: created.draft.id, expectedRevision: 1 },
        ),
      (error: unknown) => {
        assert.ok(error instanceof StudioClientError);
        assert.equal(error.code, "conflict");
        return true;
      },
    );

    await assert.rejects(
      async () => await client.createDraft("launch", { sourceId: source.id }),
      (error: unknown) => {
        assert.ok(error instanceof StudioClientError);
        assert.equal(error.code, "invalid");
        return true;
      },
    );

    await assert.rejects(
      async () => await client.listDrafts("growth/../launch"),
      (error: unknown) => {
        assert.ok(error instanceof StudioClientError);
        assert.equal(error.code, "invalid");
        return true;
      },
    );

    const savedState = await client.saveComposerState(
      "growth",
      {
        activeDraftId: created.draft.id,
        previewFormat: "4:5",
        previewChannel: "tiktok",
        selectedSceneRole: "cta",
      },
      { expectedRevision: 2 },
    );
    assert.equal(savedState.revision, 3);
    assert.equal(savedState.previewFormat, "4:5");
    assert.deepEqual(await client.getComposerState("growth"), savedState);

    const updatedBrand = await client.saveBrandKit(
      "growth",
      {
        name: "Client Brand",
        accent: "#123456",
        ink: "#101010",
        paper: "#FFFFFF",
        tone: BRAND_TONES[1],
        mediaAssets: [],
      },
      { expectedRevision: 1 },
    );
    assert.equal(updatedBrand.revision, 2);
    const staleList = await client.listDrafts("growth");
    assert.equal(staleList[0]?.brandSnapshotStale, true);
    const reapplied = await client.reapplyDraftBrand("growth", {
      draftId: created.draft.id,
      expectedRevision: 2,
    });
    assert.equal(reapplied.revision, 3);
    assert.equal(reapplied.brandSnapshotStale, false);
    assert.equal(reapplied.brandSnapshot.brandRevision, 2);
    assert.equal(reapplied.name, "Client Story");
    assert.deepEqual(await client.listDrafts("launch"), []);
  });

  it("accepts emoji-generated drafts and heals legacy out-of-range rows through the real client", async (t) => {
    const dir = createTempDir(t);
    const server = await startServer(t, join(dir, "studio.sqlite"));
    const browserLikeFetch: typeof fetch = (input, init) => {
      const method = (init?.method ?? "GET").toUpperCase();
      const headers = new Headers(init?.headers);
      if (method !== "GET" && method !== "HEAD") headers.set("Origin", server.origin);
      return server.authFetch(input, { ...init, headers });
    };
    const client = createStudioClient({
      fetch: browserLikeFetch,
      apiBase: "./api/",
      documentBase: `${server.origin}/`,
    });

    const source = await client.saveSource("growth", {
      kind: "app",
      title: "Kettle",
      content: "😀".repeat(90),
    });
    const created = await client.createDraft("growth", { sourceId: source.id });
    assert.equal(created.draft.name, "Kettle");
    assert.ok(created.draft.scenes.every((scene) => scene.caption.length <= 120));
    assert.ok(created.draft.scenes.every((scene) => scene.script.length <= 240));
    assert.ok(
      Object.values(created.draft.channelCopies).every((copy) => copy.caption.length <= 300),
    );

    const initialList = await client.listDrafts("growth");
    assert.deepEqual(
      initialList.map((draft) => draft.id),
      [created.draft.id],
    );
    server.db
      .prepare("UPDATE storyboard_scenes SET caption = ? WHERE draft_id = ? AND role = 'problem'")
      .run("😀".repeat(90), created.draft.id);

    const healedList = await client.listDrafts("growth");
    assert.equal(healedList.length, 1);
    const healed = healedList[0];
    assert.ok(healed);
    if (healed === undefined) return;
    const problemScene = healed.scenes.find((scene) => scene.role === "problem");
    assert.ok(problemScene);
    if (problemScene === undefined) return;
    assert.ok(problemScene.caption.length <= 120);
    const lastCode = problemScene.caption.charCodeAt(problemScene.caption.length - 1);
    assert.equal(lastCode >= 0xd800 && lastCode <= 0xdbff, false);

    const saved = await client.saveDraft(
      "growth",
      {
        name: "Healed Emoji Draft",
        tone: healed.tone,
        scenes: healed.scenes,
        channelCopies: healed.channelCopies,
        captionsEnabled: healed.captionsEnabled,
      },
      { draftId: healed.id, expectedRevision: healed.revision },
    );
    assert.equal(saved.revision, healed.revision + 1);
    assert.equal(saved.name, "Healed Emoji Draft");
  });
});
