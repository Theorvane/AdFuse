import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  BRAND_PRESETS,
  type BrandKit,
  type BrandKitInput,
  type BrandPresetId,
  brandPresetFor,
  type DeliveryFormat,
  isBrandPresetId,
  isBrandTone,
  isDeliveryFormat,
  isMediaAssetKind,
  isWorkspaceId,
  type MediaAsset,
  type ScheduleSlotMinutes,
  type Source,
  type SourceKind,
  type SourceProvenance,
  type WorkspaceId,
  type WorkspaceSettings,
  type WorkspaceSettingsInput,
} from "../src/studio.ts";

export interface Migration {
  readonly id: string;
  readonly sql: string;
}

const SEED_TIMESTAMP = "2026-12-30T00:00:00.000Z";

interface DefaultBrandDefinition {
  readonly name: string;
  readonly accent: string;
  readonly ink: string;
  readonly paper: string;
  readonly tone: BrandKitInput["tone"];
  readonly mediaAssets: readonly MediaAsset[];
}

const DEFAULT_BRANDS: Record<WorkspaceId, DefaultBrandDefinition> = {
  growth: {
    name: "Theorvane",
    accent: BRAND_PRESETS.theorvane.accent,
    ink: BRAND_PRESETS.theorvane.ink,
    paper: BRAND_PRESETS.theorvane.paper,
    tone: BRAND_PRESETS.theorvane.tone,
    mediaAssets: [
      { kind: "logo", label: "Geometric Logo Placeholder", filename: "theorvane-logo.svg" },
      { kind: "document", label: "Product Brief", filename: "product-signal-brief.pdf" },
    ],
  },
  launch: {
    name: "Theorvane Launch",
    accent: BRAND_PRESETS.mono.accent,
    ink: BRAND_PRESETS.mono.ink,
    paper: BRAND_PRESETS.mono.paper,
    tone: BRAND_PRESETS.mono.tone,
    mediaAssets: [
      { kind: "logo", label: "Launch Logo Placeholder", filename: "launch-logo.svg" },
      { kind: "image", label: "Launch Teaser Still", filename: "launch-teaser-still.png" },
    ],
  },
};

const DEFAULT_SETTINGS_INPUT: WorkspaceSettingsInput = {
  defaultFormats: ["9:16", "16:9", "1:1"],
  scheduleTimezone: "Asia/Seoul",
  scheduleSlotMinutes: 15,
  connections: { youtube: true, instagram: true, tiktok: false },
  monthlyBudgetKrw: 300000,
  externalHosting: false,
};

function sqlText(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function defaultBrandInput(workspaceId: WorkspaceId): BrandKitInput {
  const definition = DEFAULT_BRANDS[workspaceId];
  return {
    name: definition.name,
    accent: definition.accent,
    ink: definition.ink,
    paper: definition.paper,
    tone: definition.tone,
    mediaAssets: definition.mediaAssets,
  };
}

function defaultBrandPreset(input: BrandKitInput): BrandPresetId {
  return brandPresetFor(input.accent, input.ink, input.paper, input.tone);
}

function brandKitSeedSql(): string {
  const rows = (["growth", "launch"] as const).map((workspaceId) => {
    const input = defaultBrandInput(workspaceId);
    const values = [
      sqlText(workspaceId),
      sqlText(defaultBrandPreset(input)),
      sqlText(input.name),
      sqlText(input.accent),
      sqlText(input.ink),
      sqlText(input.paper),
      sqlText(input.tone),
      sqlText(JSON.stringify(input.mediaAssets)),
      "1",
      sqlText(SEED_TIMESTAMP),
      sqlText(SEED_TIMESTAMP),
    ];
    return `(${values.join(", ")})`;
  });
  return `INSERT INTO brand_kits (
    workspace_id, preset, name, accent, ink, paper, tone, media_assets_json,
    revision, created_at, updated_at
  ) VALUES
    ${rows.join(",\n    ")};`;
}

function workspaceSettingsSeedSql(): string {
  const input = DEFAULT_SETTINGS_INPUT;
  const rows = (["growth", "launch"] as const).map((workspaceId) => {
    const values = [
      sqlText(workspaceId),
      sqlText(JSON.stringify(input.defaultFormats)),
      sqlText(input.scheduleTimezone),
      String(input.scheduleSlotMinutes),
      input.connections.youtube ? "1" : "0",
      input.connections.instagram ? "1" : "0",
      input.connections.tiktok ? "1" : "0",
      String(input.monthlyBudgetKrw),
      input.externalHosting ? "1" : "0",
      "1",
      sqlText(SEED_TIMESTAMP),
      sqlText(SEED_TIMESTAMP),
    ];
    return `(${values.join(", ")})`;
  });
  return `INSERT INTO workspace_settings (
    workspace_id, default_formats_json, schedule_timezone, schedule_slot_minutes,
    youtube, instagram, tiktok, monthly_budget_krw, external_hosting, revision,
    created_at, updated_at
  ) VALUES
    ${rows.join(",\n    ")};`;
}

export const STUDIO_MIGRATIONS: readonly Migration[] = [
  {
    id: "001_studio_sources_schema",
    sql: `
      CREATE TABLE workspaces (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE sources (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK (kind IN ('webpage', 'app', 'manual')),
        url TEXT,
        title TEXT,
        content TEXT NOT NULL CHECK (length(trim(content)) > 0),
        provenance TEXT NOT NULL CHECK (provenance IN ('pasted', 'explicit-sample', 'demo-seed')),
        revision INTEGER NOT NULL CHECK (revision >= 1),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX sources_workspace_updated_idx
        ON sources (workspace_id, updated_at DESC, id ASC);

      INSERT INTO workspaces (id, name, created_at) VALUES
        ('growth', 'Theorvane Growth', '${SEED_TIMESTAMP}'),
        ('launch', 'Theorvane Launch', '${SEED_TIMESTAMP}');
    `,
  },
  {
    id: "002_seed_demo_sources_once",
    sql: `
      INSERT INTO sources (
        id, workspace_id, kind, url, title, content, provenance, revision, created_at, updated_at
      ) VALUES
        (
          'seed-growth-product-page',
          'growth',
          'webpage',
          'https://example.com/theorvane-product',
          'Theorvane Product Page',
          'Theorvane turns product facts into short promotional videos for YouTube Shorts, Instagram Reels, and TikTok inbox drafts.
Paste source facts locally; the original link is stored only as an inert reference and is never fetched.',
          'demo-seed',
          1,
          '${SEED_TIMESTAMP}',
          '${SEED_TIMESTAMP}'
        ),
        (
          'seed-growth-manual',
          'growth',
          'manual',
          NULL,
          'Theorvane Studio Manual',
          'Step 1: Add a source link or paste product facts.
Step 2: Review extracted value propositions and edit corrections.
Step 3: Approve the exact creative and schedule before publishing.',
          'demo-seed',
          1,
          '${SEED_TIMESTAMP}',
          '${SEED_TIMESTAMP}'
        );
    `,
  },
  {
    id: "003_studio_brand_settings_schema",
    sql: `
      CREATE TABLE brand_kits (
        workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
        preset TEXT NOT NULL CHECK (preset IN ('theorvane', 'mono', 'custom')),
        name TEXT NOT NULL,
        accent TEXT NOT NULL,
        ink TEXT NOT NULL,
        paper TEXT NOT NULL,
        tone TEXT NOT NULL,
        media_assets_json TEXT NOT NULL,
        revision INTEGER NOT NULL CHECK (revision >= 1),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE workspace_settings (
        workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
        default_formats_json TEXT NOT NULL,
        schedule_timezone TEXT NOT NULL CHECK (schedule_timezone = 'Asia/Seoul'),
        schedule_slot_minutes INTEGER NOT NULL CHECK (schedule_slot_minutes IN (15, 30, 60)),
        youtube INTEGER NOT NULL CHECK (youtube IN (0, 1)),
        instagram INTEGER NOT NULL CHECK (instagram IN (0, 1)),
        tiktok INTEGER NOT NULL CHECK (tiktok IN (0, 1)),
        monthly_budget_krw INTEGER NOT NULL CHECK (monthly_budget_krw >= 0),
        external_hosting INTEGER NOT NULL CHECK (external_hosting = 0),
        revision INTEGER NOT NULL CHECK (revision >= 1),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      ${brandKitSeedSql()}

      ${workspaceSettingsSeedSql()}
    `,
  },
];

export function applyMigrations(
  db: DatabaseSync,
  migrations: readonly Migration[] = STUDIO_MIGRATIONS,
): void {
  db.exec(
    "CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL)",
  );
  const applied = db.prepare("SELECT 1 AS present FROM schema_migrations WHERE id = ?");
  const record = db.prepare("INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)");

  for (const migration of migrations) {
    if (applied.get(migration.id) !== undefined) continue;
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(migration.sql);
      record.run(migration.id, new Date().toISOString());
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
}

export function openStudioDatabase(dbPath: string): DatabaseSync {
  const inMemory = dbPath === ":memory:";
  if (!inMemory) {
    mkdirSync(dirname(resolve(dbPath)), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  try {
    db.exec("PRAGMA foreign_keys = ON;");
    db.exec("PRAGMA busy_timeout = 5000;");
    if (!inMemory) db.exec("PRAGMA journal_mode = WAL;");
    applyMigrations(db);
  } catch (error) {
    db.close();
    throw error;
  }
  return db;
}

interface SourceRow {
  readonly id: string;
  readonly workspace_id: string;
  readonly kind: string;
  readonly url: string | null;
  readonly title: string | null;
  readonly content: string;
  readonly provenance: string;
  readonly revision: number;
  readonly created_at: string;
  readonly updated_at: string;
}

const SOURCE_COLUMNS = `
  id, workspace_id, kind, url, title, content, provenance, revision, created_at, updated_at
`;

function rowToSource(row: SourceRow): Source {
  if (!isWorkspaceId(row.workspace_id)) {
    throw new Error(`Stored source ${row.id} has an unknown workspace`);
  }
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    kind: row.kind as SourceKind,
    url: row.url,
    title: row.title,
    content: row.content,
    provenance: row.provenance as SourceProvenance,
    revision: Number(row.revision),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listStudioSources(db: DatabaseSync, workspaceId: WorkspaceId): Source[] {
  const rows = db
    .prepare(
      `SELECT ${SOURCE_COLUMNS}
       FROM sources
       WHERE workspace_id = ?
       ORDER BY updated_at DESC, id ASC`,
    )
    .all(workspaceId) as unknown as SourceRow[];
  return rows.map(rowToSource);
}

export function insertStudioSource(db: DatabaseSync, source: Source): void {
  db.prepare(
    `INSERT INTO sources (
       id, workspace_id, kind, url, title, content, provenance, revision, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    source.id,
    source.workspaceId,
    source.kind,
    source.url,
    source.title,
    source.content,
    source.provenance,
    source.revision,
    source.createdAt,
    source.updatedAt,
  );
}

export interface StudioSourceUpdate {
  readonly sourceId: string;
  readonly workspaceId: WorkspaceId;
  readonly expectedRevision: number;
  readonly kind: SourceKind;
  readonly url: string | null;
  readonly title: string | null;
  readonly content: string;
  readonly provenance: SourceProvenance;
  readonly updatedAt: string;
}

export function updateStudioSource(db: DatabaseSync, update: StudioSourceUpdate): Source | null {
  // Revision-checked metadata edits keep the previous provenance while the
  // normalized content is unchanged; replacing content applies the new origin.
  const result = db
    .prepare(
      `UPDATE sources
       SET kind = ?, url = ?, title = ?,
           provenance = CASE WHEN content = ? THEN provenance ELSE ? END,
           content = ?,
           revision = revision + 1,
           updated_at = ?
       WHERE id = ? AND workspace_id = ? AND revision = ?`,
    )
    .run(
      update.kind,
      update.url,
      update.title,
      update.content,
      update.provenance,
      update.content,
      update.updatedAt,
      update.sourceId,
      update.workspaceId,
      update.expectedRevision,
    );
  if (Number(result.changes) !== 1) return null;

  const row = db
    .prepare(`SELECT ${SOURCE_COLUMNS} FROM sources WHERE id = ? AND workspace_id = ?`)
    .get(update.sourceId, update.workspaceId) as unknown as SourceRow | undefined;
  return row === undefined ? null : rowToSource(row);
}

interface BrandKitRow {
  readonly workspace_id: string;
  readonly preset: string;
  readonly name: string;
  readonly accent: string;
  readonly ink: string;
  readonly paper: string;
  readonly tone: string;
  readonly media_assets_json: string;
  readonly revision: number;
  readonly created_at: string;
  readonly updated_at: string;
}

interface WorkspaceSettingsRow {
  readonly workspace_id: string;
  readonly default_formats_json: string;
  readonly schedule_timezone: string;
  readonly schedule_slot_minutes: number;
  readonly youtube: number;
  readonly instagram: number;
  readonly tiktok: number;
  readonly monthly_budget_krw: number;
  readonly external_hosting: number;
  readonly revision: number;
  readonly created_at: string;
  readonly updated_at: string;
}

const BRAND_KIT_COLUMNS = `
  workspace_id, preset, name, accent, ink, paper, tone, media_assets_json,
  revision, created_at, updated_at
`;

const WORKSPACE_SETTINGS_COLUMNS = `
  workspace_id, default_formats_json, schedule_timezone, schedule_slot_minutes,
  youtube, instagram, tiktok, monthly_budget_krw, external_hosting, revision,
  created_at, updated_at
`;

function parseStoredMediaAssets(raw: string, workspaceId: string): MediaAsset[] {
  const parsed = JSON.parse(raw) as unknown;
  if (!Array.isArray(parsed)) {
    throw new Error(`Stored brand kit for ${workspaceId} has invalid media assets`);
  }
  const assets: MediaAsset[] = [];
  for (const item of parsed) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      throw new Error(`Stored brand kit for ${workspaceId} has invalid media assets`);
    }
    const record = item as Record<string, unknown>;
    if (
      !isMediaAssetKind(record.kind) ||
      typeof record.label !== "string" ||
      typeof record.filename !== "string"
    ) {
      throw new Error(`Stored brand kit for ${workspaceId} has invalid media assets`);
    }
    assets.push({ kind: record.kind, label: record.label, filename: record.filename });
  }
  return assets;
}

function parseStoredFormats(raw: string, workspaceId: string): DeliveryFormat[] {
  const parsed = JSON.parse(raw) as unknown;
  if (!Array.isArray(parsed) || parsed.length === 0 || !parsed.every(isDeliveryFormat)) {
    throw new Error(`Stored settings for ${workspaceId} have invalid default formats`);
  }
  return parsed;
}

function rowToBrandKit(row: BrandKitRow): BrandKit {
  if (!isWorkspaceId(row.workspace_id)) {
    throw new Error(`Stored brand kit has an unknown workspace`);
  }
  if (!isBrandPresetId(row.preset)) {
    throw new Error(`Stored brand kit for ${row.workspace_id} has an unknown preset`);
  }
  if (!isBrandTone(row.tone)) {
    throw new Error(`Stored brand kit for ${row.workspace_id} has an unknown tone`);
  }
  return {
    workspaceId: row.workspace_id,
    preset: row.preset,
    name: row.name,
    accent: row.accent,
    ink: row.ink,
    paper: row.paper,
    tone: row.tone,
    mediaAssets: parseStoredMediaAssets(row.media_assets_json, row.workspace_id),
    revision: Number(row.revision),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToWorkspaceSettings(row: WorkspaceSettingsRow): WorkspaceSettings {
  if (!isWorkspaceId(row.workspace_id)) {
    throw new Error(`Stored settings have an unknown workspace`);
  }
  if (row.schedule_timezone !== "Asia/Seoul") {
    throw new Error(`Stored settings for ${row.workspace_id} have an unsupported timezone`);
  }
  if (
    row.schedule_slot_minutes !== 15 &&
    row.schedule_slot_minutes !== 30 &&
    row.schedule_slot_minutes !== 60
  ) {
    throw new Error(`Stored settings for ${row.workspace_id} have invalid slot minutes`);
  }
  if (row.external_hosting !== 0) {
    throw new Error(`Stored settings for ${row.workspace_id} must keep external hosting disabled`);
  }
  return {
    workspaceId: row.workspace_id,
    defaultFormats: parseStoredFormats(row.default_formats_json, row.workspace_id),
    scheduleTimezone: "Asia/Seoul",
    scheduleSlotMinutes: row.schedule_slot_minutes as ScheduleSlotMinutes,
    connections: {
      youtube: row.youtube === 1,
      instagram: row.instagram === 1,
      tiktok: row.tiktok === 1,
    },
    monthlyBudgetKrw: Number(row.monthly_budget_krw),
    externalHosting: false,
    revision: Number(row.revision),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function getStudioBrandKit(db: DatabaseSync, workspaceId: WorkspaceId): BrandKit {
  const row = db
    .prepare(`SELECT ${BRAND_KIT_COLUMNS} FROM brand_kits WHERE workspace_id = ?`)
    .get(workspaceId) as unknown as BrandKitRow | undefined;
  if (row === undefined) throw new Error(`Brand kit for ${workspaceId} was not found`);
  return rowToBrandKit(row);
}

export function getStudioWorkspaceSettings(
  db: DatabaseSync,
  workspaceId: WorkspaceId,
): WorkspaceSettings {
  const row = db
    .prepare(`SELECT ${WORKSPACE_SETTINGS_COLUMNS} FROM workspace_settings WHERE workspace_id = ?`)
    .get(workspaceId) as unknown as WorkspaceSettingsRow | undefined;
  if (row === undefined) throw new Error(`Settings for ${workspaceId} were not found`);
  return rowToWorkspaceSettings(row);
}

export interface StudioBrandKitUpdate {
  readonly workspaceId: WorkspaceId;
  readonly expectedRevision: number;
  readonly input: BrandKitInput;
  readonly preset: BrandPresetId;
  readonly updatedAt: string;
}

export function updateStudioBrandKit(
  db: DatabaseSync,
  update: StudioBrandKitUpdate,
): BrandKit | null {
  const result = db
    .prepare(
      `UPDATE brand_kits
       SET preset = ?, name = ?, accent = ?, ink = ?, paper = ?, tone = ?,
           media_assets_json = ?, revision = revision + 1, updated_at = ?
       WHERE workspace_id = ? AND revision = ?`,
    )
    .run(
      update.preset,
      update.input.name,
      update.input.accent,
      update.input.ink,
      update.input.paper,
      update.input.tone,
      JSON.stringify(update.input.mediaAssets),
      update.updatedAt,
      update.workspaceId,
      update.expectedRevision,
    );
  if (Number(result.changes) !== 1) return null;
  return getStudioBrandKit(db, update.workspaceId);
}

export interface StudioWorkspaceSettingsUpdate {
  readonly workspaceId: WorkspaceId;
  readonly expectedRevision: number;
  readonly input: WorkspaceSettingsInput;
  readonly updatedAt: string;
}

export function updateStudioWorkspaceSettings(
  db: DatabaseSync,
  update: StudioWorkspaceSettingsUpdate,
): WorkspaceSettings | null {
  const result = db
    .prepare(
      `UPDATE workspace_settings
       SET default_formats_json = ?, schedule_timezone = ?, schedule_slot_minutes = ?,
           youtube = ?, instagram = ?, tiktok = ?, monthly_budget_krw = ?,
           external_hosting = 0, revision = revision + 1, updated_at = ?
       WHERE workspace_id = ? AND revision = ?`,
    )
    .run(
      JSON.stringify(update.input.defaultFormats),
      update.input.scheduleTimezone,
      update.input.scheduleSlotMinutes,
      update.input.connections.youtube ? 1 : 0,
      update.input.connections.instagram ? 1 : 0,
      update.input.connections.tiktok ? 1 : 0,
      update.input.monthlyBudgetKrw,
      update.updatedAt,
      update.workspaceId,
      update.expectedRevision,
    );
  if (Number(result.changes) !== 1) return null;
  return getStudioWorkspaceSettings(db, update.workspaceId);
}

export interface StudioConfigReset {
  readonly workspaceId: WorkspaceId;
  readonly expectedBrandRevision: number;
  readonly expectedSettingsRevision: number;
  readonly updatedAt: string;
}

export function resetStudioWorkspaceConfig(
  db: DatabaseSync,
  reset: StudioConfigReset,
): { readonly brandKit: BrandKit; readonly settings: WorkspaceSettings } | null {
  const brandInput = defaultBrandInput(reset.workspaceId);
  const settingsInput = DEFAULT_SETTINGS_INPUT;
  db.exec("BEGIN IMMEDIATE");
  try {
    const brandResult = db
      .prepare(
        `UPDATE brand_kits
         SET preset = ?, name = ?, accent = ?, ink = ?, paper = ?, tone = ?,
             media_assets_json = ?, revision = revision + 1, updated_at = ?
         WHERE workspace_id = ? AND revision = ?`,
      )
      .run(
        defaultBrandPreset(brandInput),
        brandInput.name,
        brandInput.accent,
        brandInput.ink,
        brandInput.paper,
        brandInput.tone,
        JSON.stringify(brandInput.mediaAssets),
        reset.updatedAt,
        reset.workspaceId,
        reset.expectedBrandRevision,
      );
    const settingsResult = db
      .prepare(
        `UPDATE workspace_settings
         SET default_formats_json = ?, schedule_timezone = ?, schedule_slot_minutes = ?,
             youtube = ?, instagram = ?, tiktok = ?, monthly_budget_krw = ?,
             external_hosting = 0, revision = revision + 1, updated_at = ?
         WHERE workspace_id = ? AND revision = ?`,
      )
      .run(
        JSON.stringify(settingsInput.defaultFormats),
        settingsInput.scheduleTimezone,
        settingsInput.scheduleSlotMinutes,
        settingsInput.connections.youtube ? 1 : 0,
        settingsInput.connections.instagram ? 1 : 0,
        settingsInput.connections.tiktok ? 1 : 0,
        settingsInput.monthlyBudgetKrw,
        reset.updatedAt,
        reset.workspaceId,
        reset.expectedSettingsRevision,
      );
    if (Number(brandResult.changes) !== 1 || Number(settingsResult.changes) !== 1) {
      db.exec("ROLLBACK");
      return null;
    }
    const result = {
      brandKit: getStudioBrandKit(db, reset.workspaceId),
      settings: getStudioWorkspaceSettings(db, reset.workspaceId),
    };
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
