import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import {
  bumpAuthEpoch,
  getAuthEpoch,
  notifyUnauthorized,
  subscribeUnauthorized,
} from "../frontend/src/auth/auth-actions.ts";
import { createStudioClient, StudioClientError } from "../frontend/src/sources/client.ts";
import type {
  BrandSnapshot,
  CreateVideoRenderJobRequest,
  VideoArtifact,
  VideoArtifactInput,
  VideoJobSnapshot,
  VideoRenderJob,
  VideoStudioState,
  VideoStudioStateInput,
} from "../src/studio.ts";

const JOB_ID = "job_11111111-1111-4111-8111-111111111111";
const ARTIFACT_ID = "art_22222222-2222-4222-8222-222222222222";
const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x01, 0x02, 0x03,
]);
const SHA256 = createHash("sha256").update(PNG_BYTES).digest("hex");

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

function jobSnapshot(overrides: Partial<VideoJobSnapshot> = {}): VideoJobSnapshot {
  const base: VideoJobSnapshot = {
    name: "Video Studio Storyboard",
    sourceTitle: "Seed Manual",
    tone: "단정하고 단호한 에디토리얼",
    scenes: [
      {
        role: "hook",
        title: "Hook",
        script: "Hook script",
        caption: "Hook caption",
        durationSeconds: 3,
      },
      {
        role: "problem",
        title: "Problem",
        script: "Problem script",
        caption: "Problem caption",
        durationSeconds: 6,
      },
      {
        role: "demo",
        title: "Demo",
        script: "Demo script",
        caption: "Demo caption",
        durationSeconds: 8,
      },
      {
        role: "cta",
        title: "CTA",
        script: "CTA script",
        caption: "CTA caption",
        durationSeconds: 6,
      },
    ],
    channelCopies: {
      youtube: { title: "Story | YouTube", caption: "Hook #Shorts" },
      instagram: { title: "Story | Reels", caption: "Hook #Reels" },
      tiktok: { title: "Story | TikTok", caption: "Hook #TikTok" },
    },
    captionsEnabled: true,
    brandSnapshot: brandSnapshot(),
  };
  return { ...base, ...overrides };
}

function job(overrides: Partial<VideoRenderJob> = {}): VideoRenderJob {
  const base: VideoRenderJob = {
    id: JOB_ID,
    workspaceId: "growth",
    draftId: "drf_test",
    draftRevision: 1,
    brandRevision: 1,
    format: "9:16",
    channel: "youtube",
    status: "ready",
    snapshot: jobSnapshot(),
    brandSnapshotStale: false,
    revision: 1,
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
  };
  return { ...base, ...overrides };
}

function artifact(overrides: Partial<VideoArtifact> = {}): VideoArtifact {
  const base: VideoArtifact = {
    id: ARTIFACT_ID,
    workspaceId: "growth",
    jobId: JOB_ID,
    draftId: "drf_test",
    draftRevision: 1,
    brandRevision: 1,
    brandSnapshot: brandSnapshot(),
    kind: "preview-frame",
    mimeType: "image/png",
    filename: "preview-frame.png",
    byteSize: PNG_BYTES.byteLength,
    sha256: SHA256,
    createdAt: "2026-12-30T00:00:00.000Z",
  };
  return { ...base, ...overrides };
}

function videoState(overrides: Partial<VideoStudioState> = {}): VideoStudioState {
  const base: VideoStudioState = {
    workspaceId: "growth",
    activeDraftId: "drf_test",
    activeJobId: JOB_ID,
    previewFormat: "9:16",
    previewChannel: "youtube",
    selectedSceneRole: "hook",
    revision: 2,
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
  };
  return { ...base, ...overrides };
}

const stateInput: VideoStudioStateInput = {
  activeDraftId: "drf_test",
  activeJobId: JOB_ID,
  previewFormat: "16:9",
  previewChannel: "instagram",
  selectedSceneRole: "demo",
};

const createJobInput: CreateVideoRenderJobRequest = {
  draftId: "drf_test",
  expectedDraftRevision: 1,
  expectedBrandRevision: 1,
  format: "16:9",
  channel: "instagram",
};

const artifactInput: VideoArtifactInput = {
  kind: "preview-frame",
  filename: "preview-frame.png",
  mimeType: "image/png",
  bytesBase64: PNG_BYTES.toString("base64"),
};

describe("StudioClient local video studio contract", () => {
  it("reads video studio data and saves state, render jobs, artifacts, and verified content bytes", async () => {
    const initialJob = job();
    const createdJob = job({ format: "16:9", channel: "instagram", revision: 1 });
    const savedState = videoState({
      previewFormat: "16:9",
      previewChannel: "instagram",
      selectedSceneRole: "demo",
      revision: 3,
    });
    const createState = videoState({
      previewFormat: "16:9",
      previewChannel: "instagram",
      selectedSceneRole: "demo",
      revision: 4,
    });
    const savedArtifactJob = job({
      format: "16:9",
      channel: "instagram",
      status: "preview",
      revision: 2,
    });
    const savedArtifact = artifact();
    const stub = createFetchStub([
      jsonResponse(200, {
        videoState: videoState(),
        jobs: [initialJob],
        artifacts: [savedArtifact],
      }),
      jsonResponse(200, { videoState: savedState }),
      jsonResponse(201, { job: createdJob, videoState: createState }),
      jsonResponse(200, { artifact: savedArtifact, job: savedArtifactJob }),
      new Response(Uint8Array.from(PNG_BYTES), {
        status: 200,
        headers: { "Content-Type": "image/png" },
      }),
    ]);
    const client = createStudioClient({
      fetch: stub.fetchFn,
      apiBase: "./api/",
      documentBase: "http://127.0.0.1:4173/studio/",
    });

    const studio = await client.getVideoStudio("growth");
    assert.equal(studio.videoState.activeJobId, JOB_ID);
    assert.equal(studio.jobs[0]?.id, JOB_ID);
    assert.equal(studio.artifacts[0]?.sha256, SHA256);
    assert.equal(stub.calls[0]?.url, "http://127.0.0.1:4173/studio/api/workspaces/growth/video");
    assert.equal(stub.calls[0]?.init.method, "GET");

    assert.deepEqual(
      await client.saveVideoStudioState("growth", stateInput, { expectedRevision: 2 }),
      savedState,
    );
    assert.equal(stub.calls[1]?.url, "http://127.0.0.1:4173/studio/api/workspaces/growth/video");
    assert.equal(stub.calls[1]?.init.method, "POST");
    assert.deepEqual(JSON.parse(String(stub.calls[1]?.init.body)), {
      expectedRevision: 2,
      input: stateInput,
    });

    const created = await client.createVideoJob("growth", createJobInput);
    assert.deepEqual(created, { job: createdJob, videoState: createState });
    assert.equal(
      stub.calls[2]?.url,
      "http://127.0.0.1:4173/studio/api/workspaces/growth/video/jobs",
    );
    assert.deepEqual(JSON.parse(String(stub.calls[2]?.init.body)), createJobInput);

    const saved = await client.saveVideoArtifact("growth", artifactInput, {
      jobId: JOB_ID,
      expectedJobRevision: 1,
    });
    assert.deepEqual(saved, { artifact: savedArtifact, job: savedArtifactJob });
    assert.equal(
      stub.calls[3]?.url,
      "http://127.0.0.1:4173/studio/api/workspaces/growth/video/artifacts",
    );
    assert.deepEqual(JSON.parse(String(stub.calls[3]?.init.body)), {
      jobId: JOB_ID,
      expectedJobRevision: 1,
      ...artifactInput,
    });

    const bytes = await client.getVideoArtifactContent("growth", ARTIFACT_ID, {
      byteSize: savedArtifact.byteSize,
      sha256: savedArtifact.sha256,
    });
    assert.deepEqual(bytes, new Uint8Array(PNG_BYTES));
    assert.equal(
      stub.calls[4]?.url,
      `http://127.0.0.1:4173/studio/api/workspaces/growth/video/artifacts/${ARTIFACT_ID}/content`,
    );
  });

  it("rejects malformed video studio, job, artifact, and state responses", async () => {
    const invalidStudioPayloads: unknown[] = [
      null,
      {},
      { videoState: videoState(), jobs: [], artifacts: [] },
      { videoState: videoState({ workspaceId: "launch" }), jobs: [], artifacts: [] },
      { videoState: videoState({ activeJobId: "job_bad" }), jobs: [], artifacts: [] },
      { videoState: videoState({ activeDraftId: "drf_test" }), jobs: [], artifacts: [] },
      { videoState: videoState({ activeDraftId: null }), jobs: [job()], artifacts: [] },
      {
        videoState: videoState({ activeDraftId: "drf_other" }),
        jobs: [job()],
        artifacts: [],
      },
      {
        videoState: videoState({ activeJobId: null }),
        jobs: [job({ status: "failed" as VideoRenderJob["status"] })],
        artifacts: [],
      },
      {
        videoState: videoState({ activeJobId: null }),
        jobs: [job({ id: "job_bad" })],
        artifacts: [],
      },
      {
        videoState: videoState({ activeJobId: null }),
        jobs: [job(), job()],
        artifacts: [],
      },
      {
        videoState: videoState({ activeJobId: null }),
        jobs: [job({ draftRevision: 0 })],
        artifacts: [],
      },
      {
        videoState: videoState({ activeJobId: null }),
        jobs: [job({ brandRevision: 2 })],
        artifacts: [],
      },
      {
        videoState: videoState({ activeJobId: null }),
        jobs: [job()],
        artifacts: [artifact({ jobId: "job_33333333-3333-4333-8333-333333333333" })],
      },
      {
        videoState: videoState({ activeJobId: null }),
        jobs: [job()],
        artifacts: [artifact({ draftRevision: 2 })],
      },
      {
        videoState: videoState({ activeJobId: null }),
        jobs: [job()],
        artifacts: [artifact({ byteSize: 0 })],
      },
      {
        videoState: videoState({ activeJobId: null }),
        jobs: [job()],
        artifacts: [artifact({ sha256: "abc" })],
      },
      {
        videoState: videoState({ activeJobId: null }),
        jobs: [job()],
        artifacts: [artifact({ filename: "../escape.png" })],
      },
      {
        videoState: videoState({ activeJobId: null }),
        jobs: [job()],
        artifacts: [artifact({ mimeType: "video/webm" })],
      },
      {
        videoState: videoState({ activeJobId: null }),
        jobs: [job()],
        artifacts: [artifact({ brandRevision: 2 })],
      },
      {
        videoState: videoState({ activeJobId: null }),
        jobs: [job()],
        artifacts: [artifact({ brandSnapshot: brandSnapshot({ name: "Other Brand" }) })],
      },
      {
        videoState: videoState({ activeJobId: null }),
        jobs: [job()],
        artifacts: [artifact({ brandSnapshot: brandSnapshot({ mediaAssets: [] }) })],
      },
      {
        videoState: videoState({ activeJobId: null }),
        jobs: [job()],
        artifacts: [artifact(), artifact()],
      },
    ];
    for (const payload of invalidStudioPayloads) {
      const stub = createFetchStub([jsonResponse(200, payload)]);
      const client = createStudioClient({
        fetch: stub.fetchFn,
        documentBase: "http://127.0.0.1:4173/",
      });
      await assert.rejects(
        () => client.getVideoStudio("growth"),
        (error: unknown) => {
          assert.ok(error instanceof StudioClientError);
          assert.equal(error.code, "unavailable");
          return true;
        },
      );
    }

    const badState = videoState({
      previewFormat: "16:9",
      previewChannel: "instagram",
      selectedSceneRole: "demo",
      revision: 4,
    });
    for (const payload of [
      { videoState: { ...badState, revision: 2 } },
      { videoState: { ...badState, activeJobId: null } },
      { videoState: { ...badState, workspaceId: "launch" } },
    ]) {
      const stub = createFetchStub([jsonResponse(200, payload)]);
      const client = createStudioClient({
        fetch: stub.fetchFn,
        documentBase: "http://127.0.0.1:4173/",
      });
      await assert.rejects(
        () => client.saveVideoStudioState("growth", stateInput, { expectedRevision: 2 }),
        (error: unknown) => {
          assert.ok(error instanceof StudioClientError);
          assert.equal(error.code, "unavailable");
          return true;
        },
      );
    }

    const createdJob = job({ format: "16:9", channel: "instagram" });
    for (const payload of [
      { job: { ...createdJob, status: "exported" }, videoState: videoState({ revision: 4 }) },
      { job: { ...createdJob, format: "9:16" }, videoState: videoState({ revision: 4 }) },
      { job: createdJob, videoState: videoState({ activeJobId: null, revision: 4 }) },
      { job: createdJob, videoState: videoState({ previewFormat: "9:16", revision: 4 }) },
      { job: { ...createdJob, revision: 2 }, videoState: videoState({ revision: 4 }) },
    ]) {
      const stub = createFetchStub([jsonResponse(201, payload)]);
      const client = createStudioClient({
        fetch: stub.fetchFn,
        documentBase: "http://127.0.0.1:4173/",
      });
      await assert.rejects(
        () => client.createVideoJob("growth", createJobInput),
        (error: unknown) => {
          assert.ok(error instanceof StudioClientError);
          assert.equal(error.code, "unavailable");
          return true;
        },
      );
    }

    const savedJob = job({ format: "16:9", channel: "instagram", status: "preview", revision: 2 });
    for (const payload of [
      { artifact: artifact(), job: { ...savedJob, revision: 3 } },
      { artifact: artifact(), job: { ...savedJob, status: "exported" } },
      { artifact: artifact({ filename: "other.png" }), job: savedJob },
      { artifact: artifact({ kind: "video-export" }), job: savedJob },
      { artifact: artifact({ sha256: "0".repeat(63) }), job: savedJob },
      { artifact: artifact({ draftId: "drf_other" }), job: savedJob },
      {
        artifact: artifact({ brandSnapshot: brandSnapshot({ name: "Other Brand" }) }),
        job: savedJob,
      },
      {
        artifact: artifact({ brandSnapshot: brandSnapshot({ mediaAssets: [] }) }),
        job: savedJob,
      },
    ]) {
      const stub = createFetchStub([jsonResponse(200, payload)]);
      const client = createStudioClient({
        fetch: stub.fetchFn,
        documentBase: "http://127.0.0.1:4173/",
      });
      await assert.rejects(
        () =>
          client.saveVideoArtifact("growth", artifactInput, {
            jobId: JOB_ID,
            expectedJobRevision: 1,
          }),
        (error: unknown) => {
          assert.ok(error instanceof StudioClientError);
          assert.equal(error.code, "unavailable");
          return true;
        },
      );
    }
  });

  it("verifies artifact content size and hash and maps transport errors", async () => {
    const sizeStub = createFetchStub([
      new Response(Uint8Array.from(PNG_BYTES.slice(0, 8)), { status: 200 }),
    ]);
    const sizeClient = createStudioClient({
      fetch: sizeStub.fetchFn,
      documentBase: "http://127.0.0.1:4173/",
    });
    await assert.rejects(
      () =>
        sizeClient.getVideoArtifactContent("growth", ARTIFACT_ID, {
          byteSize: PNG_BYTES.byteLength,
          sha256: SHA256,
        }),
      (error: unknown) => {
        assert.ok(error instanceof StudioClientError);
        assert.equal(error.code, "unavailable");
        return true;
      },
    );

    const hashStub = createFetchStub([new Response(Uint8Array.from(PNG_BYTES), { status: 200 })]);
    const hashClient = createStudioClient({
      fetch: hashStub.fetchFn,
      documentBase: "http://127.0.0.1:4173/",
    });
    await assert.rejects(
      () =>
        hashClient.getVideoArtifactContent("growth", ARTIFACT_ID, {
          byteSize: PNG_BYTES.byteLength,
          sha256: "0".repeat(64),
        }),
      (error: unknown) => {
        assert.ok(error instanceof StudioClientError);
        assert.equal(error.code, "unavailable");
        return true;
      },
    );

    const conflictStub = createFetchStub([
      jsonResponse(409, { error: { code: "conflict", message: "Stale job revision." } }),
    ]);
    const conflictClient = createStudioClient({
      fetch: conflictStub.fetchFn,
      documentBase: "http://127.0.0.1:4173/",
    });
    await assert.rejects(
      () => conflictClient.getVideoArtifactContent("growth", ARTIFACT_ID),
      (error: unknown) => {
        assert.ok(error instanceof StudioClientError);
        assert.equal(error.code, "conflict");
        return true;
      },
    );

    const missingStub = createFetchStub([
      jsonResponse(400, { error: { code: "invalid", message: "Artifact not found." } }),
    ]);
    const missingClient = createStudioClient({
      fetch: missingStub.fetchFn,
      documentBase: "http://127.0.0.1:4173/",
    });
    await assert.rejects(
      () => missingClient.getVideoArtifactContent("growth", ARTIFACT_ID),
      (error: unknown) => {
        assert.ok(error instanceof StudioClientError);
        assert.equal(error.code, "invalid");
        return true;
      },
    );

    const offlineStub = createFetchStub([new TypeError("fetch failed")]);
    const offlineClient = createStudioClient({
      fetch: offlineStub.fetchFn,
      documentBase: "http://127.0.0.1:4173/",
    });
    await assert.rejects(
      () => offlineClient.getVideoArtifactContent("growth", ARTIFACT_ID),
      (error: unknown) => {
        assert.ok(error instanceof StudioClientError);
        assert.equal(error.code, "unavailable");
        return true;
      },
    );
  });

  it("preserves unauthorized and forbidden codes for video JSON and artifact content reads", async () => {
    let unauthorizedCalls = 0;
    const stub = createFetchStub([
      jsonResponse(401, { error: { code: "unauthorized", message: "로그인이 필요합니다." } }),
      jsonResponse(403, { error: { code: "forbidden", message: "접근 권한이 없습니다." } }),
      new Response(Uint8Array.from(PNG_BYTES), { status: 401 }),
      new Response(Uint8Array.from(PNG_BYTES), { status: 403 }),
    ]);
    const client = createStudioClient({
      fetch: stub.fetchFn,
      documentBase: "http://127.0.0.1:4173/",
      onUnauthorized: () => {
        unauthorizedCalls += 1;
      },
    });
    await assert.rejects(
      () => client.getVideoStudio("growth"),
      (error: unknown) => error instanceof StudioClientError && error.code === "unauthorized",
    );
    await assert.rejects(
      () => client.getVideoStudio("growth"),
      (error: unknown) => error instanceof StudioClientError && error.code === "forbidden",
    );
    await assert.rejects(
      () => client.getVideoArtifactContent("growth", ARTIFACT_ID),
      (error: unknown) => error instanceof StudioClientError && error.code === "unauthorized",
    );
    await assert.rejects(
      () => client.getVideoArtifactContent("growth", ARTIFACT_ID),
      (error: unknown) => error instanceof StudioClientError && error.code === "forbidden",
    );
    assert.equal(unauthorizedCalls, 2);

    let fallbackUnauthorizedCalls = 0;
    const fallbackStub = createFetchStub([
      new Response("unauthorized", { status: 401 }),
      new Response("forbidden", { status: 403 }),
      new Response("unauthorized", { status: 401 }),
    ]);
    const fallbackClient = createStudioClient({
      fetch: fallbackStub.fetchFn,
      documentBase: "http://127.0.0.1:4173/",
      onUnauthorized: () => {
        fallbackUnauthorizedCalls += 1;
      },
    });
    await assert.rejects(
      () => fallbackClient.getVideoStudio("growth"),
      (error: unknown) => error instanceof StudioClientError && error.code === "unauthorized",
    );
    await assert.rejects(
      () => fallbackClient.getVideoArtifactContent("growth", ARTIFACT_ID),
      (error: unknown) => error instanceof StudioClientError && error.code === "forbidden",
    );
    await assert.rejects(
      () => fallbackClient.getVideoArtifactContent("growth", ARTIFACT_ID),
      (error: unknown) => error instanceof StudioClientError && error.code === "unauthorized",
    );
    assert.equal(fallbackUnauthorizedCalls, 2);
  });

  it("ignores stale 401 notifications from an older auth epoch and surfaces fresh ones", async () => {
    let notifications = 0;
    const unsubscribe = subscribeUnauthorized(() => {
      notifications += 1;
    });
    let resolveVideo: (response: Response) => void = () => {
      throw new Error("delayed video response was not captured");
    };
    let videoFetchCalls = 0;
    const delayedVideoFetch = (() => {
      videoFetchCalls += 1;
      return new Promise<Response>((resolve) => {
        resolveVideo = resolve;
      });
    }) as typeof fetch;
    const videoClient = createStudioClient({
      fetch: delayedVideoFetch,
      documentBase: "http://127.0.0.1:4173/",
      getAuthEpoch,
      onUnauthorized: notifyUnauthorized,
    });
    const staleVideoRequest = videoClient.getVideoStudio("growth");
    bumpAuthEpoch();
    resolveVideo(jsonResponse(401, { error: { code: "unauthorized", message: "expired" } }));
    await assert.rejects(
      staleVideoRequest,
      (error: unknown) => error instanceof StudioClientError && error.code === "unauthorized",
    );
    assert.equal(notifications, 0, "stale video 401 must not re-open re-authentication");
    assert.equal(videoFetchCalls, 1, "stale video 401 must not replay writes");

    const freshVideoClient = createStudioClient({
      fetch: createFetchStub([
        jsonResponse(401, { error: { code: "unauthorized", message: "expired" } }),
      ]).fetchFn,
      documentBase: "http://127.0.0.1:4173/",
      getAuthEpoch,
      onUnauthorized: notifyUnauthorized,
    });
    await assert.rejects(
      () => freshVideoClient.getVideoStudio("growth"),
      (error: unknown) => error instanceof StudioClientError && error.code === "unauthorized",
    );
    assert.equal(notifications, 1, "fresh video 401 must re-open re-authentication");

    let resolveArtifact: (response: Response) => void = () => {
      throw new Error("delayed artifact response was not captured");
    };
    let artifactFetchCalls = 0;
    const delayedArtifactFetch = (() => {
      artifactFetchCalls += 1;
      return new Promise<Response>((resolve) => {
        resolveArtifact = resolve;
      });
    }) as typeof fetch;
    const artifactClient = createStudioClient({
      fetch: delayedArtifactFetch,
      documentBase: "http://127.0.0.1:4173/",
      getAuthEpoch,
      onUnauthorized: notifyUnauthorized,
    });
    const staleArtifactRequest = artifactClient.getVideoArtifactContent("growth", ARTIFACT_ID);
    bumpAuthEpoch();
    resolveArtifact(jsonResponse(401, { error: { code: "unauthorized", message: "expired" } }));
    await assert.rejects(
      staleArtifactRequest,
      (error: unknown) => error instanceof StudioClientError && error.code === "unauthorized",
    );
    assert.equal(notifications, 1, "stale artifact 401 must not re-open re-authentication");
    assert.equal(artifactFetchCalls, 1, "stale artifact 401 must not replay writes");

    const freshArtifactClient = createStudioClient({
      fetch: createFetchStub([new Response("unauthorized", { status: 401 })]).fetchFn,
      documentBase: "http://127.0.0.1:4173/",
      getAuthEpoch,
      onUnauthorized: notifyUnauthorized,
    });
    await assert.rejects(
      () => freshArtifactClient.getVideoArtifactContent("growth", ARTIFACT_ID),
      (error: unknown) => error instanceof StudioClientError && error.code === "unauthorized",
    );
    assert.equal(notifications, 2, "fresh artifact 401 must re-open re-authentication");
    unsubscribe();
  });
});
