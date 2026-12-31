import assert from "node:assert/strict";
import { createHash } from "node:crypto";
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
  type BrandKitInput,
  isVideoArtifactId,
  isVideoJobId,
  MAX_VIDEO_ARTIFACT_BYTES,
  type StoryboardDraftInput,
} from "../src/studio.ts";

function createTempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "adfuse-video-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x01, 0x02, 0x03,
]);
const WEBM_BYTES = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x02]);
const MP4_BYTES = Buffer.from([
  0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x02, 0x00,
]);

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function setupDraft(
  service: StudioService,
  workspaceId: "growth" | "launch",
): {
  readonly draftId: string;
  readonly draftRevision: number;
  readonly brandRevision: number;
} {
  const source = service.saveSource(workspaceId, {
    input: {
      kind: "app",
      title: `${workspaceId} video source`,
      content: "Local video studio renders facts into four scenes.",
    },
  });
  assert.equal(source.ok, true);
  if (!source.ok) throw new Error("source creation failed");
  const created = service.saveDraft(workspaceId, {
    sourceId: source.source.id,
    name: `${workspaceId} video storyboard`,
  });
  assert.equal(created.ok, true);
  if (!created.ok) throw new Error("draft creation failed");
  return {
    draftId: created.draft.id,
    draftRevision: created.draft.revision,
    brandRevision: created.draft.brandSnapshot.brandRevision,
  };
}

function createJobPayload(
  draft: {
    readonly draftId: string;
    readonly draftRevision: number;
    readonly brandRevision: number;
  },
  overrides: Partial<{
    readonly draftId: string;
    readonly expectedDraftRevision: number;
    readonly expectedBrandRevision: number;
    readonly format: "9:16" | "16:9" | "1:1" | "4:5";
    readonly channel: "youtube" | "instagram" | "tiktok";
  }> = {},
) {
  return {
    draftId: draft.draftId,
    expectedDraftRevision: draft.draftRevision,
    expectedBrandRevision: draft.brandRevision,
    format: "9:16",
    channel: "youtube",
    ...overrides,
  };
}

function artifactPayload(
  jobId: string,
  expectedJobRevision: number,
  bytes: Buffer,
  overrides: Partial<{
    readonly kind: "preview-frame" | "video-export" | "fallback-image";
    readonly filename: string;
    readonly mimeType: "image/png" | "video/webm" | "video/mp4";
    readonly bytesBase64: string;
  }> = {},
) {
  return {
    jobId,
    expectedJobRevision,
    kind: "preview-frame",
    filename: "preview-frame.png",
    mimeType: "image/png",
    bytesBase64: bytes.toString("base64"),
    ...overrides,
  };
}

describe("Phase 5 local video studio persistence", () => {
  it("upgrades a Phase 4 database without losing existing data and seeds video studio state", (t) => {
    const dir = createTempDir(t);
    const dbPath = join(dir, "upgrade.sqlite");
    const priorMigrations = STUDIO_MIGRATIONS.filter(
      (migration) => migration.id !== "005_local_video_studio_schema",
    );
    const legacyDb = new DatabaseSync(dbPath);
    applyMigrations(legacyDb, priorMigrations);
    const legacyService = createStudioService(legacyDb);
    const legacySource = legacyService.saveSource("growth", {
      input: { kind: "manual", title: "Legacy Video Source", content: "Legacy facts." },
    });
    assert.equal(legacySource.ok, true);
    if (!legacySource.ok) return;
    const legacyDraft = legacyService.saveDraft("growth", {
      sourceId: legacySource.source.id,
      name: "Legacy Draft",
    });
    assert.equal(legacyDraft.ok, true);
    const brandInput: BrandKitInput = {
      name: "Legacy Video Brand",
      accent: "#112233",
      ink: "#111111",
      paper: "#FAFAFA",
      tone: BRAND_TONES[1],
      mediaAssets: [],
    };
    const legacyBrand = legacyService.saveBrandKit("growth", {
      expectedRevision: 1,
      input: brandInput,
    });
    assert.equal(legacyBrand.ok, true);
    const legacyState = legacyService.saveComposerState("growth", {
      expectedRevision: 2,
      input: {
        activeDraftId: legacyDraft.ok ? legacyDraft.draft.id : null,
        previewFormat: "16:9",
        previewChannel: "instagram",
        selectedSceneRole: "demo",
      },
    });
    assert.equal(legacyState.ok, true);
    legacyDb.close();

    const db = openStudioDatabase(dbPath);
    t.after(() => db.close());
    const service = createStudioService(db);
    const sources = service.listSources("growth");
    assert.equal(sources.ok, true);
    if (sources.ok) {
      assert.ok(sources.sources.some((source) => source.title === "Legacy Video Source"));
    }
    const brand = service.getBrandKit("growth");
    assert.equal(brand.ok, true);
    if (brand.ok) {
      assert.equal(brand.brandKit.name, "Legacy Video Brand");
      assert.equal(brand.brandKit.revision, 2);
    }
    const drafts = service.listDrafts("growth");
    assert.equal(drafts.ok, true);
    if (drafts.ok) {
      const restored = drafts.drafts.find((draft) => draft.name === "Legacy Draft");
      assert.ok(restored);
      assert.equal(restored?.brandSnapshotStale, true);
    }
    const composer = service.getComposerState("growth");
    assert.equal(composer.ok, true);
    if (composer.ok) {
      assert.equal(composer.composerState.previewFormat, "16:9");
      assert.equal(composer.composerState.selectedSceneRole, "demo");
    }

    const growthVideo = service.getVideoStudio("growth");
    const launchVideo = service.getVideoStudio("launch");
    assert.equal(growthVideo.ok, true);
    assert.equal(launchVideo.ok, true);
    if (growthVideo.ok && launchVideo.ok) {
      assert.deepEqual(growthVideo.videoState, {
        workspaceId: "growth",
        activeDraftId: null,
        activeJobId: null,
        previewFormat: "9:16",
        previewChannel: "youtube",
        selectedSceneRole: "hook",
        revision: 1,
        createdAt: "2026-12-30T00:00:00.000Z",
        updatedAt: "2026-12-30T00:00:00.000Z",
      });
      assert.deepEqual(growthVideo.jobs, []);
      assert.deepEqual(growthVideo.artifacts, []);
      assert.equal(launchVideo.videoState.workspaceId, "launch");
      assert.equal(launchVideo.videoState.revision, 1);
    }
    const migrated = db
      .prepare("SELECT id FROM schema_migrations ORDER BY id")
      .all() as unknown as { id: string }[];
    assert.deepEqual(
      migrated.map((row) => row.id),
      STUDIO_MIGRATIONS.map((migration) => migration.id),
    );
  });

  it("creates immutable render jobs bound to draft revision and brand snapshot with conflict and isolation checks", (t) => {
    const dir = createTempDir(t);
    const dbPath = join(dir, "jobs.sqlite");
    const db = openStudioDatabase(dbPath);
    const service = createStudioService(db);
    const draft = setupDraft(service, "growth");
    const launchDraft = setupDraft(service, "launch");

    const brandInput: BrandKitInput = {
      name: "Video Brand",
      accent: "#2468AC",
      ink: "#101010",
      paper: "#FFFFFF",
      tone: BRAND_TONES[2],
      mediaAssets: [],
    };
    const brandUpdate = service.saveBrandKit("growth", { expectedRevision: 1, input: brandInput });
    assert.equal(brandUpdate.ok, true);
    assert.equal(brandUpdate.ok && brandUpdate.brandKit.revision, 2);

    const invalid = service.createVideoJob("growth", { draftId: draft.draftId });
    assert.equal(invalid.ok, false);
    if (!invalid.ok) {
      assert.equal(invalid.code, "invalid");
      assert.ok(invalid.issues && invalid.issues.length > 0);
    }
    const staleDraft = service.createVideoJob(
      "growth",
      createJobPayload(draft, { expectedDraftRevision: 2 }),
    );
    assert.equal(staleDraft.ok, false);
    if (!staleDraft.ok) assert.equal(staleDraft.code, "conflict");
    const staleBrand = service.createVideoJob(
      "growth",
      createJobPayload(draft, { expectedBrandRevision: 2 }),
    );
    assert.equal(staleBrand.ok, false);
    if (!staleBrand.ok) assert.equal(staleBrand.code, "conflict");
    const crossWorkspace = service.createVideoJob("launch", createJobPayload(draft));
    assert.equal(crossWorkspace.ok, false);
    if (!crossWorkspace.ok) assert.equal(crossWorkspace.code, "conflict");
    const launchCross = service.createVideoJob("growth", createJobPayload(launchDraft));
    assert.equal(launchCross.ok, false);
    if (!launchCross.ok) assert.equal(launchCross.code, "conflict");

    const created = service.createVideoJob(
      "growth",
      createJobPayload(draft, { format: "16:9", channel: "instagram", expectedBrandRevision: 1 }),
    );
    assert.equal(created.ok, true);
    if (!created.ok) return;
    const job = created.job;
    assert.equal(isVideoJobId(job.id), true);
    assert.equal(job.workspaceId, "growth");
    assert.equal(job.draftId, draft.draftId);
    assert.equal(job.draftRevision, 1);
    assert.equal(job.brandRevision, 1);
    assert.equal(job.format, "16:9");
    assert.equal(job.channel, "instagram");
    assert.equal(job.status, "ready");
    assert.equal(job.revision, 1);
    assert.equal(job.brandSnapshotStale, true);
    assert.equal(job.snapshot.name, "growth video storyboard");
    assert.equal(job.snapshot.brandSnapshot.brandRevision, 1);
    assert.equal(job.snapshot.brandSnapshot.name, "Theorvane");
    assert.equal(job.snapshot.scenes.length, 4);
    assert.equal(job.snapshot.captionsEnabled, true);
    assert.equal(created.videoState.activeDraftId, draft.draftId);
    assert.equal(created.videoState.activeJobId, job.id);
    assert.equal(created.videoState.previewFormat, "16:9");
    assert.equal(created.videoState.previewChannel, "instagram");
    assert.equal(created.videoState.revision, 2);

    const draftList = service.listDrafts("growth");
    assert.equal(draftList.ok, true);
    if (!draftList.ok) return;
    const activeDraft = draftList.drafts.find((item) => item.id === draft.draftId);
    assert.ok(activeDraft);
    if (activeDraft === undefined) return;
    const editedDraftInput: StoryboardDraftInput = {
      name: "Edited after job",
      tone: activeDraft.tone,
      scenes: activeDraft.scenes.map((scene) =>
        scene.role === "hook" ? { ...scene, title: "New Hook After Job" } : scene,
      ),
      channelCopies: activeDraft.channelCopies,
      captionsEnabled: activeDraft.captionsEnabled,
    };
    const savedDraft = service.saveDraft("growth", {
      draftId: activeDraft.id,
      expectedRevision: 1,
      input: editedDraftInput,
    });
    assert.equal(savedDraft.ok, true);
    if (!savedDraft.ok) return;
    assert.equal(savedDraft.draft.revision, 2);
    const studioAfterEdit = service.getVideoStudio("growth");
    assert.equal(studioAfterEdit.ok, true);
    if (!studioAfterEdit.ok) return;
    const storedJob = studioAfterEdit.jobs.find((item) => item.id === job.id);
    assert.ok(storedJob);
    assert.equal(storedJob?.snapshot.name, "growth video storyboard");
    assert.equal(
      storedJob?.snapshot.scenes.find((scene) => scene.role === "hook")?.title,
      "3초 안에 던지는 질문",
    );
    assert.equal(storedJob?.draftRevision, 1);
    const staleAfterEdit = service.createVideoJob(
      "growth",
      createJobPayload(draft, { expectedDraftRevision: 1 }),
    );
    assert.equal(staleAfterEdit.ok, false);
    if (!staleAfterEdit.ok) assert.equal(staleAfterEdit.code, "conflict");

    const stateSave = service.saveVideoStudioState("growth", {
      expectedRevision: 2,
      input: {
        activeDraftId: draft.draftId,
        activeJobId: job.id,
        previewFormat: "1:1",
        previewChannel: "youtube",
        selectedSceneRole: "cta",
      },
    });
    assert.equal(stateSave.ok, true);
    if (!stateSave.ok) return;
    assert.equal(stateSave.videoState.revision, 3);
    assert.equal(stateSave.videoState.previewFormat, "1:1");
    assert.equal(stateSave.videoState.selectedSceneRole, "cta");
    const staleStateSave = service.saveVideoStudioState("growth", {
      expectedRevision: 2,
      input: {
        activeDraftId: draft.draftId,
        activeJobId: job.id,
        previewFormat: "1:1",
        previewChannel: "youtube",
        selectedSceneRole: "cta",
      },
    });
    assert.equal(staleStateSave.ok, false);
    if (!staleStateSave.ok) assert.equal(staleStateSave.code, "conflict");
    const mismatchedJob = service.saveVideoStudioState("growth", {
      expectedRevision: 3,
      input: {
        activeDraftId: launchDraft.draftId,
        activeJobId: job.id,
        previewFormat: "9:16",
        previewChannel: "youtube",
        selectedSceneRole: "hook",
      },
    });
    assert.equal(mismatchedJob.ok, false);
    if (!mismatchedJob.ok) assert.equal(mismatchedJob.code, "invalid");
    const crossStateDraft = service.saveVideoStudioState("growth", {
      expectedRevision: 3,
      input: {
        activeDraftId: launchDraft.draftId,
        activeJobId: null,
        previewFormat: "9:16",
        previewChannel: "youtube",
        selectedSceneRole: "hook",
      },
    });
    assert.equal(crossStateDraft.ok, false);
    if (!crossStateDraft.ok) assert.equal(crossStateDraft.code, "invalid");
    const wrongJobId = service.saveVideoStudioState("growth", {
      expectedRevision: 3,
      input: {
        activeDraftId: draft.draftId,
        activeJobId: "job_00000000-0000-4000-8000-000000000000",
        previewFormat: "9:16",
        previewChannel: "youtube",
        selectedSceneRole: "hook",
      },
    });
    assert.equal(wrongJobId.ok, false);
    if (!wrongJobId.ok) assert.equal(wrongJobId.code, "invalid");

    db.close();
    const reopened = openStudioDatabase(dbPath);
    t.after(() => reopened.close());
    const reopenedService = createStudioService(reopened);
    const persistedGrowth = reopenedService.getVideoStudio("growth");
    const persistedLaunch = reopenedService.getVideoStudio("launch");
    assert.equal(persistedGrowth.ok, true);
    assert.equal(persistedLaunch.ok, true);
    if (!persistedGrowth.ok || !persistedLaunch.ok) return;
    assert.equal(persistedGrowth.videoState.activeDraftId, draft.draftId);
    assert.equal(persistedGrowth.videoState.activeJobId, job.id);
    assert.equal(persistedGrowth.videoState.revision, 3);
    assert.equal(persistedGrowth.jobs.length, 1);
    assert.equal(persistedGrowth.jobs[0]?.id, job.id);
    assert.equal(persistedGrowth.jobs[0]?.snapshot.name, "growth video storyboard");
    assert.deepEqual(persistedGrowth.artifacts, []);
    assert.deepEqual(persistedLaunch.jobs, []);
    assert.deepEqual(persistedLaunch.artifacts, []);
    assert.equal(persistedLaunch.videoState.workspaceId, "launch");
    assert.equal(persistedLaunch.videoState.revision, 1);
  });

  it("persists content-addressed artifact bytes and hashes with strict validation, revision checks, and workspace containment", (t) => {
    const dir = createTempDir(t);
    const dbPath = join(dir, "artifacts.sqlite");
    const db = openStudioDatabase(dbPath);
    const service = createStudioService(db);
    const draft = setupDraft(service, "growth");
    const jobResult = service.createVideoJob("growth", createJobPayload(draft));
    assert.equal(jobResult.ok, true);
    if (!jobResult.ok) return;
    const job = jobResult.job;

    const invalidBodies: unknown[] = [
      null,
      {},
      artifactPayload(job.id, 1, PNG_BYTES, { bytesBase64: "" }),
      artifactPayload(job.id, 1, PNG_BYTES, { bytesBase64: "!!!!" }),
      artifactPayload(job.id, 1, PNG_BYTES, { bytesBase64: "AB==" }),
      artifactPayload(job.id, 1, PNG_BYTES, {
        kind: "fallback-image",
        filename: "frame.png",
        mimeType: "video/webm",
      }),
      artifactPayload(job.id, 1, PNG_BYTES, {
        kind: "video-export",
        filename: "frame.png",
        mimeType: "image/png",
      }),
      artifactPayload(job.id, 1, PNG_BYTES, {
        kind: "video-export",
        filename: "clip.mp4",
        mimeType: "video/webm",
      }),
      artifactPayload(job.id, 1, PNG_BYTES, { filename: "../escape.png" }),
      artifactPayload(job.id, 1, PNG_BYTES, { filename: "bad name.png" }),
      artifactPayload(job.id, 1, PNG_BYTES, { filename: ".hidden.png" }),
      artifactPayload(job.id, 1, PNG_BYTES, { bytesBase64: WEBM_BYTES.toString("base64") }),
      artifactPayload("job_missing", 1, PNG_BYTES),
      artifactPayload(job.id, 0, PNG_BYTES),
      artifactPayload(
        job.id,
        1,
        Buffer.concat([PNG_BYTES, Buffer.alloc(MAX_VIDEO_ARTIFACT_BYTES)]),
      ),
    ];
    for (const body of invalidBodies) {
      const result = service.saveVideoArtifact("growth", body);
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.code, "invalid");
    }
    if (!jobResult.ok) return;
    const invalidLaunch = service.saveVideoArtifact(
      "launch",
      artifactPayload(job.id, 1, PNG_BYTES),
    );
    assert.equal(invalidLaunch.ok, false);
    if (!invalidLaunch.ok) assert.equal(invalidLaunch.code, "conflict");

    const preview = service.saveVideoArtifact(
      "growth",
      artifactPayload(job.id, 1, PNG_BYTES, {
        kind: "preview-frame",
        filename: "preview-frame.png",
        mimeType: "image/png",
      }),
    );
    assert.equal(preview.ok, true);
    if (!preview.ok) return;
    assert.equal(isVideoArtifactId(preview.artifact.id), true);
    assert.equal(preview.artifact.workspaceId, "growth");
    assert.equal(preview.artifact.jobId, job.id);
    assert.equal(preview.artifact.draftId, draft.draftId);
    assert.equal(preview.artifact.draftRevision, 1);
    assert.equal(preview.artifact.brandRevision, 1);
    assert.equal(preview.artifact.brandSnapshot.brandRevision, 1);
    assert.equal(preview.artifact.kind, "preview-frame");
    assert.equal(preview.artifact.mimeType, "image/png");
    assert.equal(preview.artifact.filename, "preview-frame.png");
    assert.equal(preview.artifact.byteSize, PNG_BYTES.byteLength);
    assert.equal(preview.artifact.sha256, sha256Hex(PNG_BYTES));
    assert.equal(preview.job.status, "preview");
    assert.equal(preview.job.revision, 2);

    const stale = service.saveVideoArtifact("growth", artifactPayload(job.id, 1, PNG_BYTES));
    assert.equal(stale.ok, false);
    if (!stale.ok) assert.equal(stale.code, "conflict");

    const duplicate = service.saveVideoArtifact(
      "growth",
      artifactPayload(job.id, 2, PNG_BYTES, { filename: "preview-frame-2.png" }),
    );
    assert.equal(duplicate.ok, true);
    if (!duplicate.ok) return;
    assert.equal(duplicate.artifact.sha256, preview.artifact.sha256);
    assert.equal(duplicate.job.revision, 3);
    const blobCount = db
      .prepare("SELECT COUNT(*) AS count FROM video_artifact_blobs WHERE workspace_id = 'growth'")
      .get() as unknown as { readonly count: number };
    assert.equal(Number(blobCount.count), 1);

    const webm = service.saveVideoArtifact(
      "growth",
      artifactPayload(job.id, 3, WEBM_BYTES, {
        kind: "video-export",
        filename: "export-clip.webm",
        mimeType: "video/webm",
      }),
    );
    assert.equal(webm.ok, true);
    if (!webm.ok) return;
    assert.equal(webm.artifact.kind, "video-export");
    assert.equal(webm.job.status, "exported");
    assert.equal(webm.job.revision, 4);
    const fallback = service.saveVideoArtifact(
      "growth",
      artifactPayload(job.id, 4, PNG_BYTES, {
        kind: "fallback-image",
        filename: "fallback-sheet.png",
        mimeType: "image/png",
      }),
    );
    assert.equal(fallback.ok, true);
    if (!fallback.ok) return;
    assert.equal(fallback.artifact.kind, "fallback-image");
    assert.equal(fallback.job.status, "fallback");
    assert.equal(fallback.job.revision, 5);
    const mp4Job = service.createVideoJob(
      "growth",
      createJobPayload(draft, { format: "16:9", channel: "instagram" }),
    );
    assert.equal(mp4Job.ok, true);
    if (!mp4Job.ok) return;
    const mp4 = service.saveVideoArtifact("growth", {
      ...artifactPayload(mp4Job.job.id, 1, MP4_BYTES, {
        kind: "video-export",
        filename: "export-clip.mp4",
        mimeType: "video/mp4",
      }),
    });
    assert.equal(mp4.ok, true);
    if (!mp4.ok) return;
    assert.equal(mp4.artifact.mimeType, "video/mp4");

    const content = service.getVideoArtifactContent("growth", webm.artifact.id);
    assert.equal(content.ok, true);
    if (!content.ok) return;
    assert.deepEqual(content.artifact, webm.artifact);
    assert.deepEqual(content.bytes, new Uint8Array(WEBM_BYTES));
    const crossContent = service.getVideoArtifactContent("launch", webm.artifact.id);
    assert.equal(crossContent.ok, false);
    if (!crossContent.ok) assert.equal(crossContent.code, "invalid");
    const badId = service.getVideoArtifactContent("growth", "../artifacts/escape");
    assert.equal(badId.ok, false);
    if (!badId.ok) assert.equal(badId.code, "invalid");

    const resetBrand = service.getBrandKit("growth");
    const resetSettings = service.getSettings("growth");
    assert.equal(resetBrand.ok, true);
    assert.equal(resetSettings.ok, true);
    if (!resetBrand.ok || !resetSettings.ok) return;
    const reset = service.resetWorkspaceConfig("growth", {
      expectedBrandRevision: resetBrand.brandKit.revision,
      expectedSettingsRevision: resetSettings.settings.revision,
    });
    assert.equal(reset.ok, true);
    const afterReset = service.getVideoStudio("growth");
    assert.equal(afterReset.ok, true);
    if (!afterReset.ok) return;
    assert.equal(afterReset.artifacts.length, 5);
    assert.equal(afterReset.jobs.length, 2);
    assert.equal(afterReset.jobs.find((item) => item.id === job.id)?.brandSnapshotStale, true);

    db.close();
    const reopened = openStudioDatabase(dbPath);
    t.after(() => reopened.close());
    const reopenedService = createStudioService(reopened);
    const persistedContent = reopenedService.getVideoArtifactContent("growth", webm.artifact.id);
    assert.equal(persistedContent.ok, true);
    if (!persistedContent.ok) return;
    assert.equal(persistedContent.artifact.sha256, sha256Hex(WEBM_BYTES));
    assert.deepEqual(persistedContent.bytes, new Uint8Array(WEBM_BYTES));
    const persistedStudio = reopenedService.getVideoStudio("growth");
    assert.equal(persistedStudio.ok, true);
    if (!persistedStudio.ok) return;
    assert.equal(persistedStudio.artifacts.length, 5);
    assert.equal(persistedStudio.jobs.length, 2);
  });
});
