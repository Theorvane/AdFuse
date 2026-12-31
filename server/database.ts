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
  computePublishAnalytics,
  type DeliveryFormat,
  isBrandPresetId,
  isBrandTone,
  isBudgetLedgerEntryId,
  isBudgetLedgerEntryType,
  isCanonicalTargetCopy,
  isCostApprovalId,
  isCostApprovalStatus,
  isCostEstimateId,
  isCostEstimateStatus,
  isCostLineItemKind,
  isCostSpendKind,
  isDeliveryFormat,
  isHexColor,
  isKstSlotAligned,
  isMediaAssetKind,
  isPositiveSafeRevision,
  isPublishAttemptId,
  isPublishAttemptStatus,
  isPublishEventId,
  isPublishEventKind,
  isPublishIdempotencyKey,
  isPublishOutcome,
  isPublishReceiptId,
  isPublishReceiptReference,
  isStoryboardSceneRole,
  isStoryChannel,
  isTargetAccount,
  isTargetApprovalId,
  isTargetApprovalStatus,
  isTargetId,
  isTargetRevokeReason,
  isTargetStatus,
  isVideoArtifactId,
  isVideoArtifactKind,
  isVideoArtifactMimeType,
  isVideoJobId,
  isVideoJobStatus,
  isWorkspaceId,
  kstMonthBoundsFor,
  kstMonthKeyForIso,
  kstScheduleFromUtc,
  MAX_VIDEO_ARTIFACT_BYTES,
  type MediaAsset,
  PUBLISH_MAX_ATTEMPTS,
  PUBLISH_MESSAGE_MAX_LENGTH,
  type PublishAnalytics,
  type PublishAttempt,
  type PublishEvent,
  type PublishEventKind,
  type PublishOutcome,
  type PublishReceipt,
  type PublishResolutionOutcome,
  publishAttemptStatusForOutcome,
  publishDefaultOutcomeForChannel,
  type ReviewTarget,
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
  TARGET_CAPTION_MAX_LENGTH,
  TARGET_TITLE_MAX_LENGTH,
  type TargetApproval,
  type TargetInput,
  type TargetRevokeReason,
  type TargetStatus,
  targetBindingSha256,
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
    id: "007_target_review_scheduling_schema",
    sql: `
      CREATE TABLE review_targets (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        job_id TEXT NOT NULL REFERENCES video_render_jobs(id) ON DELETE RESTRICT,
        job_revision INTEGER NOT NULL CHECK (job_revision >= 1),
        draft_id TEXT NOT NULL,
        draft_revision INTEGER NOT NULL CHECK (draft_revision >= 1),
        brand_revision INTEGER NOT NULL CHECK (brand_revision >= 1),
        artifact_id TEXT NOT NULL REFERENCES video_artifacts(id) ON DELETE RESTRICT,
        media_sha256 TEXT NOT NULL CHECK (length(media_sha256) = 64),
        media_byte_size INTEGER NOT NULL CHECK (media_byte_size > 0),
        media_kind TEXT NOT NULL CHECK (
          media_kind IN ('preview-frame', 'video-export', 'fallback-image')
        ),
        media_mime_type TEXT NOT NULL CHECK (
          media_mime_type IN ('image/png', 'video/webm', 'video/mp4')
        ),
        media_filename TEXT NOT NULL,
        format TEXT NOT NULL CHECK (format IN ('9:16', '16:9', '1:1', '4:5')),
        channel TEXT NOT NULL CHECK (channel IN ('youtube', 'instagram', 'tiktok')),
        account TEXT NOT NULL,
        title TEXT NOT NULL,
        caption TEXT NOT NULL,
        scheduled_date TEXT NOT NULL,
        scheduled_time TEXT NOT NULL,
        scheduled_timezone TEXT NOT NULL CHECK (scheduled_timezone = 'Asia/Seoul'),
        scheduled_at TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('draft', 'approved', 'revoked')),
        binding_sha256 TEXT NOT NULL CHECK (length(binding_sha256) = 64),
        approval_id TEXT,
        revision INTEGER NOT NULL CHECK (revision >= 1),
        approved_at TEXT,
        revoked_at TEXT,
        revoked_reason TEXT CHECK (
          revoked_reason IS NULL OR revoked_reason IN ('changed', 'channel-disconnected', 'manual')
        ),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX review_targets_workspace_updated_idx
        ON review_targets (workspace_id, updated_at DESC, id ASC);

      CREATE INDEX review_targets_slot_idx
        ON review_targets (workspace_id, channel, scheduled_at, status);

      CREATE TABLE target_approvals (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        target_id TEXT NOT NULL REFERENCES review_targets(id) ON DELETE RESTRICT,
        target_revision INTEGER NOT NULL CHECK (target_revision >= 1),
        binding_sha256 TEXT NOT NULL CHECK (length(binding_sha256) = 64),
        status TEXT NOT NULL CHECK (status IN ('approved', 'revoked')),
        revoke_reason TEXT CHECK (
          revoke_reason IS NULL OR revoke_reason IN ('changed', 'channel-disconnected', 'manual')
        ),
        approved_at TEXT NOT NULL,
        revoked_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (target_id, target_revision)
      );

      CREATE INDEX target_approvals_workspace_created_idx
        ON target_approvals (workspace_id, created_at DESC, id ASC);
    `,
  },
  {
    id: "008_publish_queue_receipts_analytics_schema",
    sql: `
      CREATE TABLE publish_attempts (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        target_id TEXT NOT NULL REFERENCES review_targets(id) ON DELETE RESTRICT,
        parent_attempt_id TEXT REFERENCES publish_attempts(id) ON DELETE RESTRICT,
        target_revision INTEGER NOT NULL CHECK (target_revision >= 1),
        binding_sha256 TEXT NOT NULL CHECK (length(binding_sha256) = 64),
        channel TEXT NOT NULL CHECK (channel IN ('youtube', 'instagram', 'tiktok')),
        format TEXT NOT NULL CHECK (format IN ('9:16', '16:9', '1:1', '4:5')),
        title TEXT NOT NULL,
        account TEXT NOT NULL,
        idempotency_key TEXT NOT NULL,
        attempt_number INTEGER NOT NULL CHECK (attempt_number BETWEEN 1 AND 3),
        status TEXT NOT NULL CHECK (status IN ('completed', 'failed', 'unknown')),
        simulated_only INTEGER NOT NULL CHECK (simulated_only = 1),
        revision INTEGER NOT NULL CHECK (revision >= 1),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (workspace_id, idempotency_key),
        UNIQUE (target_id, target_revision, attempt_number)
      );

      CREATE INDEX publish_attempts_workspace_created_idx
        ON publish_attempts (workspace_id, created_at DESC, id ASC);

      CREATE INDEX publish_attempts_target_idx
        ON publish_attempts (workspace_id, target_id, target_revision);

      CREATE TABLE publish_receipts (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        attempt_id TEXT NOT NULL UNIQUE REFERENCES publish_attempts(id) ON DELETE RESTRICT,
        target_id TEXT NOT NULL REFERENCES review_targets(id) ON DELETE RESTRICT,
        target_revision INTEGER NOT NULL CHECK (target_revision >= 1),
        binding_sha256 TEXT NOT NULL CHECK (length(binding_sha256) = 64),
        channel TEXT NOT NULL CHECK (channel IN ('youtube', 'instagram', 'tiktok')),
        format TEXT NOT NULL CHECK (format IN ('9:16', '16:9', '1:1', '4:5')),
        title TEXT NOT NULL,
        account TEXT NOT NULL,
        idempotency_key TEXT NOT NULL,
        outcome TEXT NOT NULL CHECK (outcome IN ('uploaded', 'published', 'inbox-draft', 'failed', 'unknown')),
        retryable INTEGER NOT NULL CHECK (retryable IN (0, 1)),
        simulated_only INTEGER NOT NULL CHECK (simulated_only = 1),
        reference TEXT NOT NULL,
        message TEXT NOT NULL,
        reconciled_from_unknown INTEGER NOT NULL CHECK (reconciled_from_unknown IN (0, 1)),
        reconciled_at TEXT,
        reconciliation_idempotency_key TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (workspace_id, idempotency_key),
        UNIQUE (workspace_id, reconciliation_idempotency_key)
      );

      CREATE INDEX publish_receipts_workspace_created_idx
        ON publish_receipts (workspace_id, created_at DESC, id ASC);

      CREATE INDEX publish_receipts_target_idx
        ON publish_receipts (workspace_id, target_id, target_revision);

      CREATE TABLE publish_events (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        attempt_id TEXT NOT NULL REFERENCES publish_attempts(id) ON DELETE RESTRICT,
        target_id TEXT NOT NULL REFERENCES review_targets(id) ON DELETE RESTRICT,
        kind TEXT NOT NULL CHECK (kind IN ('attempt-claimed', 'attempt-retried', 'receipt-recorded', 'receipt-reconciled')),
        outcome TEXT NOT NULL CHECK (outcome IN ('uploaded', 'published', 'inbox-draft', 'failed', 'unknown')),
        message TEXT NOT NULL,
        occurred_at TEXT NOT NULL,
        UNIQUE (attempt_id, kind)
      );

      CREATE INDEX publish_events_workspace_occurred_idx
        ON publish_events (workspace_id, occurred_at DESC, id ASC);
    `,
  },
  {
    id: "009_auth_accounts_schema",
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
  const schemaStatus = targetSchemaStatus(db);
  if (schemaStatus === "damaged") return null;
  if (schemaStatus === "absent") {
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
  try {
    db.exec("BEGIN IMMEDIATE");
  } catch {
    return null;
  }
  try {
    if (targetSchemaStatus(db) !== "valid") {
      db.exec("ROLLBACK");
      return null;
    }
    const data = loadValidatedTargetData(db, update.workspaceId);
    if (!data.ok) {
      db.exec("ROLLBACK");
      return null;
    }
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
    if (Number(result.changes) !== 1) {
      db.exec("ROLLBACK");
      return null;
    }
    if (data.targets.some((target) => target.status === "approved")) {
      if (!revokeDisconnectedTargetsAfterSettings(db, update.workspaceId, data, update.updatedAt)) {
        db.exec("ROLLBACK");
        return null;
      }
    }
    const stored = getStudioWorkspaceSettings(db, update.workspaceId);
    db.exec("COMMIT");
    return stored;
  } catch {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Transaction may already have been rolled back by SQLite.
    }
    return null;
  }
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
  const schemaStatus = targetSchemaStatus(db);
  if (schemaStatus === "damaged") return null;
  if (schemaStatus === "absent") {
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
  try {
    db.exec("BEGIN IMMEDIATE");
  } catch {
    return null;
  }
  try {
    if (targetSchemaStatus(db) !== "valid") {
      db.exec("ROLLBACK");
      return null;
    }
    const data = loadValidatedTargetData(db, reset.workspaceId);
    if (!data.ok) {
      db.exec("ROLLBACK");
      return null;
    }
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
    for (const target of data.targets) {
      if (target.status !== "approved") continue;
      const reason = settingsInput.connections[target.channel] ? "changed" : "channel-disconnected";
      if (!revokeStoredTarget(db, target, reason, reset.updatedAt)) {
        db.exec("ROLLBACK");
        return null;
      }
    }
    const result = {
      brandKit: getStudioBrandKit(db, reset.workspaceId),
      settings: getStudioWorkspaceSettings(db, reset.workspaceId),
    };
    db.exec("COMMIT");
    return result;
  } catch {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Transaction may already have been rolled back by SQLite.
    }
    return null;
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

export function getStudioVideoArtifact(
  db: DatabaseSync,
  workspaceId: WorkspaceId,
  artifactId: string,
): VideoArtifact | null {
  const row = db
    .prepare(
      `SELECT ${VIDEO_ARTIFACT_COLUMNS}
       FROM video_artifacts
       WHERE workspace_id = ? AND id = ?`,
    )
    .get(workspaceId, artifactId) as unknown as VideoArtifactRow | undefined;
  return row === undefined ? null : rowToVideoArtifact(row);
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

/* ---------- Phase 7: target review and scheduling ---------- */

interface TargetRow {
  readonly id: string;
  readonly workspace_id: string;
  readonly job_id: string;
  readonly job_revision: number;
  readonly draft_id: string;
  readonly draft_revision: number;
  readonly brand_revision: number;
  readonly artifact_id: string;
  readonly media_sha256: string;
  readonly media_byte_size: number;
  readonly media_kind: string;
  readonly media_mime_type: string;
  readonly media_filename: string;
  readonly format: string;
  readonly channel: string;
  readonly account: string;
  readonly title: string;
  readonly caption: string;
  readonly scheduled_date: string;
  readonly scheduled_time: string;
  readonly scheduled_timezone: string;
  readonly scheduled_at: string;
  readonly status: string;
  readonly binding_sha256: string;
  readonly approval_id: string | null;
  readonly revision: number;
  readonly approved_at: string | null;
  readonly revoked_at: string | null;
  readonly revoked_reason: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}

interface TargetApprovalRow {
  readonly id: string;
  readonly workspace_id: string;
  readonly target_id: string;
  readonly target_revision: number;
  readonly binding_sha256: string;
  readonly status: string;
  readonly revoke_reason: string | null;
  readonly approved_at: string;
  readonly revoked_at: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}

const TARGET_COLUMNS = `
  id, workspace_id, job_id, job_revision, draft_id, draft_revision, brand_revision,
  artifact_id, media_sha256, media_byte_size, media_kind, media_mime_type, media_filename,
  format, channel, account, title, caption, scheduled_date, scheduled_time,
  scheduled_timezone, scheduled_at, status, binding_sha256, approval_id, revision,
  approved_at, revoked_at, revoked_reason, created_at, updated_at
`;

const TARGET_APPROVAL_COLUMNS = `
  id, workspace_id, target_id, target_revision, binding_sha256, status,
  revoke_reason, approved_at, revoked_at, created_at, updated_at
`;

function isStoredResourceId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 128 &&
    value === value.trim() &&
    !Array.from(value).some((character) => {
      const code = character.charCodeAt(0);
      return code < 32 || code === 127;
    })
  );
}

const REVIEW_TARGET_SCHEMA_COLUMNS = [
  ["id", "TEXT", 0, 1],
  ["workspace_id", "TEXT", 1, 0],
  ["job_id", "TEXT", 1, 0],
  ["job_revision", "INTEGER", 1, 0],
  ["draft_id", "TEXT", 1, 0],
  ["draft_revision", "INTEGER", 1, 0],
  ["brand_revision", "INTEGER", 1, 0],
  ["artifact_id", "TEXT", 1, 0],
  ["media_sha256", "TEXT", 1, 0],
  ["media_byte_size", "INTEGER", 1, 0],
  ["media_kind", "TEXT", 1, 0],
  ["media_mime_type", "TEXT", 1, 0],
  ["media_filename", "TEXT", 1, 0],
  ["format", "TEXT", 1, 0],
  ["channel", "TEXT", 1, 0],
  ["account", "TEXT", 1, 0],
  ["title", "TEXT", 1, 0],
  ["caption", "TEXT", 1, 0],
  ["scheduled_date", "TEXT", 1, 0],
  ["scheduled_time", "TEXT", 1, 0],
  ["scheduled_timezone", "TEXT", 1, 0],
  ["scheduled_at", "TEXT", 1, 0],
  ["status", "TEXT", 1, 0],
  ["binding_sha256", "TEXT", 1, 0],
  ["approval_id", "TEXT", 0, 0],
  ["revision", "INTEGER", 1, 0],
  ["approved_at", "TEXT", 0, 0],
  ["revoked_at", "TEXT", 0, 0],
  ["revoked_reason", "TEXT", 0, 0],
  ["created_at", "TEXT", 1, 0],
  ["updated_at", "TEXT", 1, 0],
] as const;

const TARGET_APPROVAL_SCHEMA_COLUMNS = [
  ["id", "TEXT", 0, 1],
  ["workspace_id", "TEXT", 1, 0],
  ["target_id", "TEXT", 1, 0],
  ["target_revision", "INTEGER", 1, 0],
  ["binding_sha256", "TEXT", 1, 0],
  ["status", "TEXT", 1, 0],
  ["revoke_reason", "TEXT", 0, 0],
  ["approved_at", "TEXT", 1, 0],
  ["revoked_at", "TEXT", 0, 0],
  ["created_at", "TEXT", 1, 0],
  ["updated_at", "TEXT", 1, 0],
] as const;

type TableInfoRow = {
  readonly name?: string;
  readonly type?: string;
  readonly notnull?: number;
  readonly pk?: number;
};

function targetTableColumnsMatch(
  db: DatabaseSync,
  table: string,
  expected: readonly (readonly [string, string, number, number])[],
): boolean {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as unknown as TableInfoRow[];
  if (rows.length !== expected.length) return false;
  for (const [index, row] of rows.entries()) {
    const want = expected[index];
    if (
      want === undefined ||
      row.name !== want[0] ||
      String(row.type ?? "").toUpperCase() !== want[1] ||
      Number(row.notnull ?? 0) !== want[2] ||
      Number(row.pk ?? 0) !== want[3]
    ) {
      return false;
    }
  }
  return true;
}

type ExpectedIndexColumn = { readonly name: string; readonly desc: boolean };

interface ExpectedIndexSpec {
  readonly name: string;
  readonly sql: string;
  readonly unique: boolean;
  readonly partial: boolean;
  readonly columns: readonly ExpectedIndexColumn[];
}

const EXPECTED_REVIEW_TARGETS_TABLE_SQL =
  "CREATE TABLE review_targets ( id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, job_id TEXT NOT NULL REFERENCES video_render_jobs(id) ON DELETE RESTRICT, job_revision INTEGER NOT NULL CHECK (job_revision >= 1), draft_id TEXT NOT NULL, draft_revision INTEGER NOT NULL CHECK (draft_revision >= 1), brand_revision INTEGER NOT NULL CHECK (brand_revision >= 1), artifact_id TEXT NOT NULL REFERENCES video_artifacts(id) ON DELETE RESTRICT, media_sha256 TEXT NOT NULL CHECK (length(media_sha256) = 64), media_byte_size INTEGER NOT NULL CHECK (media_byte_size > 0), media_kind TEXT NOT NULL CHECK ( media_kind IN ('preview-frame', 'video-export', 'fallback-image') ), media_mime_type TEXT NOT NULL CHECK ( media_mime_type IN ('image/png', 'video/webm', 'video/mp4') ), media_filename TEXT NOT NULL, format TEXT NOT NULL CHECK (format IN ('9:16', '16:9', '1:1', '4:5')), channel TEXT NOT NULL CHECK (channel IN ('youtube', 'instagram', 'tiktok')), account TEXT NOT NULL, title TEXT NOT NULL, caption TEXT NOT NULL, scheduled_date TEXT NOT NULL, scheduled_time TEXT NOT NULL, scheduled_timezone TEXT NOT NULL CHECK (scheduled_timezone = 'Asia/Seoul'), scheduled_at TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('draft', 'approved', 'revoked')), binding_sha256 TEXT NOT NULL CHECK (length(binding_sha256) = 64), approval_id TEXT, revision INTEGER NOT NULL CHECK (revision >= 1), approved_at TEXT, revoked_at TEXT, revoked_reason TEXT CHECK ( revoked_reason IS NULL OR revoked_reason IN ('changed', 'channel-disconnected', 'manual') ), created_at TEXT NOT NULL, updated_at TEXT NOT NULL )";

const EXPECTED_TARGET_APPROVALS_TABLE_SQL =
  "CREATE TABLE target_approvals ( id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, target_id TEXT NOT NULL REFERENCES review_targets(id) ON DELETE RESTRICT, target_revision INTEGER NOT NULL CHECK (target_revision >= 1), binding_sha256 TEXT NOT NULL CHECK (length(binding_sha256) = 64), status TEXT NOT NULL CHECK (status IN ('approved', 'revoked')), revoke_reason TEXT CHECK ( revoke_reason IS NULL OR revoke_reason IN ('changed', 'channel-disconnected', 'manual') ), approved_at TEXT NOT NULL, revoked_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE (target_id, target_revision) )";

const EXPECTED_REVIEW_TARGETS_INDEXES: readonly ExpectedIndexSpec[] = [
  {
    name: "review_targets_workspace_updated_idx",
    sql: "CREATE INDEX review_targets_workspace_updated_idx ON review_targets (workspace_id, updated_at DESC, id ASC)",
    unique: false,
    partial: false,
    columns: [
      { name: "workspace_id", desc: false },
      { name: "updated_at", desc: true },
      { name: "id", desc: false },
    ],
  },
  {
    name: "review_targets_slot_idx",
    sql: "CREATE INDEX review_targets_slot_idx ON review_targets (workspace_id, channel, scheduled_at, status)",
    unique: false,
    partial: false,
    columns: [
      { name: "workspace_id", desc: false },
      { name: "channel", desc: false },
      { name: "scheduled_at", desc: false },
      { name: "status", desc: false },
    ],
  },
];

const EXPECTED_TARGET_APPROVAL_INDEXES: readonly ExpectedIndexSpec[] = [
  {
    name: "target_approvals_workspace_created_idx",
    sql: "CREATE INDEX target_approvals_workspace_created_idx ON target_approvals (workspace_id, created_at DESC, id ASC)",
    unique: false,
    partial: false,
    columns: [
      { name: "workspace_id", desc: false },
      { name: "created_at", desc: true },
      { name: "id", desc: false },
    ],
  },
];

function targetTableHasIndex(
  db: DatabaseSync,
  table: string,
  options: {
    readonly name?: string;
    readonly unique?: boolean;
    readonly partial?: boolean;
    readonly columns?: readonly ExpectedIndexColumn[];
  },
): boolean {
  const indexes = db.prepare(`PRAGMA index_list(${table})`).all() as unknown as {
    readonly name?: string;
    readonly unique?: number;
    readonly partial?: number;
  }[];
  for (const index of indexes) {
    if (typeof index.name !== "string") continue;
    if (options.name !== undefined && index.name !== options.name) continue;
    if (options.unique !== undefined && Number(index.unique ?? 0) !== (options.unique ? 1 : 0)) {
      continue;
    }
    if (options.partial !== undefined && Number(index.partial ?? 0) !== (options.partial ? 1 : 0)) {
      continue;
    }
    if (options.columns !== undefined) {
      const expectedColumns = options.columns;
      const info = db.prepare(`PRAGMA index_xinfo(${index.name})`).all() as unknown as {
        readonly seqno?: number;
        readonly name?: string | null;
        readonly desc?: number;
        readonly coll?: string;
        readonly key?: number;
      }[];
      const keyColumns = info
        .filter((column) => Number(column.key ?? 0) === 1)
        .sort((left, right) => Number(left.seqno ?? 0) - Number(right.seqno ?? 0));
      if (
        keyColumns.length !== expectedColumns.length ||
        keyColumns.some(
          (column, position) =>
            column.name !== expectedColumns[position]?.name ||
            Number(column.desc ?? 0) !== (expectedColumns[position]?.desc ? 1 : 0) ||
            String(column.coll ?? "").toUpperCase() !== "BINARY",
        )
      ) {
        continue;
      }
    }
    return true;
  }
  return false;
}

function targetExplicitIndexesMatch(
  db: DatabaseSync,
  table: string,
  expected: readonly ExpectedIndexSpec[],
): boolean {
  const rows = db
    .prepare(
      "SELECT name, sql FROM sqlite_master WHERE type = 'index' AND tbl_name = ? AND sql IS NOT NULL ORDER BY name",
    )
    .all(table) as unknown as { readonly name?: string; readonly sql?: string }[];
  if (rows.length !== expected.length) return false;
  const expectedByName = new Map(expected.map((spec) => [spec.name, spec]));
  for (const row of rows) {
    if (typeof row.name !== "string" || typeof row.sql !== "string") return false;
    const spec = expectedByName.get(row.name);
    if (spec === undefined || normalizedSchemaSql(row.sql) !== normalizedSchemaSql(spec.sql)) {
      return false;
    }
  }
  return expected.every((spec) =>
    targetTableHasIndex(db, table, {
      name: spec.name,
      unique: spec.unique,
      partial: spec.partial,
      columns: spec.columns,
    }),
  );
}

function targetTableForeignKeysMatch(
  db: DatabaseSync,
  table: string,
  expected: readonly {
    readonly from: string;
    readonly table: string;
    readonly to: string;
    readonly onDelete: string;
    readonly onUpdate: string;
  }[],
): boolean {
  const rows = db.prepare(`PRAGMA foreign_key_list(${table})`).all() as unknown as {
    readonly table?: string;
    readonly from?: string;
    readonly to?: string;
    readonly on_delete?: string;
    readonly on_update?: string;
  }[];
  if (rows.length !== expected.length) return false;
  for (const want of expected) {
    const found = rows.some(
      (row) =>
        row.from === want.from &&
        row.table === want.table &&
        row.to === want.to &&
        row.on_delete === want.onDelete &&
        row.on_update === want.onUpdate,
    );
    if (!found) return false;
  }
  return true;
}

function normalizedSchemaSql(sql: string): string {
  return sql.trim().replace(/\s+/g, " ");
}

function reviewTargetsSchemaIsExpected(db: DatabaseSync, sql: string): boolean {
  if (!targetTableColumnsMatch(db, "review_targets", REVIEW_TARGET_SCHEMA_COLUMNS)) {
    return false;
  }
  if (
    !targetTableForeignKeysMatch(db, "review_targets", [
      {
        from: "workspace_id",
        table: "workspaces",
        to: "id",
        onDelete: "CASCADE",
        onUpdate: "NO ACTION",
      },
      {
        from: "job_id",
        table: "video_render_jobs",
        to: "id",
        onDelete: "RESTRICT",
        onUpdate: "NO ACTION",
      },
      {
        from: "artifact_id",
        table: "video_artifacts",
        to: "id",
        onDelete: "RESTRICT",
        onUpdate: "NO ACTION",
      },
    ])
  ) {
    return false;
  }
  if (!targetExplicitIndexesMatch(db, "review_targets", EXPECTED_REVIEW_TARGETS_INDEXES)) {
    return false;
  }
  return normalizedSchemaSql(sql) === EXPECTED_REVIEW_TARGETS_TABLE_SQL;
}

function targetApprovalsSchemaIsExpected(db: DatabaseSync, sql: string): boolean {
  if (!targetTableColumnsMatch(db, "target_approvals", TARGET_APPROVAL_SCHEMA_COLUMNS)) {
    return false;
  }
  if (
    !targetTableForeignKeysMatch(db, "target_approvals", [
      {
        from: "workspace_id",
        table: "workspaces",
        to: "id",
        onDelete: "CASCADE",
        onUpdate: "NO ACTION",
      },
      {
        from: "target_id",
        table: "review_targets",
        to: "id",
        onDelete: "RESTRICT",
        onUpdate: "NO ACTION",
      },
    ])
  ) {
    return false;
  }
  if (
    !targetExplicitIndexesMatch(db, "target_approvals", EXPECTED_TARGET_APPROVAL_INDEXES) ||
    !targetTableHasIndex(db, "target_approvals", {
      unique: true,
      partial: false,
      columns: [
        { name: "target_id", desc: false },
        { name: "target_revision", desc: false },
      ],
    })
  ) {
    return false;
  }
  return normalizedSchemaSql(sql) === EXPECTED_TARGET_APPROVALS_TABLE_SQL;
}

type TargetSchemaStatus = "absent" | "valid" | "damaged";

function targetSchemaStatus(db: DatabaseSync): TargetSchemaStatus {
  try {
    const migrationTableExists =
      db
        .prepare(
          "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'",
        )
        .get() !== undefined;
    const migration007Applied =
      migrationTableExists &&
      db
        .prepare("SELECT 1 AS present FROM schema_migrations WHERE id = ?")
        .get("007_target_review_scheduling_schema") !== undefined;
    const reviewTargets = db
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'review_targets'")
      .get() as unknown as { readonly sql?: string } | undefined;
    const targetApprovals = db
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'target_approvals'")
      .get() as unknown as { readonly sql?: string } | undefined;
    if (!migration007Applied) {
      return reviewTargets === undefined && targetApprovals === undefined ? "absent" : "damaged";
    }
    if (
      reviewTargets === undefined ||
      targetApprovals === undefined ||
      typeof reviewTargets.sql !== "string" ||
      typeof targetApprovals.sql !== "string"
    ) {
      return "damaged";
    }
    if (
      !reviewTargetsSchemaIsExpected(db, reviewTargets.sql) ||
      !targetApprovalsSchemaIsExpected(db, targetApprovals.sql)
    ) {
      return "damaged";
    }
    return "valid";
  } catch {
    return "damaged";
  }
}

function rowToReviewTarget(row: TargetRow): ReviewTarget | null {
  if (
    !isTargetId(row.id) ||
    !isWorkspaceId(row.workspace_id) ||
    !isVideoJobId(row.job_id) ||
    !isPositiveSafeRevision(row.job_revision) ||
    !isStoredResourceId(row.draft_id) ||
    !isPositiveSafeRevision(row.draft_revision) ||
    !isPositiveSafeRevision(row.brand_revision) ||
    !isVideoArtifactId(row.artifact_id) ||
    typeof row.media_sha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(row.media_sha256) ||
    !Number.isSafeInteger(row.media_byte_size) ||
    row.media_byte_size <= 0 ||
    !isVideoArtifactKind(row.media_kind) ||
    !isVideoArtifactMimeType(row.media_mime_type) ||
    !isCanonicalTargetCopy(row.media_filename, 160) ||
    !isDeliveryFormat(row.format) ||
    !isStoryChannel(row.channel) ||
    !isTargetAccount(row.account) ||
    !isCanonicalTargetCopy(row.title, TARGET_TITLE_MAX_LENGTH) ||
    !isCanonicalTargetCopy(row.caption, TARGET_CAPTION_MAX_LENGTH) ||
    !isTargetStatus(row.status) ||
    typeof row.binding_sha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(row.binding_sha256) ||
    !isPositiveSafeRevision(row.revision) ||
    !isCanonicalIsoTimestamp(row.created_at) ||
    !isCanonicalIsoTimestamp(row.updated_at) ||
    (row.approval_id !== null && !isTargetApprovalId(row.approval_id)) ||
    (row.approved_at !== null && !isCanonicalIsoTimestamp(row.approved_at)) ||
    (row.revoked_at !== null && !isCanonicalIsoTimestamp(row.revoked_at)) ||
    (row.revoked_reason !== null && !isTargetRevokeReason(row.revoked_reason))
  ) {
    return null;
  }
  if (
    !isCanonicalTargetCopy(row.scheduled_date, 10) ||
    !isCanonicalTargetCopy(row.scheduled_time, 5) ||
    row.scheduled_timezone !== "Asia/Seoul" ||
    !isCanonicalIsoTimestamp(row.scheduled_at)
  ) {
    return null;
  }
  if (!isValidArtifactFilenameFor(row.media_filename, row.media_kind, row.media_mime_type)) {
    return null;
  }
  const schedule = kstScheduleFromUtc(row.scheduled_at);
  if (
    schedule === null ||
    schedule.scheduledDate !== row.scheduled_date ||
    schedule.scheduledTime !== row.scheduled_time ||
    !isKstSlotAligned(row.scheduled_time, 15)
  ) {
    return null;
  }
  if (Date.parse(row.updated_at) < Date.parse(row.created_at)) return null;
  if (row.media_filename !== row.media_filename.trim() || row.media_filename.length === 0)
    return null;
  if (!isStoredResourceId(row.draft_id)) return null;
  const target: ReviewTarget = {
    id: row.id,
    workspaceId: row.workspace_id,
    jobId: row.job_id,
    jobRevision: row.job_revision,
    draftId: row.draft_id,
    draftRevision: row.draft_revision,
    brandRevision: row.brand_revision,
    artifactId: row.artifact_id,
    mediaSha256: row.media_sha256,
    mediaByteSize: row.media_byte_size,
    mediaKind: row.media_kind,
    mediaMimeType: row.media_mime_type,
    mediaFilename: row.media_filename,
    format: row.format,
    channel: row.channel,
    account: row.account,
    title: row.title,
    caption: row.caption,
    scheduledDate: row.scheduled_date,
    scheduledTime: row.scheduled_time,
    scheduledTimezone: "Asia/Seoul",
    scheduledAt: row.scheduled_at,
    status: row.status,
    bindingSha256: row.binding_sha256,
    approvalId: row.approval_id,
    revision: row.revision,
    approvedAt: row.approved_at,
    revokedAt: row.revoked_at,
    revokedReason: row.revoked_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  if (targetBindingSha256(target) !== target.bindingSha256) return null;
  if (target.status === "draft") {
    if (
      target.approvalId !== null ||
      target.approvedAt !== null ||
      target.revokedAt !== null ||
      target.revokedReason !== null
    ) {
      return null;
    }
  } else if (target.status === "approved") {
    if (
      target.approvalId === null ||
      target.approvedAt === null ||
      target.revokedAt !== null ||
      target.revokedReason !== null ||
      target.updatedAt !== target.approvedAt ||
      target.revision < 2
    ) {
      return null;
    }
  } else if (target.approvalId === null) {
    if (
      target.approvedAt !== null ||
      target.revokedAt === null ||
      target.revokedReason === null ||
      target.updatedAt !== target.revokedAt ||
      target.revision < 2 ||
      Date.parse(target.revokedAt) < Date.parse(target.createdAt)
    ) {
      return null;
    }
  } else if (
    target.approvedAt === null ||
    target.revokedAt === null ||
    target.revokedReason === null ||
    target.revision < 3
  ) {
    return null;
  }
  return target;
}

function rowToTargetApproval(row: TargetApprovalRow): TargetApproval | null {
  if (
    !isTargetApprovalId(row.id) ||
    !isWorkspaceId(row.workspace_id) ||
    !isTargetId(row.target_id) ||
    !isPositiveSafeRevision(row.target_revision) ||
    row.target_revision < 2 ||
    typeof row.binding_sha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(row.binding_sha256) ||
    !isTargetApprovalStatus(row.status) ||
    (row.revoke_reason !== null && !isTargetRevokeReason(row.revoke_reason)) ||
    !isCanonicalIsoTimestamp(row.approved_at) ||
    !isCanonicalIsoTimestamp(row.created_at) ||
    !isCanonicalIsoTimestamp(row.updated_at) ||
    (row.revoked_at !== null && !isCanonicalIsoTimestamp(row.revoked_at))
  ) {
    return null;
  }
  if (row.created_at !== row.approved_at) return null;
  if (row.status === "approved") {
    if (
      row.revoked_at !== null ||
      row.revoke_reason !== null ||
      row.updated_at !== row.approved_at
    ) {
      return null;
    }
  } else if (
    row.revoked_at === null ||
    row.revoke_reason === null ||
    row.updated_at !== row.revoked_at ||
    Date.parse(row.revoked_at) < Date.parse(row.approved_at)
  ) {
    return null;
  }
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    targetId: row.target_id,
    targetRevision: row.target_revision,
    bindingSha256: row.binding_sha256,
    status: row.status,
    revokeReason: row.revoke_reason,
    approvedAt: row.approved_at,
    revokedAt: row.revoked_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function artifactBlobIntegrityOk(
  db: DatabaseSync,
  workspaceId: WorkspaceId,
  artifact: VideoArtifact,
): boolean {
  const row = db
    .prepare(
      "SELECT byte_size, bytes FROM video_artifact_blobs WHERE workspace_id = ? AND sha256 = ?",
    )
    .get(workspaceId, artifact.sha256) as unknown as
    | { readonly byte_size?: number; readonly bytes?: Uint8Array }
    | undefined;
  if (row === undefined || !(row.bytes instanceof Uint8Array)) return false;
  if (!Number.isSafeInteger(row.byte_size) || Number(row.byte_size) !== row.bytes.byteLength) {
    return false;
  }
  if (row.bytes.byteLength !== artifact.byteSize) return false;
  const digest = createHash("sha256").update(row.bytes).digest("hex");
  return digest === artifact.sha256;
}

type ValidatedTargetData =
  | {
      readonly ok: true;
      readonly targets: ReviewTarget[];
      readonly approvals: TargetApproval[];
      readonly targetsById: Map<string, ReviewTarget>;
      readonly approvalsById: Map<string, TargetApproval>;
    }
  | { readonly ok: false; readonly code: "conflict"; readonly message: string };

function loadValidatedTargetData(db: DatabaseSync, workspaceId: WorkspaceId): ValidatedTargetData {
  try {
    if (targetSchemaStatus(db) !== "valid") {
      return {
        ok: false,
        code: "conflict",
        message:
          "Target review schema failed integrity validation for the target workspace. Reload and try again.",
      };
    }
    const targetRows = db
      .prepare(
        `SELECT ${TARGET_COLUMNS} FROM review_targets WHERE workspace_id = ? ORDER BY created_at DESC, id ASC`,
      )
      .all(workspaceId) as unknown as TargetRow[];
    const approvalRows = db
      .prepare(
        `SELECT ${TARGET_APPROVAL_COLUMNS} FROM target_approvals WHERE workspace_id = ? ORDER BY created_at DESC, id ASC`,
      )
      .all(workspaceId) as unknown as TargetApprovalRow[];
    const targets: ReviewTarget[] = [];
    const targetsById = new Map<string, ReviewTarget>();
    for (const row of targetRows) {
      const target = rowToReviewTarget(row);
      if (target === null || target.workspaceId !== workspaceId) {
        return {
          ok: false,
          code: "conflict",
          message: "Stored target row failed integrity validation for the target workspace.",
        };
      }
      if (targetsById.has(target.id)) {
        return {
          ok: false,
          code: "conflict",
          message: "Duplicate stored target identifier in the target workspace.",
        };
      }
      targets.push(target);
      targetsById.set(target.id, target);
    }
    const approvals: TargetApproval[] = [];
    const approvalsById = new Map<string, TargetApproval>();
    for (const row of approvalRows) {
      const approval = rowToTargetApproval(row);
      if (
        approval === null ||
        approval.workspaceId !== workspaceId ||
        approvalsById.has(approval.id)
      ) {
        return {
          ok: false,
          code: "conflict",
          message: "Stored target approval failed integrity validation for the target workspace.",
        };
      }
      approvals.push(approval);
      approvalsById.set(approval.id, approval);
    }
    const approvalRevisionsByTarget = new Map<string, number[]>();
    for (const approval of approvals) {
      const target = targetsById.get(approval.targetId);
      if (target === undefined) {
        return {
          ok: false,
          code: "conflict",
          message: "Stored target approval references a missing target in the target workspace.",
        };
      }
      if (approval.targetRevision > target.revision) {
        return {
          ok: false,
          code: "conflict",
          message: "Stored target approval revision exceeds its target revision.",
        };
      }
      if (approval.status === "approved") {
        if (
          target.status !== "approved" ||
          target.approvalId !== approval.id ||
          approval.targetRevision !== target.revision ||
          approval.bindingSha256 !== target.bindingSha256
        ) {
          return {
            ok: false,
            code: "conflict",
            message: "Stored approved target approval is not bound to the active approved target.",
          };
        }
      } else if (approval.targetRevision >= target.revision) {
        return {
          ok: false,
          code: "conflict",
          message: "Stored revoked target approval revision must predate the target revision.",
        };
      }
      const revisions = approvalRevisionsByTarget.get(approval.targetId) ?? [];
      revisions.push(approval.targetRevision);
      approvalRevisionsByTarget.set(approval.targetId, revisions);
    }
    for (const revisions of approvalRevisionsByTarget.values()) {
      const sorted = [...revisions].sort((left, right) => left - right);
      for (let index = 1; index < sorted.length; index += 1) {
        if ((sorted[index] ?? 0) - (sorted[index - 1] ?? 0) < 2) {
          return {
            ok: false,
            code: "conflict",
            message:
              "Stored target approval revisions require an intervening revocation or edit revision between approvals.",
          };
        }
      }
    }
    for (const target of targets) {
      const approval =
        target.approvalId === null ? undefined : approvalsById.get(target.approvalId);
      if (target.approvalId !== null && approval === undefined) {
        return {
          ok: false,
          code: "conflict",
          message: "Stored target references a missing approval record in the target workspace.",
        };
      }
      if (target.status === "approved") {
        if (
          approval === undefined ||
          approval.status !== "approved" ||
          approval.targetId !== target.id ||
          approval.targetRevision !== target.revision ||
          approval.bindingSha256 !== target.bindingSha256 ||
          approval.approvedAt !== target.approvedAt
        ) {
          return {
            ok: false,
            code: "conflict",
            message: "Stored approved target binding does not match its approval record.",
          };
        }
      } else if (target.status === "revoked" && target.approvalId !== null) {
        if (
          approval === undefined ||
          approval.status !== "revoked" ||
          approval.targetId !== target.id ||
          approval.approvedAt !== target.approvedAt ||
          approval.revokedAt !== target.revokedAt ||
          approval.revokeReason !== target.revokedReason
        ) {
          return {
            ok: false,
            code: "conflict",
            message: "Stored revoked target does not match its revoked approval record.",
          };
        }
      }
      const job = getStudioVideoRenderJob(db, workspaceId, target.jobId);
      const draft = getStudioStoryboardDraft(db, workspaceId, target.draftId);
      const brandKit = getStudioBrandKit(db, workspaceId);
      const artifact = getStudioVideoArtifact(db, workspaceId, target.artifactId);
      if (
        job === null ||
        job.workspaceId !== workspaceId ||
        job.draftId !== target.draftId ||
        job.draftRevision !== target.draftRevision ||
        job.brandRevision !== target.brandRevision ||
        job.format !== target.format ||
        job.channel !== target.channel ||
        job.revision < target.jobRevision
      ) {
        return {
          ok: false,
          code: "conflict",
          message:
            "Stored target snapshot no longer matches its render job in the target workspace.",
        };
      }
      if (
        draft === null ||
        draft.workspaceId !== workspaceId ||
        draft.revision < target.draftRevision
      ) {
        return {
          ok: false,
          code: "conflict",
          message: "Stored target snapshot references an invalid storyboard draft revision.",
        };
      }
      if (brandKit.workspaceId !== workspaceId || brandKit.revision < target.brandRevision) {
        return {
          ok: false,
          code: "conflict",
          message: "Stored target snapshot references an invalid brand revision.",
        };
      }
      if (
        artifact === null ||
        artifact.workspaceId !== workspaceId ||
        artifact.jobId !== target.jobId ||
        artifact.draftId !== target.draftId ||
        artifact.draftRevision !== target.draftRevision ||
        artifact.brandRevision !== target.brandRevision ||
        artifact.sha256 !== target.mediaSha256 ||
        artifact.byteSize !== target.mediaByteSize ||
        artifact.kind !== target.mediaKind ||
        artifact.mimeType !== target.mediaMimeType ||
        artifact.filename !== target.mediaFilename ||
        !artifactBlobIntegrityOk(db, workspaceId, artifact)
      ) {
        return {
          ok: false,
          code: "conflict",
          message:
            "Stored target media snapshot no longer matches its artifact bytes in the target workspace.",
        };
      }
    }
    return {
      ok: true,
      targets,
      approvals,
      targetsById,
      approvalsById,
    };
  } catch {
    return {
      ok: false,
      code: "conflict",
      message: "Stored target rows could not be validated for the target workspace.",
    };
  }
}

function revokeStoredTarget(
  db: DatabaseSync,
  target: ReviewTarget,
  reason: TargetRevokeReason,
  nowIso: string,
): boolean {
  const approval = target.approvalId;
  if (approval !== null) {
    const approvalResult = db
      .prepare(
        `UPDATE target_approvals
         SET status = 'revoked', revoke_reason = ?, revoked_at = ?, updated_at = ?
         WHERE workspace_id = ? AND id = ? AND status = 'approved'`,
      )
      .run(reason, nowIso, nowIso, target.workspaceId, approval);
    if (Number(approvalResult.changes) !== 1) return false;
  } else if (target.status !== "draft") {
    return false;
  }
  const targetResult = db
    .prepare(
      `UPDATE review_targets
       SET status = 'revoked', revoked_reason = ?, revoked_at = ?,
           revision = revision + 1, updated_at = ?
       WHERE workspace_id = ? AND id = ? AND status = ? AND revision = ?`,
    )
    .run(reason, nowIso, nowIso, target.workspaceId, target.id, target.status, target.revision);
  if (Number(targetResult.changes) !== 1) return false;
  return true;
}

function targetSnapshotStale(
  db: DatabaseSync,
  workspaceId: WorkspaceId,
  target: ReviewTarget,
): boolean {
  const job = getStudioVideoRenderJob(db, workspaceId, target.jobId);
  if (job === null || job.revision !== target.jobRevision) return true;
  const draft = getStudioStoryboardDraft(db, workspaceId, target.draftId);
  if (draft === null || draft.revision !== target.draftRevision) return true;
  const brandKit = getStudioBrandKit(db, workspaceId);
  if (brandKit.revision !== target.brandRevision) return true;
  const artifact = getStudioVideoArtifact(db, workspaceId, target.artifactId);
  return (
    artifact === null ||
    artifact.workspaceId !== workspaceId ||
    artifact.jobId !== target.jobId ||
    artifact.draftId !== target.draftId ||
    artifact.draftRevision !== target.draftRevision ||
    artifact.brandRevision !== target.brandRevision ||
    artifact.sha256 !== target.mediaSha256 ||
    artifact.byteSize !== target.mediaByteSize ||
    artifact.kind !== target.mediaKind ||
    artifact.mimeType !== target.mediaMimeType ||
    artifact.filename !== target.mediaFilename ||
    !artifactBlobIntegrityOk(db, workspaceId, artifact)
  );
}

function targetCurrentSnapshotReason(
  db: DatabaseSync,
  workspaceId: WorkspaceId,
  target: ReviewTarget,
): TargetRevokeReason | null {
  const settings = getStudioWorkspaceSettings(db, workspaceId);
  if (!settings.connections[target.channel]) return "channel-disconnected";
  return targetSnapshotStale(db, workspaceId, target) ? "changed" : null;
}

function applyStaleTargetRevocations(
  db: DatabaseSync,
  data: Extract<ValidatedTargetData, { readonly ok: true }>,
  nowIso: string,
): boolean {
  for (const target of data.targets) {
    if (target.status === "draft") {
      if (!targetSnapshotStale(db, target.workspaceId, target)) continue;
      if (!revokeStoredTarget(db, target, "changed", nowIso)) return false;
      continue;
    }
    if (target.status !== "approved") continue;
    const reason = targetCurrentSnapshotReason(db, target.workspaceId, target);
    if (reason === null) continue;
    if (!revokeStoredTarget(db, target, reason, nowIso)) return false;
  }
  return true;
}

function revokeDisconnectedTargetsAfterSettings(
  db: DatabaseSync,
  workspaceId: WorkspaceId,
  data: Extract<ValidatedTargetData, { readonly ok: true }>,
  nowIso: string,
): boolean {
  const settings = getStudioWorkspaceSettings(db, workspaceId);
  for (const target of data.targets) {
    if (target.status !== "approved") continue;
    if (settings.connections[target.channel]) continue;
    if (!revokeStoredTarget(db, target, "channel-disconnected", nowIso)) return false;
  }
  return true;
}

function reloadValidatedTargetData(
  db: DatabaseSync,
  workspaceId: WorkspaceId,
): Extract<ValidatedTargetData, { readonly ok: true }> | null {
  const next = loadValidatedTargetData(db, workspaceId);
  return next.ok ? next : null;
}

export type StudioTargetStudioResult =
  | { readonly ok: true; readonly targets: ReviewTarget[]; readonly approvals: TargetApproval[] }
  | {
      readonly ok: false;
      readonly code: "invalid" | "conflict";
      readonly message: string;
      readonly issues?: readonly string[];
    };

export type StudioTargetMutationResult =
  | {
      readonly ok: true;
      readonly target: ReviewTarget;
      readonly approval: TargetApproval | null;
      readonly targets: ReviewTarget[];
      readonly approvals: TargetApproval[];
    }
  | {
      readonly ok: false;
      readonly code: "invalid" | "conflict";
      readonly message: string;
      readonly issues?: readonly string[];
    };

function targetFailure(
  message: string,
  code: "invalid" | "conflict" = "conflict",
): { readonly ok: false; readonly code: "invalid" | "conflict"; readonly message: string } {
  return { ok: false, code, message };
}

export function getStudioTargetStudioData(
  db: DatabaseSync,
  workspaceId: WorkspaceId,
  nowIso: string,
): StudioTargetStudioResult {
  try {
    db.exec("BEGIN IMMEDIATE");
  } catch {
    return targetFailure("Local Studio target state is busy. Reload and try again.");
  }
  try {
    const initial = loadValidatedTargetData(db, workspaceId);
    if (!initial.ok) {
      db.exec("ROLLBACK");
      return targetFailure(initial.message);
    }
    if (!applyStaleTargetRevocations(db, initial, nowIso)) {
      db.exec("ROLLBACK");
      return targetFailure("Stored target state could not be reconciled for the target workspace.");
    }
    const finalData = reloadValidatedTargetData(db, workspaceId);
    if (finalData === null) {
      db.exec("ROLLBACK");
      return targetFailure("Stored target state could not be validated for the target workspace.");
    }
    db.exec("COMMIT");
    return { ok: true, targets: finalData.targets, approvals: finalData.approvals };
  } catch {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Transaction may already have been rolled back by SQLite.
    }
    return targetFailure("Local Studio target state could not be read. Reload and try again.");
  }
}

function validateTargetSemantics(
  db: DatabaseSync,
  workspaceId: WorkspaceId,
  snapshot: {
    readonly jobId: string;
    readonly expectedJobRevision: number;
    readonly expectedDraftRevision: number;
    readonly expectedBrandRevision: number;
  },
  input: TargetInput,
  scheduled: {
    readonly scheduledDate: string;
    readonly scheduledTime: string;
    readonly scheduledAt: string;
  },
  excludeTargetId: string | null,
  nowIso: string,
  updateMode = false,
):
  | {
      readonly ok: true;
      readonly job: VideoRenderJob;
      readonly artifact: VideoArtifact;
      readonly settings: WorkspaceSettings;
    }
  | {
      readonly ok: false;
      readonly code: "invalid" | "conflict";
      readonly message: string;
      readonly issues?: readonly string[];
    } {
  const job = getStudioVideoRenderJob(db, workspaceId, snapshot.jobId);
  if (
    job === null ||
    (updateMode
      ? job.revision < snapshot.expectedJobRevision
      : job.revision !== snapshot.expectedJobRevision)
  ) {
    return targetFailure(
      "Video render job was not found in the target workspace or has a stale revision. Reload and try again.",
    );
  }
  const draft = getStudioStoryboardDraft(db, workspaceId, job.draftId);
  if (
    draft === null ||
    job.draftRevision !== snapshot.expectedDraftRevision ||
    draft.revision !== snapshot.expectedDraftRevision
  ) {
    return targetFailure(
      "Storyboard draft was not found in the target workspace or has a stale revision. Create a fresh render and target after storyboard changes.",
    );
  }
  const brandKit = getStudioBrandKit(db, workspaceId);
  if (
    job.brandRevision !== snapshot.expectedBrandRevision ||
    brandKit.revision !== snapshot.expectedBrandRevision
  ) {
    return targetFailure(
      "Brand kit revision is stale for the target workspace. Create a fresh render and target after brand changes.",
    );
  }
  const artifact = getStudioVideoArtifact(db, workspaceId, input.artifactId);
  if (
    artifact === null ||
    artifact.workspaceId !== workspaceId ||
    artifact.jobId !== job.id ||
    artifact.draftId !== job.draftId ||
    artifact.draftRevision !== job.draftRevision ||
    artifact.brandRevision !== job.brandRevision ||
    !artifactBlobIntegrityOk(db, workspaceId, artifact)
  ) {
    return targetFailure(
      "Media artifact was not found or failed byte integrity validation for the selected render job in the target workspace. Reload and try again.",
    );
  }
  const formatIssues: string[] = [];
  if (input.format !== job.format) {
    formatIssues.push("format must match the selected render job format.");
  }
  if (input.channel !== job.channel) {
    formatIssues.push("channel must match the selected render job channel.");
  }
  if (formatIssues.length > 0) {
    return {
      ok: false,
      code: "invalid",
      message: "Target format or channel is invalid for the selected render job.",
      issues: formatIssues,
    };
  }
  const settings = getStudioWorkspaceSettings(db, workspaceId);
  if (!settings.connections[input.channel]) {
    return targetFailure(
      "The selected channel is disconnected in workspace settings. Reconnect it before saving or approving a target.",
    );
  }
  if (!isKstSlotAligned(scheduled.scheduledTime, settings.scheduleSlotMinutes)) {
    return {
      ok: false,
      code: "invalid",
      message: "Scheduled KST time is not aligned with the workspace slot interval.",
      issues: [
        `scheduledTime must align to ${settings.scheduleSlotMinutes}-minute slots in Asia/Seoul.`,
      ],
    };
  }
  if (Date.parse(scheduled.scheduledAt) <= Date.parse(nowIso)) {
    return {
      ok: false,
      code: "invalid",
      message: "Scheduled slot must be in the future in Asia/Seoul.",
      issues: ["scheduledDate and scheduledTime must resolve to a future KST slot."],
    };
  }
  const conflictRow = db
    .prepare(
      `SELECT id FROM review_targets
       WHERE workspace_id = ? AND channel = ? AND scheduled_at = ?
         AND status IN ('draft', 'approved') AND (? IS NULL OR id != ?)
       LIMIT 1`,
    )
    .get(
      workspaceId,
      input.channel,
      scheduled.scheduledAt,
      excludeTargetId,
      excludeTargetId,
    ) as unknown as { readonly id?: string } | undefined;
  if (conflictRow !== undefined) {
    return targetFailure(
      "Another draft or approved target already occupies this channel KST slot in the target workspace. Choose another available slot.",
    );
  }
  return { ok: true, job, artifact, settings };
}

export interface CreateStudioTargetInput {
  readonly workspaceId: WorkspaceId;
  readonly jobId: string;
  readonly expectedJobRevision: number;
  readonly expectedDraftRevision: number;
  readonly expectedBrandRevision: number;
  readonly input: TargetInput;
  readonly scheduledDate: string;
  readonly scheduledTime: string;
  readonly scheduledAt: string;
  readonly nowIso: string;
}

export function createStudioTarget(
  db: DatabaseSync,
  create: CreateStudioTargetInput,
): StudioTargetMutationResult {
  try {
    db.exec("BEGIN IMMEDIATE");
  } catch {
    return targetFailure("Local Studio target state is busy. Reload and try again.");
  }
  try {
    const initial = loadValidatedTargetData(db, create.workspaceId);
    if (!initial.ok) {
      db.exec("ROLLBACK");
      return targetFailure(initial.message);
    }
    if (!applyStaleTargetRevocations(db, initial, create.nowIso)) {
      db.exec("ROLLBACK");
      return targetFailure("Stored target state could not be reconciled for the target workspace.");
    }
    const validated = validateTargetSemantics(
      db,
      create.workspaceId,
      {
        jobId: create.jobId,
        expectedJobRevision: create.expectedJobRevision,
        expectedDraftRevision: create.expectedDraftRevision,
        expectedBrandRevision: create.expectedBrandRevision,
      },
      create.input,
      {
        scheduledDate: create.scheduledDate,
        scheduledTime: create.scheduledTime,
        scheduledAt: create.scheduledAt,
      },
      null,
      create.nowIso,
    );
    if (!validated.ok) {
      db.exec("ROLLBACK");
      return validated;
    }
    const targetFields = {
      id: `tgt_${randomUUID()}`,
      workspaceId: create.workspaceId,
      jobId: validated.job.id,
      jobRevision: validated.job.revision,
      draftId: validated.job.draftId,
      draftRevision: validated.job.draftRevision,
      brandRevision: validated.job.brandRevision,
      artifactId: validated.artifact.id,
      mediaSha256: validated.artifact.sha256,
      mediaByteSize: validated.artifact.byteSize,
      mediaKind: validated.artifact.kind,
      mediaMimeType: validated.artifact.mimeType,
      mediaFilename: validated.artifact.filename,
      format: validated.job.format,
      channel: validated.job.channel,
      account: create.input.account,
      title: create.input.title,
      caption: create.input.caption,
      scheduledDate: create.scheduledDate,
      scheduledTime: create.scheduledTime,
      scheduledTimezone: "Asia/Seoul" as const,
      scheduledAt: create.scheduledAt,
    };
    const target: ReviewTarget = {
      ...targetFields,
      status: "draft",
      bindingSha256: targetBindingSha256(targetFields),
      approvalId: null,
      revision: 1,
      approvedAt: null,
      revokedAt: null,
      revokedReason: null,
      createdAt: create.nowIso,
      updatedAt: create.nowIso,
    };
    db.prepare(
      `INSERT INTO review_targets (
         id, workspace_id, job_id, job_revision, draft_id, draft_revision, brand_revision,
         artifact_id, media_sha256, media_byte_size, media_kind, media_mime_type, media_filename,
         format, channel, account, title, caption, scheduled_date, scheduled_time,
         scheduled_timezone, scheduled_at, status, binding_sha256, approval_id, revision,
         approved_at, revoked_at, revoked_reason, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      target.id,
      target.workspaceId,
      target.jobId,
      target.jobRevision,
      target.draftId,
      target.draftRevision,
      target.brandRevision,
      target.artifactId,
      target.mediaSha256,
      target.mediaByteSize,
      target.mediaKind,
      target.mediaMimeType,
      target.mediaFilename,
      target.format,
      target.channel,
      target.account,
      target.title,
      target.caption,
      target.scheduledDate,
      target.scheduledTime,
      target.scheduledTimezone,
      target.scheduledAt,
      target.status,
      target.bindingSha256,
      target.approvalId,
      target.revision,
      target.approvedAt,
      target.revokedAt,
      target.revokedReason,
      target.createdAt,
      target.updatedAt,
    );
    const finalData = reloadValidatedTargetData(db, create.workspaceId);
    if (finalData === null) {
      db.exec("ROLLBACK");
      return targetFailure("Stored target state could not be validated for the target workspace.");
    }
    const stored = finalData.targetsById.get(target.id);
    if (stored === undefined) {
      db.exec("ROLLBACK");
      return targetFailure("Target creation could not be persisted for the target workspace.");
    }
    db.exec("COMMIT");
    return {
      ok: true,
      target: stored,
      approval: null,
      targets: finalData.targets,
      approvals: finalData.approvals,
    };
  } catch {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Transaction may already have been rolled back by SQLite.
    }
    return targetFailure(
      "Target creation conflicted with concurrent or damaged workspace state. Reload and try again.",
    );
  }
}

export interface UpdateStudioTargetInput {
  readonly workspaceId: WorkspaceId;
  readonly targetId: string;
  readonly expectedRevision: number;
  readonly input: TargetInput;
  readonly scheduledDate: string;
  readonly scheduledTime: string;
  readonly scheduledAt: string;
  readonly nowIso: string;
}

export function updateStudioTarget(
  db: DatabaseSync,
  update: UpdateStudioTargetInput,
): StudioTargetMutationResult {
  try {
    db.exec("BEGIN IMMEDIATE");
  } catch {
    return targetFailure("Local Studio target state is busy. Reload and try again.");
  }
  try {
    const initial = loadValidatedTargetData(db, update.workspaceId);
    if (!initial.ok) {
      db.exec("ROLLBACK");
      return targetFailure(initial.message);
    }
    const initialTarget = initial.targetsById.get(update.targetId);
    if (!applyStaleTargetRevocations(db, initial, update.nowIso)) {
      db.exec("ROLLBACK");
      return targetFailure("Stored target state could not be reconciled for the target workspace.");
    }
    const data = reloadValidatedTargetData(db, update.workspaceId);
    if (data === null) {
      db.exec("ROLLBACK");
      return targetFailure("Stored target state could not be validated for the target workspace.");
    }
    const existing = data.targetsById.get(update.targetId);
    const autoReleasedStaleDraft =
      initialTarget !== undefined &&
      initialTarget.status === "draft" &&
      initialTarget.revision === update.expectedRevision &&
      existing !== undefined &&
      existing.status === "revoked" &&
      existing.approvalId === null &&
      existing.revokedReason === "changed";
    if (
      existing === undefined ||
      (existing.revision !== update.expectedRevision && !autoReleasedStaleDraft)
    ) {
      db.exec("ROLLBACK");
      return targetFailure(
        "Target was not found in the target workspace or has a stale revision. Reload and try again.",
      );
    }
    const validated = validateTargetSemantics(
      db,
      update.workspaceId,
      {
        jobId: existing.jobId,
        expectedJobRevision: existing.jobRevision,
        expectedDraftRevision: existing.draftRevision,
        expectedBrandRevision: existing.brandRevision,
      },
      update.input,
      {
        scheduledDate: update.scheduledDate,
        scheduledTime: update.scheduledTime,
        scheduledAt: update.scheduledAt,
      },
      existing.id,
      update.nowIso,
      true,
    );
    if (!validated.ok) {
      db.exec("ROLLBACK");
      return validated;
    }
    const approval =
      existing.approvalId === null ? undefined : data.approvalsById.get(existing.approvalId);
    let status: TargetStatus = existing.status;
    let approvedAt = existing.approvedAt;
    let revokedAt = existing.revokedAt;
    let revokedReason = existing.revokedReason;
    if (existing.status === "approved") {
      if (approval === undefined) {
        db.exec("ROLLBACK");
        return targetFailure("Approved target is missing its approval record.");
      }
      const approvalResult = db
        .prepare(
          `UPDATE target_approvals
           SET status = 'revoked', revoke_reason = 'changed', revoked_at = ?, updated_at = ?
           WHERE workspace_id = ? AND id = ? AND status = 'approved'`,
        )
        .run(update.nowIso, update.nowIso, update.workspaceId, approval.id);
      if (Number(approvalResult.changes) !== 1) {
        db.exec("ROLLBACK");
        return targetFailure("Target approval changed concurrently. Reload and try again.");
      }
      status = "revoked";
      revokedAt = update.nowIso;
      revokedReason = "changed";
    } else if (
      existing.status === "draft" ||
      (existing.status === "revoked" && existing.approvalId === null)
    ) {
      status = "draft";
      approvedAt = null;
      revokedAt = null;
      revokedReason = null;
    }
    const nextFields = {
      id: existing.id,
      workspaceId: existing.workspaceId,
      jobId: validated.job.id,
      jobRevision: validated.job.revision,
      draftId: validated.job.draftId,
      draftRevision: validated.job.draftRevision,
      brandRevision: validated.job.brandRevision,
      artifactId: validated.artifact.id,
      mediaSha256: validated.artifact.sha256,
      mediaByteSize: validated.artifact.byteSize,
      mediaKind: validated.artifact.kind,
      mediaMimeType: validated.artifact.mimeType,
      mediaFilename: validated.artifact.filename,
      format: validated.job.format,
      channel: validated.job.channel,
      account: update.input.account,
      title: update.input.title,
      caption: update.input.caption,
      scheduledDate: update.scheduledDate,
      scheduledTime: update.scheduledTime,
      scheduledTimezone: "Asia/Seoul" as const,
      scheduledAt: update.scheduledAt,
    };
    const bindingSha256 = targetBindingSha256(nextFields);
    const nextRevision = update.expectedRevision + 1;
    const result = db
      .prepare(
        `UPDATE review_targets
         SET job_id = ?, job_revision = ?, draft_id = ?, draft_revision = ?, brand_revision = ?,
             artifact_id = ?, media_sha256 = ?, media_byte_size = ?, media_kind = ?,
             media_mime_type = ?, media_filename = ?, format = ?, channel = ?, account = ?,
             title = ?, caption = ?, scheduled_date = ?, scheduled_time = ?, scheduled_timezone = ?,
             scheduled_at = ?, status = ?, binding_sha256 = ?, approval_id = ?, revision = ?,
             approved_at = ?, revoked_at = ?, revoked_reason = ?, updated_at = ?
         WHERE workspace_id = ? AND id = ? AND revision = ?`,
      )
      .run(
        nextFields.jobId,
        nextFields.jobRevision,
        nextFields.draftId,
        nextFields.draftRevision,
        nextFields.brandRevision,
        nextFields.artifactId,
        nextFields.mediaSha256,
        nextFields.mediaByteSize,
        nextFields.mediaKind,
        nextFields.mediaMimeType,
        nextFields.mediaFilename,
        nextFields.format,
        nextFields.channel,
        nextFields.account,
        nextFields.title,
        nextFields.caption,
        nextFields.scheduledDate,
        nextFields.scheduledTime,
        nextFields.scheduledTimezone,
        nextFields.scheduledAt,
        status,
        bindingSha256,
        existing.approvalId,
        nextRevision,
        approvedAt,
        revokedAt,
        revokedReason,
        update.nowIso,
        update.workspaceId,
        existing.id,
        existing.revision,
      );
    if (Number(result.changes) !== 1) {
      db.exec("ROLLBACK");
      return targetFailure("Target changed concurrently. Reload and try again.");
    }
    const finalData = reloadValidatedTargetData(db, update.workspaceId);
    if (finalData === null) {
      db.exec("ROLLBACK");
      return targetFailure("Stored target state could not be validated for the target workspace.");
    }
    const stored = finalData.targetsById.get(existing.id);
    if (stored === undefined) {
      db.exec("ROLLBACK");
      return targetFailure("Updated target could not be read back for the target workspace.");
    }
    const storedApproval =
      stored.approvalId === null ? null : (finalData.approvalsById.get(stored.approvalId) ?? null);
    db.exec("COMMIT");
    return {
      ok: true,
      target: stored,
      approval: storedApproval,
      targets: finalData.targets,
      approvals: finalData.approvals,
    };
  } catch {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Transaction may already have been rolled back by SQLite.
    }
    return targetFailure(
      "Target update conflicted with concurrent or damaged workspace state. Reload and try again.",
    );
  }
}

export interface ApproveStudioTargetInput {
  readonly workspaceId: WorkspaceId;
  readonly targetId: string;
  readonly expectedRevision: number;
  readonly confirmedBindingSha256: string;
  readonly nowIso: string;
}

export function approveStudioTarget(
  db: DatabaseSync,
  approve: ApproveStudioTargetInput,
): StudioTargetMutationResult {
  try {
    db.exec("BEGIN IMMEDIATE");
  } catch {
    return targetFailure("Local Studio target state is busy. Reload and try again.");
  }
  try {
    const initial = loadValidatedTargetData(db, approve.workspaceId);
    if (!initial.ok) {
      db.exec("ROLLBACK");
      return targetFailure(initial.message);
    }
    if (!applyStaleTargetRevocations(db, initial, approve.nowIso)) {
      db.exec("ROLLBACK");
      return targetFailure("Stored target state could not be reconciled for the target workspace.");
    }
    const data = reloadValidatedTargetData(db, approve.workspaceId);
    if (data === null) {
      db.exec("ROLLBACK");
      return targetFailure("Stored target state could not be validated for the target workspace.");
    }
    const target = data.targetsById.get(approve.targetId);
    if (target === undefined || target.revision !== approve.expectedRevision) {
      db.exec("ROLLBACK");
      return targetFailure(
        "Target was not found in the target workspace or has a stale revision. Reload and try again.",
      );
    }
    if (target.status === "approved") {
      db.exec("ROLLBACK");
      return targetFailure(
        "Target is already approved for the target workspace. Reload and try again.",
      );
    }
    if (approve.confirmedBindingSha256 !== target.bindingSha256) {
      db.exec("ROLLBACK");
      return {
        ok: false,
        code: "invalid",
        message: "Scheduling approval confirmation does not match the exact target snapshot.",
        issues: ["confirmedBindingSha256 must equal the current target bindingSha256."],
      };
    }
    const settings = getStudioWorkspaceSettings(db, approve.workspaceId);
    if (!settings.connections[target.channel]) {
      db.exec("ROLLBACK");
      return targetFailure(
        "The target channel is disconnected in workspace settings. Reconnect it before approving.",
      );
    }
    if (!isKstSlotAligned(target.scheduledTime, settings.scheduleSlotMinutes)) {
      db.exec("ROLLBACK");
      return targetFailure(
        "Scheduled KST slot is no longer aligned with the current workspace slot interval. Choose an available slot and approve again.",
      );
    }
    if (targetCurrentSnapshotReason(db, approve.workspaceId, target) !== null) {
      db.exec("ROLLBACK");
      return targetFailure(
        "Target snapshot is no longer current for its render job, draft, brand, or media artifact. Create a fresh target.",
      );
    }
    if (Date.parse(target.scheduledAt) <= Date.parse(approve.nowIso)) {
      db.exec("ROLLBACK");
      return targetFailure(
        "Scheduled KST slot is no longer in the future. Choose a future slot before approval.",
      );
    }
    const conflictRow = db
      .prepare(
        `SELECT id FROM review_targets
         WHERE workspace_id = ? AND channel = ? AND scheduled_at = ?
           AND status IN ('draft', 'approved') AND id != ?
         LIMIT 1`,
      )
      .get(approve.workspaceId, target.channel, target.scheduledAt, target.id) as unknown as
      | { readonly id?: string }
      | undefined;
    if (conflictRow !== undefined) {
      db.exec("ROLLBACK");
      return targetFailure(
        "Another draft or approved target already occupies this channel KST slot in the target workspace.",
      );
    }
    const approvalId = `tap_${randomUUID()}`;
    const nextRevision = target.revision + 1;
    db.prepare(
      `INSERT INTO target_approvals (
         id, workspace_id, target_id, target_revision, binding_sha256, status,
         revoke_reason, approved_at, revoked_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, 'approved', NULL, ?, NULL, ?, ?)`,
    ).run(
      approvalId,
      approve.workspaceId,
      target.id,
      nextRevision,
      target.bindingSha256,
      approve.nowIso,
      approve.nowIso,
      approve.nowIso,
    );
    const result = db
      .prepare(
        `UPDATE review_targets
         SET status = 'approved', approval_id = ?, revision = revision + 1,
             approved_at = ?, revoked_at = NULL, revoked_reason = NULL, updated_at = ?
         WHERE workspace_id = ? AND id = ? AND revision = ? AND status IN ('draft', 'revoked')`,
      )
      .run(
        approvalId,
        approve.nowIso,
        approve.nowIso,
        approve.workspaceId,
        target.id,
        target.revision,
      );
    if (Number(result.changes) !== 1) {
      db.exec("ROLLBACK");
      return targetFailure("Target changed concurrently. Reload and try again.");
    }
    const finalData = reloadValidatedTargetData(db, approve.workspaceId);
    if (finalData === null) {
      db.exec("ROLLBACK");
      return targetFailure("Stored target state could not be validated for the target workspace.");
    }
    const storedTarget = finalData.targetsById.get(target.id);
    const storedApproval = finalData.approvalsById.get(approvalId);
    if (storedTarget === undefined || storedApproval === undefined) {
      db.exec("ROLLBACK");
      return targetFailure("Approved target could not be read back for the target workspace.");
    }
    db.exec("COMMIT");
    return {
      ok: true,
      target: storedTarget,
      approval: storedApproval,
      targets: finalData.targets,
      approvals: finalData.approvals,
    };
  } catch {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Transaction may already have been rolled back by SQLite.
    }
    return targetFailure(
      "Target approval conflicted with concurrent or damaged workspace state. Reload and try again.",
    );
  }
}

export interface RevokeStudioTargetInput {
  readonly workspaceId: WorkspaceId;
  readonly targetId: string;
  readonly expectedRevision: number;
  readonly nowIso: string;
}

export function revokeStudioTarget(
  db: DatabaseSync,
  revoke: RevokeStudioTargetInput,
): StudioTargetMutationResult {
  try {
    db.exec("BEGIN IMMEDIATE");
  } catch {
    return targetFailure("Local Studio target state is busy. Reload and try again.");
  }
  try {
    const initial = loadValidatedTargetData(db, revoke.workspaceId);
    if (!initial.ok) {
      db.exec("ROLLBACK");
      return targetFailure(initial.message);
    }
    const initialTarget = initial.targetsById.get(revoke.targetId);
    if (!applyStaleTargetRevocations(db, initial, revoke.nowIso)) {
      db.exec("ROLLBACK");
      return targetFailure("Stored target state could not be reconciled for the target workspace.");
    }
    const data = reloadValidatedTargetData(db, revoke.workspaceId);
    if (data === null) {
      db.exec("ROLLBACK");
      return targetFailure("Stored target state could not be validated for the target workspace.");
    }
    const target = data.targetsById.get(revoke.targetId);
    if (target === undefined) {
      db.exec("ROLLBACK");
      return targetFailure("Target was not found in the target workspace. Reload and try again.");
    }
    const autoReleasedStaleDraft =
      initialTarget !== undefined &&
      initialTarget.status === "draft" &&
      initialTarget.revision === revoke.expectedRevision &&
      target.status === "revoked" &&
      target.approvalId === null &&
      target.revokedReason === "changed";
    if (
      target.status === "approved" &&
      target.revision === revoke.expectedRevision &&
      target.approvalId !== null
    ) {
      if (!revokeStoredTarget(db, target, "manual", revoke.nowIso)) {
        db.exec("ROLLBACK");
        return targetFailure("Target approval changed concurrently. Reload and try again.");
      }
      const finalData = reloadValidatedTargetData(db, revoke.workspaceId);
      if (finalData === null) {
        db.exec("ROLLBACK");
        return targetFailure(
          "Stored target state could not be validated for the target workspace.",
        );
      }
      const storedTarget = finalData.targetsById.get(target.id);
      const storedApproval = finalData.approvalsById.get(target.approvalId);
      if (storedTarget === undefined || storedApproval === undefined) {
        db.exec("ROLLBACK");
        return targetFailure("Revoked target could not be read back for the target workspace.");
      }
      db.exec("COMMIT");
      return {
        ok: true,
        target: storedTarget,
        approval: storedApproval,
        targets: finalData.targets,
        approvals: finalData.approvals,
      };
    }
    if (target.status === "draft" && target.revision === revoke.expectedRevision) {
      const result = db
        .prepare(
          `UPDATE review_targets
           SET status = 'revoked', revoked_reason = 'manual', revoked_at = ?, updated_at = ?,
               revision = ?
           WHERE workspace_id = ? AND id = ? AND status = 'draft' AND revision = ?`,
        )
        .run(
          revoke.nowIso,
          revoke.nowIso,
          revoke.expectedRevision + 1,
          revoke.workspaceId,
          target.id,
          revoke.expectedRevision,
        );
      if (Number(result.changes) !== 1) {
        db.exec("ROLLBACK");
        return targetFailure("Target changed concurrently. Reload and try again.");
      }
      const finalData = reloadValidatedTargetData(db, revoke.workspaceId);
      if (finalData === null) {
        db.exec("ROLLBACK");
        return targetFailure(
          "Stored target state could not be validated for the target workspace.",
        );
      }
      const storedTarget = finalData.targetsById.get(target.id);
      if (storedTarget === undefined) {
        db.exec("ROLLBACK");
        return targetFailure(
          "Released draft target could not be read back for the target workspace.",
        );
      }
      db.exec("COMMIT");
      return {
        ok: true,
        target: storedTarget,
        approval: null,
        targets: finalData.targets,
        approvals: finalData.approvals,
      };
    }
    if (autoReleasedStaleDraft) {
      const result = db
        .prepare(
          `UPDATE review_targets
           SET revoked_reason = 'manual', revoked_at = ?, updated_at = ?
           WHERE workspace_id = ? AND id = ? AND status = 'revoked' AND approval_id IS NULL AND revision = ?`,
        )
        .run(revoke.nowIso, revoke.nowIso, revoke.workspaceId, target.id, target.revision);
      if (Number(result.changes) !== 1) {
        db.exec("ROLLBACK");
        return targetFailure("Target changed concurrently. Reload and try again.");
      }
      const finalData = reloadValidatedTargetData(db, revoke.workspaceId);
      if (finalData === null) {
        db.exec("ROLLBACK");
        return targetFailure(
          "Stored target state could not be validated for the target workspace.",
        );
      }
      const storedTarget = finalData.targetsById.get(target.id);
      if (storedTarget === undefined) {
        db.exec("ROLLBACK");
        return targetFailure(
          "Released draft target could not be read back for the target workspace.",
        );
      }
      db.exec("COMMIT");
      return {
        ok: true,
        target: storedTarget,
        approval: null,
        targets: finalData.targets,
        approvals: finalData.approvals,
      };
    }
    db.exec("ROLLBACK");
    return targetFailure(
      "Target was not found in the target workspace, is not approved or an editable draft, or has a stale revision. Reload and try again.",
    );
  } catch {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Transaction may already have been rolled back by SQLite.
    }
    return targetFailure(
      "Target revocation conflicted with concurrent or damaged workspace state. Reload and try again.",
    );
  }
}

const PUBLISH_ATTEMPT_COLUMNS = `
  id, workspace_id, target_id, parent_attempt_id, target_revision, binding_sha256,
  channel, format, title, account, idempotency_key, attempt_number, status,
  simulated_only, revision, created_at, updated_at
`;

const PUBLISH_RECEIPT_COLUMNS = `
  id, workspace_id, attempt_id, target_id, target_revision, binding_sha256,
  channel, format, title, account, idempotency_key, outcome, retryable,
  simulated_only, reference, message, reconciled_from_unknown, reconciled_at,
  reconciliation_idempotency_key, created_at, updated_at
`;

const PUBLISH_EVENT_COLUMNS = `
  id, workspace_id, attempt_id, target_id, kind, outcome, message, occurred_at
`;

const PUBLISH_ATTEMPT_SCHEMA_COLUMNS = [
  ["id", "TEXT", 0, 1],
  ["workspace_id", "TEXT", 1, 0],
  ["target_id", "TEXT", 1, 0],
  ["parent_attempt_id", "TEXT", 0, 0],
  ["target_revision", "INTEGER", 1, 0],
  ["binding_sha256", "TEXT", 1, 0],
  ["channel", "TEXT", 1, 0],
  ["format", "TEXT", 1, 0],
  ["title", "TEXT", 1, 0],
  ["account", "TEXT", 1, 0],
  ["idempotency_key", "TEXT", 1, 0],
  ["attempt_number", "INTEGER", 1, 0],
  ["status", "TEXT", 1, 0],
  ["simulated_only", "INTEGER", 1, 0],
  ["revision", "INTEGER", 1, 0],
  ["created_at", "TEXT", 1, 0],
  ["updated_at", "TEXT", 1, 0],
] as const;

const PUBLISH_RECEIPT_SCHEMA_COLUMNS = [
  ["id", "TEXT", 0, 1],
  ["workspace_id", "TEXT", 1, 0],
  ["attempt_id", "TEXT", 1, 0],
  ["target_id", "TEXT", 1, 0],
  ["target_revision", "INTEGER", 1, 0],
  ["binding_sha256", "TEXT", 1, 0],
  ["channel", "TEXT", 1, 0],
  ["format", "TEXT", 1, 0],
  ["title", "TEXT", 1, 0],
  ["account", "TEXT", 1, 0],
  ["idempotency_key", "TEXT", 1, 0],
  ["outcome", "TEXT", 1, 0],
  ["retryable", "INTEGER", 1, 0],
  ["simulated_only", "INTEGER", 1, 0],
  ["reference", "TEXT", 1, 0],
  ["message", "TEXT", 1, 0],
  ["reconciled_from_unknown", "INTEGER", 1, 0],
  ["reconciled_at", "TEXT", 0, 0],
  ["reconciliation_idempotency_key", "TEXT", 0, 0],
  ["created_at", "TEXT", 1, 0],
  ["updated_at", "TEXT", 1, 0],
] as const;

const PUBLISH_EVENT_SCHEMA_COLUMNS = [
  ["id", "TEXT", 0, 1],
  ["workspace_id", "TEXT", 1, 0],
  ["attempt_id", "TEXT", 1, 0],
  ["target_id", "TEXT", 1, 0],
  ["kind", "TEXT", 1, 0],
  ["outcome", "TEXT", 1, 0],
  ["message", "TEXT", 1, 0],
  ["occurred_at", "TEXT", 1, 0],
] as const;

const EXPECTED_PUBLISH_ATTEMPTS_TABLE_SQL =
  "CREATE TABLE publish_attempts ( id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, target_id TEXT NOT NULL REFERENCES review_targets(id) ON DELETE RESTRICT, parent_attempt_id TEXT REFERENCES publish_attempts(id) ON DELETE RESTRICT, target_revision INTEGER NOT NULL CHECK (target_revision >= 1), binding_sha256 TEXT NOT NULL CHECK (length(binding_sha256) = 64), channel TEXT NOT NULL CHECK (channel IN ('youtube', 'instagram', 'tiktok')), format TEXT NOT NULL CHECK (format IN ('9:16', '16:9', '1:1', '4:5')), title TEXT NOT NULL, account TEXT NOT NULL, idempotency_key TEXT NOT NULL, attempt_number INTEGER NOT NULL CHECK (attempt_number BETWEEN 1 AND 3), status TEXT NOT NULL CHECK (status IN ('completed', 'failed', 'unknown')), simulated_only INTEGER NOT NULL CHECK (simulated_only = 1), revision INTEGER NOT NULL CHECK (revision >= 1), created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE (workspace_id, idempotency_key), UNIQUE (target_id, target_revision, attempt_number) )";

const EXPECTED_PUBLISH_RECEIPTS_TABLE_SQL =
  "CREATE TABLE publish_receipts ( id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, attempt_id TEXT NOT NULL UNIQUE REFERENCES publish_attempts(id) ON DELETE RESTRICT, target_id TEXT NOT NULL REFERENCES review_targets(id) ON DELETE RESTRICT, target_revision INTEGER NOT NULL CHECK (target_revision >= 1), binding_sha256 TEXT NOT NULL CHECK (length(binding_sha256) = 64), channel TEXT NOT NULL CHECK (channel IN ('youtube', 'instagram', 'tiktok')), format TEXT NOT NULL CHECK (format IN ('9:16', '16:9', '1:1', '4:5')), title TEXT NOT NULL, account TEXT NOT NULL, idempotency_key TEXT NOT NULL, outcome TEXT NOT NULL CHECK (outcome IN ('uploaded', 'published', 'inbox-draft', 'failed', 'unknown')), retryable INTEGER NOT NULL CHECK (retryable IN (0, 1)), simulated_only INTEGER NOT NULL CHECK (simulated_only = 1), reference TEXT NOT NULL, message TEXT NOT NULL, reconciled_from_unknown INTEGER NOT NULL CHECK (reconciled_from_unknown IN (0, 1)), reconciled_at TEXT, reconciliation_idempotency_key TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE (workspace_id, idempotency_key), UNIQUE (workspace_id, reconciliation_idempotency_key) )";

const EXPECTED_PUBLISH_EVENTS_TABLE_SQL =
  "CREATE TABLE publish_events ( id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, attempt_id TEXT NOT NULL REFERENCES publish_attempts(id) ON DELETE RESTRICT, target_id TEXT NOT NULL REFERENCES review_targets(id) ON DELETE RESTRICT, kind TEXT NOT NULL CHECK (kind IN ('attempt-claimed', 'attempt-retried', 'receipt-recorded', 'receipt-reconciled')), outcome TEXT NOT NULL CHECK (outcome IN ('uploaded', 'published', 'inbox-draft', 'failed', 'unknown')), message TEXT NOT NULL, occurred_at TEXT NOT NULL, UNIQUE (attempt_id, kind) )";

const EXPECTED_PUBLISH_ATTEMPT_INDEXES: readonly ExpectedIndexSpec[] = [
  {
    name: "publish_attempts_workspace_created_idx",
    sql: "CREATE INDEX publish_attempts_workspace_created_idx ON publish_attempts (workspace_id, created_at DESC, id ASC)",
    unique: false,
    partial: false,
    columns: [
      { name: "workspace_id", desc: false },
      { name: "created_at", desc: true },
      { name: "id", desc: false },
    ],
  },
  {
    name: "publish_attempts_target_idx",
    sql: "CREATE INDEX publish_attempts_target_idx ON publish_attempts (workspace_id, target_id, target_revision)",
    unique: false,
    partial: false,
    columns: [
      { name: "workspace_id", desc: false },
      { name: "target_id", desc: false },
      { name: "target_revision", desc: false },
    ],
  },
];

const EXPECTED_PUBLISH_RECEIPT_INDEXES: readonly ExpectedIndexSpec[] = [
  {
    name: "publish_receipts_workspace_created_idx",
    sql: "CREATE INDEX publish_receipts_workspace_created_idx ON publish_receipts (workspace_id, created_at DESC, id ASC)",
    unique: false,
    partial: false,
    columns: [
      { name: "workspace_id", desc: false },
      { name: "created_at", desc: true },
      { name: "id", desc: false },
    ],
  },
  {
    name: "publish_receipts_target_idx",
    sql: "CREATE INDEX publish_receipts_target_idx ON publish_receipts (workspace_id, target_id, target_revision)",
    unique: false,
    partial: false,
    columns: [
      { name: "workspace_id", desc: false },
      { name: "target_id", desc: false },
      { name: "target_revision", desc: false },
    ],
  },
];

const EXPECTED_PUBLISH_EVENT_INDEXES: readonly ExpectedIndexSpec[] = [
  {
    name: "publish_events_workspace_occurred_idx",
    sql: "CREATE INDEX publish_events_workspace_occurred_idx ON publish_events (workspace_id, occurred_at DESC, id ASC)",
    unique: false,
    partial: false,
    columns: [
      { name: "workspace_id", desc: false },
      { name: "occurred_at", desc: true },
      { name: "id", desc: false },
    ],
  },
];

function publishAttemptsSchemaIsExpected(db: DatabaseSync, sql: string): boolean {
  if (!targetTableColumnsMatch(db, "publish_attempts", PUBLISH_ATTEMPT_SCHEMA_COLUMNS)) {
    return false;
  }
  if (
    !targetTableForeignKeysMatch(db, "publish_attempts", [
      {
        from: "workspace_id",
        table: "workspaces",
        to: "id",
        onDelete: "CASCADE",
        onUpdate: "NO ACTION",
      },
      {
        from: "target_id",
        table: "review_targets",
        to: "id",
        onDelete: "RESTRICT",
        onUpdate: "NO ACTION",
      },
      {
        from: "parent_attempt_id",
        table: "publish_attempts",
        to: "id",
        onDelete: "RESTRICT",
        onUpdate: "NO ACTION",
      },
    ])
  ) {
    return false;
  }
  if (!targetExplicitIndexesMatch(db, "publish_attempts", EXPECTED_PUBLISH_ATTEMPT_INDEXES)) {
    return false;
  }
  return (
    targetTableHasIndex(db, "publish_attempts", {
      unique: true,
      partial: false,
      columns: [
        { name: "workspace_id", desc: false },
        { name: "idempotency_key", desc: false },
      ],
    }) &&
    targetTableHasIndex(db, "publish_attempts", {
      unique: true,
      partial: false,
      columns: [
        { name: "target_id", desc: false },
        { name: "target_revision", desc: false },
        { name: "attempt_number", desc: false },
      ],
    }) &&
    normalizedSchemaSql(sql) === EXPECTED_PUBLISH_ATTEMPTS_TABLE_SQL
  );
}

function publishReceiptsSchemaIsExpected(db: DatabaseSync, sql: string): boolean {
  if (!targetTableColumnsMatch(db, "publish_receipts", PUBLISH_RECEIPT_SCHEMA_COLUMNS)) {
    return false;
  }
  if (
    !targetTableForeignKeysMatch(db, "publish_receipts", [
      {
        from: "workspace_id",
        table: "workspaces",
        to: "id",
        onDelete: "CASCADE",
        onUpdate: "NO ACTION",
      },
      {
        from: "attempt_id",
        table: "publish_attempts",
        to: "id",
        onDelete: "RESTRICT",
        onUpdate: "NO ACTION",
      },
      {
        from: "target_id",
        table: "review_targets",
        to: "id",
        onDelete: "RESTRICT",
        onUpdate: "NO ACTION",
      },
    ])
  ) {
    return false;
  }
  if (!targetExplicitIndexesMatch(db, "publish_receipts", EXPECTED_PUBLISH_RECEIPT_INDEXES)) {
    return false;
  }
  return (
    targetTableHasIndex(db, "publish_receipts", {
      unique: true,
      partial: false,
      columns: [{ name: "attempt_id", desc: false }],
    }) &&
    targetTableHasIndex(db, "publish_receipts", {
      unique: true,
      partial: false,
      columns: [
        { name: "workspace_id", desc: false },
        { name: "idempotency_key", desc: false },
      ],
    }) &&
    targetTableHasIndex(db, "publish_receipts", {
      unique: true,
      partial: false,
      columns: [
        { name: "workspace_id", desc: false },
        { name: "reconciliation_idempotency_key", desc: false },
      ],
    }) &&
    normalizedSchemaSql(sql) === EXPECTED_PUBLISH_RECEIPTS_TABLE_SQL
  );
}

function publishEventsSchemaIsExpected(db: DatabaseSync, sql: string): boolean {
  if (!targetTableColumnsMatch(db, "publish_events", PUBLISH_EVENT_SCHEMA_COLUMNS)) {
    return false;
  }
  if (
    !targetTableForeignKeysMatch(db, "publish_events", [
      {
        from: "workspace_id",
        table: "workspaces",
        to: "id",
        onDelete: "CASCADE",
        onUpdate: "NO ACTION",
      },
      {
        from: "attempt_id",
        table: "publish_attempts",
        to: "id",
        onDelete: "RESTRICT",
        onUpdate: "NO ACTION",
      },
      {
        from: "target_id",
        table: "review_targets",
        to: "id",
        onDelete: "RESTRICT",
        onUpdate: "NO ACTION",
      },
    ])
  ) {
    return false;
  }
  if (!targetExplicitIndexesMatch(db, "publish_events", EXPECTED_PUBLISH_EVENT_INDEXES)) {
    return false;
  }
  return (
    targetTableHasIndex(db, "publish_events", {
      unique: true,
      partial: false,
      columns: [
        { name: "attempt_id", desc: false },
        { name: "kind", desc: false },
      ],
    }) && normalizedSchemaSql(sql) === EXPECTED_PUBLISH_EVENTS_TABLE_SQL
  );
}

type QueueSchemaStatus = "absent" | "valid" | "damaged";

function queueSchemaStatus(db: DatabaseSync): QueueSchemaStatus {
  try {
    const migrationTableExists =
      db
        .prepare(
          "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'",
        )
        .get() !== undefined;
    const migration008Applied =
      migrationTableExists &&
      db
        .prepare("SELECT 1 AS present FROM schema_migrations WHERE id = ?")
        .get("008_publish_queue_receipts_analytics_schema") !== undefined;
    const attempts = db
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'publish_attempts'")
      .get() as unknown as { readonly sql?: string } | undefined;
    const receipts = db
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'publish_receipts'")
      .get() as unknown as { readonly sql?: string } | undefined;
    const events = db
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'publish_events'")
      .get() as unknown as { readonly sql?: string } | undefined;
    if (!migration008Applied) {
      return attempts === undefined && receipts === undefined && events === undefined
        ? "absent"
        : "damaged";
    }
    if (
      attempts === undefined ||
      receipts === undefined ||
      events === undefined ||
      typeof attempts.sql !== "string" ||
      typeof receipts.sql !== "string" ||
      typeof events.sql !== "string"
    ) {
      return "damaged";
    }
    if (
      !publishAttemptsSchemaIsExpected(db, attempts.sql) ||
      !publishReceiptsSchemaIsExpected(db, receipts.sql) ||
      !publishEventsSchemaIsExpected(db, events.sql)
    ) {
      return "damaged";
    }
    return "valid";
  } catch {
    return "damaged";
  }
}

interface PublishAttemptRow {
  readonly id?: unknown;
  readonly workspace_id?: unknown;
  readonly target_id?: unknown;
  readonly parent_attempt_id?: unknown;
  readonly target_revision?: unknown;
  readonly binding_sha256?: unknown;
  readonly channel?: unknown;
  readonly format?: unknown;
  readonly title?: unknown;
  readonly account?: unknown;
  readonly idempotency_key?: unknown;
  readonly attempt_number?: unknown;
  readonly status?: unknown;
  readonly simulated_only?: unknown;
  readonly revision?: unknown;
  readonly created_at?: unknown;
  readonly updated_at?: unknown;
}

interface PublishReceiptRow {
  readonly id?: unknown;
  readonly workspace_id?: unknown;
  readonly attempt_id?: unknown;
  readonly target_id?: unknown;
  readonly target_revision?: unknown;
  readonly binding_sha256?: unknown;
  readonly channel?: unknown;
  readonly format?: unknown;
  readonly title?: unknown;
  readonly account?: unknown;
  readonly idempotency_key?: unknown;
  readonly outcome?: unknown;
  readonly retryable?: unknown;
  readonly simulated_only?: unknown;
  readonly reference?: unknown;
  readonly message?: unknown;
  readonly reconciled_from_unknown?: unknown;
  readonly reconciled_at?: unknown;
  readonly reconciliation_idempotency_key?: unknown;
  readonly created_at?: unknown;
  readonly updated_at?: unknown;
}

interface PublishEventRow {
  readonly id?: unknown;
  readonly workspace_id?: unknown;
  readonly attempt_id?: unknown;
  readonly target_id?: unknown;
  readonly kind?: unknown;
  readonly outcome?: unknown;
  readonly message?: unknown;
  readonly occurred_at?: unknown;
}

function rowToPublishAttempt(row: PublishAttemptRow): PublishAttempt | null {
  const attemptNumber = row.attempt_number;
  if (
    !isPublishAttemptId(row.id) ||
    !isWorkspaceId(row.workspace_id) ||
    !isTargetId(row.target_id) ||
    (row.parent_attempt_id !== null && !isPublishAttemptId(row.parent_attempt_id)) ||
    !isPositiveSafeRevision(row.target_revision) ||
    typeof row.binding_sha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(row.binding_sha256) ||
    !isStoryChannel(row.channel) ||
    !isDeliveryFormat(row.format) ||
    !isCanonicalTargetCopy(row.title, TARGET_TITLE_MAX_LENGTH) ||
    !isTargetAccount(row.account) ||
    !isPublishIdempotencyKey(row.idempotency_key) ||
    typeof attemptNumber !== "number" ||
    !Number.isSafeInteger(attemptNumber) ||
    attemptNumber < 1 ||
    attemptNumber > PUBLISH_MAX_ATTEMPTS ||
    !isPublishAttemptStatus(row.status) ||
    row.simulated_only !== 1 ||
    !isPositiveSafeRevision(row.revision) ||
    !isCanonicalIsoTimestamp(row.created_at) ||
    !isCanonicalIsoTimestamp(row.updated_at)
  ) {
    return null;
  }
  if (Date.parse(row.updated_at) < Date.parse(row.created_at)) return null;
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    targetId: row.target_id,
    parentAttemptId: row.parent_attempt_id,
    targetRevision: row.target_revision,
    bindingSha256: row.binding_sha256,
    channel: row.channel,
    format: row.format,
    title: row.title,
    account: row.account,
    idempotencyKey: row.idempotency_key,
    attemptNumber,
    status: row.status,
    simulatedOnly: true,
    revision: row.revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToPublishReceipt(row: PublishReceiptRow): PublishReceipt | null {
  if (
    !isPublishReceiptId(row.id) ||
    !isWorkspaceId(row.workspace_id) ||
    !isPublishAttemptId(row.attempt_id) ||
    !isTargetId(row.target_id) ||
    !isPositiveSafeRevision(row.target_revision) ||
    typeof row.binding_sha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(row.binding_sha256) ||
    !isStoryChannel(row.channel) ||
    !isDeliveryFormat(row.format) ||
    !isCanonicalTargetCopy(row.title, TARGET_TITLE_MAX_LENGTH) ||
    !isTargetAccount(row.account) ||
    !isPublishIdempotencyKey(row.idempotency_key) ||
    !isPublishOutcome(row.outcome) ||
    (row.retryable !== 0 && row.retryable !== 1) ||
    row.simulated_only !== 1 ||
    !isPublishReceiptReference(row.reference) ||
    !isCanonicalTargetCopy(row.message, PUBLISH_MESSAGE_MAX_LENGTH) ||
    (row.reconciled_from_unknown !== 0 && row.reconciled_from_unknown !== 1) ||
    (row.reconciled_at !== null && !isCanonicalIsoTimestamp(row.reconciled_at)) ||
    (row.reconciliation_idempotency_key !== null &&
      !isPublishIdempotencyKey(row.reconciliation_idempotency_key)) ||
    !isCanonicalIsoTimestamp(row.created_at) ||
    !isCanonicalIsoTimestamp(row.updated_at)
  ) {
    return null;
  }
  if (Date.parse(row.updated_at) < Date.parse(row.created_at)) return null;
  const reconciledFromUnknown = row.reconciled_from_unknown === 1;
  const expectedRetryable = row.outcome === "failed" ? 1 : 0;
  if (row.retryable !== expectedRetryable) return null;
  if (reconciledFromUnknown) {
    if (
      row.outcome === "unknown" ||
      row.reconciled_at === null ||
      row.reconciliation_idempotency_key === null ||
      row.updated_at !== row.reconciled_at ||
      Date.parse(row.reconciled_at) < Date.parse(row.created_at)
    ) {
      return null;
    }
  } else if (
    row.reconciled_at !== null ||
    row.reconciliation_idempotency_key !== null ||
    row.updated_at !== row.created_at
  ) {
    return null;
  }
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    attemptId: row.attempt_id,
    targetId: row.target_id,
    targetRevision: row.target_revision,
    bindingSha256: row.binding_sha256,
    channel: row.channel,
    format: row.format,
    title: row.title,
    account: row.account,
    idempotencyKey: row.idempotency_key,
    outcome: row.outcome,
    retryable: row.retryable === 1,
    simulatedOnly: true,
    reference: row.reference,
    message: row.message,
    reconciledFromUnknown,
    reconciledAt: row.reconciled_at,
    reconciliationIdempotencyKey: row.reconciliation_idempotency_key,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToPublishEvent(row: PublishEventRow): PublishEvent | null {
  if (
    !isPublishEventId(row.id) ||
    !isWorkspaceId(row.workspace_id) ||
    !isPublishAttemptId(row.attempt_id) ||
    !isTargetId(row.target_id) ||
    !isPublishEventKind(row.kind) ||
    !isPublishOutcome(row.outcome) ||
    !isCanonicalTargetCopy(row.message, PUBLISH_MESSAGE_MAX_LENGTH) ||
    !isCanonicalIsoTimestamp(row.occurred_at)
  ) {
    return null;
  }
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    attemptId: row.attempt_id,
    targetId: row.target_id,
    kind: row.kind,
    outcome: row.outcome,
    message: row.message,
    occurredAt: row.occurred_at,
  };
}

type ValidatedQueueData =
  | {
      readonly ok: true;
      readonly attempts: PublishAttempt[];
      readonly receipts: PublishReceipt[];
      readonly events: PublishEvent[];
      readonly attemptsById: Map<string, PublishAttempt>;
      readonly attemptsByIdempotencyKey: Map<string, PublishAttempt>;
      readonly receiptsById: Map<string, PublishReceipt>;
      readonly receiptsByAttemptId: Map<string, PublishReceipt>;
      readonly receiptsByReconciliationKey: Map<string, PublishReceipt>;
    }
  | { readonly ok: false; readonly code: "conflict"; readonly message: string };

function loadValidatedQueueData(db: DatabaseSync, workspaceId: WorkspaceId): ValidatedQueueData {
  try {
    if (queueSchemaStatus(db) !== "valid") {
      return {
        ok: false,
        code: "conflict",
        message:
          "Publish queue schema failed integrity validation for the target workspace. Reload and try again.",
      };
    }
    const targetData = loadValidatedTargetData(db, workspaceId);
    if (!targetData.ok) {
      return {
        ok: false,
        code: "conflict",
        message:
          "Publish queue target snapshots failed integrity validation for the target workspace. Reload and try again.",
      };
    }
    const attemptRows = db
      .prepare(
        `SELECT ${PUBLISH_ATTEMPT_COLUMNS} FROM publish_attempts WHERE workspace_id = ? ORDER BY created_at DESC, id ASC`,
      )
      .all(workspaceId) as unknown as PublishAttemptRow[];
    const receiptRows = db
      .prepare(
        `SELECT ${PUBLISH_RECEIPT_COLUMNS} FROM publish_receipts WHERE workspace_id = ? ORDER BY created_at DESC, id ASC`,
      )
      .all(workspaceId) as unknown as PublishReceiptRow[];
    const eventRows = db
      .prepare(
        `SELECT ${PUBLISH_EVENT_COLUMNS} FROM publish_events WHERE workspace_id = ? ORDER BY occurred_at DESC, id ASC`,
      )
      .all(workspaceId) as unknown as PublishEventRow[];
    const attempts: PublishAttempt[] = [];
    const attemptsById = new Map<string, PublishAttempt>();
    const attemptsByIdempotencyKey = new Map<string, PublishAttempt>();
    for (const row of attemptRows) {
      const attempt = rowToPublishAttempt(row);
      if (attempt === null || attempt.workspaceId !== workspaceId) {
        return {
          ok: false,
          code: "conflict",
          message:
            "Stored publish attempt row failed integrity validation for the target workspace.",
        };
      }
      if (attemptsById.has(attempt.id) || attemptsByIdempotencyKey.has(attempt.idempotencyKey)) {
        return {
          ok: false,
          code: "conflict",
          message:
            "Duplicate publish attempt identifier or idempotency key in the target workspace.",
        };
      }
      const target = targetData.targetsById.get(attempt.targetId);
      if (
        target === undefined ||
        target.workspaceId !== workspaceId ||
        target.channel !== attempt.channel ||
        target.format !== attempt.format
      ) {
        return {
          ok: false,
          code: "conflict",
          message: "Stored publish attempt target does not match the target workspace.",
        };
      }
      if (
        target.status === "approved" &&
        target.revision === attempt.targetRevision &&
        target.bindingSha256 === attempt.bindingSha256 &&
        (target.title !== attempt.title || target.account !== attempt.account)
      ) {
        return {
          ok: false,
          code: "conflict",
          message:
            "Stored publish attempt metadata does not match its approved target revision snapshot.",
        };
      }
      const approvalAnchor = [...targetData.approvalsById.values()].some(
        (approval) =>
          approval.workspaceId === workspaceId &&
          approval.targetId === attempt.targetId &&
          approval.targetRevision === attempt.targetRevision &&
          approval.bindingSha256 === attempt.bindingSha256,
      );
      if (!approvalAnchor) {
        return {
          ok: false,
          code: "conflict",
          message:
            "Stored publish attempt is not anchored to an approved target revision snapshot.",
        };
      }
      attempts.push(attempt);
      attemptsById.set(attempt.id, attempt);
      attemptsByIdempotencyKey.set(attempt.idempotencyKey, attempt);
    }
    const receipts: PublishReceipt[] = [];
    const receiptsById = new Map<string, PublishReceipt>();
    const receiptsByAttemptId = new Map<string, PublishReceipt>();
    const receiptsByReconciliationKey = new Map<string, PublishReceipt>();
    for (const row of receiptRows) {
      const receipt = rowToPublishReceipt(row);
      if (receipt === null || receipt.workspaceId !== workspaceId) {
        return {
          ok: false,
          code: "conflict",
          message:
            "Stored publish receipt row failed integrity validation for the target workspace.",
        };
      }
      if (
        receiptsById.has(receipt.id) ||
        receiptsByAttemptId.has(receipt.attemptId) ||
        (receipt.reconciliationIdempotencyKey !== null &&
          receiptsByReconciliationKey.has(receipt.reconciliationIdempotencyKey))
      ) {
        return {
          ok: false,
          code: "conflict",
          message:
            "Duplicate publish receipt identifier or idempotency key in the target workspace.",
        };
      }
      const attempt = attemptsById.get(receipt.attemptId);
      if (
        attempt === undefined ||
        attempt.workspaceId !== workspaceId ||
        receipt.targetId !== attempt.targetId ||
        receipt.targetRevision !== attempt.targetRevision ||
        receipt.bindingSha256 !== attempt.bindingSha256 ||
        receipt.channel !== attempt.channel ||
        receipt.format !== attempt.format ||
        receipt.title !== attempt.title ||
        receipt.account !== attempt.account ||
        receipt.idempotencyKey !== attempt.idempotencyKey ||
        receipt.createdAt !== attempt.createdAt
      ) {
        return {
          ok: false,
          code: "conflict",
          message:
            "Stored publish receipt does not match its attempt snapshot in the target workspace.",
        };
      }
      const expectedStatus = publishAttemptStatusForOutcome(receipt.outcome);
      if (attempt.status !== expectedStatus) {
        return {
          ok: false,
          code: "conflict",
          message: "Stored publish attempt status does not match its receipt outcome.",
        };
      }
      if (receipt.reconciledFromUnknown) {
        if (
          attempt.revision !== 2 ||
          attempt.updatedAt !== receipt.updatedAt ||
          attempt.updatedAt !== receipt.reconciledAt
        ) {
          return {
            ok: false,
            code: "conflict",
            message: "Stored reconciled publish receipt does not match its attempt revision.",
          };
        }
      } else if (
        attempt.revision !== 1 ||
        attempt.updatedAt !== attempt.createdAt ||
        receipt.updatedAt !== receipt.createdAt
      ) {
        return {
          ok: false,
          code: "conflict",
          message: "Stored unreconciled publish attempt revision or timestamp is inconsistent.",
        };
      }
      receipts.push(receipt);
      receiptsById.set(receipt.id, receipt);
      receiptsByAttemptId.set(receipt.attemptId, receipt);
      if (receipt.reconciliationIdempotencyKey !== null) {
        receiptsByReconciliationKey.set(receipt.reconciliationIdempotencyKey, receipt);
      }
    }
    if (receipts.length !== attempts.length) {
      return {
        ok: false,
        code: "conflict",
        message:
          "Every publish attempt must have exactly one durable receipt in the target workspace.",
      };
    }
    const attemptGroups = new Map<string, PublishAttempt[]>();
    for (const attempt of attempts) {
      const key = `${attempt.targetId}|${attempt.targetRevision}`;
      const group = attemptGroups.get(key);
      if (group === undefined) attemptGroups.set(key, [attempt]);
      else group.push(attempt);
    }
    for (const group of attemptGroups.values()) {
      const sorted = [...group].sort((left, right) => left.attemptNumber - right.attemptNumber);
      for (const [index, attempt] of sorted.entries()) {
        const expectedNumber = index + 1;
        if (attempt.attemptNumber !== expectedNumber || expectedNumber > PUBLISH_MAX_ATTEMPTS) {
          return {
            ok: false,
            code: "conflict",
            message:
              "Stored publish attempt numbers are not contiguous and bounded for the target revision.",
          };
        }
        const reference = sorted[0];
        if (
          reference === undefined ||
          attempt.channel !== reference.channel ||
          attempt.format !== reference.format ||
          attempt.title !== reference.title ||
          attempt.account !== reference.account ||
          attempt.bindingSha256 !== reference.bindingSha256
        ) {
          return {
            ok: false,
            code: "conflict",
            message:
              "Stored publish attempts for one target revision disagree on snapshot metadata.",
          };
        }
        if (expectedNumber === 1) {
          if (attempt.parentAttemptId !== null) {
            return {
              ok: false,
              code: "conflict",
              message: "Initial publish attempt must not reference a parent attempt.",
            };
          }
          continue;
        }
        const parent = sorted[index - 1];
        const parentReceipt = parent === undefined ? undefined : receiptsByAttemptId.get(parent.id);
        if (
          parent === undefined ||
          parentReceipt === undefined ||
          attempt.parentAttemptId !== parent.id ||
          parent.status !== "failed" ||
          parentReceipt.outcome !== "failed" ||
          Date.parse(attempt.createdAt) < Date.parse(parent.createdAt) ||
          Date.parse(attempt.createdAt) < Date.parse(parent.updatedAt) ||
          (parentReceipt.reconciledFromUnknown &&
            (parentReceipt.reconciledAt === null ||
              Date.parse(attempt.createdAt) < Date.parse(parentReceipt.reconciledAt)))
        ) {
          return {
            ok: false,
            code: "conflict",
            message:
              "Stored publish retry is not linked to a settled failed prior attempt of the same target revision.",
          };
        }
      }
    }
    const events: PublishEvent[] = [];
    const eventsById = new Map<string, PublishEvent>();
    const eventsByAttemptId = new Map<string, Map<PublishEventKind, PublishEvent>>();
    for (const row of eventRows) {
      const event = rowToPublishEvent(row);
      if (event === null || event.workspaceId !== workspaceId || eventsById.has(event.id)) {
        return {
          ok: false,
          code: "conflict",
          message: "Stored publish event failed integrity validation for the target workspace.",
        };
      }
      const attempt = attemptsById.get(event.attemptId);
      if (
        attempt === undefined ||
        attempt.workspaceId !== workspaceId ||
        attempt.targetId !== event.targetId
      ) {
        return {
          ok: false,
          code: "conflict",
          message:
            "Stored publish event references a missing attempt or target in the target workspace.",
        };
      }
      const byKind = eventsByAttemptId.get(event.attemptId) ?? new Map();
      if (byKind.has(event.kind)) {
        return {
          ok: false,
          code: "conflict",
          message: "Stored publish event duplicates an attempt lifecycle event.",
        };
      }
      byKind.set(event.kind, event);
      eventsByAttemptId.set(event.attemptId, byKind);
      events.push(event);
      eventsById.set(event.id, event);
    }
    for (const attempt of attempts) {
      const receipt = receiptsByAttemptId.get(attempt.id);
      if (receipt === undefined) {
        return {
          ok: false,
          code: "conflict",
          message: "Stored publish attempt is missing its receipt in the target workspace.",
        };
      }
      const byKind = eventsByAttemptId.get(attempt.id);
      const creationKind: PublishEventKind =
        attempt.attemptNumber === 1 ? "attempt-claimed" : "attempt-retried";
      const initialOutcome: PublishOutcome = receipt.reconciledFromUnknown
        ? "unknown"
        : receipt.outcome;
      const expectedEventCount = receipt.reconciledFromUnknown ? 3 : 2;
      const claimed = byKind?.get(creationKind);
      const recorded = byKind?.get("receipt-recorded");
      const reconciled = byKind?.get("receipt-reconciled");
      if (
        byKind === undefined ||
        byKind.size !== expectedEventCount ||
        claimed === undefined ||
        claimed.outcome !== initialOutcome ||
        claimed.occurredAt !== attempt.createdAt ||
        recorded === undefined ||
        recorded.outcome !== initialOutcome ||
        recorded.occurredAt !== receipt.createdAt
      ) {
        return {
          ok: false,
          code: "conflict",
          message: "Stored publish attempt lifecycle events are incomplete or inconsistent.",
        };
      }
      if (receipt.reconciledFromUnknown) {
        if (
          reconciled === undefined ||
          receipt.reconciledAt === null ||
          reconciled.outcome !== receipt.outcome ||
          reconciled.occurredAt !== receipt.reconciledAt
        ) {
          return {
            ok: false,
            code: "conflict",
            message: "Stored publish reconciliation event does not match its receipt.",
          };
        }
      } else if (reconciled !== undefined) {
        return {
          ok: false,
          code: "conflict",
          message: "Stored publish receipt has an unexpected reconciliation event.",
        };
      }
    }
    return {
      ok: true,
      attempts,
      receipts,
      events,
      attemptsById,
      attemptsByIdempotencyKey,
      receiptsById,
      receiptsByAttemptId,
      receiptsByReconciliationKey,
    };
  } catch {
    return {
      ok: false,
      code: "conflict",
      message: "Stored publish queue rows could not be validated for the target workspace.",
    };
  }
}

export type StudioQueueStudioResult =
  | {
      readonly ok: true;
      readonly attempts: PublishAttempt[];
      readonly receipts: PublishReceipt[];
      readonly events: PublishEvent[];
      readonly analytics: PublishAnalytics;
    }
  | {
      readonly ok: false;
      readonly code: "invalid" | "conflict";
      readonly message: string;
      readonly issues?: readonly string[];
    };

export type StudioQueueMutationResult =
  | {
      readonly ok: true;
      readonly applied: boolean;
      readonly attempt: PublishAttempt;
      readonly receipt: PublishReceipt;
      readonly attempts: PublishAttempt[];
      readonly receipts: PublishReceipt[];
      readonly events: PublishEvent[];
      readonly analytics: PublishAnalytics;
    }
  | {
      readonly ok: false;
      readonly code: "invalid" | "conflict";
      readonly message: string;
      readonly issues?: readonly string[];
    };

function queueFailure(
  message: string,
  code: "invalid" | "conflict" = "conflict",
): { readonly ok: false; readonly code: "invalid" | "conflict"; readonly message: string } {
  return { ok: false, code, message };
}

function queueResultFromData(
  workspaceId: WorkspaceId,
  data: Extract<ValidatedQueueData, { readonly ok: true }>,
  nowIso: string,
): StudioQueueStudioResult {
  return {
    ok: true,
    attempts: data.attempts,
    receipts: data.receipts,
    events: data.events,
    analytics: computePublishAnalytics(
      workspaceId,
      data.attempts,
      data.receipts,
      data.events,
      nowIso,
    ),
  };
}

export function getStudioQueueStudioData(
  db: DatabaseSync,
  workspaceId: WorkspaceId,
  nowIso: string,
): StudioQueueStudioResult {
  try {
    db.exec("BEGIN IMMEDIATE");
  } catch {
    return queueFailure("Local Studio publish queue is busy. Reload and try again.");
  }
  try {
    const data = loadValidatedQueueData(db, workspaceId);
    if (!data.ok) {
      db.exec("ROLLBACK");
      return queueFailure(data.message);
    }
    const result = queueResultFromData(workspaceId, data, nowIso);
    db.exec("COMMIT");
    return result;
  } catch {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Transaction may already have been rolled back by SQLite.
    }
    return queueFailure("Local Studio publish queue could not be read. Reload and try again.");
  }
}

function publishTargetPreconditionFailure(
  db: DatabaseSync,
  workspaceId: WorkspaceId,
  targetData: Extract<ValidatedTargetData, { readonly ok: true }>,
  targetId: string,
  expectedRevision: number,
  expectedBindingSha256: string,
  nowIso: string,
):
  | { readonly ok: true; readonly target: ReviewTarget }
  | {
      readonly ok: false;
      readonly code: "conflict";
      readonly message: string;
    } {
  const target = targetData.targetsById.get(targetId);
  if (
    target === undefined ||
    target.workspaceId !== workspaceId ||
    target.status !== "approved" ||
    target.revision !== expectedRevision ||
    target.bindingSha256 !== expectedBindingSha256 ||
    target.approvalId === null
  ) {
    return {
      ok: false,
      code: "conflict",
      message:
        "Publish target was not found in the target workspace, is not approved, or has a stale revision or snapshot binding. Reload and try again.",
    };
  }
  const approval = targetData.approvalsById.get(target.approvalId);
  if (
    approval === undefined ||
    approval.status !== "approved" ||
    approval.targetId !== target.id ||
    approval.targetRevision !== target.revision ||
    approval.bindingSha256 !== target.bindingSha256 ||
    approval.approvedAt !== target.approvedAt
  ) {
    return {
      ok: false,
      code: "conflict",
      message:
        "Publish target approval binding is no longer current for the target workspace. Reload and try again.",
    };
  }
  if (targetCurrentSnapshotReason(db, workspaceId, target) !== null) {
    return {
      ok: false,
      code: "conflict",
      message:
        "Publish target snapshot is no longer current for its render job, draft, brand, channel, or media artifact. Create and approve a fresh target.",
    };
  }
  if (Date.parse(target.scheduledAt) > Date.parse(nowIso)) {
    return {
      ok: false,
      code: "conflict",
      message:
        "Publish target KST slot is not due yet for simulated queue processing. Reload after the scheduled slot passes.",
    };
  }
  return { ok: true, target };
}

function publishEventMessage(
  kind: PublishEventKind,
  attemptNumber: number,
  outcome: PublishOutcome,
  reference: string | null,
): string {
  if (kind === "attempt-claimed") {
    return `Simulated publish claim for attempt ${attemptNumber} recorded outcome ${outcome}.`;
  }
  if (kind === "attempt-retried") {
    return `Simulated bounded publish retry attempt ${attemptNumber} recorded outcome ${outcome}.`;
  }
  if (kind === "receipt-recorded") {
    return `Simulated receipt ${reference ?? ""} recorded outcome ${outcome} (offline only).`.replace(
      "  ",
      " ",
    );
  }
  return `Simulated unknown receipt reconciled to outcome ${outcome} (offline only).`;
}

function insertPublishAttemptRow(db: DatabaseSync, attempt: PublishAttempt): boolean {
  const result = db
    .prepare(
      `INSERT INTO publish_attempts (
         id, workspace_id, target_id, parent_attempt_id, target_revision, binding_sha256,
         channel, format, title, account, idempotency_key, attempt_number, status,
         simulated_only, revision, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
    )
    .run(
      attempt.id,
      attempt.workspaceId,
      attempt.targetId,
      attempt.parentAttemptId,
      attempt.targetRevision,
      attempt.bindingSha256,
      attempt.channel,
      attempt.format,
      attempt.title,
      attempt.account,
      attempt.idempotencyKey,
      attempt.attemptNumber,
      attempt.status,
      attempt.revision,
      attempt.createdAt,
      attempt.updatedAt,
    );
  return Number(result.changes) === 1;
}

function insertPublishReceiptRow(db: DatabaseSync, receipt: PublishReceipt): boolean {
  const result = db
    .prepare(
      `INSERT INTO publish_receipts (
         id, workspace_id, attempt_id, target_id, target_revision, binding_sha256,
         channel, format, title, account, idempotency_key, outcome, retryable,
         simulated_only, reference, message, reconciled_from_unknown, reconciled_at,
         reconciliation_idempotency_key, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      receipt.id,
      receipt.workspaceId,
      receipt.attemptId,
      receipt.targetId,
      receipt.targetRevision,
      receipt.bindingSha256,
      receipt.channel,
      receipt.format,
      receipt.title,
      receipt.account,
      receipt.idempotencyKey,
      receipt.outcome,
      receipt.retryable ? 1 : 0,
      receipt.reference,
      receipt.message,
      receipt.reconciledFromUnknown ? 1 : 0,
      receipt.reconciledAt,
      receipt.reconciliationIdempotencyKey,
      receipt.createdAt,
      receipt.updatedAt,
    );
  return Number(result.changes) === 1;
}

function insertPublishEventRow(db: DatabaseSync, event: PublishEvent): boolean {
  const result = db
    .prepare(
      `INSERT INTO publish_events (
         id, workspace_id, attempt_id, target_id, kind, outcome, message, occurred_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      event.id,
      event.workspaceId,
      event.attemptId,
      event.targetId,
      event.kind,
      event.outcome,
      event.message,
      event.occurredAt,
    );
  return Number(result.changes) === 1;
}

function makePublishAttempt(input: {
  readonly id: string;
  readonly workspaceId: WorkspaceId;
  readonly target: ReviewTarget;
  readonly parentAttemptId: string | null;
  readonly attemptNumber: number;
  readonly idempotencyKey: string;
  readonly outcome: PublishOutcome;
  readonly createdAt: string;
}): PublishAttempt {
  return {
    id: input.id,
    workspaceId: input.workspaceId,
    targetId: input.target.id,
    parentAttemptId: input.parentAttemptId,
    targetRevision: input.target.revision,
    bindingSha256: input.target.bindingSha256,
    channel: input.target.channel,
    format: input.target.format,
    title: input.target.title,
    account: input.target.account,
    idempotencyKey: input.idempotencyKey,
    attemptNumber: input.attemptNumber,
    status: publishAttemptStatusForOutcome(input.outcome),
    simulatedOnly: true,
    revision: 1,
    createdAt: input.createdAt,
    updatedAt: input.createdAt,
  };
}

function makePublishReceipt(input: {
  readonly id: string;
  readonly attempt: PublishAttempt;
  readonly idempotencyKey: string;
  readonly outcome: PublishOutcome;
  readonly createdAt: string;
}): PublishReceipt {
  const reference = `sim_${randomUUID()}`;
  const message = `Simulated offline publish receipt outcome ${input.outcome} for attempt ${input.attempt.attemptNumber}.`;
  return {
    id: input.id,
    workspaceId: input.attempt.workspaceId,
    attemptId: input.attempt.id,
    targetId: input.attempt.targetId,
    targetRevision: input.attempt.targetRevision,
    bindingSha256: input.attempt.bindingSha256,
    channel: input.attempt.channel,
    format: input.attempt.format,
    title: input.attempt.title,
    account: input.attempt.account,
    idempotencyKey: input.idempotencyKey,
    outcome: input.outcome,
    retryable: input.outcome === "failed",
    simulatedOnly: true,
    reference,
    message,
    reconciledFromUnknown: false,
    reconciledAt: null,
    reconciliationIdempotencyKey: null,
    createdAt: input.createdAt,
    updatedAt: input.createdAt,
  };
}

function makePublishCreationEvents(input: {
  readonly attempt: PublishAttempt;
  readonly receipt: PublishReceipt;
}): PublishEvent[] {
  const creationKind: PublishEventKind =
    input.attempt.attemptNumber === 1 ? "attempt-claimed" : "attempt-retried";
  return [
    {
      id: `evt_${randomUUID()}`,
      workspaceId: input.attempt.workspaceId,
      attemptId: input.attempt.id,
      targetId: input.attempt.targetId,
      kind: creationKind,
      outcome: input.receipt.outcome,
      message: publishEventMessage(
        creationKind,
        input.attempt.attemptNumber,
        input.receipt.outcome,
        null,
      ),
      occurredAt: input.attempt.createdAt,
    },
    {
      id: `evt_${randomUUID()}`,
      workspaceId: input.attempt.workspaceId,
      attemptId: input.attempt.id,
      targetId: input.attempt.targetId,
      kind: "receipt-recorded",
      outcome: input.receipt.outcome,
      message: publishEventMessage(
        "receipt-recorded",
        input.attempt.attemptNumber,
        input.receipt.outcome,
        input.receipt.reference,
      ),
      occurredAt: input.receipt.createdAt,
    },
  ];
}

interface QueueMutationSnapshot {
  readonly attempt: PublishAttempt;
  readonly receipt: PublishReceipt;
}

function queueMutationResult(
  workspaceId: WorkspaceId,
  data: Extract<ValidatedQueueData, { readonly ok: true }>,
  mutation: QueueMutationSnapshot,
  applied: boolean,
  nowIso: string,
): StudioQueueMutationResult {
  return {
    ok: true,
    applied,
    attempt: mutation.attempt,
    receipt: mutation.receipt,
    attempts: data.attempts,
    receipts: data.receipts,
    events: data.events,
    analytics: computePublishAnalytics(
      workspaceId,
      data.attempts,
      data.receipts,
      data.events,
      nowIso,
    ),
  };
}

export interface ClaimStudioPublishTargetInput {
  readonly workspaceId: WorkspaceId;
  readonly targetId: string;
  readonly expectedRevision: number;
  readonly confirmedBindingSha256: string;
  readonly idempotencyKey: string;
  readonly simulatedOutcome?: PublishOutcome;
  readonly nowIso: string;
}

export function claimStudioPublishTarget(
  db: DatabaseSync,
  claim: ClaimStudioPublishTargetInput,
): StudioQueueMutationResult {
  try {
    db.exec("BEGIN IMMEDIATE");
  } catch {
    return queueFailure("Local Studio publish queue is busy. Reload and try again.");
  }
  try {
    const initial = loadValidatedQueueData(db, claim.workspaceId);
    if (!initial.ok) {
      db.exec("ROLLBACK");
      return queueFailure(initial.message);
    }
    const existing = initial.attemptsByIdempotencyKey.get(claim.idempotencyKey);
    if (existing !== undefined) {
      const existingReceipt = initial.receiptsByAttemptId.get(existing.id);
      if (existingReceipt === undefined) {
        db.exec("ROLLBACK");
        return queueFailure("Stored publish attempt is missing its durable receipt.");
      }
      const requestedOutcome =
        claim.simulatedOutcome ?? publishDefaultOutcomeForChannel(existing.channel);
      const initialOutcome = existingReceipt.reconciledFromUnknown
        ? "unknown"
        : existingReceipt.outcome;
      if (
        existing.attemptNumber !== 1 ||
        existing.parentAttemptId !== null ||
        existing.targetId !== claim.targetId ||
        existing.targetRevision !== claim.expectedRevision ||
        existing.bindingSha256 !== claim.confirmedBindingSha256 ||
        requestedOutcome !== initialOutcome
      ) {
        db.exec("ROLLBACK");
        return queueFailure(
          "Publish idempotency key was already used for a different claim request. Reload and try again.",
        );
      }
      const replay = queueMutationResult(
        claim.workspaceId,
        initial,
        { attempt: existing, receipt: existingReceipt },
        false,
        claim.nowIso,
      );
      db.exec("COMMIT");
      return replay;
    }
    const targetData = loadValidatedTargetData(db, claim.workspaceId);
    if (!targetData.ok) {
      db.exec("ROLLBACK");
      return queueFailure(targetData.message);
    }
    const precondition = publishTargetPreconditionFailure(
      db,
      claim.workspaceId,
      targetData,
      claim.targetId,
      claim.expectedRevision,
      claim.confirmedBindingSha256,
      claim.nowIso,
    );
    if (!precondition.ok) {
      db.exec("ROLLBACK");
      return queueFailure(precondition.message);
    }
    const duplicateRevision = initial.attempts.some(
      (attempt) =>
        attempt.targetId === claim.targetId && attempt.targetRevision === claim.expectedRevision,
    );
    if (duplicateRevision) {
      db.exec("ROLLBACK");
      return queueFailure(
        "This approved target revision already has a durable publish attempt. Use the bounded retry or reconciliation flow instead.",
      );
    }
    const outcome =
      claim.simulatedOutcome ?? publishDefaultOutcomeForChannel(precondition.target.channel);
    const attempt = makePublishAttempt({
      id: `att_${randomUUID()}`,
      workspaceId: claim.workspaceId,
      target: precondition.target,
      parentAttemptId: null,
      attemptNumber: 1,
      idempotencyKey: claim.idempotencyKey,
      outcome,
      createdAt: claim.nowIso,
    });
    const receipt = makePublishReceipt({
      id: `rcp_${randomUUID()}`,
      attempt,
      idempotencyKey: claim.idempotencyKey,
      outcome,
      createdAt: claim.nowIso,
    });
    const events = makePublishCreationEvents({ attempt, receipt });
    if (
      !insertPublishAttemptRow(db, attempt) ||
      !insertPublishReceiptRow(db, receipt) ||
      !events.every((event) => insertPublishEventRow(db, event))
    ) {
      db.exec("ROLLBACK");
      return queueFailure(
        "Simulated publish claim conflicted with concurrent workspace state. Reload and try again.",
      );
    }
    const finalData = loadValidatedQueueData(db, claim.workspaceId);
    if (!finalData.ok) {
      db.exec("ROLLBACK");
      return queueFailure(finalData.message);
    }
    const storedAttempt = finalData.attemptsById.get(attempt.id);
    const storedReceipt = finalData.receiptsByAttemptId.get(attempt.id);
    if (storedAttempt === undefined || storedReceipt === undefined) {
      db.exec("ROLLBACK");
      return queueFailure(
        "Simulated publish claim could not be read back for the target workspace.",
      );
    }
    db.exec("COMMIT");
    return queueMutationResult(
      claim.workspaceId,
      finalData,
      { attempt: storedAttempt, receipt: storedReceipt },
      true,
      claim.nowIso,
    );
  } catch {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Transaction may already have been rolled back by SQLite.
    }
    return queueFailure(
      "Simulated publish claim conflicted with concurrent or damaged workspace state. Reload and try again.",
    );
  }
}

export interface RetryStudioPublishAttemptInput {
  readonly workspaceId: WorkspaceId;
  readonly attemptId: string;
  readonly expectedAttemptRevision: number;
  readonly idempotencyKey: string;
  readonly simulatedOutcome?: PublishOutcome;
  readonly nowIso: string;
}

export function retryStudioPublishAttempt(
  db: DatabaseSync,
  retry: RetryStudioPublishAttemptInput,
): StudioQueueMutationResult {
  try {
    db.exec("BEGIN IMMEDIATE");
  } catch {
    return queueFailure("Local Studio publish queue is busy. Reload and try again.");
  }
  try {
    const initial = loadValidatedQueueData(db, retry.workspaceId);
    if (!initial.ok) {
      db.exec("ROLLBACK");
      return queueFailure(initial.message);
    }
    const existing = initial.attemptsByIdempotencyKey.get(retry.idempotencyKey);
    if (existing !== undefined) {
      const existingReceipt = initial.receiptsByAttemptId.get(existing.id);
      const parent = initial.attemptsById.get(retry.attemptId);
      const parentReceipt =
        parent === undefined ? undefined : initial.receiptsByAttemptId.get(parent.id);
      if (
        existingReceipt === undefined ||
        parent === undefined ||
        parentReceipt === undefined ||
        existing.attemptNumber < 2 ||
        existing.attemptNumber > PUBLISH_MAX_ATTEMPTS ||
        existing.attemptNumber !== parent.attemptNumber + 1 ||
        existing.parentAttemptId !== retry.attemptId ||
        parent.revision !== retry.expectedAttemptRevision ||
        parent.status !== "failed" ||
        parentReceipt.outcome !== "failed" ||
        (parentReceipt.reconciledFromUnknown &&
          (parentReceipt.reconciledAt === null ||
            Date.parse(existing.createdAt) < Date.parse(parentReceipt.reconciledAt))) ||
        existing.targetId !== parent.targetId ||
        existing.targetRevision !== parent.targetRevision ||
        existing.bindingSha256 !== parent.bindingSha256 ||
        existing.channel !== parent.channel ||
        existing.format !== parent.format ||
        existing.title !== parent.title ||
        existing.account !== parent.account ||
        (retry.simulatedOutcome ?? publishDefaultOutcomeForChannel(existing.channel)) !==
          (existingReceipt.reconciledFromUnknown ? "unknown" : existingReceipt.outcome)
      ) {
        db.exec("ROLLBACK");
        return queueFailure(
          "Publish idempotency key was already used for a different retry request. Reload and try again.",
        );
      }
      const replay = queueMutationResult(
        retry.workspaceId,
        initial,
        { attempt: existing, receipt: existingReceipt },
        false,
        retry.nowIso,
      );
      db.exec("COMMIT");
      return replay;
    }
    const parent = initial.attemptsById.get(retry.attemptId);
    const parentReceipt =
      parent === undefined ? undefined : initial.receiptsByAttemptId.get(parent.id);
    if (
      parent === undefined ||
      parentReceipt === undefined ||
      parent.workspaceId !== retry.workspaceId
    ) {
      db.exec("ROLLBACK");
      return queueFailure(
        "Publish attempt was not found in the target workspace. Reload and try again.",
      );
    }
    if (parent.revision !== retry.expectedAttemptRevision) {
      db.exec("ROLLBACK");
      return queueFailure("Publish attempt has a stale revision. Reload and try again.");
    }
    if (parent.status === "unknown" || parentReceipt.outcome === "unknown") {
      db.exec("ROLLBACK");
      return queueFailure(
        "Unknown publish receipt must be reconciled before any bounded retry is allowed.",
      );
    }
    if (parent.status !== "failed" || parentReceipt.outcome !== "failed") {
      db.exec("ROLLBACK");
      return queueFailure(
        "Only a failed simulated publish attempt with a failed receipt can be retried.",
      );
    }
    if (
      parentReceipt.reconciledFromUnknown &&
      (parentReceipt.reconciledAt === null ||
        Date.parse(retry.nowIso) < Date.parse(parentReceipt.reconciledAt))
    ) {
      db.exec("ROLLBACK");
      return queueFailure(
        "Unknown publish receipt must be reconciled to a settled failed state before any bounded retry is allowed.",
      );
    }
    if (parent.attemptNumber >= PUBLISH_MAX_ATTEMPTS) {
      db.exec("ROLLBACK");
      return queueFailure(
        `Bounded retry limit reached: at most ${PUBLISH_MAX_ATTEMPTS} publish attempts are allowed for an approved target revision.`,
      );
    }
    if (
      initial.attempts.some((attempt) => attempt.parentAttemptId === parent.id) ||
      initial.attempts.some(
        (attempt) =>
          attempt.targetId === parent.targetId &&
          attempt.targetRevision === parent.targetRevision &&
          attempt.attemptNumber > parent.attemptNumber,
      )
    ) {
      db.exec("ROLLBACK");
      return queueFailure(
        "A later publish attempt already exists for this approved target revision. Reload and try again.",
      );
    }
    const targetData = loadValidatedTargetData(db, retry.workspaceId);
    if (!targetData.ok) {
      db.exec("ROLLBACK");
      return queueFailure(targetData.message);
    }
    const precondition = publishTargetPreconditionFailure(
      db,
      retry.workspaceId,
      targetData,
      parent.targetId,
      parent.targetRevision,
      parent.bindingSha256,
      retry.nowIso,
    );
    if (!precondition.ok) {
      db.exec("ROLLBACK");
      return queueFailure(precondition.message);
    }
    if (
      precondition.target.title !== parent.title ||
      precondition.target.account !== parent.account ||
      precondition.target.channel !== parent.channel ||
      precondition.target.format !== parent.format ||
      precondition.target.revision !== parent.targetRevision ||
      precondition.target.bindingSha256 !== parent.bindingSha256
    ) {
      db.exec("ROLLBACK");
      return queueFailure(
        "Publish target snapshot metadata no longer matches the retried attempt snapshot.",
      );
    }
    const outcome =
      retry.simulatedOutcome ?? publishDefaultOutcomeForChannel(precondition.target.channel);
    const attempt = makePublishAttempt({
      id: `att_${randomUUID()}`,
      workspaceId: retry.workspaceId,
      target: precondition.target,
      parentAttemptId: parent.id,
      attemptNumber: parent.attemptNumber + 1,
      idempotencyKey: retry.idempotencyKey,
      outcome,
      createdAt: retry.nowIso,
    });
    const receipt = makePublishReceipt({
      id: `rcp_${randomUUID()}`,
      attempt,
      idempotencyKey: retry.idempotencyKey,
      outcome,
      createdAt: retry.nowIso,
    });
    const events = makePublishCreationEvents({ attempt, receipt });
    if (
      !insertPublishAttemptRow(db, attempt) ||
      !insertPublishReceiptRow(db, receipt) ||
      !events.every((event) => insertPublishEventRow(db, event))
    ) {
      db.exec("ROLLBACK");
      return queueFailure(
        "Simulated publish retry conflicted with concurrent workspace state. Reload and try again.",
      );
    }
    const finalData = loadValidatedQueueData(db, retry.workspaceId);
    if (!finalData.ok) {
      db.exec("ROLLBACK");
      return queueFailure(finalData.message);
    }
    const storedAttempt = finalData.attemptsById.get(attempt.id);
    const storedReceipt = finalData.receiptsByAttemptId.get(attempt.id);
    if (storedAttempt === undefined || storedReceipt === undefined) {
      db.exec("ROLLBACK");
      return queueFailure(
        "Simulated publish retry could not be read back for the target workspace.",
      );
    }
    db.exec("COMMIT");
    return queueMutationResult(
      retry.workspaceId,
      finalData,
      { attempt: storedAttempt, receipt: storedReceipt },
      true,
      retry.nowIso,
    );
  } catch {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Transaction may already have been rolled back by SQLite.
    }
    return queueFailure(
      "Simulated publish retry conflicted with concurrent or damaged workspace state. Reload and try again.",
    );
  }
}

export interface ReconcileStudioPublishAttemptInput {
  readonly workspaceId: WorkspaceId;
  readonly attemptId: string;
  readonly expectedAttemptRevision: number;
  readonly idempotencyKey: string;
  readonly resolvedOutcome: PublishResolutionOutcome;
  readonly nowIso: string;
}

export function reconcileStudioPublishAttempt(
  db: DatabaseSync,
  reconcile: ReconcileStudioPublishAttemptInput,
): StudioQueueMutationResult {
  try {
    db.exec("BEGIN IMMEDIATE");
  } catch {
    return queueFailure("Local Studio publish queue is busy. Reload and try again.");
  }
  try {
    const initial = loadValidatedQueueData(db, reconcile.workspaceId);
    if (!initial.ok) {
      db.exec("ROLLBACK");
      return queueFailure(initial.message);
    }
    const existingReceipt = initial.receiptsByReconciliationKey.get(reconcile.idempotencyKey);
    if (existingReceipt !== undefined) {
      const existingAttempt = initial.attemptsById.get(existingReceipt.attemptId);
      if (
        existingAttempt === undefined ||
        !existingReceipt.reconciledFromUnknown ||
        existingAttempt.revision !== 2 ||
        reconcile.expectedAttemptRevision !== existingAttempt.revision - 1 ||
        existingAttempt.workspaceId !== reconcile.workspaceId ||
        existingReceipt.attemptId !== reconcile.attemptId ||
        existingReceipt.outcome !== reconcile.resolvedOutcome ||
        existingReceipt.title !== existingAttempt.title ||
        existingReceipt.account !== existingAttempt.account ||
        existingReceipt.channel !== existingAttempt.channel ||
        existingReceipt.format !== existingAttempt.format
      ) {
        db.exec("ROLLBACK");
        return queueFailure(
          "Publish reconciliation idempotency key was already used for a different reconciliation request. Reload and try again.",
        );
      }
      const replay = queueMutationResult(
        reconcile.workspaceId,
        initial,
        { attempt: existingAttempt, receipt: existingReceipt },
        false,
        reconcile.nowIso,
      );
      db.exec("COMMIT");
      return replay;
    }
    const attempt = initial.attemptsById.get(reconcile.attemptId);
    const receipt = attempt === undefined ? undefined : initial.receiptsByAttemptId.get(attempt.id);
    if (
      attempt === undefined ||
      receipt === undefined ||
      attempt.workspaceId !== reconcile.workspaceId
    ) {
      db.exec("ROLLBACK");
      return queueFailure(
        "Publish attempt was not found in the target workspace. Reload and try again.",
      );
    }
    if (reconcile.expectedAttemptRevision !== 1) {
      db.exec("ROLLBACK");
      return queueFailure(
        "Publish attempt has an impossible reconciliation revision. Reload and try again.",
      );
    }
    if (attempt.revision !== reconcile.expectedAttemptRevision) {
      db.exec("ROLLBACK");
      return queueFailure("Publish attempt has a stale revision. Reload and try again.");
    }
    if (attempt.status !== "unknown" || receipt.outcome !== "unknown") {
      db.exec("ROLLBACK");
      return queueFailure("Only an unknown simulated publish receipt can be reconciled.");
    }
    const targetData = loadValidatedTargetData(db, reconcile.workspaceId);
    if (!targetData.ok) {
      db.exec("ROLLBACK");
      return queueFailure(targetData.message);
    }
    const precondition = publishTargetPreconditionFailure(
      db,
      reconcile.workspaceId,
      targetData,
      attempt.targetId,
      attempt.targetRevision,
      attempt.bindingSha256,
      reconcile.nowIso,
    );
    if (!precondition.ok) {
      db.exec("ROLLBACK");
      return queueFailure(precondition.message);
    }
    if (
      precondition.target.title !== attempt.title ||
      precondition.target.account !== attempt.account ||
      precondition.target.channel !== attempt.channel ||
      precondition.target.format !== attempt.format ||
      precondition.target.revision !== attempt.targetRevision ||
      precondition.target.bindingSha256 !== attempt.bindingSha256
    ) {
      db.exec("ROLLBACK");
      return queueFailure(
        "Publish target snapshot metadata no longer matches the reconciled attempt snapshot.",
      );
    }
    const status = publishAttemptStatusForOutcome(reconcile.resolvedOutcome);
    const retryable = reconcile.resolvedOutcome === "failed" ? 1 : 0;
    const receiptUpdate = db
      .prepare(
        `UPDATE publish_receipts
         SET outcome = ?, retryable = ?, reconciled_from_unknown = 1, reconciled_at = ?,
             reconciliation_idempotency_key = ?, updated_at = ?
         WHERE workspace_id = ? AND id = ? AND outcome = 'unknown'
           AND reconciled_from_unknown = 0`,
      )
      .run(
        reconcile.resolvedOutcome,
        retryable,
        reconcile.nowIso,
        reconcile.idempotencyKey,
        reconcile.nowIso,
        reconcile.workspaceId,
        receipt.id,
      );
    const attemptUpdate = db
      .prepare(
        `UPDATE publish_attempts
         SET status = ?, revision = revision + 1, updated_at = ?
         WHERE workspace_id = ? AND id = ? AND revision = ? AND status = 'unknown'`,
      )
      .run(
        status,
        reconcile.nowIso,
        reconcile.workspaceId,
        attempt.id,
        reconcile.expectedAttemptRevision,
      );
    const reconcileEvent: PublishEvent = {
      id: `evt_${randomUUID()}`,
      workspaceId: reconcile.workspaceId,
      attemptId: attempt.id,
      targetId: attempt.targetId,
      kind: "receipt-reconciled",
      outcome: reconcile.resolvedOutcome,
      message: publishEventMessage(
        "receipt-reconciled",
        attempt.attemptNumber,
        reconcile.resolvedOutcome,
        null,
      ),
      occurredAt: reconcile.nowIso,
    };
    if (
      Number(receiptUpdate.changes) !== 1 ||
      Number(attemptUpdate.changes) !== 1 ||
      !insertPublishEventRow(db, reconcileEvent)
    ) {
      db.exec("ROLLBACK");
      return queueFailure(
        "Simulated publish reconciliation conflicted with concurrent workspace state. Reload and try again.",
      );
    }
    const finalData = loadValidatedQueueData(db, reconcile.workspaceId);
    if (!finalData.ok) {
      db.exec("ROLLBACK");
      return queueFailure(finalData.message);
    }
    const storedAttempt = finalData.attemptsById.get(attempt.id);
    const storedReceipt = finalData.receiptsByAttemptId.get(attempt.id);
    if (storedAttempt === undefined || storedReceipt === undefined) {
      db.exec("ROLLBACK");
      return queueFailure(
        "Simulated publish reconciliation could not be read back for the target workspace.",
      );
    }
    db.exec("COMMIT");
    return queueMutationResult(
      reconcile.workspaceId,
      finalData,
      { attempt: storedAttempt, receipt: storedReceipt },
      true,
      reconcile.nowIso,
    );
  } catch {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Transaction may already have been rolled back by SQLite.
    }
    return queueFailure(
      "Simulated publish reconciliation conflicted with concurrent or damaged workspace state. Reload and try again.",
    );
  }
}
