import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { TestContext } from "node:test";
import { describe, it } from "node:test";
import { applyMigrations, openStudioDatabase, STUDIO_MIGRATIONS } from "../server/database.ts";
import { createStudioService } from "../server/studio-service.ts";
import {
  BRAND_PRESETS,
  BRAND_TONES,
  type BrandKitInput,
  type ComposerStateInput,
  STORYBOARD_SCENE_ROLES,
  type StoryboardDraftInput,
  storyboardTotalDuration,
} from "../src/studio.ts";

function createTempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "adfuse-storyboard-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function draftInputFrom(
  draft: {
    readonly name: string;
    readonly tone: StoryboardDraftInput["tone"];
    readonly scenes: StoryboardDraftInput["scenes"];
    readonly channelCopies: StoryboardDraftInput["channelCopies"];
    readonly captionsEnabled: boolean;
  },
  overrides: Partial<StoryboardDraftInput> = {},
): StoryboardDraftInput {
  return {
    name: draft.name,
    tone: draft.tone,
    scenes: draft.scenes,
    channelCopies: draft.channelCopies,
    captionsEnabled: draft.captionsEnabled,
    ...overrides,
  };
}

describe("Phase 4 storyboard drafts and composer state", () => {
  it("upgrades a Phase 3 database without losing existing sources, brand, or settings data", (t) => {
    const dir = createTempDir(t);
    const dbPath = join(dir, "upgrade.sqlite");
    const priorMigrations = STUDIO_MIGRATIONS.filter(
      (migration) =>
        migration.id !== "004_storyboard_composer_schema" &&
        migration.id !== "005_local_video_studio_schema",
    );
    const legacyDb = new DatabaseSync(dbPath);
    applyMigrations(legacyDb, priorMigrations);
    const legacyService = createStudioService(legacyDb);
    const legacySource = legacyService.saveSource("growth", {
      input: { kind: "manual", title: "Legacy Source", content: "Legacy facts survive." },
    });
    assert.equal(legacySource.ok, true);
    const legacyBrand = legacyService.saveBrandKit("growth", {
      expectedRevision: 1,
      input: {
        name: "Legacy Brand",
        accent: "#112233",
        ink: "#111111",
        paper: "#FAFAFA",
        tone: BRAND_TONES[1],
        mediaAssets: [{ kind: "document", label: "Legacy Brief", filename: "legacy.pdf" }],
      },
    });
    assert.equal(legacyBrand.ok, true);
    legacyDb.close();

    const db = openStudioDatabase(dbPath);
    t.after(() => db.close());
    const service = createStudioService(db);
    const sources = service.listSources("growth");
    assert.equal(sources.ok, true);
    if (sources.ok) {
      assert.ok(sources.sources.some((source) => source.title === "Legacy Source"));
    }
    const brand = service.getBrandKit("growth");
    assert.equal(brand.ok, true);
    if (brand.ok) {
      assert.equal(brand.brandKit.name, "Legacy Brand");
      assert.equal(brand.brandKit.revision, 2);
    }
    const drafts = service.listDrafts("growth");
    assert.equal(drafts.ok, true);
    if (drafts.ok) assert.deepEqual(drafts.drafts, []);

    const growthState = service.getComposerState("growth");
    const launchState = service.getComposerState("launch");
    assert.equal(growthState.ok, true);
    assert.equal(launchState.ok, true);
    if (growthState.ok && launchState.ok) {
      assert.equal(growthState.composerState.workspaceId, "growth");
      assert.equal(growthState.composerState.activeDraftId, null);
      assert.equal(growthState.composerState.previewFormat, "9:16");
      assert.equal(growthState.composerState.previewChannel, "youtube");
      assert.equal(growthState.composerState.selectedSceneRole, "hook");
      assert.equal(growthState.composerState.revision, 1);
      assert.equal(launchState.composerState.workspaceId, "launch");
    }
    const migrated = db
      .prepare("SELECT id FROM schema_migrations ORDER BY id")
      .all() as unknown as { id: string }[];
    assert.deepEqual(
      migrated.map((row) => row.id),
      STUDIO_MIGRATIONS.map((migration) => migration.id),
    );
  });

  it("builds deterministic templates, saves revisions, and resumes after restart", (t) => {
    const dir = createTempDir(t);
    const dbPath = join(dir, "storyboard.sqlite");
    const db = openStudioDatabase(dbPath);
    const service = createStudioService(db);
    const source = service.saveSource("growth", {
      input: {
        kind: "app",
        url: "https://example.com/app",
        title: "Signal App",
        content: "Signal App turns research into four scene promos.\nSecond line.",
      },
    });
    assert.equal(source.ok, true);
    if (!source.ok) return;

    const first = service.saveDraft("growth", { sourceId: source.source.id });
    assert.equal(first.ok, true);
    if (!first.ok) return;
    assert.equal(first.created, true);
    assert.equal(first.draft.workspaceId, "growth");
    assert.equal(first.draft.revision, 1);
    assert.equal(first.draft.name, "Signal App");
    assert.equal(first.draft.sourceId, source.source.id);
    assert.equal(first.draft.sourceKind, "app");
    assert.equal(first.draft.sourceTitle, "Signal App");
    assert.equal(first.draft.tone, BRAND_PRESETS.theorvane.tone);
    assert.equal(first.draft.valuePropositions.length, 3);
    assert.ok(first.draft.valuePropositions.every((prop) => prop.title.length > 0));
    assert.ok(first.draft.valuePropositions.every((prop) => prop.body.length > 0));
    assert.deepEqual(
      first.draft.scenes.map((scene) => scene.role),
      STORYBOARD_SCENE_ROLES,
    );
    assert.deepEqual(
      first.draft.scenes.map((scene) => scene.durationSeconds),
      [3, 6, 8, 6],
    );
    assert.equal(storyboardTotalDuration(first.draft.scenes), 23);
    assert.equal(first.draft.captionsEnabled, true);
    assert.deepEqual(Object.keys(first.draft.channelCopies), ["youtube", "instagram", "tiktok"]);
    assert.ok(first.draft.channelCopies.youtube.title.includes("Signal App"));
    assert.ok(first.draft.channelCopies.instagram.caption.includes("#Reels"));
    assert.equal(first.draft.brandSnapshot.brandRevision, 1);
    assert.equal(first.draft.brandSnapshot.name, "Theorvane");
    assert.equal(first.draft.brandSnapshot.preset, "theorvane");
    assert.equal(first.draft.brandSnapshotStale, false);
    assert.ok(first.composerState);
    if (first.composerState) {
      assert.equal(first.composerState.activeDraftId, first.draft.id);
      assert.equal(first.composerState.revision, 2);
    }

    const second = service.saveDraft("growth", {
      sourceId: source.source.id,
      name: "Second deterministic draft",
    });
    assert.equal(second.ok, true);
    if (!second.ok) return;
    assert.equal(second.draft.name, "Second deterministic draft");
    assert.deepEqual(second.draft.scenes, first.draft.scenes);
    assert.deepEqual(second.draft.valuePropositions, first.draft.valuePropositions);
    assert.notEqual(second.draft.id, first.draft.id);
    const activeId = second.draft.id;
    db.close();

    const reopened = openStudioDatabase(dbPath);
    t.after(() => reopened.close());
    const reopenedService = createStudioService(reopened);
    const drafts = reopenedService.listDrafts("growth");
    assert.equal(drafts.ok, true);
    if (!drafts.ok) return;
    assert.equal(drafts.drafts.length, 2);
    const restored = drafts.drafts.find((draft) => draft.id === first.draft.id);
    assert.ok(restored);
    if (restored === undefined) return;
    assert.equal(restored.name, first.draft.name);
    assert.deepEqual(restored.scenes, first.draft.scenes);
    const state = reopenedService.getComposerState("growth");
    assert.equal(state.ok, true);
    if (state.ok) {
      assert.equal(state.composerState.activeDraftId, activeId);
      assert.equal(state.composerState.revision, 3);
    }
    const persistedSource = reopenedService.listSources("growth");
    assert.equal(persistedSource.ok, true);
    if (persistedSource.ok) {
      assert.ok(persistedSource.sources.some((item) => item.id === source.source.id));
    }
  });

  it("aligns Unicode text lengths for emoji sources, validates before insert, and heals legacy out-of-range drafts", (t) => {
    const dir = createTempDir(t);
    const dbPath = join(dir, "unicode.sqlite");
    const db = openStudioDatabase(dbPath);
    const service = createStudioService(db);
    const source = service.saveSource("growth", {
      input: { kind: "app", title: "Kettle", content: "😀".repeat(90) },
    });
    assert.equal(source.ok, true);
    if (!source.ok) return;
    const created = service.saveDraft("growth", { sourceId: source.source.id });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    const draft = created.draft;
    assert.equal(draft.name, "Kettle");
    assert.ok(draft.sourceTitle.length <= 200);
    assert.ok(draft.valuePropositions.every((prop) => prop.title.length <= 60));
    assert.ok(draft.valuePropositions.every((prop) => prop.body.length <= 180));
    assert.ok(draft.scenes.every((scene) => scene.title.length <= 60));
    assert.ok(draft.scenes.every((scene) => scene.script.length <= 240));
    assert.ok(draft.scenes.every((scene) => scene.caption.length <= 120));
    assert.ok(Object.values(draft.channelCopies).every((copy) => copy.title.length <= 60));
    assert.ok(Object.values(draft.channelCopies).every((copy) => copy.caption.length <= 300));
    const endsWithHighSurrogate = (value: string): boolean => {
      const code = value.charCodeAt(value.length - 1);
      return code >= 0xd800 && code <= 0xdbff;
    };
    assert.ok(draft.scenes.every((scene) => !endsWithHighSurrogate(scene.caption)));
    assert.ok(draft.scenes.every((scene) => !endsWithHighSurrogate(scene.script)));
    assert.ok(
      Object.values(draft.channelCopies).every((copy) => !endsWithHighSurrogate(copy.caption)),
    );
    db.close();

    const reopened = openStudioDatabase(dbPath);
    t.after(() => reopened.close());
    const reopenedService = createStudioService(reopened);
    const listedAfterRestart = reopenedService.listDrafts("growth");
    assert.equal(listedAfterRestart.ok, true);
    if (!listedAfterRestart.ok) return;
    assert.equal(listedAfterRestart.drafts.length, 1);
    assert.equal(listedAfterRestart.drafts[0]?.id, draft.id);

    const savedAfterRestart = reopenedService.saveDraft("growth", {
      draftId: draft.id,
      expectedRevision: 1,
      input: draftInputFrom(draft, { name: "Emoji Story Saved" }),
    });
    assert.equal(savedAfterRestart.ok, true);
    if (!savedAfterRestart.ok) return;
    assert.equal(savedAfterRestart.draft.revision, 2);

    const legacyOverlong = "W".repeat(180);
    const legacyEmoji = `A${"😀".repeat(130)}`;
    reopened
      .prepare(
        "UPDATE storyboard_scenes SET title = ?, script = ?, caption = ? WHERE draft_id = ? AND role = 'problem'",
      )
      .run("T".repeat(70), legacyEmoji, legacyOverlong, draft.id);
    reopened
      .prepare(
        "UPDATE storyboard_drafts SET name = ?, source_title = ?, value_propositions_json = ?, channel_copies_json = ? WHERE id = ?",
      )
      .run(
        "N".repeat(70),
        "S".repeat(210),
        JSON.stringify([
          { title: "P".repeat(70), body: "B".repeat(200) },
          { title: "Second", body: "Second body" },
          { title: "Third", body: "Third body" },
        ]),
        JSON.stringify({
          youtube: { title: "Y".repeat(70), caption: "C".repeat(320) },
          instagram: { title: "I".repeat(70), caption: "J".repeat(320) },
          tiktok: { title: "K".repeat(70), caption: "L".repeat(320) },
        }),
        draft.id,
      );

    const healedList = reopenedService.listDrafts("growth");
    assert.equal(healedList.ok, true);
    if (!healedList.ok) return;
    const healed = healedList.drafts.find((item) => item.id === draft.id);
    assert.ok(healed);
    if (healed === undefined) return;
    assert.equal(healed.name.length, 60);
    assert.equal(healed.sourceTitle.length, 200);
    const problemScene = healed.scenes.find((scene) => scene.role === "problem");
    assert.ok(problemScene);
    if (problemScene === undefined) return;
    assert.equal(problemScene.title.length, 60);
    assert.ok(problemScene.script.length <= 240);
    assert.equal(problemScene.script.length, 239);
    assert.equal(problemScene.caption.length, 120);
    assert.ok(!endsWithHighSurrogate(problemScene.script));
    assert.ok(healed.valuePropositions.every((prop) => prop.title.length <= 60));
    assert.ok(healed.valuePropositions.every((prop) => prop.body.length <= 180));
    assert.ok(Object.values(healed.channelCopies).every((copy) => copy.title.length <= 60));
    assert.ok(Object.values(healed.channelCopies).every((copy) => copy.caption.length <= 300));

    const healedSave = reopenedService.saveDraft("growth", {
      draftId: healed.id,
      expectedRevision: 2,
      input: draftInputFrom(healed, { name: "Healed Draft Saved" }),
    });
    assert.equal(healedSave.ok, true);
    if (healedSave.ok) {
      assert.equal(healedSave.draft.revision, 3);
      assert.equal(healedSave.draft.name, "Healed Draft Saved");
    }
  });

  it("isolates drafts and composer state per workspace and rejects cross-workspace source/draft access", (t) => {
    const dir = createTempDir(t);
    const db = openStudioDatabase(join(dir, "isolation.sqlite"));
    t.after(() => db.close());
    const service = createStudioService(db);
    const growthSource = service.saveSource("growth", {
      input: { kind: "manual", title: "Growth Facts", content: "Growth draft facts." },
    });
    const launchSource = service.saveSource("launch", {
      input: { kind: "manual", title: "Launch Facts", content: "Launch draft facts." },
    });
    assert.equal(growthSource.ok, true);
    assert.equal(launchSource.ok, true);
    if (!growthSource.ok || !launchSource.ok) return;

    const growthDraft = service.saveDraft("growth", { sourceId: growthSource.source.id });
    const launchDraft = service.saveDraft("launch", { sourceId: launchSource.source.id });
    assert.equal(growthDraft.ok, true);
    assert.equal(launchDraft.ok, true);
    if (!growthDraft.ok || !launchDraft.ok) return;
    assert.equal(growthDraft.draft.revision, 1);
    assert.equal(launchDraft.draft.revision, 1);
    assert.equal(launchDraft.draft.brandSnapshot.preset, "mono");
    assert.equal(launchDraft.draft.brandSnapshot.name, "Theorvane Launch");

    const growthList = service.listDrafts("growth");
    const launchList = service.listDrafts("launch");
    assert.equal(growthList.ok, true);
    assert.equal(launchList.ok, true);
    if (!growthList.ok || !launchList.ok) return;
    assert.deepEqual(
      growthList.drafts.map((draft) => draft.id),
      [growthDraft.draft.id],
    );
    assert.deepEqual(
      launchList.drafts.map((draft) => draft.id),
      [launchDraft.draft.id],
    );

    const crossCreate = service.saveDraft("launch", { sourceId: growthSource.source.id });
    assert.equal(crossCreate.ok, false);
    if (!crossCreate.ok) assert.equal(crossCreate.code, "invalid");
    const launchAfter = service.listDrafts("launch");
    assert.equal(launchAfter.ok, true);
    if (launchAfter.ok) assert.equal(launchAfter.drafts.length, 1);

    const crossUpdate = service.saveDraft("growth", {
      draftId: launchDraft.draft.id,
      expectedRevision: 1,
      input: draftInputFrom(launchDraft.draft, { name: "Cross overwrite" }),
    });
    assert.equal(crossUpdate.ok, false);
    if (!crossUpdate.ok) assert.equal(crossUpdate.code, "conflict");
    const launchDraftUnchanged = service.listDrafts("launch");
    assert.equal(launchDraftUnchanged.ok, true);
    if (launchDraftUnchanged.ok) {
      assert.equal(launchDraftUnchanged.drafts[0]?.name, launchDraft.draft.name);
      assert.equal(launchDraftUnchanged.drafts[0]?.revision, 1);
    }

    const crossState = service.saveComposerState("growth", {
      expectedRevision: 1,
      input: {
        activeDraftId: launchDraft.draft.id,
        previewFormat: "9:16",
        previewChannel: "youtube",
        selectedSceneRole: "hook",
      },
    });
    assert.equal(crossState.ok, false);
    if (!crossState.ok) assert.equal(crossState.code, "invalid");
    const growthState = service.getComposerState("growth");
    const launchState = service.getComposerState("launch");
    assert.equal(growthState.ok, true);
    assert.equal(launchState.ok, true);
    if (growthState.ok && launchState.ok) {
      assert.equal(growthState.composerState.activeDraftId, growthDraft.draft.id);
      assert.equal(launchState.composerState.activeDraftId, launchDraft.draft.id);
      assert.equal(growthState.composerState.revision, 2);
      assert.equal(launchState.composerState.revision, 2);
    }
  });

  it("validates draft inputs and composer state server-side without mutating stored data", (t) => {
    const dir = createTempDir(t);
    const db = openStudioDatabase(join(dir, "validation.sqlite"));
    t.after(() => db.close());
    const service = createStudioService(db);
    const source = service.listSources("growth");
    assert.equal(source.ok, true);
    if (!source.ok) return;
    const firstSource = source.sources[0];
    assert.ok(firstSource);
    if (firstSource === undefined) return;
    const created = service.saveDraft("growth", { sourceId: firstSource.id });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    const base = draftInputFrom(created.draft);

    const invalidDraftInputs: Array<[string, unknown]> = [
      ["null input", null],
      ["empty name", { ...base, name: "   " }],
      ["long name", { ...base, name: "a".repeat(61) }],
      ["control name", { ...base, name: "bad\u0007name" }],
      ["bad tone", { ...base, tone: "unknown tone" }],
      ["three scenes", { ...base, scenes: base.scenes.slice(0, 3) }],
      [
        "duplicate role",
        {
          ...base,
          scenes: base.scenes.map((scene, index) =>
            index === 1 ? { ...scene, role: "hook" as const } : scene,
          ),
        },
      ],
      [
        "bad duration",
        {
          ...base,
          scenes: base.scenes.map((scene, index) =>
            index === 0 ? { ...scene, durationSeconds: 0 } : scene,
          ),
        },
      ],
      [
        "long script",
        {
          ...base,
          scenes: base.scenes.map((scene, index) =>
            index === 0 ? { ...scene, script: "s".repeat(241) } : scene,
          ),
        },
      ],
      ["missing channel copy", { ...base, channelCopies: { youtube: base.channelCopies.youtube } }],
      [
        "long channel caption",
        {
          ...base,
          channelCopies: {
            ...base.channelCopies,
            youtube: { ...base.channelCopies.youtube, caption: "c".repeat(301) },
          },
        },
      ],
      ["non-boolean captions", { ...base, captionsEnabled: "yes" }],
    ];
    for (const [label, input] of invalidDraftInputs) {
      const result = service.saveDraft("growth", {
        draftId: created.draft.id,
        expectedRevision: 1,
        input,
      });
      assert.equal(result.ok, false, label);
      if (!result.ok) assert.equal(result.code, "invalid", label);
    }
    const badRevision = service.saveDraft("growth", {
      draftId: created.draft.id,
      expectedRevision: 0,
      input: base,
    });
    assert.equal(badRevision.ok, false);
    if (!badRevision.ok) assert.equal(badRevision.code, "invalid");
    const unsafeRevision = service.saveDraft("growth", {
      draftId: created.draft.id,
      expectedRevision: 2 ** 53,
      input: base,
    });
    assert.equal(unsafeRevision.ok, false);
    if (!unsafeRevision.ok) assert.equal(unsafeRevision.code, "invalid");
    const missingCreate = service.saveDraft("growth", { sourceId: "src_missing" });
    assert.equal(missingCreate.ok, false);
    if (!missingCreate.ok) assert.equal(missingCreate.code, "invalid");
    const badCreateName = service.saveDraft("growth", {
      sourceId: firstSource.id,
      name: "",
    });
    assert.equal(badCreateName.ok, false);
    if (!badCreateName.ok) assert.equal(badCreateName.code, "invalid");

    const unchangedDraft = service.listDrafts("growth");
    assert.equal(unchangedDraft.ok, true);
    if (unchangedDraft.ok) {
      assert.equal(unchangedDraft.drafts.length, 1);
      assert.equal(unchangedDraft.drafts[0]?.revision, 1);
    }

    const invalidStateInputs: Array<[string, unknown]> = [
      ["null input", null],
      [
        "bad format",
        {
          activeDraftId: created.draft.id,
          previewFormat: "3:4",
          previewChannel: "youtube",
          selectedSceneRole: "hook",
        },
      ],
      [
        "bad channel",
        {
          activeDraftId: created.draft.id,
          previewFormat: "9:16",
          previewChannel: "threads",
          selectedSceneRole: "hook",
        },
      ],
      [
        "bad role",
        {
          activeDraftId: created.draft.id,
          previewFormat: "9:16",
          previewChannel: "youtube",
          selectedSceneRole: "intro",
        },
      ],
      [
        "bad active id",
        {
          activeDraftId: 42,
          previewFormat: "9:16",
          previewChannel: "youtube",
          selectedSceneRole: "hook",
        },
      ],
    ];
    for (const [label, input] of invalidStateInputs) {
      const result = service.saveComposerState("growth", { expectedRevision: 2, input });
      assert.equal(result.ok, false, label);
      if (!result.ok) assert.equal(result.code, "invalid", label);
    }
    const unchangedState = service.getComposerState("growth");
    assert.equal(unchangedState.ok, true);
    if (unchangedState.ok) assert.equal(unchangedState.composerState.revision, 2);
  });

  it("checks optimistic draft revisions, edits order/duration/copy, and requires explicit brand snapshot reapply", (t) => {
    const dir = createTempDir(t);
    const db = openStudioDatabase(join(dir, "conflict.sqlite"));
    t.after(() => db.close());
    const service = createStudioService(db);
    const source = service.listSources("growth");
    assert.equal(source.ok, true);
    if (!source.ok) return;
    const firstSource = source.sources[0];
    assert.ok(firstSource);
    if (firstSource === undefined) return;
    const created = service.saveDraft("growth", {
      sourceId: firstSource.id,
      name: "Original Story",
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    const original = created.draft;

    const [hookScene, problemScene, demoScene, ctaScene] = original.scenes;
    if (
      hookScene === undefined ||
      problemScene === undefined ||
      demoScene === undefined ||
      ctaScene === undefined
    ) {
      return;
    }
    const editedScenes = [
      { ...hookScene, durationSeconds: 4 },
      demoScene,
      problemScene,
      { ...ctaScene, durationSeconds: 9, title: "Edited CTA" },
    ];
    const input: StoryboardDraftInput = {
      ...draftInputFrom(original),
      name: "Edited Story",
      tone: BRAND_TONES[1],
      scenes: editedScenes,
      captionsEnabled: false,
      channelCopies: {
        ...original.channelCopies,
        youtube: { title: "Edited YouTube title", caption: "Edited YouTube caption" },
      },
    };
    const updated = service.saveDraft("growth", {
      draftId: original.id,
      expectedRevision: 1,
      input,
    });
    assert.equal(updated.ok, true);
    if (!updated.ok) return;
    assert.equal(updated.draft.revision, 2);
    assert.equal(updated.draft.name, "Edited Story");
    assert.equal(updated.draft.tone, BRAND_TONES[1]);
    assert.deepEqual(
      updated.draft.scenes.map((scene) => scene.role),
      ["hook", "demo", "problem", "cta"],
    );
    assert.equal(storyboardTotalDuration(updated.draft.scenes), 4 + 8 + 6 + 9);
    assert.equal(updated.draft.captionsEnabled, false);
    assert.equal(updated.draft.channelCopies.youtube.title, "Edited YouTube title");
    assert.equal(updated.draft.brandSnapshot.brandRevision, 1);

    const stale = service.saveDraft("growth", {
      draftId: original.id,
      expectedRevision: 1,
      input: { ...input, name: "Stale overwrite" },
    });
    assert.equal(stale.ok, false);
    if (!stale.ok) assert.equal(stale.code, "conflict");
    const afterStale = service.listDrafts("growth");
    assert.equal(afterStale.ok, true);
    if (afterStale.ok) {
      assert.equal(afterStale.drafts[0]?.name, "Edited Story");
      assert.equal(afterStale.drafts[0]?.revision, 2);
    }

    const newBrand: BrandKitInput = {
      name: "Story Brand",
      accent: "#123456",
      ink: "#101010",
      paper: "#FFFFFF",
      tone: BRAND_TONES[2],
      mediaAssets: [{ kind: "logo", label: "Story Logo", filename: "story-logo.svg" }],
    };
    const brandSaved = service.saveBrandKit("growth", { expectedRevision: 1, input: newBrand });
    assert.equal(brandSaved.ok, true);
    if (brandSaved.ok) assert.equal(brandSaved.brandKit.revision, 2);

    const staleSnapshotList = service.listDrafts("growth");
    assert.equal(staleSnapshotList.ok, true);
    if (!staleSnapshotList.ok) return;
    const staleDraft = staleSnapshotList.drafts.find((draft) => draft.id === original.id);
    assert.ok(staleDraft);
    if (staleDraft === undefined) return;
    assert.equal(staleDraft.brandSnapshotStale, true);
    assert.equal(staleDraft.brandSnapshot.brandRevision, 1);
    assert.equal(staleDraft.brandSnapshot.name, "Theorvane");

    const saveWithoutReapply = service.saveDraft("growth", {
      draftId: original.id,
      expectedRevision: 2,
      input: { ...input, name: "Saved Without Reapply" },
    });
    assert.equal(saveWithoutReapply.ok, true);
    if (!saveWithoutReapply.ok) return;
    assert.equal(saveWithoutReapply.draft.revision, 3);
    assert.equal(saveWithoutReapply.draft.brandSnapshot.brandRevision, 1);
    assert.equal(saveWithoutReapply.draft.brandSnapshotStale, true);

    const reapplied = service.saveDraft("growth", {
      draftId: original.id,
      expectedRevision: 3,
      reapplyBrand: true,
    });
    assert.equal(reapplied.ok, true);
    if (!reapplied.ok) return;
    assert.equal(reapplied.draft.revision, 4);
    assert.equal(reapplied.draft.brandSnapshotStale, false);
    assert.equal(reapplied.draft.brandSnapshot.brandRevision, 2);
    assert.equal(reapplied.draft.brandSnapshot.name, "Story Brand");
    assert.equal(reapplied.draft.brandSnapshot.accent, "#123456");
    assert.equal(reapplied.draft.scenes[0]?.title, editedScenes[0]?.title);
    assert.equal(reapplied.draft.channelCopies.youtube.title, "Edited YouTube title");

    const staleReapply = service.saveDraft("growth", {
      draftId: original.id,
      expectedRevision: 3,
      reapplyBrand: true,
    });
    assert.equal(staleReapply.ok, false);
    if (!staleReapply.ok) assert.equal(staleReapply.code, "conflict");
  });

  it("checks optimistic composer state revisions and supports explicit draft/format/channel/scene selections", (t) => {
    const dir = createTempDir(t);
    const db = openStudioDatabase(join(dir, "composer-state.sqlite"));
    t.after(() => db.close());
    const service = createStudioService(db);
    const sources = service.listSources("growth");
    assert.equal(sources.ok, true);
    if (!sources.ok) return;
    const firstSource = sources.sources[0];
    assert.ok(firstSource);
    if (firstSource === undefined) return;
    const created = service.saveDraft("growth", { sourceId: firstSource.id });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    const selection: ComposerStateInput = {
      activeDraftId: created.draft.id,
      previewFormat: "4:5",
      previewChannel: "tiktok",
      selectedSceneRole: "cta",
    };
    const saved = service.saveComposerState("growth", { expectedRevision: 2, input: selection });
    assert.equal(saved.ok, true);
    if (!saved.ok) return;
    assert.equal(saved.composerState.revision, 3);
    assert.deepEqual(
      {
        activeDraftId: saved.composerState.activeDraftId,
        previewFormat: saved.composerState.previewFormat,
        previewChannel: saved.composerState.previewChannel,
        selectedSceneRole: saved.composerState.selectedSceneRole,
      },
      selection,
    );

    const stale = service.saveComposerState("growth", {
      expectedRevision: 2,
      input: { ...selection, previewFormat: "16:9" },
    });
    assert.equal(stale.ok, false);
    if (!stale.ok) assert.equal(stale.code, "conflict");
    const unchanged = service.getComposerState("growth");
    assert.equal(unchanged.ok, true);
    if (unchanged.ok) {
      assert.equal(unchanged.composerState.revision, 3);
      assert.equal(unchanged.composerState.previewFormat, "4:5");
    }
    const cleared = service.saveComposerState("growth", {
      expectedRevision: 3,
      input: { ...selection, activeDraftId: null, previewFormat: "9:16" },
    });
    assert.equal(cleared.ok, true);
    if (cleared.ok) {
      assert.equal(cleared.composerState.activeDraftId, null);
      assert.equal(cleared.composerState.revision, 4);
    }
  });
});
