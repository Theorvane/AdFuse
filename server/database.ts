import { createHash, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  BRAND_PRESETS,
  type BrandKit,
  type BrandKitInput,
  type BrandPresetId,
  type BrandSnapshot,
  type BudgetLedgerEntry,
  brandPresetFor,
  COST_ESTIMATE_TTL_MS,
  COST_EXECUTION_MODE,
  type ComposerState,
  type CostApproval,
  type CostBudgetSummary,
  type CostEstimate,
  type CostLineItem,
  type CostLineItemKind,
  type CostReleaseDisposition,
  type DeliveryFormat,
  isBrandPresetId,
  isBrandTone,
  isBudgetLedgerEntryId,
  isBudgetLedgerEntryType,
  isCostApprovalId,
  isCostApprovalStatus,
  isCostEstimateId,
  isCostEstimateStatus,
  isCostLineItemKind,
  isCostSpendKind,
  isDeliveryFormat,
  isHexColor,
  isMediaAssetKind,
  isPositiveSafeRevision,
  isStoryboardSceneRole,
  isStoryChannel,
  isVideoArtifactId,
  isVideoArtifactKind,
  isVideoArtifactMimeType,
  isVideoJobId,
  isVideoJobStatus,
  isWorkspaceId,
  kstMonthBoundsFor,
  kstMonthKeyForIso,
  MAX_VIDEO_ARTIFACT_BYTES,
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
  type VideoArtifact,
  type VideoJobSnapshot,
  type VideoJobStatus,
  type VideoRenderJob,
  type VideoStudioState,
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

function videoStudioStateSeedSql(): string {
  const rows = (["growth", "launch"] as const).map((workspaceId) => {
    const values = [
      sqlText(workspaceId),
      "NULL",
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
  return `INSERT INTO video_studio_states (
    workspace_id, active_draft_id, active_job_id, preview_format, preview_channel,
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
    id: "005_local_video_studio_schema",
    sql: `
      CREATE TABLE video_render_jobs (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        draft_id TEXT NOT NULL REFERENCES storyboard_drafts(id) ON DELETE RESTRICT,
        draft_revision INTEGER NOT NULL CHECK (draft_revision >= 1),
        brand_revision INTEGER NOT NULL CHECK (brand_revision >= 1),
        format TEXT NOT NULL CHECK (format IN ('9:16', '16:9', '1:1', '4:5')),
        channel TEXT NOT NULL CHECK (channel IN ('youtube', 'instagram', 'tiktok')),
        status TEXT NOT NULL CHECK (status IN ('ready', 'preview', 'exported', 'fallback')),
        snapshot_json TEXT NOT NULL,
        revision INTEGER NOT NULL CHECK (revision >= 1),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX video_render_jobs_workspace_updated_idx
        ON video_render_jobs (workspace_id, updated_at DESC, id ASC);

      CREATE TABLE video_artifact_blobs (
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        sha256 TEXT NOT NULL,
        byte_size INTEGER NOT NULL CHECK (byte_size > 0),
        bytes BLOB NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (workspace_id, sha256)
      );

      CREATE TABLE video_artifacts (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        job_id TEXT NOT NULL REFERENCES video_render_jobs(id) ON DELETE RESTRICT,
        draft_id TEXT NOT NULL REFERENCES storyboard_drafts(id) ON DELETE RESTRICT,
        draft_revision INTEGER NOT NULL CHECK (draft_revision >= 1),
        brand_revision INTEGER NOT NULL CHECK (brand_revision >= 1),
        brand_snapshot_json TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('preview-frame', 'video-export', 'fallback-image')),
        mime_type TEXT NOT NULL CHECK (mime_type IN ('image/png', 'video/webm', 'video/mp4')),
        filename TEXT NOT NULL,
        byte_size INTEGER NOT NULL CHECK (byte_size > 0),
        sha256 TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (workspace_id, sha256)
          REFERENCES video_artifact_blobs (workspace_id, sha256) ON DELETE RESTRICT
      );

      CREATE INDEX video_artifacts_workspace_created_idx
        ON video_artifacts (workspace_id, created_at DESC, id ASC);

      CREATE INDEX video_artifacts_job_created_idx
        ON video_artifacts (job_id, created_at DESC, id ASC);

      CREATE TABLE video_studio_states (
        workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
        active_draft_id TEXT REFERENCES storyboard_drafts(id) ON DELETE SET NULL,
        active_job_id TEXT REFERENCES video_render_jobs(id) ON DELETE SET NULL,
        preview_format TEXT NOT NULL CHECK (preview_format IN ('9:16', '16:9', '1:1', '4:5')),
        preview_channel TEXT NOT NULL CHECK (preview_channel IN ('youtube', 'instagram', 'tiktok')),
        selected_scene_role TEXT NOT NULL CHECK (selected_scene_role IN ('hook', 'problem', 'demo', 'cta')),
        revision INTEGER NOT NULL CHECK (revision >= 1),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      ${videoStudioStateSeedSql()}
    `,
  },
  {
    id: "006_cost_approval_ledger_schema",
    sql: `
      CREATE TABLE cost_estimates (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        job_id TEXT NOT NULL REFERENCES video_render_jobs(id) ON DELETE RESTRICT,
        job_revision INTEGER NOT NULL CHECK (job_revision >= 1),
        draft_id TEXT NOT NULL,
        draft_revision INTEGER NOT NULL CHECK (draft_revision >= 1),
        brand_revision INTEGER NOT NULL CHECK (brand_revision >= 1),
        binding_sha256 TEXT NOT NULL CHECK (length(binding_sha256) = 64),
        execution_mode TEXT NOT NULL CHECK (execution_mode = 'simulated'),
        items_json TEXT NOT NULL,
        total_krw INTEGER NOT NULL CHECK (total_krw >= 0),
        free_path_krw INTEGER NOT NULL CHECK (free_path_krw = 0),
        status TEXT NOT NULL CHECK (
          status IN ('pending', 'approved', 'consumed', 'declined', 'released', 'expired', 'invalidated')
        ),
        revision INTEGER NOT NULL CHECK (revision >= 1),
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX cost_estimates_workspace_created_idx
        ON cost_estimates (workspace_id, created_at DESC, id ASC);

      CREATE TABLE cost_approvals (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        estimate_id TEXT NOT NULL REFERENCES cost_estimates(id) ON DELETE RESTRICT,
        job_id TEXT NOT NULL,
        job_revision INTEGER NOT NULL CHECK (job_revision >= 1),
        draft_id TEXT NOT NULL,
        draft_revision INTEGER NOT NULL CHECK (draft_revision >= 1),
        brand_revision INTEGER NOT NULL CHECK (brand_revision >= 1),
        binding_sha256 TEXT NOT NULL CHECK (length(binding_sha256) = 64),
        execution_mode TEXT NOT NULL CHECK (execution_mode = 'simulated'),
        spend_kind TEXT NOT NULL CHECK (spend_kind IN ('simulated', 'real')),
        amount_krw INTEGER NOT NULL CHECK (amount_krw >= 0),
        status TEXT NOT NULL CHECK (
          status IN ('reserved', 'consumed', 'declined', 'released', 'expired', 'invalidated')
        ),
        revision INTEGER NOT NULL CHECK (revision >= 1),
        expires_at TEXT NOT NULL,
        approved_at TEXT NOT NULL,
        settled_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (estimate_id)
      );

      CREATE INDEX cost_approvals_workspace_created_idx
        ON cost_approvals (workspace_id, created_at DESC, id ASC);

      CREATE TABLE budget_ledger_entries (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        estimate_id TEXT NOT NULL REFERENCES cost_estimates(id) ON DELETE RESTRICT,
        approval_id TEXT NOT NULL REFERENCES cost_approvals(id) ON DELETE RESTRICT,
        job_id TEXT NOT NULL,
        entry_type TEXT NOT NULL CHECK (entry_type IN ('reserve', 'consume', 'release')),
        spend_kind TEXT NOT NULL CHECK (spend_kind IN ('simulated', 'real')),
        amount_krw INTEGER NOT NULL CHECK (amount_krw >= 0),
        note TEXT,
        created_at TEXT NOT NULL,
        UNIQUE (approval_id, entry_type)
      );

      CREATE INDEX budget_ledger_entries_workspace_created_idx
        ON budget_ledger_entries (workspace_id, created_at DESC, id ASC);
    `,
  },
  {
    id: "007_auth_accounts_schema",
    sql: `
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('admin', 'user')),
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS auth_sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS auth_sessions_user_idx
        ON auth_sessions (user_id);

      CREATE TABLE IF NOT EXISTS auth_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        allow_signup INTEGER NOT NULL CHECK (allow_signup IN (0, 1)),
        updated_at TEXT NOT NULL
      );

      INSERT OR IGNORE INTO auth_settings (id, allow_signup, updated_at)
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

interface VideoRenderJobRow {
  readonly id: string;
  readonly workspace_id: string;
  readonly draft_id: string;
  readonly draft_revision: number;
  readonly brand_revision: number;
  readonly format: string;
  readonly channel: string;
  readonly status: string;
  readonly snapshot_json: string;
  readonly revision: number;
  readonly created_at: string;
  readonly updated_at: string;
}

interface VideoArtifactRow {
  readonly id: string;
  readonly workspace_id: string;
  readonly job_id: string;
  readonly draft_id: string;
  readonly draft_revision: number;
  readonly brand_revision: number;
  readonly brand_snapshot_json: string;
  readonly kind: string;
  readonly mime_type: string;
  readonly filename: string;
  readonly byte_size: number;
  readonly sha256: string;
  readonly created_at: string;
}

interface VideoStudioStateRow {
  readonly workspace_id: string;
  readonly active_draft_id: string | null;
  readonly active_job_id: string | null;
  readonly preview_format: string;
  readonly preview_channel: string;
  readonly selected_scene_role: string;
  readonly revision: number;
  readonly created_at: string;
  readonly updated_at: string;
}

const VIDEO_RENDER_JOB_COLUMNS = `
  id, workspace_id, draft_id, draft_revision, brand_revision, format, channel,
  status, snapshot_json, revision, created_at, updated_at
`;

const VIDEO_ARTIFACT_COLUMNS = `
  id, workspace_id, job_id, draft_id, draft_revision, brand_revision,
  brand_snapshot_json, kind, mime_type, filename, byte_size, sha256, created_at
`;

const VIDEO_STUDIO_STATE_COLUMNS = `
  workspace_id, active_draft_id, active_job_id, preview_format, preview_channel,
  selected_scene_role, revision, created_at, updated_at
`;

function parseStoredVideoJobSnapshot(raw: string, jobId: string): VideoJobSnapshot {
  const parsed = JSON.parse(raw) as unknown;
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`Stored video render job ${jobId} has invalid snapshot`);
  }
  const record = parsed as Record<string, unknown>;
  if (
    typeof record.name !== "string" ||
    typeof record.sourceTitle !== "string" ||
    !isBrandTone(record.tone) ||
    !Array.isArray(record.scenes) ||
    record.scenes.length !== 4 ||
    typeof record.captionsEnabled !== "boolean"
  ) {
    throw new Error(`Stored video render job ${jobId} has invalid snapshot metadata`);
  }
  const scenes: StoryboardScene[] = [];
  const seenRoles = new Set<string>();
  for (const item of record.scenes) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      throw new Error(`Stored video render job ${jobId} has invalid snapshot scenes`);
    }
    const scene = item as Record<string, unknown>;
    if (
      !isStoryboardSceneRole(scene.role) ||
      seenRoles.has(scene.role) ||
      typeof scene.title !== "string" ||
      typeof scene.script !== "string" ||
      typeof scene.caption !== "string" ||
      typeof scene.durationSeconds !== "number" ||
      !Number.isInteger(scene.durationSeconds) ||
      scene.durationSeconds < 1 ||
      scene.durationSeconds > 30
    ) {
      throw new Error(`Stored video render job ${jobId} has invalid snapshot scenes`);
    }
    seenRoles.add(scene.role);
    scenes.push({
      role: scene.role,
      title: boundedStoredText(scene.title, 60),
      script: boundedStoredText(scene.script, 240),
      caption: boundedStoredText(scene.caption, 120),
      durationSeconds: scene.durationSeconds,
    });
  }
  if (seenRoles.size !== 4) {
    throw new Error(`Stored video render job ${jobId} has invalid snapshot scene roles`);
  }
  return {
    name: boundedStoredText(record.name, 60),
    sourceTitle: boundedStoredText(record.sourceTitle, 200),
    tone: record.tone,
    scenes,
    channelCopies: parseStoredChannelCopies(JSON.stringify(record.channelCopies), jobId),
    captionsEnabled: record.captionsEnabled,
    brandSnapshot: parseStoredBrandSnapshot(JSON.stringify(record.brandSnapshot), jobId),
  };
}

function isValidArtifactFilenameFor(filename: string, kind: string, mimeType: string): boolean {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(filename)) return false;
  if (kind === "preview-frame" || kind === "fallback-image") {
    return mimeType === "image/png" && filename.toLowerCase().endsWith(".png");
  }
  if (kind === "video-export") {
    return (
      (mimeType === "video/webm" && filename.toLowerCase().endsWith(".webm")) ||
      (mimeType === "video/mp4" && filename.toLowerCase().endsWith(".mp4"))
    );
  }
  return false;
}

function rowToVideoRenderJob(row: VideoRenderJobRow, currentBrandRevision: number): VideoRenderJob {
  if (!isWorkspaceId(row.workspace_id) || !isVideoJobId(row.id)) {
    throw new Error(`Stored video render job ${String(row.id)} has invalid identity`);
  }
  if (
    typeof row.draft_id !== "string" ||
    row.draft_id.trim().length === 0 ||
    !isPositiveSafeRevision(Number(row.draft_revision)) ||
    !isPositiveSafeRevision(Number(row.brand_revision)) ||
    !isDeliveryFormat(row.format) ||
    !isStoryChannel(row.channel) ||
    !isVideoJobStatus(row.status) ||
    !isPositiveSafeRevision(Number(row.revision))
  ) {
    throw new Error(`Stored video render job ${row.id} has invalid metadata`);
  }
  const snapshot = parseStoredVideoJobSnapshot(row.snapshot_json, row.id);
  if (snapshot.brandSnapshot.brandRevision !== Number(row.brand_revision)) {
    throw new Error(`Stored video render job ${row.id} has mismatched brand snapshot`);
  }
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    draftId: row.draft_id,
    draftRevision: Number(row.draft_revision),
    brandRevision: Number(row.brand_revision),
    format: row.format,
    channel: row.channel,
    status: row.status,
    snapshot,
    brandSnapshotStale: Number(row.brand_revision) !== currentBrandRevision,
    revision: Number(row.revision),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToVideoStudioState(row: VideoStudioStateRow): VideoStudioState {
  if (!isWorkspaceId(row.workspace_id)) {
    throw new Error("Stored video studio state has an unknown workspace");
  }
  if (
    row.active_draft_id !== null &&
    (typeof row.active_draft_id !== "string" || row.active_draft_id.trim().length === 0)
  ) {
    throw new Error(`Stored video studio state for ${row.workspace_id} has an invalid draft id`);
  }
  if (row.active_job_id !== null && !isVideoJobId(row.active_job_id)) {
    throw new Error(`Stored video studio state for ${row.workspace_id} has an invalid job id`);
  }
  if (!isDeliveryFormat(row.preview_format)) {
    throw new Error(`Stored video studio state for ${row.workspace_id} has an invalid format`);
  }
  if (!isStoryChannel(row.preview_channel)) {
    throw new Error(`Stored video studio state for ${row.workspace_id} has an invalid channel`);
  }
  if (!isStoryboardSceneRole(row.selected_scene_role)) {
    throw new Error(`Stored video studio state for ${row.workspace_id} has an invalid scene role`);
  }
  if (!isPositiveSafeRevision(Number(row.revision))) {
    throw new Error(`Stored video studio state for ${row.workspace_id} has an invalid revision`);
  }
  return {
    workspaceId: row.workspace_id,
    activeDraftId: row.active_draft_id,
    activeJobId: row.active_job_id,
    previewFormat: row.preview_format,
    previewChannel: row.preview_channel,
    selectedSceneRole: row.selected_scene_role,
    revision: Number(row.revision),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToVideoArtifact(row: VideoArtifactRow): VideoArtifact {
  if (!isWorkspaceId(row.workspace_id) || !isVideoArtifactId(row.id)) {
    throw new Error(`Stored video artifact ${String(row.id)} has invalid identity`);
  }
  if (!isVideoJobId(row.job_id) || typeof row.draft_id !== "string" || row.draft_id.length === 0) {
    throw new Error(`Stored video artifact ${row.id} has invalid binding ids`);
  }
  if (
    !isPositiveSafeRevision(Number(row.draft_revision)) ||
    !isPositiveSafeRevision(Number(row.brand_revision)) ||
    !isVideoArtifactKind(row.kind) ||
    !isVideoArtifactMimeType(row.mime_type) ||
    !isValidArtifactFilenameFor(row.filename, row.kind, row.mime_type) ||
    !isPositiveSafeRevision(Number(row.byte_size)) ||
    Number(row.byte_size) > MAX_VIDEO_ARTIFACT_BYTES ||
    !/^[0-9a-f]{64}$/.test(row.sha256) ||
    typeof row.created_at !== "string"
  ) {
    throw new Error(`Stored video artifact ${row.id} has invalid metadata`);
  }
  const brandSnapshot = parseStoredBrandSnapshot(row.brand_snapshot_json, row.id);
  if (brandSnapshot.brandRevision !== Number(row.brand_revision)) {
    throw new Error(`Stored video artifact ${row.id} has mismatched brand snapshot`);
  }
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    jobId: row.job_id,
    draftId: row.draft_id,
    draftRevision: Number(row.draft_revision),
    brandRevision: Number(row.brand_revision),
    brandSnapshot,
    kind: row.kind,
    mimeType: row.mime_type,
    filename: row.filename,
    byteSize: Number(row.byte_size),
    sha256: row.sha256,
    createdAt: row.created_at,
  };
}

export function getStudioVideoStudioState(
  db: DatabaseSync,
  workspaceId: WorkspaceId,
): VideoStudioState {
  const row = db
    .prepare(`SELECT ${VIDEO_STUDIO_STATE_COLUMNS} FROM video_studio_states WHERE workspace_id = ?`)
    .get(workspaceId) as unknown as VideoStudioStateRow | undefined;
  if (row === undefined) throw new Error(`Video studio state for ${workspaceId} was not found`);
  return rowToVideoStudioState(row);
}

function getStudioVideoRenderJobRow(
  db: DatabaseSync,
  workspaceId: WorkspaceId,
  jobId: string,
): VideoRenderJobRow | undefined {
  return db
    .prepare(
      `SELECT ${VIDEO_RENDER_JOB_COLUMNS}
       FROM video_render_jobs
       WHERE workspace_id = ? AND id = ?`,
    )
    .get(workspaceId, jobId) as unknown as VideoRenderJobRow | undefined;
}

export function getStudioVideoRenderJob(
  db: DatabaseSync,
  workspaceId: WorkspaceId,
  jobId: string,
): VideoRenderJob | null {
  const row = getStudioVideoRenderJobRow(db, workspaceId, jobId);
  return row === undefined
    ? null
    : rowToVideoRenderJob(row, currentBrandRevisionForWorkspace(db, workspaceId));
}

export function listStudioVideoRenderJobs(
  db: DatabaseSync,
  workspaceId: WorkspaceId,
): VideoRenderJob[] {
  const currentBrandRevision = currentBrandRevisionForWorkspace(db, workspaceId);
  const rows = db
    .prepare(
      `SELECT ${VIDEO_RENDER_JOB_COLUMNS}
       FROM video_render_jobs
       WHERE workspace_id = ?
       ORDER BY created_at DESC, id ASC`,
    )
    .all(workspaceId) as unknown as VideoRenderJobRow[];
  return rows.map((row) => rowToVideoRenderJob(row, currentBrandRevision));
}

export function listStudioVideoArtifacts(
  db: DatabaseSync,
  workspaceId: WorkspaceId,
): VideoArtifact[] {
  const rows = db
    .prepare(
      `SELECT ${VIDEO_ARTIFACT_COLUMNS}
       FROM video_artifacts
       WHERE workspace_id = ?
       ORDER BY created_at DESC, id ASC`,
    )
    .all(workspaceId) as unknown as VideoArtifactRow[];
  return rows.map(rowToVideoArtifact);
}

export interface StudioVideoRenderJobInsert {
  readonly job: VideoRenderJob;
  readonly updatedAt: string;
}

export function insertStudioVideoRenderJob(
  db: DatabaseSync,
  insert: StudioVideoRenderJobInsert,
): { readonly job: VideoRenderJob; readonly videoState: VideoStudioState } {
  const { job } = insert;
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(
      `INSERT INTO video_render_jobs (
         id, workspace_id, draft_id, draft_revision, brand_revision, format, channel,
         status, snapshot_json, revision, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      job.id,
      job.workspaceId,
      job.draftId,
      job.draftRevision,
      job.brandRevision,
      job.format,
      job.channel,
      job.status,
      JSON.stringify(job.snapshot),
      job.revision,
      job.createdAt,
      job.updatedAt,
    );
    const stateResult = db
      .prepare(
        `UPDATE video_studio_states
         SET active_draft_id = ?, active_job_id = ?, preview_format = ?, preview_channel = ?,
             revision = revision + 1, updated_at = ?
         WHERE workspace_id = ?`,
      )
      .run(job.draftId, job.id, job.format, job.channel, insert.updatedAt, job.workspaceId);
    if (Number(stateResult.changes) !== 1) {
      throw new Error(`Video studio state for ${job.workspaceId} was not found`);
    }
    const storedRow = getStudioVideoRenderJobRow(db, job.workspaceId, job.id);
    if (storedRow === undefined) {
      throw new Error(`Inserted video render job ${job.id} was not found`);
    }
    const storedJob = rowToVideoRenderJob(
      storedRow,
      currentBrandRevisionForWorkspace(db, job.workspaceId),
    );
    const videoState = getStudioVideoStudioState(db, job.workspaceId);
    db.exec("COMMIT");
    return { job: storedJob, videoState };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export interface StudioVideoStudioStateUpdate {
  readonly workspaceId: WorkspaceId;
  readonly expectedRevision: number;
  readonly activeDraftId: string | null;
  readonly activeJobId: string | null;
  readonly previewFormat: VideoStudioState["previewFormat"];
  readonly previewChannel: VideoStudioState["previewChannel"];
  readonly selectedSceneRole: VideoStudioState["selectedSceneRole"];
  readonly updatedAt: string;
}

export function updateStudioVideoStudioState(
  db: DatabaseSync,
  update: StudioVideoStudioStateUpdate,
): VideoStudioState | null {
  const result = db
    .prepare(
      `UPDATE video_studio_states
       SET active_draft_id = ?, active_job_id = ?, preview_format = ?,
           preview_channel = ?, selected_scene_role = ?, revision = revision + 1, updated_at = ?
       WHERE workspace_id = ? AND revision = ?`,
    )
    .run(
      update.activeDraftId,
      update.activeJobId,
      update.previewFormat,
      update.previewChannel,
      update.selectedSceneRole,
      update.updatedAt,
      update.workspaceId,
      update.expectedRevision,
    );
  if (Number(result.changes) !== 1) return null;
  return getStudioVideoStudioState(db, update.workspaceId);
}

export interface StudioVideoArtifactInsert {
  readonly artifact: VideoArtifact;
  readonly bytes: Uint8Array;
  readonly expectedJobRevision: number;
  readonly status: VideoJobStatus;
  readonly updatedAt: string;
}

export function insertStudioVideoArtifact(
  db: DatabaseSync,
  insert: StudioVideoArtifactInsert,
): { readonly artifact: VideoArtifact; readonly job: VideoRenderJob } | null {
  const { artifact } = insert;
  db.exec("BEGIN IMMEDIATE");
  try {
    const jobResult = db
      .prepare(
        `UPDATE video_render_jobs
         SET status = ?, revision = revision + 1, updated_at = ?
         WHERE workspace_id = ? AND id = ? AND revision = ?`,
      )
      .run(
        insert.status,
        insert.updatedAt,
        artifact.workspaceId,
        artifact.jobId,
        insert.expectedJobRevision,
      );
    if (Number(jobResult.changes) !== 1) {
      db.exec("ROLLBACK");
      return null;
    }
    const existingBlob = db
      .prepare(`SELECT byte_size FROM video_artifact_blobs WHERE workspace_id = ? AND sha256 = ?`)
      .get(artifact.workspaceId, artifact.sha256) as unknown as
      | { readonly byte_size: number }
      | undefined;
    if (existingBlob === undefined) {
      db.prepare(
        `INSERT INTO video_artifact_blobs (workspace_id, sha256, byte_size, bytes, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      ).run(
        artifact.workspaceId,
        artifact.sha256,
        insert.bytes.byteLength,
        insert.bytes,
        artifact.createdAt,
      );
    } else if (Number(existingBlob.byte_size) !== insert.bytes.byteLength) {
      throw new Error(`Video artifact blob ${artifact.sha256} has mismatched byte size`);
    }
    db.prepare(
      `INSERT INTO video_artifacts (
         id, workspace_id, job_id, draft_id, draft_revision, brand_revision,
         brand_snapshot_json, kind, mime_type, filename, byte_size, sha256, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      artifact.id,
      artifact.workspaceId,
      artifact.jobId,
      artifact.draftId,
      artifact.draftRevision,
      artifact.brandRevision,
      JSON.stringify(artifact.brandSnapshot),
      artifact.kind,
      artifact.mimeType,
      artifact.filename,
      artifact.byteSize,
      artifact.sha256,
      artifact.createdAt,
    );
    const storedArtifactRow = db
      .prepare(`SELECT ${VIDEO_ARTIFACT_COLUMNS} FROM video_artifacts WHERE id = ?`)
      .get(artifact.id) as unknown as VideoArtifactRow | undefined;
    if (storedArtifactRow === undefined) {
      throw new Error(`Inserted video artifact ${artifact.id} was not found`);
    }
    const storedJobRow = getStudioVideoRenderJobRow(db, artifact.workspaceId, artifact.jobId);
    if (storedJobRow === undefined) {
      throw new Error(`Updated video render job ${artifact.jobId} was not found`);
    }
    const storedArtifact = rowToVideoArtifact(storedArtifactRow);
    const storedJob = rowToVideoRenderJob(
      storedJobRow,
      currentBrandRevisionForWorkspace(db, artifact.workspaceId),
    );
    db.exec("COMMIT");
    return { artifact: storedArtifact, job: storedJob };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function getStudioVideoArtifactContent(
  db: DatabaseSync,
  workspaceId: WorkspaceId,
  artifactId: string,
): { readonly artifact: VideoArtifact; readonly bytes: Uint8Array } | null {
  const row = db
    .prepare(
      `SELECT ${VIDEO_ARTIFACT_COLUMNS.split(",")
        .map((column) => `a.${column.trim()}`)
        .join(", ")}, b.bytes AS bytes
       FROM video_artifacts a
       JOIN video_artifact_blobs b
         ON b.workspace_id = a.workspace_id AND b.sha256 = a.sha256
       WHERE a.workspace_id = ? AND a.id = ?`,
    )
    .get(workspaceId, artifactId) as unknown as
    | (VideoArtifactRow & { readonly bytes: Uint8Array })
    | undefined;
  if (row === undefined) return null;
  const artifact = rowToVideoArtifact(row);
  if (row.bytes.byteLength !== artifact.byteSize) {
    throw new Error(`Stored video artifact ${artifact.id} has mismatched byte size`);
  }
  return { artifact, bytes: Uint8Array.from(row.bytes) };
}

interface CostEstimateRow {
  readonly id: string;
  readonly workspace_id: string;
  readonly job_id: string;
  readonly job_revision: number;
  readonly draft_id: string;
  readonly draft_revision: number;
  readonly brand_revision: number;
  readonly binding_sha256: string;
  readonly execution_mode: string;
  readonly items_json: string;
  readonly total_krw: number;
  readonly free_path_krw: number;
  readonly status: string;
  readonly revision: number;
  readonly expires_at: string;
  readonly created_at: string;
  readonly updated_at: string;
}

interface CostEstimateWithApprovalRow extends CostEstimateRow {
  readonly approval_id: string | null;
}

interface CostApprovalRow {
  readonly id: string;
  readonly workspace_id: string;
  readonly estimate_id: string;
  readonly job_id: string;
  readonly job_revision: number;
  readonly draft_id: string;
  readonly draft_revision: number;
  readonly brand_revision: number;
  readonly binding_sha256: string;
  readonly execution_mode: string;
  readonly spend_kind: string;
  readonly amount_krw: number;
  readonly status: string;
  readonly revision: number;
  readonly expires_at: string;
  readonly approved_at: string;
  readonly settled_at: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}

interface BudgetLedgerEntryRow {
  readonly id: string;
  readonly workspace_id: string;
  readonly estimate_id: string;
  readonly approval_id: string;
  readonly job_id: string;
  readonly entry_type: string;
  readonly spend_kind: string;
  readonly amount_krw: number;
  readonly note: string | null;
  readonly created_at: string;
}

const COST_ESTIMATE_COLUMNS = `
  id, workspace_id, job_id, job_revision, draft_id, draft_revision, brand_revision,
  binding_sha256, execution_mode, items_json, total_krw, free_path_krw, status,
  revision, expires_at, created_at, updated_at
`;

const COST_APPROVAL_COLUMNS = `
  id, workspace_id, estimate_id, job_id, job_revision, draft_id, draft_revision,
  brand_revision, binding_sha256, execution_mode, spend_kind, amount_krw, status,
  revision, expires_at, approved_at, settled_at, created_at, updated_at
`;

const BUDGET_LEDGER_ENTRY_COLUMNS = `
  id, workspace_id, estimate_id, approval_id, job_id, entry_type, spend_kind,
  amount_krw, note, created_at
`;

function isNonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isCanonicalIsoTimestamp(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString() === value;
}

class CostIntegrityError extends Error {}

function parseStoredCostLineItems(raw: string, estimateId: string): CostLineItem[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new CostIntegrityError(`Stored cost estimate ${estimateId} has invalid line items`);
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new CostIntegrityError(`Stored cost estimate ${estimateId} has invalid line items`);
  }
  const items: CostLineItem[] = [];
  const seenKinds = new Set<CostLineItemKind>();
  for (const item of parsed) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      throw new CostIntegrityError(`Stored cost estimate ${estimateId} has invalid line items`);
    }
    const record = item as Record<string, unknown>;
    if (
      !isCostLineItemKind(record.kind) ||
      seenKinds.has(record.kind) ||
      typeof record.label !== "string" ||
      record.label.trim().length === 0 ||
      record.label.length > 60 ||
      typeof record.unit !== "string" ||
      record.unit.trim().length === 0 ||
      record.unit.length > 20 ||
      typeof record.quantity !== "number" ||
      !Number.isSafeInteger(record.quantity) ||
      record.quantity < 1 ||
      !isNonNegativeSafeInteger(record.unitPriceKrw) ||
      !isNonNegativeSafeInteger(record.amountKrw) ||
      record.amountKrw !== record.quantity * record.unitPriceKrw ||
      record.spendKind !== "simulated" ||
      record.approvalRequired !== true
    ) {
      throw new CostIntegrityError(`Stored cost estimate ${estimateId} has invalid line items`);
    }
    seenKinds.add(record.kind);
    items.push({
      kind: record.kind,
      label: record.label,
      unit: record.unit,
      quantity: record.quantity,
      unitPriceKrw: record.unitPriceKrw,
      amountKrw: record.amountKrw,
      spendKind: "simulated",
      approvalRequired: true,
    });
  }
  return items;
}

function rowToCostEstimate(row: CostEstimateRow, approvalId: string | null): CostEstimate {
  if (
    !isWorkspaceId(row.workspace_id) ||
    !isCostEstimateId(row.id) ||
    !isVideoJobId(row.job_id) ||
    typeof row.draft_id !== "string" ||
    row.draft_id.trim().length === 0 ||
    !isPositiveSafeRevision(Number(row.job_revision)) ||
    !isPositiveSafeRevision(Number(row.draft_revision)) ||
    !isPositiveSafeRevision(Number(row.brand_revision)) ||
    typeof row.binding_sha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(row.binding_sha256) ||
    row.execution_mode !== COST_EXECUTION_MODE ||
    !isPositiveSafeRevision(Number(row.revision)) ||
    !isCostEstimateStatus(row.status) ||
    !isCanonicalIsoTimestamp(row.created_at) ||
    !isCanonicalIsoTimestamp(row.expires_at) ||
    Date.parse(row.expires_at) - Date.parse(row.created_at) !== COST_ESTIMATE_TTL_MS ||
    Number(row.free_path_krw) !== 0
  ) {
    throw new CostIntegrityError(`Stored cost estimate ${String(row.id)} has invalid metadata`);
  }
  const items = parseStoredCostLineItems(row.items_json, row.id);
  const totalKrw = Number(row.total_krw);
  if (
    !isNonNegativeSafeInteger(totalKrw) ||
    totalKrw !== items.reduce((sum, item) => sum + item.amountKrw, 0)
  ) {
    throw new CostIntegrityError(`Stored cost estimate ${row.id} has invalid total`);
  }
  if (approvalId !== null && !isCostApprovalId(approvalId)) {
    throw new CostIntegrityError(`Stored cost estimate ${row.id} has invalid approval id`);
  }
  if (row.status === "pending" && approvalId !== null) {
    throw new CostIntegrityError(`Stored cost estimate ${row.id} has an unexpected approval`);
  }
  if (
    (row.status === "approved" ||
      row.status === "consumed" ||
      row.status === "declined" ||
      row.status === "released") &&
    approvalId === null
  ) {
    throw new CostIntegrityError(`Stored cost estimate ${row.id} is missing its approval`);
  }
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    jobId: row.job_id,
    jobRevision: Number(row.job_revision),
    draftId: row.draft_id,
    draftRevision: Number(row.draft_revision),
    brandRevision: Number(row.brand_revision),
    bindingSha256: row.binding_sha256,
    executionMode: COST_EXECUTION_MODE,
    items,
    totalKrw,
    freePathKrw: 0,
    status: row.status,
    approvalId,
    revision: Number(row.revision),
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToCostApproval(row: CostApprovalRow): CostApproval {
  if (
    !isWorkspaceId(row.workspace_id) ||
    !isCostApprovalId(row.id) ||
    !isCostEstimateId(row.estimate_id) ||
    !isVideoJobId(row.job_id) ||
    typeof row.draft_id !== "string" ||
    row.draft_id.trim().length === 0 ||
    !isPositiveSafeRevision(Number(row.job_revision)) ||
    !isPositiveSafeRevision(Number(row.draft_revision)) ||
    !isPositiveSafeRevision(Number(row.brand_revision)) ||
    typeof row.binding_sha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(row.binding_sha256) ||
    row.execution_mode !== COST_EXECUTION_MODE ||
    !isCostSpendKind(row.spend_kind) ||
    !isNonNegativeSafeInteger(Number(row.amount_krw)) ||
    !isCostApprovalStatus(row.status) ||
    !isPositiveSafeRevision(Number(row.revision))
  ) {
    throw new CostIntegrityError(`Stored cost approval ${String(row.id)} has invalid metadata`);
  }
  if (row.status === "reserved" && row.settled_at !== null) {
    throw new CostIntegrityError(`Stored cost approval ${row.id} has an unexpected settled time`);
  }
  if (row.status !== "reserved" && typeof row.settled_at !== "string") {
    throw new CostIntegrityError(`Stored cost approval ${row.id} is missing its settled time`);
  }
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    estimateId: row.estimate_id,
    jobId: row.job_id,
    jobRevision: Number(row.job_revision),
    draftId: row.draft_id,
    draftRevision: Number(row.draft_revision),
    brandRevision: Number(row.brand_revision),
    bindingSha256: row.binding_sha256,
    executionMode: COST_EXECUTION_MODE,
    spendKind: row.spend_kind,
    amountKrw: Number(row.amount_krw),
    status: row.status,
    revision: Number(row.revision),
    expiresAt: row.expires_at,
    approvedAt: row.approved_at,
    settledAt: row.settled_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToBudgetLedgerEntry(row: BudgetLedgerEntryRow): BudgetLedgerEntry {
  if (
    !isWorkspaceId(row.workspace_id) ||
    !isBudgetLedgerEntryId(row.id) ||
    !isCostEstimateId(row.estimate_id) ||
    !isCostApprovalId(row.approval_id) ||
    !isVideoJobId(row.job_id) ||
    !isBudgetLedgerEntryType(row.entry_type) ||
    !isCostSpendKind(row.spend_kind) ||
    !isNonNegativeSafeInteger(Number(row.amount_krw)) ||
    (row.note !== null && typeof row.note !== "string") ||
    typeof row.created_at !== "string"
  ) {
    throw new CostIntegrityError(
      `Stored budget ledger entry ${String(row.id)} has invalid metadata`,
    );
  }
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    estimateId: row.estimate_id,
    approvalId: row.approval_id,
    jobId: row.job_id,
    entryType: row.entry_type,
    spendKind: row.spend_kind,
    amountKrw: Number(row.amount_krw),
    note: row.note,
    createdAt: row.created_at,
  };
}

function estimateRowWithApproval(
  db: DatabaseSync,
  workspaceId: WorkspaceId,
  estimateId: string,
): CostEstimateWithApprovalRow | undefined {
  return db
    .prepare(
      `SELECT ${COST_ESTIMATE_COLUMNS.split(",")
        .map((column) => `e.${column.trim()}`)
        .join(", ")},
        (SELECT a.id FROM cost_approvals a WHERE a.workspace_id = e.workspace_id AND a.estimate_id = e.id) AS approval_id
       FROM cost_estimates e
       WHERE e.workspace_id = ? AND e.id = ?`,
    )
    .get(workspaceId, estimateId) as unknown as CostEstimateWithApprovalRow | undefined;
}

export function costBindingSha256(job: VideoRenderJob): string {
  const binding = {
    jobId: job.id,
    jobRevision: job.revision,
    draftId: job.draftId,
    draftRevision: job.draftRevision,
    brandRevision: job.brandRevision,
    snapshot: job.snapshot,
  };
  return createHash("sha256").update(JSON.stringify(binding)).digest("hex");
}

export function isStudioCostEstimateBindingCurrent(
  db: DatabaseSync,
  workspaceId: WorkspaceId,
  estimate: CostEstimate,
): boolean {
  const job = getStudioVideoRenderJob(db, workspaceId, estimate.jobId);
  if (
    job === null ||
    job.revision !== estimate.jobRevision ||
    job.draftId !== estimate.draftId ||
    job.draftRevision !== estimate.draftRevision ||
    job.brandRevision !== estimate.brandRevision
  ) {
    return false;
  }
  const draft = getStudioStoryboardDraft(db, workspaceId, estimate.draftId);
  if (draft === null || draft.revision !== estimate.draftRevision) return false;
  const brand = getStudioBrandKit(db, workspaceId);
  if (brand.revision !== estimate.brandRevision) return false;
  return costBindingSha256(job) === estimate.bindingSha256;
}

export function listStudioCostEstimates(
  db: DatabaseSync,
  workspaceId: WorkspaceId,
): CostEstimate[] {
  const approvalRows = db
    .prepare("SELECT estimate_id, id FROM cost_approvals WHERE workspace_id = ?")
    .all(workspaceId) as unknown as { readonly estimate_id: string; readonly id: string }[];
  const approvalByEstimate = new Map<string, string>();
  for (const row of approvalRows) {
    if (approvalByEstimate.has(row.estimate_id)) {
      throw new CostIntegrityError(
        `Stored cost approvals contain duplicate estimate ${row.estimate_id}`,
      );
    }
    approvalByEstimate.set(row.estimate_id, row.id);
  }
  const rows = db
    .prepare(
      `SELECT ${COST_ESTIMATE_COLUMNS}
       FROM cost_estimates
       WHERE workspace_id = ?
       ORDER BY created_at DESC, id ASC`,
    )
    .all(workspaceId) as unknown as CostEstimateRow[];
  return rows.map((row) => rowToCostEstimate(row, approvalByEstimate.get(row.id) ?? null));
}

export function getStudioCostEstimate(
  db: DatabaseSync,
  workspaceId: WorkspaceId,
  estimateId: string,
): CostEstimate | null {
  const row = estimateRowWithApproval(db, workspaceId, estimateId);
  if (row === undefined) return null;
  return rowToCostEstimate(row, row.approval_id);
}

export function listStudioCostApprovals(
  db: DatabaseSync,
  workspaceId: WorkspaceId,
): CostApproval[] {
  const rows = db
    .prepare(
      `SELECT ${COST_APPROVAL_COLUMNS}
       FROM cost_approvals
       WHERE workspace_id = ?
       ORDER BY created_at DESC, id ASC`,
    )
    .all(workspaceId) as unknown as CostApprovalRow[];
  return rows.map(rowToCostApproval);
}

export function getStudioCostApproval(
  db: DatabaseSync,
  workspaceId: WorkspaceId,
  approvalId: string,
): CostApproval | null {
  const row = db
    .prepare(
      `SELECT ${COST_APPROVAL_COLUMNS}
       FROM cost_approvals
       WHERE workspace_id = ? AND id = ?`,
    )
    .get(workspaceId, approvalId) as unknown as CostApprovalRow | undefined;
  return row === undefined ? null : rowToCostApproval(row);
}

export function listStudioBudgetLedgerEntries(
  db: DatabaseSync,
  workspaceId: WorkspaceId,
): BudgetLedgerEntry[] {
  const rows = db
    .prepare(
      `SELECT ${BUDGET_LEDGER_ENTRY_COLUMNS}
       FROM budget_ledger_entries
       WHERE workspace_id = ?
       ORDER BY created_at DESC, id ASC`,
    )
    .all(workspaceId) as unknown as BudgetLedgerEntryRow[];
  return rows.map(rowToBudgetLedgerEntry);
}

function getStudioBudgetLedgerEntry(
  db: DatabaseSync,
  workspaceId: WorkspaceId,
  entryId: string,
): BudgetLedgerEntry | null {
  const row = db
    .prepare(
      `SELECT ${BUDGET_LEDGER_ENTRY_COLUMNS}
       FROM budget_ledger_entries
       WHERE workspace_id = ? AND id = ?`,
    )
    .get(workspaceId, entryId) as unknown as BudgetLedgerEntryRow | undefined;
  return row === undefined ? null : rowToBudgetLedgerEntry(row);
}

export function getStudioBudgetSummary(
  db: DatabaseSync,
  workspaceId: WorkspaceId,
  nowIso: string = new Date().toISOString(),
): CostBudgetSummary {
  const month = kstMonthKeyForIso(nowIso);
  const bounds = month === null ? null : kstMonthBoundsFor(month);
  if (month === null || bounds === null) {
    throw new Error(`Budget summary timestamp for ${workspaceId} is invalid`);
  }
  const settings = getStudioWorkspaceSettings(db, workspaceId);
  // Attribute each approval's reserve/consume/release lifecycle to the KST month
  // of its reserve entry so settlement rows that cross midnight KST stay paired
  // with their reservation and prior months never consume the new month's budget.
  const consumedRows = db
    .prepare(
      `SELECT spend_kind, amount_krw
       FROM budget_ledger_entries
       WHERE workspace_id = ?
         AND entry_type = 'consume'
         AND created_at >= ?
         AND created_at < ?`,
    )
    .all(workspaceId, bounds.startIso, bounds.endIso) as unknown as {
    readonly spend_kind: string;
    readonly amount_krw: number;
  }[];
  let spentTotal = 0;
  let simulatedSpentKrw = 0;
  let realSpentKrw = 0;
  for (const row of consumedRows) {
    if (!isCostSpendKind(row.spend_kind) || !isNonNegativeSafeInteger(Number(row.amount_krw))) {
      throw new Error(`Stored budget ledger for ${workspaceId} has invalid metadata`);
    }
    const amount = Number(row.amount_krw);
    spentTotal += amount;
    if (row.spend_kind === "simulated") simulatedSpentKrw += amount;
    else realSpentKrw += amount;
  }
  // Reservations belong to the KST month of their reserve row; settlement rows
  // that cross midnight KST stay paired with that approval so prior months never
  // consume or release the new month's budget.
  const reservationRows = db
    .prepare(
      `SELECT l.entry_type, l.amount_krw
       FROM budget_ledger_entries l
       JOIN budget_ledger_entries r
         ON r.workspace_id = l.workspace_id
        AND r.approval_id = l.approval_id
        AND r.entry_type = 'reserve'
       WHERE l.workspace_id = ?
         AND r.created_at >= ?
         AND r.created_at < ?`,
    )
    .all(workspaceId, bounds.startIso, bounds.endIso) as unknown as {
    readonly entry_type: string;
    readonly amount_krw: number;
  }[];
  let reserveTotal = 0;
  let releaseTotal = 0;
  let reservedConsumedTotal = 0;
  for (const row of reservationRows) {
    if (
      !isBudgetLedgerEntryType(row.entry_type) ||
      !isNonNegativeSafeInteger(Number(row.amount_krw))
    ) {
      throw new Error(`Stored budget ledger for ${workspaceId} has invalid metadata`);
    }
    const amount = Number(row.amount_krw);
    if (row.entry_type === "reserve") reserveTotal += amount;
    else if (row.entry_type === "release") releaseTotal += amount;
    else reservedConsumedTotal += amount;
  }
  const reservedKrw = reserveTotal - releaseTotal - reservedConsumedTotal;
  if (reservedKrw < 0) {
    throw new Error(`Stored budget ledger for ${workspaceId} has a negative reservation`);
  }
  return {
    workspaceId,
    month,
    monthlyBudgetKrw: settings.monthlyBudgetKrw,
    spentKrw: spentTotal,
    reservedKrw,
    availableKrw: Math.max(0, settings.monthlyBudgetKrw - spentTotal - reservedKrw),
    simulatedSpentKrw,
    realSpentKrw,
    currency: "KRW",
  };
}

export function insertStudioCostEstimate(db: DatabaseSync, estimate: CostEstimate): void {
  db.prepare(
    `INSERT INTO cost_estimates (
       id, workspace_id, job_id, job_revision, draft_id, draft_revision, brand_revision,
       binding_sha256, execution_mode, items_json, total_krw, free_path_krw, status,
       revision, expires_at, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    estimate.id,
    estimate.workspaceId,
    estimate.jobId,
    estimate.jobRevision,
    estimate.draftId,
    estimate.draftRevision,
    estimate.brandRevision,
    estimate.bindingSha256,
    estimate.executionMode,
    JSON.stringify(estimate.items),
    estimate.totalKrw,
    estimate.freePathKrw,
    estimate.status,
    estimate.revision,
    estimate.expiresAt,
    estimate.createdAt,
    estimate.updatedAt,
  );
}

function releaseSweptApproval(
  db: DatabaseSync,
  approval: CostApproval,
  status: "expired" | "invalidated",
  nowIso: string,
): void {
  const { workspaceId } = approval;
  db.prepare(
    `INSERT INTO budget_ledger_entries (
       id, workspace_id, estimate_id, approval_id, job_id, entry_type,
       spend_kind, amount_krw, note, created_at
     ) VALUES (?, ?, ?, ?, ?, 'release', ?, ?, ?, ?)`,
  ).run(
    `led_${randomUUID()}`,
    workspaceId,
    approval.estimateId,
    approval.id,
    approval.jobId,
    approval.spendKind,
    approval.amountKrw,
    status,
    nowIso,
  );
  const result = db
    .prepare(
      `UPDATE cost_approvals
       SET status = ?, settled_at = ?, revision = revision + 1, updated_at = ?
       WHERE workspace_id = ? AND id = ? AND status = 'reserved' AND revision = ?`,
    )
    .run(status, nowIso, nowIso, workspaceId, approval.id, approval.revision);
  if (Number(result.changes) !== 1)
    throw new CostIntegrityError("Reservation changed during sweep");
}

// Expiry and binding changes can affect the same batch. Validate every lifecycle
// under the write lock before releasing any funds, including historical settlements
// that contribute to the budget returned by this request.
export function sweepStudioCostState(
  db: DatabaseSync,
  workspaceId: WorkspaceId,
  nowIso: string,
): boolean {
  db.exec("BEGIN IMMEDIATE");
  try {
    const estimates = listStudioCostEstimates(db, workspaceId);
    const approvals = new Map(listStudioCostApprovals(db, workspaceId).map((a) => [a.id, a]));
    // Include mis-scoped entries linked to an approval in this workspace.
    const rows = db
      .prepare(`SELECT ${BUDGET_LEDGER_ENTRY_COLUMNS}
      FROM budget_ledger_entries WHERE workspace_id = ?
      OR approval_id IN (SELECT id FROM cost_approvals WHERE workspace_id = ?)`)
      .all(workspaceId, workspaceId) as unknown as BudgetLedgerEntryRow[];
    const ledger = new Map<string, BudgetLedgerEntry[]>();
    for (const row of rows) {
      const entry = rowToBudgetLedgerEntry(row);
      const entries = ledger.get(entry.approvalId) ?? [];
      entries.push(entry);
      ledger.set(entry.approvalId, entries);
    }
    const changes: {
      estimate: CostEstimate;
      approval: CostApproval | undefined;
      status: "expired" | "invalidated";
    }[] = [];
    for (const estimate of estimates) {
      const approval =
        estimate.approvalId === null ? undefined : approvals.get(estimate.approvalId);
      if (approval !== undefined) {
        if (!validLedgerLifecycle(estimate, approval, ledger.get(approval.id) ?? [])) {
          throw new CostIntegrityError("Inconsistent approval ledger");
        }
        ledger.delete(approval.id);
        approvals.delete(approval.id);
      }
      if (estimate.status !== "pending" && estimate.status !== "approved") continue;
      if (estimate.expiresAt <= nowIso) {
        changes.push({ estimate, approval, status: "expired" });
      } else if (!isStudioCostEstimateBindingCurrent(db, workspaceId, estimate)) {
        changes.push({ estimate, approval, status: "invalidated" });
      }
    }
    if (approvals.size !== 0 || ledger.size !== 0) {
      throw new CostIntegrityError("Unmatched approval or ledger entry");
    }
    const update = db.prepare(`UPDATE cost_estimates
      SET status = ?, revision = revision + 1, updated_at = ?
      WHERE workspace_id = ? AND id = ? AND revision = ? AND status = ?`);
    for (const { estimate, approval, status } of changes) {
      if (approval !== undefined) releaseSweptApproval(db, approval, status, nowIso);
      const result = update.run(
        status,
        nowIso,
        workspaceId,
        estimate.id,
        estimate.revision,
        estimate.status,
      );
      if (Number(result.changes) !== 1)
        throw new CostIntegrityError("Estimate changed during sweep");
    }
    db.exec("COMMIT");
    return true;
  } catch (error) {
    db.exec("ROLLBACK");
    if (error instanceof CostIntegrityError) return false;
    throw error;
  }
}

export interface ReserveStudioCostApprovalInput {
  readonly workspaceId: WorkspaceId;
  readonly estimateId: string;
  readonly expectedEstimateRevision: number;
  readonly nowIso: string;
}

export type ReserveStudioCostApprovalResult =
  | {
      readonly ok: true;
      readonly approval: CostApproval;
      readonly estimate: CostEstimate;
      readonly reserveEntry: BudgetLedgerEntry;
    }
  | { readonly ok: false; readonly reason: "conflict" | "budget" };

export function reserveStudioCostApproval(
  db: DatabaseSync,
  input: ReserveStudioCostApprovalInput,
): ReserveStudioCostApprovalResult {
  db.exec("BEGIN IMMEDIATE");
  try {
    const row = estimateRowWithApproval(db, input.workspaceId, input.estimateId);
    if (row === undefined) {
      db.exec("ROLLBACK");
      return { ok: false, reason: "conflict" };
    }
    const estimate = rowToCostEstimate(row, row.approval_id);
    if (
      estimate.revision !== input.expectedEstimateRevision ||
      estimate.status !== "pending" ||
      estimate.expiresAt <= input.nowIso ||
      !isStudioCostEstimateBindingCurrent(db, input.workspaceId, estimate)
    ) {
      db.exec("ROLLBACK");
      return { ok: false, reason: "conflict" };
    }
    const budget = getStudioBudgetSummary(db, input.workspaceId, input.nowIso);
    if (estimate.totalKrw > budget.availableKrw) {
      db.exec("ROLLBACK");
      return { ok: false, reason: "budget" };
    }
    const estimateResult = db
      .prepare(
        `UPDATE cost_estimates
         SET status = 'approved', revision = revision + 1, updated_at = ?
         WHERE workspace_id = ? AND id = ? AND revision = ? AND status = 'pending'`,
      )
      .run(input.nowIso, input.workspaceId, estimate.id, estimate.revision);
    if (Number(estimateResult.changes) !== 1) {
      db.exec("ROLLBACK");
      return { ok: false, reason: "conflict" };
    }
    const approvalId = `apr_${randomUUID()}`;
    const reserveId = `led_${randomUUID()}`;
    db.prepare(
      `INSERT INTO cost_approvals (
         id, workspace_id, estimate_id, job_id, job_revision, draft_id, draft_revision,
         brand_revision, binding_sha256, execution_mode, spend_kind, amount_krw, status,
         revision, expires_at, approved_at, settled_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      approvalId,
      input.workspaceId,
      estimate.id,
      estimate.jobId,
      estimate.jobRevision,
      estimate.draftId,
      estimate.draftRevision,
      estimate.brandRevision,
      estimate.bindingSha256,
      estimate.executionMode,
      "simulated",
      estimate.totalKrw,
      "reserved",
      1,
      estimate.expiresAt,
      input.nowIso,
      null,
      input.nowIso,
      input.nowIso,
    );
    db.prepare(
      `INSERT INTO budget_ledger_entries (
         id, workspace_id, estimate_id, approval_id, job_id, entry_type,
         spend_kind, amount_krw, note, created_at
       ) VALUES (?, ?, ?, ?, ?, 'reserve', ?, ?, ?, ?)`,
    ).run(
      reserveId,
      input.workspaceId,
      estimate.id,
      approvalId,
      estimate.jobId,
      "simulated",
      estimate.totalKrw,
      null,
      input.nowIso,
    );
    const storedEstimate = getStudioCostEstimate(db, input.workspaceId, estimate.id);
    const storedApproval = getStudioCostApproval(db, input.workspaceId, approvalId);
    const storedEntry = getStudioBudgetLedgerEntry(db, input.workspaceId, reserveId);
    if (storedEstimate === null || storedApproval === null || storedEntry === null) {
      throw new Error(`Reserved cost approval ${approvalId} was not stored`);
    }
    db.exec("COMMIT");
    return {
      ok: true,
      approval: storedApproval,
      estimate: storedEstimate,
      reserveEntry: storedEntry,
    };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export interface ConsumeStudioCostApprovalInput {
  readonly workspaceId: WorkspaceId;
  readonly approvalId: string;
  readonly expectedRevision: number;
  readonly nowIso: string;
}

export type SettleStudioCostApprovalResult =
  | {
      readonly ok: true;
      readonly approval: CostApproval;
      readonly estimate: CostEstimate;
      readonly ledgerEntry: BudgetLedgerEntry;
    }
  | { readonly ok: false; readonly reason: "conflict" | "budget" };

function validLedgerLifecycle(
  estimate: CostEstimate,
  approval: CostApproval,
  entries: readonly BudgetLedgerEntry[],
): boolean {
  const reserved = approval.status === "reserved";
  if (
    estimate.status !== (reserved ? "approved" : approval.status) ||
    estimate.approvalId !== approval.id ||
    approval.workspaceId !== estimate.workspaceId ||
    approval.estimateId !== estimate.id ||
    approval.jobId !== estimate.jobId ||
    approval.jobRevision !== estimate.jobRevision ||
    approval.draftId !== estimate.draftId ||
    approval.draftRevision !== estimate.draftRevision ||
    approval.brandRevision !== estimate.brandRevision ||
    approval.bindingSha256 !== estimate.bindingSha256 ||
    approval.executionMode !== estimate.executionMode ||
    approval.spendKind !== "simulated" ||
    approval.amountKrw !== estimate.totalKrw ||
    approval.expiresAt !== estimate.expiresAt ||
    approval.approvedAt !== approval.createdAt ||
    approval.approvedAt < estimate.createdAt ||
    approval.approvedAt >= estimate.expiresAt ||
    (reserved &&
      (approval.updatedAt !== approval.approvedAt || estimate.updatedAt !== approval.approvedAt)) ||
    entries.length !== (reserved ? 1 : 2)
  ) {
    return false;
  }

  if (!entries.some((entry) => entry.entryType === "reserve")) return false;
  return entries.every((entry) => {
    if (
      entry.workspaceId !== approval.workspaceId ||
      entry.approvalId !== approval.id ||
      entry.estimateId !== estimate.id ||
      entry.jobId !== approval.jobId ||
      entry.spendKind !== approval.spendKind ||
      entry.amountKrw !== approval.amountKrw ||
      !isCanonicalIsoTimestamp(entry.createdAt)
    ) {
      return false;
    }
    if (entry.entryType === "reserve") {
      return entry.note === null && entry.createdAt === approval.approvedAt;
    }
    const consumed = approval.status === "consumed";
    return (
      !reserved &&
      entry.entryType === (consumed ? "consume" : "release") &&
      entry.note === (consumed ? null : approval.status) &&
      entry.createdAt === approval.settledAt &&
      entry.createdAt === approval.updatedAt &&
      entry.createdAt === estimate.updatedAt &&
      entry.createdAt >= approval.approvedAt &&
      (approval.status === "expired"
        ? entry.createdAt >= approval.expiresAt
        : entry.createdAt < approval.expiresAt)
    );
  });
}

function validateReservedApprovalInsideTransaction(
  db: DatabaseSync,
  workspaceId: WorkspaceId,
  approval: CostApproval,
  estimate: CostEstimate,
  nowIso: string,
): BudgetLedgerEntry | null {
  if (approval.status !== "reserved" || approval.expiresAt <= nowIso) return null;
  if (!isStudioCostEstimateBindingCurrent(db, workspaceId, estimate)) return null;
  const rows = db
    .prepare(`SELECT ${BUDGET_LEDGER_ENTRY_COLUMNS}
      FROM budget_ledger_entries WHERE approval_id = ?`)
    .all(approval.id) as unknown as BudgetLedgerEntryRow[];
  try {
    const entries = rows.map(rowToBudgetLedgerEntry);
    return validLedgerLifecycle(estimate, approval, entries) ? (entries[0] ?? null) : null;
  } catch (error) {
    if (error instanceof CostIntegrityError) return null;
    throw error;
  }
}

export function consumeStudioCostApproval(
  db: DatabaseSync,
  input: ConsumeStudioCostApprovalInput,
): SettleStudioCostApprovalResult {
  db.exec("BEGIN IMMEDIATE");
  try {
    const approvalRow = db
      .prepare(
        `SELECT ${COST_APPROVAL_COLUMNS}
         FROM cost_approvals
         WHERE workspace_id = ? AND id = ?`,
      )
      .get(input.workspaceId, input.approvalId) as unknown as CostApprovalRow | undefined;
    if (approvalRow === undefined) {
      db.exec("ROLLBACK");
      return { ok: false, reason: "conflict" };
    }
    const approval = rowToCostApproval(approvalRow);
    if (approval.revision !== input.expectedRevision || approval.status !== "reserved") {
      db.exec("ROLLBACK");
      return { ok: false, reason: "conflict" };
    }
    const estimate = getStudioCostEstimate(db, input.workspaceId, approval.estimateId);
    const reserveEntry =
      estimate === null
        ? null
        : validateReservedApprovalInsideTransaction(
            db,
            input.workspaceId,
            approval,
            estimate,
            input.nowIso,
          );
    if (estimate === null || reserveEntry === null) {
      db.exec("ROLLBACK");
      return { ok: false, reason: "conflict" };
    }
    const month = kstMonthKeyForIso(input.nowIso);
    const monthBounds = month === null ? null : kstMonthBoundsFor(month);
    if (month === null || monthBounds === null) {
      db.exec("ROLLBACK");
      return { ok: false, reason: "conflict" };
    }
    const budget = getStudioBudgetSummary(db, input.workspaceId, input.nowIso);
    const reserveInCurrentMonth =
      reserveEntry.createdAt >= monthBounds.startIso && reserveEntry.createdAt < monthBounds.endIso;
    const committedAfter =
      budget.spentKrw + budget.reservedKrw + (reserveInCurrentMonth ? 0 : approval.amountKrw);
    if (committedAfter > budget.monthlyBudgetKrw) {
      db.exec("ROLLBACK");
      return { ok: false, reason: "budget" };
    }
    const approvalResult = db
      .prepare(
        `UPDATE cost_approvals
         SET status = 'consumed', settled_at = ?, revision = revision + 1, updated_at = ?
         WHERE workspace_id = ? AND id = ? AND revision = ? AND status = 'reserved'`,
      )
      .run(input.nowIso, input.nowIso, input.workspaceId, approval.id, input.expectedRevision);
    if (Number(approvalResult.changes) !== 1) {
      db.exec("ROLLBACK");
      return { ok: false, reason: "conflict" };
    }
    const estimateResult = db
      .prepare(
        `UPDATE cost_estimates
         SET status = 'consumed', revision = revision + 1, updated_at = ?
         WHERE workspace_id = ? AND id = ? AND status = 'approved'`,
      )
      .run(input.nowIso, input.workspaceId, estimate.id);
    if (Number(estimateResult.changes) !== 1) {
      db.exec("ROLLBACK");
      return { ok: false, reason: "conflict" };
    }
    const consumeId = `led_${randomUUID()}`;
    db.prepare(
      `INSERT INTO budget_ledger_entries (
         id, workspace_id, estimate_id, approval_id, job_id, entry_type,
         spend_kind, amount_krw, note, created_at
       ) VALUES (?, ?, ?, ?, ?, 'consume', ?, ?, ?, ?)`,
    ).run(
      consumeId,
      input.workspaceId,
      approval.estimateId,
      approval.id,
      approval.jobId,
      approval.spendKind,
      approval.amountKrw,
      null,
      input.nowIso,
    );
    const storedApproval = getStudioCostApproval(db, input.workspaceId, approval.id);
    const storedEstimate = getStudioCostEstimate(db, input.workspaceId, approval.estimateId);
    const storedEntry = getStudioBudgetLedgerEntry(db, input.workspaceId, consumeId);
    if (storedApproval === null || storedEstimate === null || storedEntry === null) {
      throw new Error(`Consumed cost approval ${approval.id} was not stored`);
    }
    db.exec("COMMIT");
    return {
      ok: true,
      approval: storedApproval,
      estimate: storedEstimate,
      ledgerEntry: storedEntry,
    };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export interface ReleaseStudioCostApprovalInput {
  readonly workspaceId: WorkspaceId;
  readonly approvalId: string;
  readonly expectedRevision: number;
  readonly disposition: CostReleaseDisposition;
  readonly nowIso: string;
}

export function releaseStudioCostApproval(
  db: DatabaseSync,
  input: ReleaseStudioCostApprovalInput,
): SettleStudioCostApprovalResult {
  db.exec("BEGIN IMMEDIATE");
  try {
    const approvalRow = db
      .prepare(
        `SELECT ${COST_APPROVAL_COLUMNS}
         FROM cost_approvals
         WHERE workspace_id = ? AND id = ?`,
      )
      .get(input.workspaceId, input.approvalId) as unknown as CostApprovalRow | undefined;
    if (approvalRow === undefined) {
      db.exec("ROLLBACK");
      return { ok: false, reason: "conflict" };
    }
    const approval = rowToCostApproval(approvalRow);
    if (approval.revision !== input.expectedRevision || approval.status !== "reserved") {
      db.exec("ROLLBACK");
      return { ok: false, reason: "conflict" };
    }
    const estimate = getStudioCostEstimate(db, input.workspaceId, approval.estimateId);
    const reserveEntry =
      estimate === null
        ? null
        : validateReservedApprovalInsideTransaction(
            db,
            input.workspaceId,
            approval,
            estimate,
            input.nowIso,
          );
    if (estimate === null || reserveEntry === null) {
      db.exec("ROLLBACK");
      return { ok: false, reason: "conflict" };
    }
    const approvalResult = db
      .prepare(
        `UPDATE cost_approvals
         SET status = ?, settled_at = ?, revision = revision + 1, updated_at = ?
         WHERE workspace_id = ? AND id = ? AND revision = ? AND status = 'reserved'`,
      )
      .run(
        input.disposition,
        input.nowIso,
        input.nowIso,
        input.workspaceId,
        approval.id,
        input.expectedRevision,
      );
    if (Number(approvalResult.changes) !== 1) {
      db.exec("ROLLBACK");
      return { ok: false, reason: "conflict" };
    }
    const estimateResult = db
      .prepare(
        `UPDATE cost_estimates
         SET status = ?, revision = revision + 1, updated_at = ?
         WHERE workspace_id = ? AND id = ? AND status = 'approved'`,
      )
      .run(input.disposition, input.nowIso, input.workspaceId, estimate.id);
    if (Number(estimateResult.changes) !== 1) {
      db.exec("ROLLBACK");
      return { ok: false, reason: "conflict" };
    }
    const releaseId = `led_${randomUUID()}`;
    db.prepare(
      `INSERT INTO budget_ledger_entries (
         id, workspace_id, estimate_id, approval_id, job_id, entry_type,
         spend_kind, amount_krw, note, created_at
       ) VALUES (?, ?, ?, ?, ?, 'release', ?, ?, ?, ?)`,
    ).run(
      releaseId,
      input.workspaceId,
      approval.estimateId,
      approval.id,
      approval.jobId,
      approval.spendKind,
      approval.amountKrw,
      input.disposition,
      input.nowIso,
    );
    const storedApproval = getStudioCostApproval(db, input.workspaceId, approval.id);
    const storedEstimate = getStudioCostEstimate(db, input.workspaceId, approval.estimateId);
    const storedEntry = getStudioBudgetLedgerEntry(db, input.workspaceId, releaseId);
    if (storedApproval === null || storedEstimate === null || storedEntry === null) {
      throw new Error(`Released cost approval ${approval.id} was not stored`);
    }
    db.exec("COMMIT");
    return {
      ok: true,
      approval: storedApproval,
      estimate: storedEstimate,
      ledgerEntry: storedEntry,
    };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
