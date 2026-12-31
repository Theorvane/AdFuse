import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { describe, it } from "node:test";
import { createStudioClient } from "../frontend/src/sources/client.ts";
import { createAuthService, SESSION_COOKIE_NAME } from "../server/auth.ts";
import { openStudioDatabase } from "../server/database.ts";
import { createStudioHttpServer, MAX_STUDIO_VIDEO_BODY_BYTES } from "../server/http.ts";
import { createStudioService } from "../server/studio-service.ts";
import type {
  CreateStoryboardDraftResponse,
  CreateVideoRenderJobResponse,
  SaveVideoArtifactResponse,
  StudioErrorResponse,
  VideoStudioResponse,
  VideoStudioStateResponse,
} from "../src/studio.ts";
import { isVideoArtifactId, isVideoJobId } from "../src/studio.ts";

function createTempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "adfuse-video-http-"));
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

const TEST_EMAIL = "video-http@example.com";
const TEST_PASSWORD = "video-http-password-1";

async function startServer(t: TestContext, dbPath: string): Promise<RunningServer> {
  const db = openStudioDatabase(dbPath);
  const service = createStudioService(db);
  const authService = createAuthService(db);
  const reg = authService.register({ email: TEST_EMAIL, password: TEST_PASSWORD });
  const authResult = reg.ok
    ? reg
    : authService.login({ email: TEST_EMAIL, password: TEST_PASSWORD });
  const token = authResult.ok ? authResult.token : "";
  const cookie = `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`;
  const server = createStudioHttpServer({ service, authService });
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

const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x01, 0x02, 0x03,
]);
const WEBM_BYTES = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x02]);

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

async function createDraft(
  authFetch: typeof fetch,
  origin: string,
  workspaceId: string,
  sourceId: string,
): Promise<{
  readonly draftId: string;
  readonly draftRevision: number;
}> {
  const response = await authFetch(`${origin}/api/workspaces/${workspaceId}/drafts`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify({ sourceId, name: "HTTP Video Draft" }),
  });
  assert.equal(response.status, 201);
  const created = (await response.json()) as CreateStoryboardDraftResponse;
  return { draftId: created.draft.id, draftRevision: created.draft.revision };
}

describe("local video studio HTTP transport", () => {
  it("serves job, state, artifact, and contained content endpoints with validation, conflicts, isolation, and body limits", async (t) => {
    const dir = createTempDir(t);
    const server = await startServer(t, join(dir, "video-http.sqlite"));
    const videoUrl = (workspaceId: string) =>
      `${server.origin}/api/workspaces/${workspaceId}/video`;
    const unauthenticatedVideo = await fetch(videoUrl("growth"));
    assert.equal(unauthenticatedVideo.status, 401);
    const growthVideo = await server.authFetch(videoUrl("growth"));
    assert.equal(growthVideo.status, 200);
    const initial = (await growthVideo.json()) as VideoStudioResponse;
    assert.equal(initial.videoState.workspaceId, "growth");
    assert.equal(initial.videoState.revision, 1);
    assert.equal(initial.videoState.activeDraftId, null);
    assert.deepEqual(initial.jobs, []);
    assert.deepEqual(initial.artifacts, []);

    const launchVideo = await server.authFetch(
      `${server.origin}/studio/api/workspaces/launch/video`,
    );
    assert.equal(launchVideo.status, 200);
    const launchInitial = (await launchVideo.json()) as VideoStudioResponse;
    assert.equal(launchInitial.videoState.workspaceId, "launch");
    assert.deepEqual(launchInitial.jobs, []);
    assert.deepEqual(launchInitial.artifacts, []);

    const draft = await createDraft(
      server.authFetch,
      server.origin,
      "growth",
      "seed-growth-manual",
    );
    const createJobBody = {
      draftId: draft.draftId,
      expectedDraftRevision: draft.draftRevision,
      expectedBrandRevision: 1,
      format: "9:16",
      channel: "youtube",
    };
    const createJob = await server.authFetch(`${videoUrl("growth")}/jobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify(createJobBody),
    });
    assert.equal(createJob.status, 201);
    const created = (await createJob.json()) as CreateVideoRenderJobResponse;
    assert.equal(isVideoJobId(created.job.id), true);
    assert.equal(created.job.draftId, draft.draftId);
    assert.equal(created.job.draftRevision, 1);
    assert.equal(created.job.brandRevision, 1);
    assert.equal(created.job.status, "ready");
    assert.equal(created.job.snapshot.scenes.length, 4);
    assert.equal(created.videoState.activeJobId, created.job.id);
    assert.equal(created.videoState.activeDraftId, draft.draftId);
    assert.equal(created.videoState.revision, 2);

    const invalidJob = await server.authFetch(`${videoUrl("growth")}/jobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({ draftId: draft.draftId }),
    });
    assert.equal(invalidJob.status, 400);
    const invalidJobBody = (await invalidJob.json()) as StudioErrorResponse;
    assert.equal(invalidJobBody.error.code, "invalid");
    assert.ok(invalidJobBody.error.issues && invalidJobBody.error.issues.length > 0);
    const crossJob = await server.authFetch(`${videoUrl("launch")}/jobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify(createJobBody),
    });
    assert.equal(crossJob.status, 409);
    assert.equal(((await crossJob.json()) as StudioErrorResponse).error.code, "conflict");
    const wrongJobMethod = await server.authFetch(`${videoUrl("growth")}/jobs`, {
      method: "GET",
      headers: { Origin: server.origin },
    });
    assert.equal(wrongJobMethod.status, 405);
    assert.equal(wrongJobMethod.headers.get("allow"), "POST");

    const saveState = await server.authFetch(videoUrl("growth"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({
        expectedRevision: 2,
        input: {
          activeDraftId: draft.draftId,
          activeJobId: created.job.id,
          previewFormat: "16:9",
          previewChannel: "instagram",
          selectedSceneRole: "demo",
        },
      }),
    });
    assert.equal(saveState.status, 200);
    const savedState = (await saveState.json()) as VideoStudioStateResponse;
    assert.equal(savedState.videoState.revision, 3);
    assert.equal(savedState.videoState.previewFormat, "16:9");
    assert.equal(savedState.videoState.previewChannel, "instagram");
    assert.equal(savedState.videoState.selectedSceneRole, "demo");
    const staleState = await server.authFetch(videoUrl("growth"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({
        expectedRevision: 2,
        input: {
          activeDraftId: draft.draftId,
          activeJobId: created.job.id,
          previewFormat: "16:9",
          previewChannel: "instagram",
          selectedSceneRole: "demo",
        },
      }),
    });
    assert.equal(staleState.status, 409);
    assert.equal(((await staleState.json()) as StudioErrorResponse).error.code, "conflict");
    const crossState = await server.authFetch(videoUrl("launch"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({
        expectedRevision: 1,
        input: {
          activeDraftId: draft.draftId,
          activeJobId: null,
          previewFormat: "9:16",
          previewChannel: "youtube",
          selectedSceneRole: "hook",
        },
      }),
    });
    assert.equal(crossState.status, 400);
    assert.equal(((await crossState.json()) as StudioErrorResponse).error.code, "invalid");

    const saveDraft = await server.authFetch(`${server.origin}/api/workspaces/growth/drafts`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({
        draftId: draft.draftId,
        expectedRevision: 1,
        input: {
          name: "Updated HTTP Video Draft",
          tone: "단정하고 단호한 에디토리얼",
          scenes: created.job.snapshot.scenes,
          channelCopies: created.job.snapshot.channelCopies,
          captionsEnabled: created.job.snapshot.captionsEnabled,
        },
      }),
    });
    assert.equal(saveDraft.status, 200);
    const staleJobAfterDraftEdit = await server.authFetch(`${videoUrl("growth")}/jobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify(createJobBody),
    });
    assert.equal(staleJobAfterDraftEdit.status, 409);
    assert.equal(
      ((await staleJobAfterDraftEdit.json()) as StudioErrorResponse).error.code,
      "conflict",
    );
    const secondJobResponse = await server.authFetch(`${videoUrl("growth")}/jobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({ ...createJobBody, expectedDraftRevision: 2 }),
    });
    assert.equal(secondJobResponse.status, 201);
    const secondJob = (await secondJobResponse.json()) as CreateVideoRenderJobResponse;
    assert.equal(secondJob.job.id === created.job.id, false);
    assert.equal(secondJob.job.draftRevision, 2);
    assert.equal(secondJob.job.snapshot.name, "Updated HTTP Video Draft");

    const invalidArtifact = await server.authFetch(`${videoUrl("growth")}/artifacts`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({
        jobId: created.job.id,
        expectedJobRevision: 1,
        kind: "preview-frame",
        filename: "../escape.png",
        mimeType: "image/png",
        bytesBase64: PNG_BYTES.toString("base64"),
      }),
    });
    assert.equal(invalidArtifact.status, 400);
    assert.equal(((await invalidArtifact.json()) as StudioErrorResponse).error.code, "invalid");
    const crossArtifact = await server.authFetch(`${videoUrl("launch")}/artifacts`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({
        jobId: created.job.id,
        expectedJobRevision: 1,
        kind: "preview-frame",
        filename: "preview-frame.png",
        mimeType: "image/png",
        bytesBase64: PNG_BYTES.toString("base64"),
      }),
    });
    assert.equal(crossArtifact.status, 409);
    assert.equal(((await crossArtifact.json()) as StudioErrorResponse).error.code, "conflict");

    const previewResponse = await server.authFetch(`${videoUrl("growth")}/artifacts`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({
        jobId: created.job.id,
        expectedJobRevision: 1,
        kind: "preview-frame",
        filename: "preview-frame.png",
        mimeType: "image/png",
        bytesBase64: PNG_BYTES.toString("base64"),
      }),
    });
    assert.equal(previewResponse.status, 200);
    const preview = (await previewResponse.json()) as SaveVideoArtifactResponse;
    assert.equal(isVideoArtifactId(preview.artifact.id), true);
    assert.equal(preview.artifact.sha256, sha256Hex(PNG_BYTES));
    assert.equal(preview.artifact.byteSize, PNG_BYTES.byteLength);
    assert.equal(preview.artifact.draftRevision, 1);
    assert.equal(preview.artifact.brandRevision, 1);
    assert.equal(preview.job.status, "preview");
    assert.equal(preview.job.revision, 2);

    const staleArtifact = await server.authFetch(`${videoUrl("growth")}/artifacts`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({
        jobId: created.job.id,
        expectedJobRevision: 1,
        kind: "video-export",
        filename: "export-clip.webm",
        mimeType: "video/webm",
        bytesBase64: WEBM_BYTES.toString("base64"),
      }),
    });
    assert.equal(staleArtifact.status, 409);
    assert.equal(((await staleArtifact.json()) as StudioErrorResponse).error.code, "conflict");
    const exportResponse = await server.authFetch(`${videoUrl("growth")}/artifacts`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({
        jobId: created.job.id,
        expectedJobRevision: 2,
        kind: "video-export",
        filename: "export-clip.webm",
        mimeType: "video/webm",
        bytesBase64: WEBM_BYTES.toString("base64"),
      }),
    });
    assert.equal(exportResponse.status, 200);
    const exported = (await exportResponse.json()) as SaveVideoArtifactResponse;
    assert.equal(exported.artifact.kind, "video-export");
    assert.equal(exported.artifact.mimeType, "video/webm");
    assert.equal(exported.job.status, "exported");
    assert.equal(exported.job.revision, 3);

    const contentResponse = await server.authFetch(
      `${videoUrl("growth")}/artifacts/${exported.artifact.id}/content`,
    );
    assert.equal(contentResponse.status, 200);
    assert.equal(contentResponse.headers.get("content-type"), "video/webm");
    assert.equal(contentResponse.headers.get("cache-control"), "no-store");
    assert.equal(contentResponse.headers.get("x-content-type-options"), "nosniff");
    assert.equal(
      contentResponse.headers.get("content-disposition"),
      'inline; filename="export-clip.webm"',
    );
    assert.deepEqual(Buffer.from(await contentResponse.arrayBuffer()), WEBM_BYTES);
    const unauthenticatedContent = await fetch(
      `${videoUrl("growth")}/artifacts/${exported.artifact.id}/content`,
    );
    assert.equal(unauthenticatedContent.status, 401);
    const crossContent = await server.authFetch(
      `${videoUrl("launch")}/artifacts/${exported.artifact.id}/content`,
    );
    assert.equal(crossContent.status, 400);
    const traversalId = encodeURIComponent("../escape");
    const traversalContent = await server.authFetch(
      `${videoUrl("growth")}/artifacts/${traversalId}/content`,
    );
    assert.equal(traversalContent.status, 400);
    const wrongContentMethod = await server.authFetch(
      `${videoUrl("growth")}/artifacts/${exported.artifact.id}/content`,
      { method: "POST", headers: { Origin: server.origin } },
    );
    assert.equal(wrongContentMethod.status, 405);
    assert.equal(wrongContentMethod.headers.get("allow"), "GET");
    const wrongArtifactsMethod = await server.authFetch(`${videoUrl("growth")}/artifacts`, {
      method: "GET",
      headers: { Origin: server.origin },
    });
    assert.equal(wrongArtifactsMethod.status, 405);
    assert.equal(wrongArtifactsMethod.headers.get("allow"), "POST");

    const largePng = Buffer.concat([PNG_BYTES, Buffer.alloc(800_000, 0x2a)]);
    const largeBase64 = largePng.toString("base64");
    assert.ok(largeBase64.length > 1024 * 1024);
    const largeArtifactResponse = await server.authFetch(`${videoUrl("growth")}/artifacts`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({
        jobId: secondJob.job.id,
        expectedJobRevision: 1,
        kind: "preview-frame",
        filename: "large-preview.png",
        mimeType: "image/png",
        bytesBase64: largeBase64,
      }),
    });
    assert.equal(largeArtifactResponse.status, 200);
    const largeArtifact = (await largeArtifactResponse.json()) as SaveVideoArtifactResponse;
    assert.equal(largeArtifact.artifact.byteSize, largePng.byteLength);
    assert.equal(largeArtifact.artifact.sha256, sha256Hex(largePng));
    const largeContent = await server.authFetch(
      `${videoUrl("growth")}/artifacts/${largeArtifact.artifact.id}/content`,
    );
    assert.equal(largeContent.status, 200);
    assert.deepEqual(Buffer.from(await largeContent.arrayBuffer()), largePng);

    const overDefaultLimit = await server.authFetch(videoUrl("growth"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({ expectedRevision: 4, input: { padding: "x".repeat(1024 * 1024) } }),
    });
    assert.equal(overDefaultLimit.status, 413);
    const overVideoLimit = await server.authFetch(`${videoUrl("growth")}/artifacts`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: server.origin },
      body: JSON.stringify({
        jobId: secondJob.job.id,
        expectedJobRevision: 2,
        kind: "preview-frame",
        filename: "too-large.png",
        mimeType: "image/png",
        bytesBase64: "A".repeat(MAX_STUDIO_VIDEO_BODY_BYTES + 2048),
      }),
    });
    assert.equal(overVideoLimit.status, 413);

    const readBack = await server.authFetch(videoUrl("growth"));
    assert.equal(readBack.status, 200);
    const studio = (await readBack.json()) as VideoStudioResponse;
    assert.equal(studio.videoState.revision, 4);
    assert.equal(studio.videoState.activeJobId, secondJob.job.id);
    assert.equal(studio.videoState.previewFormat, "9:16");
    assert.equal(studio.jobs.length, 2);
    assert.equal(studio.artifacts.length, 3);
    assert.equal(studio.jobs.find((item) => item.id === created.job.id)?.status, "exported");
    const launchRead = await server.authFetch(videoUrl("launch"));
    const launch = (await launchRead.json()) as VideoStudioResponse;
    assert.deepEqual(launch.jobs, []);
    assert.deepEqual(launch.artifacts, []);
  });

  it("persists video state, jobs, and artifact bytes across server restart", async (t) => {
    const dir = createTempDir(t);
    const dbPath = join(dir, "video-restart.sqlite");
    const first = await startServer(t, dbPath);
    const draft = await createDraft(first.authFetch, first.origin, "growth", "seed-growth-manual");
    const jobResponse = await first.authFetch(`${first.origin}/api/workspaces/growth/video/jobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: first.origin },
      body: JSON.stringify({
        draftId: draft.draftId,
        expectedDraftRevision: 1,
        expectedBrandRevision: 1,
        format: "16:9",
        channel: "instagram",
      }),
    });
    assert.equal(jobResponse.status, 201);
    const jobBody = (await jobResponse.json()) as CreateVideoRenderJobResponse;
    const artifactResponse = await first.authFetch(
      `${first.origin}/api/workspaces/growth/video/artifacts`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: first.origin },
        body: JSON.stringify({
          jobId: jobBody.job.id,
          expectedJobRevision: 1,
          kind: "video-export",
          filename: "persisted.webm",
          mimeType: "video/webm",
          bytesBase64: WEBM_BYTES.toString("base64"),
        }),
      },
    );
    assert.equal(artifactResponse.status, 200);
    const artifactBody = (await artifactResponse.json()) as SaveVideoArtifactResponse;
    await first.stop();

    const second = await startServer(t, dbPath);
    const client = createStudioClient({
      fetch: second.authFetch,
      apiBase: "./api/",
      documentBase: `${second.origin}/studio/`,
    });
    const studio = await client.getVideoStudio("growth");
    assert.equal(studio.videoState.activeDraftId, draft.draftId);
    assert.equal(studio.videoState.activeJobId, jobBody.job.id);
    assert.equal(studio.videoState.previewFormat, "16:9");
    assert.equal(studio.videoState.previewChannel, "instagram");
    assert.equal(studio.videoState.revision, 2);
    assert.equal(studio.jobs.length, 1);
    assert.equal(studio.jobs[0]?.id, jobBody.job.id);
    assert.equal(studio.jobs[0]?.snapshot.name, "HTTP Video Draft");
    assert.equal(studio.jobs[0]?.status, "exported");
    assert.equal(studio.jobs[0]?.revision, 2);
    assert.equal(studio.artifacts.length, 1);
    assert.equal(studio.artifacts[0]?.id, artifactBody.artifact.id);
    assert.equal(studio.artifacts[0]?.sha256, sha256Hex(WEBM_BYTES));
    const bytes = await client.getVideoArtifactContent("growth", artifactBody.artifact.id, {
      byteSize: artifactBody.artifact.byteSize,
      sha256: artifactBody.artifact.sha256,
    });
    assert.deepEqual(Buffer.from(bytes), WEBM_BYTES);
    const launch = await client.getVideoStudio("launch");
    assert.deepEqual(launch.jobs, []);
    assert.deepEqual(launch.artifacts, []);
    assert.equal(launch.videoState.revision, 1);
  });
});
