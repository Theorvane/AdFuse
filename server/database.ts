import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  BRAND_PRESETS,
  type BrandKit,
  type BrandKitInput,
  type BrandPresetId,
  type BrandSnapshot,
  brandPresetFor,
  type ComposerState,
  type DeliveryFormat,
  isBrandPresetId,
  isBrandTone,
  isDeliveryFormat,
  isHexColor,
  isMediaAssetKind,
  isStoryboardSceneRole,
  isStoryChannel,
  isWorkspaceId,
  type MediaAsset,
  type ScheduleSlotMinutes,
  SOURCE_KINDS,
  type Source,
  type SourceKind,
  type SourceProvenance,
  type StoryboardChannelCopies,
  type StoryboardDraft,
  type StoryboardScene,
  type StoryboardValueProposition,
  type StoryChannelCopy,
  truncateTextUnits,
  type WorkspaceId,
  type WorkspaceSettings,
  type WorkspaceSettingsInput,
} from "../src/studio.ts";

export interface Migration {
  readonly id: string;
  readonly sql: string;
}

const SEED_TIMESTAMP = "2026-12-30T00:00:00.000Z";

const DEFAULT_BRANDS: Record<WorkspaceId, BrandKitInput> = {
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

function defaultBrandPreset(input: BrandKitInput): BrandPresetId {
  return brandPresetFor(input.accent, input.ink, input.paper, input.tone);
}

function brandKitSeedSql(): string {
  const rows = (["growth", "launch"] as const).map((workspaceId) => {
    const input = DEFAULT_BRANDS[workspaceId];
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

function composerStateSeedSql(): string {
  const rows = (["growth", "launch"] as const).map((workspaceId) => {
    const values = [
      sqlText(workspaceId),
      "NULL",
      "'9:16'",
      "'youtube'",
      "'hook'",
      "1",
      sqlText(SEED_TIMESTAMP),
      sqlText(SEED_TIMESTAMP),
    ];
    return `(${values.join(", ")})`;
  });
  return `INSERT INTO composer_states (
    workspace_id, active_draft_id, preview_format, preview_channel,
    selected_scene_role, revision, created_at, updated_at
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
  {
    id: "004_storyboard_composer_schema",
    sql: `
      CREATE TABLE storyboard_drafts (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE RESTRICT,
        source_kind TEXT NOT NULL CHECK (source_kind IN ('webpage', 'app', 'manual')),
        source_title TEXT NOT NULL,
        name TEXT NOT NULL,
        tone TEXT NOT NULL,
        value_propositions_json TEXT NOT NULL,
        channel_copies_json TEXT NOT NULL,
        captions_enabled INTEGER NOT NULL CHECK (captions_enabled IN (0, 1)),
        brand_snapshot_json TEXT NOT NULL,
        revision INTEGER NOT NULL CHECK (revision >= 1),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX storyboard_drafts_workspace_updated_idx
        ON storyboard_drafts (workspace_id, updated_at DESC, id ASC);

      CREATE TABLE storyboard_scenes (
        draft_id TEXT NOT NULL REFERENCES storyboard_drafts(id) ON DELETE CASCADE,
        position INTEGER NOT NULL CHECK (position >= 0 AND position < 4),
        role TEXT NOT NULL CHECK (role IN ('hook', 'problem', 'demo', 'cta')),
        title TEXT NOT NULL,
        script TEXT NOT NULL,
        caption TEXT NOT NULL,
        duration_seconds INTEGER NOT NULL CHECK (duration_seconds BETWEEN 1 AND 30),
        PRIMARY KEY (draft_id, position),
        UNIQUE (draft_id, role)
      );

      CREATE TABLE composer_states (
        workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
        active_draft_id TEXT REFERENCES storyboard_drafts(id) ON DELETE SET NULL,
        preview_format TEXT NOT NULL CHECK (preview_format IN ('9:16', '16:9', '1:1', '4:5')),
        preview_channel TEXT NOT NULL CHECK (preview_channel IN ('youtube', 'instagram', 'tiktok')),
        selected_scene_role TEXT NOT NULL CHECK (selected_scene_role IN ('hook', 'problem', 'demo', 'cta')),
        revision INTEGER NOT NULL CHECK (revision >= 1),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      ${composerStateSeedSql()}
    `,
  },
  {
    id: "005_auth_accounts_schema",
    sql: `
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('admin', 'user')),
        created_at TEXT NOT NULL
      );

      CREATE TABLE auth_sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );

      CREATE INDEX auth_sessions_user_idx
        ON auth_sessions (user_id);

      CREATE TABLE auth_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        allow_signup INTEGER NOT NULL CHECK (allow_signup IN (0, 1)),
        updated_at TEXT NOT NULL
      );

      INSERT INTO auth_settings (id, allow_signup, updated_at)
      VALUES (1, 1, '${SEED_TIMESTAMP}');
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
  const brandInput = DEFAULT_BRANDS[reset.workspaceId];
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

export function getStudioSource(
  db: DatabaseSync,
  workspaceId: WorkspaceId,
  sourceId: string,
): Source | null {
  const row = db
    .prepare(`SELECT ${SOURCE_COLUMNS} FROM sources WHERE id = ? AND workspace_id = ?`)
    .get(sourceId, workspaceId) as unknown as SourceRow | undefined;
  return row === undefined ? null : rowToSource(row);
}

interface StoryboardDraftRow {
  readonly id: string;
  readonly workspace_id: string;
  readonly source_id: string;
  readonly source_kind: string;
  readonly source_title: string;
  readonly name: string;
  readonly tone: string;
  readonly value_propositions_json: string;
  readonly channel_copies_json: string;
  readonly captions_enabled: number;
  readonly brand_snapshot_json: string;
  readonly revision: number;
  readonly created_at: string;
  readonly updated_at: string;
}

interface StoryboardSceneRow {
  readonly draft_id: string;
  readonly position: number;
  readonly role: string;
  readonly title: string;
  readonly script: string;
  readonly caption: string;
  readonly duration_seconds: number;
}

interface ComposerStateRow {
  readonly workspace_id: string;
  readonly active_draft_id: string | null;
  readonly preview_format: string;
  readonly preview_channel: string;
  readonly selected_scene_role: string;
  readonly revision: number;
  readonly created_at: string;
  readonly updated_at: string;
}

const STORYBOARD_DRAFT_COLUMNS = `
  id, workspace_id, source_id, source_kind, source_title, name, tone,
  value_propositions_json, channel_copies_json, captions_enabled,
  brand_snapshot_json, revision, created_at, updated_at
`;

const STORYBOARD_SCENE_COLUMNS = `
  draft_id, position, role, title, script, caption, duration_seconds
`;

const COMPOSER_STATE_COLUMNS = `
  workspace_id, active_draft_id, preview_format, preview_channel, selected_scene_role,
  revision, created_at, updated_at
`;

function boundedStoredText(value: string, maxLength: number): string {
  return truncateTextUnits(value.trim(), maxLength);
}

function parseStoredValuePropositions(raw: string, draftId: string): StoryboardValueProposition[] {
  const parsed = JSON.parse(raw) as unknown;
  if (!Array.isArray(parsed)) {
    throw new Error(`Stored storyboard draft ${draftId} has invalid value propositions`);
  }
  const values: StoryboardValueProposition[] = [];
  for (const item of parsed) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      throw new Error(`Stored storyboard draft ${draftId} has invalid value propositions`);
    }
    const record = item as Record<string, unknown>;
    if (typeof record.title !== "string" || typeof record.body !== "string") {
      throw new Error(`Stored storyboard draft ${draftId} has invalid value propositions`);
    }
    values.push({
      title: boundedStoredText(record.title, 60),
      body: boundedStoredText(record.body, 180),
    });
  }
  return values;
}

function parseStoredChannelCopy(
  value: unknown,
  draftId: string,
  channel: string,
): StoryChannelCopy {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`Stored storyboard draft ${draftId} has invalid ${channel} copy`);
  }
  const record = value as Record<string, unknown>;
  if (typeof record.title !== "string" || typeof record.caption !== "string") {
    throw new Error(`Stored storyboard draft ${draftId} has invalid ${channel} copy`);
  }
  return {
    title: boundedStoredText(record.title, 60),
    caption: boundedStoredText(record.caption, 300),
  };
}

function parseStoredChannelCopies(raw: string, draftId: string): StoryboardChannelCopies {
  const parsed = JSON.parse(raw) as unknown;
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`Stored storyboard draft ${draftId} has invalid channel copies`);
  }
  const record = parsed as Record<string, unknown>;
  return {
    youtube: parseStoredChannelCopy(record.youtube, draftId, "youtube"),
    instagram: parseStoredChannelCopy(record.instagram, draftId, "instagram"),
    tiktok: parseStoredChannelCopy(record.tiktok, draftId, "tiktok"),
  };
}

function parseStoredBrandSnapshot(raw: string, draftId: string): BrandSnapshot {
  const parsed = JSON.parse(raw) as unknown;
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`Stored storyboard draft ${draftId} has invalid brand snapshot`);
  }
  const record = parsed as Record<string, unknown>;
  if (
    typeof record.brandRevision !== "number" ||
    !Number.isSafeInteger(record.brandRevision) ||
    record.brandRevision < 1 ||
    !isBrandPresetId(record.preset) ||
    typeof record.name !== "string" ||
    !isHexColor(record.accent) ||
    !isHexColor(record.ink) ||
    !isHexColor(record.paper) ||
    !isBrandTone(record.tone) ||
    !Array.isArray(record.mediaAssets)
  ) {
    throw new Error(`Stored storyboard draft ${draftId} has invalid brand snapshot`);
  }
  const mediaAssets: MediaAsset[] = [];
  for (const item of record.mediaAssets) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      throw new Error(`Stored storyboard draft ${draftId} has invalid brand snapshot media`);
    }
    const asset = item as Record<string, unknown>;
    if (
      !isMediaAssetKind(asset.kind) ||
      typeof asset.label !== "string" ||
      typeof asset.filename !== "string"
    ) {
      throw new Error(`Stored storyboard draft ${draftId} has invalid brand snapshot media`);
    }
    mediaAssets.push({ kind: asset.kind, label: asset.label, filename: asset.filename });
  }
  return {
    brandRevision: record.brandRevision,
    preset: record.preset,
    name: boundedStoredText(record.name, 24),
    accent: record.accent,
    ink: record.ink,
    paper: record.paper,
    tone: record.tone,
    mediaAssets,
  };
}

function rowToStoryboardDraft(
  row: StoryboardDraftRow,
  sceneRows: readonly StoryboardSceneRow[],
  currentBrandRevision: number,
): StoryboardDraft {
  if (!isWorkspaceId(row.workspace_id)) {
    throw new Error(`Stored storyboard draft ${row.id} has an unknown workspace`);
  }
  if (!(SOURCE_KINDS as readonly string[]).includes(row.source_kind)) {
    throw new Error(`Stored storyboard draft ${row.id} has an unknown source kind`);
  }
  if (!isBrandTone(row.tone)) {
    throw new Error(`Stored storyboard draft ${row.id} has an unknown tone`);
  }
  const scenes: StoryboardScene[] = sceneRows.map((scene) => {
    if (!isStoryboardSceneRole(scene.role)) {
      throw new Error(`Stored storyboard draft ${row.id} has an unknown scene role`);
    }
    return {
      role: scene.role,
      title: boundedStoredText(scene.title, 60),
      script: boundedStoredText(scene.script, 240),
      caption: boundedStoredText(scene.caption, 120),
      durationSeconds: Number(scene.duration_seconds),
    };
  });
  const brandSnapshot = parseStoredBrandSnapshot(row.brand_snapshot_json, row.id);
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    sourceId: row.source_id,
    sourceKind: row.source_kind as SourceKind,
    sourceTitle: boundedStoredText(row.source_title, 200),
    name: boundedStoredText(row.name, 60),
    tone: row.tone,
    valuePropositions: parseStoredValuePropositions(row.value_propositions_json, row.id),
    scenes,
    channelCopies: parseStoredChannelCopies(row.channel_copies_json, row.id),
    captionsEnabled: row.captions_enabled === 1,
    brandSnapshot,
    brandSnapshotStale: brandSnapshot.brandRevision !== currentBrandRevision,
    revision: Number(row.revision),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function currentBrandRevisionForWorkspace(db: DatabaseSync, workspaceId: WorkspaceId): number {
  const row = db
    .prepare("SELECT revision FROM brand_kits WHERE workspace_id = ?")
    .get(workspaceId) as unknown as { readonly revision: number } | undefined;
  if (row === undefined) throw new Error(`Brand kit for ${workspaceId} was not found`);
  return Number(row.revision);
}

export function listStudioStoryboardDrafts(
  db: DatabaseSync,
  workspaceId: WorkspaceId,
): StoryboardDraft[] {
  const currentBrandRevision = currentBrandRevisionForWorkspace(db, workspaceId);
  const rows = db
    .prepare(
      `SELECT ${STORYBOARD_DRAFT_COLUMNS}
       FROM storyboard_drafts
       WHERE workspace_id = ?
       ORDER BY updated_at DESC, id ASC`,
    )
    .all(workspaceId) as unknown as StoryboardDraftRow[];
  const sceneRows = db
    .prepare(
      `SELECT ${STORYBOARD_SCENE_COLUMNS}
       FROM storyboard_scenes
       WHERE draft_id IN (SELECT id FROM storyboard_drafts WHERE workspace_id = ?)
       ORDER BY draft_id ASC, position ASC`,
    )
    .all(workspaceId) as unknown as StoryboardSceneRow[];
  const scenesByDraft = new Map<string, StoryboardSceneRow[]>();
  for (const sceneRow of sceneRows) {
    const existing = scenesByDraft.get(sceneRow.draft_id);
    if (existing === undefined) scenesByDraft.set(sceneRow.draft_id, [sceneRow]);
    else existing.push(sceneRow);
  }
  return rows.map((row) =>
    rowToStoryboardDraft(row, scenesByDraft.get(row.id) ?? [], currentBrandRevision),
  );
}

export function getStudioStoryboardDraft(
  db: DatabaseSync,
  workspaceId: WorkspaceId,
  draftId: string,
): StoryboardDraft | null {
  const row = db
    .prepare(
      `SELECT ${STORYBOARD_DRAFT_COLUMNS}
       FROM storyboard_drafts
       WHERE workspace_id = ? AND id = ?`,
    )
    .get(workspaceId, draftId) as unknown as StoryboardDraftRow | undefined;
  if (row === undefined) return null;
  const sceneRows = db
    .prepare(
      `SELECT ${STORYBOARD_SCENE_COLUMNS}
       FROM storyboard_scenes
       WHERE draft_id = ?
       ORDER BY position ASC`,
    )
    .all(draftId) as unknown as StoryboardSceneRow[];
  return rowToStoryboardDraft(row, sceneRows, currentBrandRevisionForWorkspace(db, workspaceId));
}

export function getStudioComposerState(db: DatabaseSync, workspaceId: WorkspaceId): ComposerState {
  const row = db
    .prepare(`SELECT ${COMPOSER_STATE_COLUMNS} FROM composer_states WHERE workspace_id = ?`)
    .get(workspaceId) as unknown as ComposerStateRow | undefined;
  if (row === undefined) throw new Error(`Composer state for ${workspaceId} was not found`);
  if (!isWorkspaceId(row.workspace_id)) {
    throw new Error("Stored composer state has an unknown workspace");
  }
  if (!isDeliveryFormat(row.preview_format)) {
    throw new Error(`Stored composer state for ${workspaceId} has an invalid preview format`);
  }
  if (!isStoryChannel(row.preview_channel)) {
    throw new Error(`Stored composer state for ${workspaceId} has an invalid preview channel`);
  }
  if (!isStoryboardSceneRole(row.selected_scene_role)) {
    throw new Error(`Stored composer state for ${workspaceId} has an invalid scene role`);
  }
  return {
    workspaceId: row.workspace_id,
    activeDraftId: row.active_draft_id,
    previewFormat: row.preview_format,
    previewChannel: row.preview_channel,
    selectedSceneRole: row.selected_scene_role,
    revision: Number(row.revision),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function insertStudioStoryboardDraft(
  db: DatabaseSync,
  draft: StoryboardDraft,
): { readonly draft: StoryboardDraft; readonly composerState: ComposerState } {
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(
      `INSERT INTO storyboard_drafts (
         id, workspace_id, source_id, source_kind, source_title, name, tone,
         value_propositions_json, channel_copies_json, captions_enabled,
         brand_snapshot_json, revision, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      draft.id,
      draft.workspaceId,
      draft.sourceId,
      draft.sourceKind,
      draft.sourceTitle,
      draft.name,
      draft.tone,
      JSON.stringify(draft.valuePropositions),
      JSON.stringify(draft.channelCopies),
      draft.captionsEnabled ? 1 : 0,
      JSON.stringify(draft.brandSnapshot),
      draft.revision,
      draft.createdAt,
      draft.updatedAt,
    );
    const insertScene = db.prepare(
      `INSERT INTO storyboard_scenes (
         draft_id, position, role, title, script, caption, duration_seconds
       ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const [position, scene] of draft.scenes.entries()) {
      insertScene.run(
        draft.id,
        position,
        scene.role,
        scene.title,
        scene.script,
        scene.caption,
        scene.durationSeconds,
      );
    }
    const stateResult = db
      .prepare(
        `UPDATE composer_states
         SET active_draft_id = ?, revision = revision + 1, updated_at = ?
         WHERE workspace_id = ?`,
      )
      .run(draft.id, draft.updatedAt, draft.workspaceId);
    if (Number(stateResult.changes) !== 1) {
      throw new Error(`Composer state for ${draft.workspaceId} was not found`);
    }
    const stored = getStudioStoryboardDraft(db, draft.workspaceId, draft.id);
    if (stored === null) throw new Error(`Inserted storyboard draft ${draft.id} was not found`);
    const composerState = getStudioComposerState(db, draft.workspaceId);
    db.exec("COMMIT");
    return { draft: stored, composerState };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export interface StudioStoryboardDraftUpdate {
  readonly workspaceId: WorkspaceId;
  readonly draftId: string;
  readonly expectedRevision: number;
  readonly name: string;
  readonly tone: BrandKitInput["tone"];
  readonly scenes: readonly StoryboardScene[];
  readonly channelCopies: StoryboardChannelCopies;
  readonly captionsEnabled: boolean;
  readonly updatedAt: string;
}

export function updateStudioStoryboardDraft(
  db: DatabaseSync,
  update: StudioStoryboardDraftUpdate,
): StoryboardDraft | null {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = db
      .prepare(
        `UPDATE storyboard_drafts
         SET name = ?, tone = ?, channel_copies_json = ?, captions_enabled = ?,
             revision = revision + 1, updated_at = ?
         WHERE workspace_id = ? AND id = ? AND revision = ?`,
      )
      .run(
        update.name,
        update.tone,
        JSON.stringify(update.channelCopies),
        update.captionsEnabled ? 1 : 0,
        update.updatedAt,
        update.workspaceId,
        update.draftId,
        update.expectedRevision,
      );
    if (Number(result.changes) !== 1) {
      db.exec("ROLLBACK");
      return null;
    }
    db.prepare("DELETE FROM storyboard_scenes WHERE draft_id = ?").run(update.draftId);
    const insertScene = db.prepare(
      `INSERT INTO storyboard_scenes (
         draft_id, position, role, title, script, caption, duration_seconds
       ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const [position, scene] of update.scenes.entries()) {
      insertScene.run(
        update.draftId,
        position,
        scene.role,
        scene.title,
        scene.script,
        scene.caption,
        scene.durationSeconds,
      );
    }
    const stored = getStudioStoryboardDraft(db, update.workspaceId, update.draftId);
    if (stored === null)
      throw new Error(`Updated storyboard draft ${update.draftId} was not found`);
    db.exec("COMMIT");
    return stored;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export interface StudioStoryboardBrandReapply {
  readonly workspaceId: WorkspaceId;
  readonly draftId: string;
  readonly expectedRevision: number;
  readonly brandSnapshot: BrandSnapshot;
  readonly updatedAt: string;
}

export function reapplyStudioStoryboardBrand(
  db: DatabaseSync,
  update: StudioStoryboardBrandReapply,
): StoryboardDraft | null {
  const result = db
    .prepare(
      `UPDATE storyboard_drafts
       SET brand_snapshot_json = ?, revision = revision + 1, updated_at = ?
       WHERE workspace_id = ? AND id = ? AND revision = ?`,
    )
    .run(
      JSON.stringify(update.brandSnapshot),
      update.updatedAt,
      update.workspaceId,
      update.draftId,
      update.expectedRevision,
    );
  if (Number(result.changes) !== 1) return null;
  return getStudioStoryboardDraft(db, update.workspaceId, update.draftId);
}

export interface StudioComposerStateUpdate {
  readonly workspaceId: WorkspaceId;
  readonly expectedRevision: number;
  readonly activeDraftId: string | null;
  readonly previewFormat: DeliveryFormat;
  readonly previewChannel: ComposerState["previewChannel"];
  readonly selectedSceneRole: ComposerState["selectedSceneRole"];
  readonly updatedAt: string;
}

export function updateStudioComposerState(
  db: DatabaseSync,
  update: StudioComposerStateUpdate,
): ComposerState | null {
  const result = db
    .prepare(
      `UPDATE composer_states
       SET active_draft_id = ?, preview_format = ?, preview_channel = ?,
           selected_scene_role = ?, revision = revision + 1, updated_at = ?
       WHERE workspace_id = ? AND revision = ?`,
    )
    .run(
      update.activeDraftId,
      update.previewFormat,
      update.previewChannel,
      update.selectedSceneRole,
      update.updatedAt,
      update.workspaceId,
      update.expectedRevision,
    );
  if (Number(result.changes) !== 1) return null;
  return getStudioComposerState(db, update.workspaceId);
}
