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
  brandPresetFor,
  contrastFeedbackLabel,
  contrastRatio,
} from "../src/studio.ts";

function createTempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "adfuse-brand-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

describe("brand kit and workspace settings persistence", () => {
  it("upgrades a Phase 2 database without losing existing source data", (t) => {
    const dir = createTempDir(t);
    const dbPath = join(dir, "upgrade.sqlite");
    const phase2Migrations = STUDIO_MIGRATIONS.filter(
      (migration) => migration.id !== "003_studio_brand_settings_schema",
    );
    const legacyDb = new DatabaseSync(dbPath);
    applyMigrations(legacyDb, phase2Migrations);
    const legacyService = createStudioService(legacyDb);
    const legacySource = legacyService.saveSource("growth", {
      input: { kind: "manual", content: "Legacy source survives migration 003." },
    });
    assert.equal(legacySource.ok, true);
    legacyDb.close();

    const db = openStudioDatabase(dbPath);
    t.after(() => db.close());
    const service = createStudioService(db);
    const sources = service.listSources("growth");
    assert.equal(sources.ok, true);
    if (sources.ok) {
      assert.equal(sources.sources.length, 3);
      assert.equal(
        sources.sources.some((source) => source.content.includes("Legacy source survives")),
        true,
      );
    }
    const brand = service.getBrandKit("growth");
    assert.equal(brand.ok, true);
    if (brand.ok) assert.equal(brand.brandKit.preset, "theorvane");
    const settings = service.getSettings("launch");
    assert.equal(settings.ok, true);
    if (settings.ok) assert.equal(settings.settings.scheduleSlotMinutes, 15);
    const migrated = db
      .prepare("SELECT id FROM schema_migrations ORDER BY id")
      .all() as unknown as { id: string }[];
    assert.deepEqual(
      migrated.map((row) => row.id),
      STUDIO_MIGRATIONS.map((migration) => migration.id),
    );
  });

  it("provides deterministic workspace defaults and persists isolated edits across restart", (t) => {
    const dir = createTempDir(t);
    const dbPath = join(dir, "settings.sqlite");
    const db = openStudioDatabase(dbPath);
    const service = createStudioService(db);

    const growthBrandResult = service.getBrandKit("growth");
    const launchBrandResult = service.getBrandKit("launch");
    assert.equal(growthBrandResult.ok, true);
    assert.equal(launchBrandResult.ok, true);
    if (!growthBrandResult.ok || !launchBrandResult.ok) return;
    const growthBrand = growthBrandResult.brandKit;
    const launchBrand = launchBrandResult.brandKit;
    assert.deepEqual(
      {
        workspaceId: growthBrand.workspaceId,
        preset: growthBrand.preset,
        name: growthBrand.name,
        accent: growthBrand.accent,
        ink: growthBrand.ink,
        paper: growthBrand.paper,
        tone: growthBrand.tone,
        revision: growthBrand.revision,
        filenames: growthBrand.mediaAssets.map((asset) => asset.filename),
      },
      {
        workspaceId: "growth",
        preset: "theorvane",
        name: "Theorvane",
        accent: BRAND_PRESETS.theorvane.accent,
        ink: BRAND_PRESETS.theorvane.ink,
        paper: BRAND_PRESETS.theorvane.paper,
        tone: BRAND_PRESETS.theorvane.tone,
        revision: 1,
        filenames: ["theorvane-logo.svg", "product-signal-brief.pdf"],
      },
    );
    assert.equal(launchBrand.preset, "mono");
    assert.equal(launchBrand.name, "Theorvane Launch");
    assert.equal(launchBrand.accent, BRAND_PRESETS.mono.accent);
    assert.deepEqual(
      launchBrand.mediaAssets.map((asset) => asset.filename),
      ["launch-logo.svg", "launch-teaser-still.png"],
    );

    const growthSettingsResult = service.getSettings("growth");
    const launchSettingsResult = service.getSettings("launch");
    assert.equal(growthSettingsResult.ok, true);
    assert.equal(launchSettingsResult.ok, true);
    if (!growthSettingsResult.ok || !launchSettingsResult.ok) return;
    const growthSettings = growthSettingsResult.settings;
    const launchSettings = launchSettingsResult.settings;
    const { workspaceId: growthWorkspace, ...growthSettingsValues } = growthSettings;
    const { workspaceId: launchWorkspace, ...launchSettingsValues } = launchSettings;
    assert.equal(growthWorkspace, "growth");
    assert.equal(launchWorkspace, "launch");
    assert.deepEqual(growthSettingsValues, launchSettingsValues);
    assert.deepEqual(growthSettings.defaultFormats, ["9:16", "16:9", "1:1"]);
    assert.equal(growthSettingsResult.settings.scheduleTimezone, "Asia/Seoul");
    assert.equal(growthSettingsResult.settings.scheduleSlotMinutes, 15);
    assert.deepEqual(growthSettingsResult.settings.connections, {
      youtube: true,
      instagram: true,
      tiktok: false,
    });
    assert.equal(growthSettingsResult.settings.monthlyBudgetKrw, 300000);
    assert.equal(growthSettingsResult.settings.externalHosting, false);

    const savedBrand = service.saveBrandKit("growth", {
      expectedRevision: 1,
      input: {
        name: "Custom Brand",
        accent: "#112233",
        ink: "#101010",
        paper: "#F0F0F0",
        tone: BRAND_TONES[1],
        mediaAssets: [
          { kind: "image", label: "Local Hero", filename: "hero-image.png" },
          { kind: "document", label: "Notes", filename: "notes.md" },
        ],
      },
    });
    assert.equal(savedBrand.ok, true);
    if (!savedBrand.ok) return;
    assert.equal(savedBrand.brandKit.revision, 2);
    assert.equal(savedBrand.brandKit.preset, "custom");
    assert.equal(savedBrand.brandKit.name, "Custom Brand");
    assert.equal(savedBrand.brandKit.accent, "#112233");

    const savedSettings = service.saveSettings("growth", {
      expectedRevision: 1,
      input: {
        defaultFormats: ["4:5", "1:1"],
        scheduleTimezone: "Asia/Seoul",
        scheduleSlotMinutes: 30,
        connections: { youtube: false, instagram: false, tiktok: true },
        monthlyBudgetKrw: 450000,
        externalHosting: false,
      },
    });
    assert.equal(savedSettings.ok, true);
    if (!savedSettings.ok) return;
    assert.equal(savedSettings.settings.revision, 2);
    assert.deepEqual(savedSettings.settings.defaultFormats, ["1:1", "4:5"]);
    assert.equal(savedSettings.settings.scheduleSlotMinutes, 30);
    assert.deepEqual(savedSettings.settings.connections, {
      youtube: false,
      instagram: false,
      tiktok: true,
    });
    assert.equal(savedSettings.settings.monthlyBudgetKrw, 450000);

    const launchAfterGrowthEdit = service.getBrandKit("launch");
    assert.equal(launchAfterGrowthEdit.ok, true);
    if (launchAfterGrowthEdit.ok) {
      assert.equal(launchAfterGrowthEdit.brandKit.revision, 1);
      assert.equal(launchAfterGrowthEdit.brandKit.name, "Theorvane Launch");
    }
    db.close();

    const reopened = openStudioDatabase(dbPath);
    t.after(() => reopened.close());
    const reopenedService = createStudioService(reopened);
    const persistedBrand = reopenedService.getBrandKit("growth");
    const persistedSettings = reopenedService.getSettings("growth");
    assert.equal(persistedBrand.ok, true);
    assert.equal(persistedSettings.ok, true);
    if (persistedBrand.ok) {
      assert.equal(persistedBrand.brandKit.revision, 2);
      assert.equal(persistedBrand.brandKit.name, "Custom Brand");
      assert.deepEqual(
        persistedBrand.brandKit.mediaAssets.map((asset) => asset.filename),
        ["hero-image.png", "notes.md"],
      );
    }
    if (persistedSettings.ok) {
      assert.equal(persistedSettings.settings.revision, 2);
      assert.equal(persistedSettings.settings.monthlyBudgetKrw, 450000);
    }
  });

  it("validates brand kit fields and safe inert media references server-side", (t) => {
    const dir = createTempDir(t);
    const db = openStudioDatabase(join(dir, "validation.sqlite"));
    t.after(() => db.close());
    const service = createStudioService(db);
    const baseInput = {
      name: "Valid Brand",
      accent: "#AABBCC",
      ink: "#111111",
      paper: "#FFFFFF",
      tone: BRAND_TONES[0],
      mediaAssets: [{ kind: "logo", label: "Logo", filename: "logo.svg" }],
    };

    const cases: Array<[string, unknown]> = [
      ["non-object input", null],
      ["empty name", { ...baseInput, name: "   " }],
      ["long name", { ...baseInput, name: "a".repeat(25) }],
      ["control name", { ...baseInput, name: "bad\u0007name" }],
      ["short accent", { ...baseInput, accent: "#abc" }],
      ["non-hex ink", { ...baseInput, ink: "red" }],
      ["bad paper", { ...baseInput, paper: "#GGGGGG" }],
      ["bad tone", { ...baseInput, tone: "unknown tone" }],
      ["media not array", { ...baseInput, mediaAssets: "logo.svg" }],
      [
        "too many media",
        {
          ...baseInput,
          mediaAssets: Array.from({ length: 9 }, (_, index) => ({
            kind: "image",
            label: `Image ${index}`,
            filename: `image-${index}.png`,
          })),
        },
      ],
      [
        "bad kind",
        { ...baseInput, mediaAssets: [{ kind: "video", label: "Video", filename: "a.mp4" }] },
      ],
      [
        "empty label",
        { ...baseInput, mediaAssets: [{ kind: "logo", label: " ", filename: "logo.svg" }] },
      ],
      [
        "path traversal file",
        { ...baseInput, mediaAssets: [{ kind: "logo", label: "Bad", filename: "../secret.png" }] },
      ],
      [
        "absolute path file",
        { ...baseInput, mediaAssets: [{ kind: "logo", label: "Bad", filename: "/etc/passwd" }] },
      ],
      [
        "url file",
        {
          ...baseInput,
          mediaAssets: [{ kind: "image", label: "Bad", filename: "https://example.com/a.png" }],
        },
      ],
      [
        "file url",
        {
          ...baseInput,
          mediaAssets: [{ kind: "document", label: "Bad", filename: "file:///a.pdf" }],
        },
      ],
      [
        "dot file",
        { ...baseInput, mediaAssets: [{ kind: "logo", label: "Hidden", filename: ".env" }] },
      ],
      [
        "duplicate files",
        {
          ...baseInput,
          mediaAssets: [
            { kind: "logo", label: "Logo", filename: "Logo.SVG" },
            { kind: "image", label: "Logo again", filename: "logo.svg" },
          ],
        },
      ],
    ];

    for (const [label, input] of cases) {
      const result = service.saveBrandKit("growth", { expectedRevision: 1, input });
      assert.equal(result.ok, false, label);
      if (!result.ok) {
        assert.equal(result.code, "invalid", label);
        assert.ok((result.issues?.length ?? 0) > 0, `${label} should report issues`);
      }
    }

    const badRevision = service.saveBrandKit("growth", { expectedRevision: 0, input: baseInput });
    assert.equal(badRevision.ok, false);
    if (!badRevision.ok) assert.equal(badRevision.code, "invalid");

    const unsafeRevision = service.saveBrandKit("growth", {
      expectedRevision: 2 ** 53,
      input: baseInput,
    });
    assert.equal(unsafeRevision.ok, false);
    if (!unsafeRevision.ok) assert.equal(unsafeRevision.code, "invalid");

    const stored = service.getBrandKit("growth");
    assert.equal(stored.ok, true);
    if (stored.ok) {
      assert.equal(stored.brandKit.revision, 1);
      assert.equal(stored.brandKit.name, "Theorvane");
    }

    const accepted = service.saveBrandKit("growth", {
      expectedRevision: 1,
      input: {
        ...baseInput,
        name: "  Valid Brand  ",
        accent: "#aabbcc",
        mediaAssets: [{ kind: "logo", label: "  Brand Mark  ", filename: "brand-mark.svg" }],
      },
    });
    assert.equal(accepted.ok, true);
    if (accepted.ok) {
      assert.equal(accepted.brandKit.accent, "#AABBCC");
      assert.equal(accepted.brandKit.name, "Valid Brand");
      assert.deepEqual(accepted.brandKit.mediaAssets, [
        { kind: "logo", label: "Brand Mark", filename: "brand-mark.svg" },
      ]);
    }
  });

  it("validates settings inputs and keeps external hosting disabled", (t) => {
    const dir = createTempDir(t);
    const db = openStudioDatabase(join(dir, "settings-validation.sqlite"));
    t.after(() => db.close());
    const service = createStudioService(db);
    const baseInput = {
      defaultFormats: ["9:16"],
      scheduleTimezone: "Asia/Seoul",
      scheduleSlotMinutes: 15,
      connections: { youtube: true, instagram: false, tiktok: false },
      monthlyBudgetKrw: 0,
      externalHosting: false,
    };

    const cases: Array<[string, unknown]> = [
      ["non-object input", null],
      ["empty formats", { ...baseInput, defaultFormats: [] }],
      ["unknown format", { ...baseInput, defaultFormats: ["3:4"] }],
      ["duplicate formats", { ...baseInput, defaultFormats: ["9:16", "9:16"] }],
      ["non-array formats", { ...baseInput, defaultFormats: "9:16" }],
      ["non-KST timezone", { ...baseInput, scheduleTimezone: "UTC" }],
      ["bad slot", { ...baseInput, scheduleSlotMinutes: 45 }],
      ["string slot", { ...baseInput, scheduleSlotMinutes: "15" }],
      ["missing connections", { ...baseInput, connections: undefined }],
      [
        "non-boolean connection",
        { ...baseInput, connections: { youtube: "yes", instagram: false, tiktok: false } },
      ],
      ["negative budget", { ...baseInput, monthlyBudgetKrw: -1 }],
      ["float budget", { ...baseInput, monthlyBudgetKrw: 1000.5 }],
      ["string budget", { ...baseInput, monthlyBudgetKrw: "1000" }],
      ["oversized budget", { ...baseInput, monthlyBudgetKrw: 1_000_000_001 }],
      ["external hosting enabled", { ...baseInput, externalHosting: true }],
      ["external hosting missing", { ...baseInput, externalHosting: undefined }],
    ];

    for (const [label, input] of cases) {
      const result = service.saveSettings("growth", { expectedRevision: 1, input });
      assert.equal(result.ok, false, label);
      if (!result.ok) {
        assert.equal(result.code, "invalid", label);
        assert.ok((result.issues?.length ?? 0) > 0, label);
      }
    }
    const stored = service.getSettings("growth");
    assert.equal(stored.ok, true);
    if (stored.ok) {
      assert.equal(stored.settings.revision, 1);
      assert.equal(stored.settings.monthlyBudgetKrw, 300000);
    }
  });

  it("enforces optimistic revisions per workspace and rejects cross-workspace stale edits", (t) => {
    const dir = createTempDir(t);
    const db = openStudioDatabase(join(dir, "conflict.sqlite"));
    t.after(() => db.close());
    const service = createStudioService(db);
    const brandInput = {
      name: "Conflict Brand",
      accent: "#123456",
      ink: "#111111",
      paper: "#FFFFFF",
      tone: BRAND_TONES[2],
      mediaAssets: [],
    };
    const first = service.saveBrandKit("growth", { expectedRevision: 1, input: brandInput });
    assert.equal(first.ok, true);
    if (!first.ok) return;
    assert.equal(first.brandKit.revision, 2);

    const stale = service.saveBrandKit("growth", {
      expectedRevision: 1,
      input: { ...brandInput, name: "Stale Brand" },
    });
    assert.equal(stale.ok, false);
    if (!stale.ok) assert.equal(stale.code, "conflict");
    const unchanged = service.getBrandKit("growth");
    assert.equal(unchanged.ok, true);
    if (unchanged.ok) {
      assert.equal(unchanged.brandKit.revision, 2);
      assert.equal(unchanged.brandKit.name, "Conflict Brand");
    }

    const launchBrand = service.saveBrandKit("launch", {
      expectedRevision: 1,
      input: { ...brandInput, name: "Launch Edit" },
    });
    assert.equal(launchBrand.ok, true);
    if (launchBrand.ok) assert.equal(launchBrand.brandKit.revision, 2);

    const settingsInput = {
      defaultFormats: ["16:9"],
      scheduleTimezone: "Asia/Seoul",
      scheduleSlotMinutes: 60,
      connections: { youtube: false, instagram: true, tiktok: true },
      monthlyBudgetKrw: 120000,
      externalHosting: false,
    };
    const savedSettings = service.saveSettings("launch", {
      expectedRevision: 1,
      input: settingsInput,
    });
    assert.equal(savedSettings.ok, true);
    if (savedSettings.ok) assert.equal(savedSettings.settings.revision, 2);
    const staleSettings = service.saveSettings("launch", {
      expectedRevision: 1,
      input: { ...settingsInput, monthlyBudgetKrw: 999 },
    });
    assert.equal(staleSettings.ok, false);
    if (!staleSettings.ok) assert.equal(staleSettings.code, "conflict");
    const launchSettings = service.getSettings("launch");
    assert.equal(launchSettings.ok, true);
    if (launchSettings.ok) {
      assert.equal(launchSettings.settings.monthlyBudgetKrw, 120000);
      assert.equal(launchSettings.settings.revision, 2);
    }
  });

  it("resets brand and settings only for the confirmed workspace and rolls back stale resets", (t) => {
    const dir = createTempDir(t);
    const db = openStudioDatabase(join(dir, "reset.sqlite"));
    t.after(() => db.close());
    const service = createStudioService(db);
    const source = service.saveSource("growth", {
      input: { kind: "manual", content: "Source remains after scoped reset." },
    });
    assert.equal(source.ok, true);
    const brandInput = {
      name: "Changed Growth",
      accent: "#222222",
      ink: "#111111",
      paper: "#FFFFFF",
      tone: BRAND_TONES[1],
      mediaAssets: [],
    };
    const settingsInput = {
      defaultFormats: ["4:5"],
      scheduleTimezone: "Asia/Seoul",
      scheduleSlotMinutes: 30,
      connections: { youtube: false, instagram: false, tiktok: true },
      monthlyBudgetKrw: 888888,
      externalHosting: false,
    };
    const changedBrand = service.saveBrandKit("growth", { expectedRevision: 1, input: brandInput });
    const changedSettings = service.saveSettings("growth", {
      expectedRevision: 1,
      input: settingsInput,
    });
    const launchBrand = service.saveBrandKit("launch", {
      expectedRevision: 1,
      input: { ...brandInput, name: "Launch Kept" },
    });
    assert.equal(changedBrand.ok, true);
    assert.equal(changedSettings.ok, true);
    assert.equal(launchBrand.ok, true);

    const staleReset = service.resetWorkspaceConfig("growth", {
      expectedBrandRevision: 2,
      expectedSettingsRevision: 1,
    });
    assert.equal(staleReset.ok, false);
    if (!staleReset.ok) assert.equal(staleReset.code, "conflict");
    const afterFailedReset = service.getBrandKit("growth");
    assert.equal(afterFailedReset.ok, true);
    if (afterFailedReset.ok) assert.equal(afterFailedReset.brandKit.name, "Changed Growth");

    const reset = service.resetWorkspaceConfig("growth", {
      expectedBrandRevision: 2,
      expectedSettingsRevision: 2,
    });
    assert.equal(reset.ok, true);
    if (!reset.ok) return;
    assert.equal(reset.brandKit.name, "Theorvane");
    assert.equal(reset.brandKit.preset, "theorvane");
    assert.equal(reset.brandKit.revision, 3);
    assert.equal(reset.brandKit.createdAt, "2026-12-30T00:00:00.000Z");
    assert.deepEqual(reset.settings.defaultFormats, ["9:16", "16:9", "1:1"]);
    assert.equal(reset.settings.scheduleSlotMinutes, 15);
    assert.equal(reset.settings.monthlyBudgetKrw, 300000);
    assert.equal(reset.settings.externalHosting, false);
    assert.equal(reset.settings.revision, 3);

    const launchAfter = service.getBrandKit("launch");
    assert.equal(launchAfter.ok, true);
    if (launchAfter.ok) {
      assert.equal(launchAfter.brandKit.name, "Launch Kept");
      assert.equal(launchAfter.brandKit.revision, 2);
    }
    const sourcesAfter = service.listSources("growth");
    assert.equal(sourcesAfter.ok, true);
    if (sourcesAfter.ok) {
      assert.equal(
        sourcesAfter.sources.some((item) => item.content.includes("Source remains")),
        true,
      );
    }

    const invalidReset = service.resetWorkspaceConfig("growth", {
      expectedBrandRevision: 0,
      expectedSettingsRevision: "3",
    });
    assert.equal(invalidReset.ok, false);
    if (!invalidReset.ok) assert.equal(invalidReset.code, "invalid");
  });

  it("calculates deterministic contrast feedback and preset derivation", () => {
    assert.ok(Math.abs((contrastRatio("#000000", "#FFFFFF") ?? 0) - 21) < 0.001);
    assert.ok(Math.abs((contrastRatio("#FFFFFF", "#FFFFFF") ?? 0) - 1) < 0.001);
    assert.equal(contrastRatio("#FFF", "#000000"), null);
    assert.equal(contrastFeedbackLabel(7), "AA");
    assert.equal(contrastFeedbackLabel(4.5), "AA");
    assert.equal(contrastFeedbackLabel(3), "큰 텍스트 AA");
    assert.equal(contrastFeedbackLabel(2.99), "대비 낮음");

    const accentOnPaper = contrastRatio(
      BRAND_PRESETS.theorvane.accent,
      BRAND_PRESETS.theorvane.paper,
    );
    const inkOnPaper = contrastRatio(BRAND_PRESETS.theorvane.ink, BRAND_PRESETS.theorvane.paper);
    assert.ok(accentOnPaper !== null && accentOnPaper > 1);
    assert.ok(inkOnPaper !== null && inkOnPaper >= 4.5);
    assert.equal(contrastFeedbackLabel(inkOnPaper ?? 0), "AA");

    assert.equal(
      brandPresetFor(
        BRAND_PRESETS.theorvane.accent,
        BRAND_PRESETS.theorvane.ink,
        BRAND_PRESETS.theorvane.paper,
        BRAND_PRESETS.theorvane.tone,
      ),
      "theorvane",
    );
    assert.equal(
      brandPresetFor(
        BRAND_PRESETS.mono.accent,
        BRAND_PRESETS.mono.ink,
        BRAND_PRESETS.mono.paper,
        BRAND_PRESETS.mono.tone,
      ),
      "mono",
    );
    assert.equal(
      brandPresetFor(
        "#000000",
        BRAND_PRESETS.theorvane.ink,
        BRAND_PRESETS.theorvane.paper,
        BRAND_PRESETS.theorvane.tone,
      ),
      "custom",
    );
  });
});
