import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { validateSourceInput } from "../src/index.ts";
import {
  BRAND_TONES,
  type BrandKit,
  type BrandKitInput,
  type BrandSnapshot,
  type BrandTone,
  type BudgetLedgerEntry,
  brandPresetFor,
  COST_ESTIMATE_TTL_MS,
  COST_EXECUTION_MODE,
  COST_FREE_PATH_KRW,
  COST_MOCK_LINE_ITEMS,
  COST_MOCK_TOTAL_KRW,
  type ComposerState,
  type ComposerStateInput,
  type CostApproval,
  type CostBudgetSummary,
  type CostEstimate,
  type CostReleaseDisposition,
  DELIVERY_FORMATS,
  type DeliveryFormat,
  isBrandTone,
  isCanonicalTargetCopy,
  isCostApprovalId,
  isCostEstimateId,
  isCostReleaseDisposition,
  isDeliveryFormat,
  isHexColor,
  isIncrementableRevision,
  isMediaAssetKind,
  isPublishAttemptId,
  isPublishIdempotencyKey,
  isPublishOutcome,
  isPublishResolutionOutcome,
  isScheduleSlotMinutes,
  isStoryboardSceneRole,
  isStoryChannel,
  isTargetAccount,
  isTargetId,
  isVideoArtifactId,
  isVideoArtifactKind,
  isVideoArtifactMimeType,
  isVideoJobId,
  isWorkspaceId,
  kstScheduleToUtc,
  MAX_VIDEO_ARTIFACT_BYTES,
  MEDIA_ASSET_KINDS,
  type MediaAsset,
  type MediaAssetKind,
  type PublishAnalytics,
  type PublishAttempt,
  type PublishEvent,
  type PublishOutcome,
  type PublishReceipt,
  type PublishResolutionOutcome,
  type ReviewTarget,
  type Source,
  type SourceInput,
  type SourceProvenance,
  STORY_CHANNELS,
  STORYBOARD_SCENE_ROLES,
  type StoryboardChannelCopies,
  type StoryboardDraft,
  type StoryboardDraftInput,
  type StoryboardScene,
  type StoryboardSceneRole,
  type StoryboardValueProposition,
  TARGET_CAPTION_MAX_LENGTH,
  TARGET_TITLE_MAX_LENGTH,
  type TargetApproval,
  type TargetInput,
  truncateTextUnits,
  VIDEO_ARTIFACT_KINDS,
  VIDEO_ARTIFACT_MIME_TYPES,
  type VideoArtifact,
  type VideoArtifactKind,
  type VideoArtifactMimeType,
  type VideoJobSnapshot,
  type VideoJobStatus,
  type VideoRenderJob,
  type VideoStudioState,
  type VideoStudioStateInput,
  type WorkspaceId,
  type WorkspaceSettings,
  type WorkspaceSettingsInput,
} from "../src/studio.ts";
import {
  approveStudioTarget,
  claimStudioPublishTarget,
  consumeStudioCostApproval,
  costBindingSha256,
  createStudioTarget,
  getStudioBrandKit,
  getStudioBudgetSummary,
  getStudioComposerState,
  getStudioCostApproval,
  getStudioCostEstimate,
  getStudioQueueStudioData,
  getStudioSource,
  getStudioStoryboardDraft,
  getStudioTargetStudioData,
  getStudioVideoArtifactContent,
  getStudioVideoRenderJob,
  getStudioVideoStudioState,
  getStudioWorkspaceSettings,
  insertStudioCostEstimate,
  insertStudioSource,
  insertStudioStoryboardDraft,
  insertStudioVideoArtifact,
  insertStudioVideoRenderJob,
  isStudioCostEstimateBindingCurrent,
  listStudioBudgetLedgerEntries,
  listStudioCostApprovals,
  listStudioCostEstimates,
  listStudioSources,
  listStudioStoryboardDrafts,
  listStudioVideoArtifacts,
  listStudioVideoRenderJobs,
  reapplyStudioStoryboardBrand,
  reconcileStudioPublishAttempt,
  releaseStudioCostApproval,
  reserveStudioCostApproval,
  resetStudioWorkspaceConfig,
  retryStudioPublishAttempt,
  revokeStudioTarget,
  sweepStudioCostState,
  updateStudioBrandKit,
  updateStudioComposerState,
  updateStudioSource,
  updateStudioStoryboardDraft,
  updateStudioTarget,
  updateStudioVideoStudioState,
  updateStudioWorkspaceSettings,
} from "./database.ts";

export type ListSourcesResult =
  | { readonly ok: true; readonly sources: Source[] }
  | { readonly ok: false; readonly code: "invalid"; readonly message: string };

export type SaveSourceResult =
  | { readonly ok: true; readonly source: Source; readonly created: boolean }
  | {
      readonly ok: false;
      readonly code: "invalid" | "conflict";
      readonly message: string;
      readonly issues?: readonly string[];
    };

export interface ServiceFailure {
  readonly ok: false;
  readonly code: "invalid" | "conflict";
  readonly message: string;
  readonly issues?: readonly string[];
}

export type BrandKitServiceResult =
  { readonly ok: true; readonly brandKit: BrandKit } | ServiceFailure;

export type WorkspaceSettingsServiceResult =
  { readonly ok: true; readonly settings: WorkspaceSettings } | ServiceFailure;

export type ResetWorkspaceConfigServiceResult =
  | { readonly ok: true; readonly brandKit: BrandKit; readonly settings: WorkspaceSettings }
  | ServiceFailure;

export type ListStoryboardDraftsResult =
  { readonly ok: true; readonly drafts: StoryboardDraft[] } | ServiceFailure;

export type SaveStoryboardDraftResult =
  | {
      readonly ok: true;
      readonly draft: StoryboardDraft;
      readonly created: boolean;
      readonly composerState?: ComposerState;
    }
  | ServiceFailure;

export type ComposerStateServiceResult =
  { readonly ok: true; readonly composerState: ComposerState } | ServiceFailure;

export type VideoStudioServiceResult =
  | {
      readonly ok: true;
      readonly videoState: VideoStudioState;
      readonly jobs: VideoRenderJob[];
      readonly artifacts: VideoArtifact[];
    }
  | ServiceFailure;

export type VideoStudioStateServiceResult =
  { readonly ok: true; readonly videoState: VideoStudioState } | ServiceFailure;

export type SaveVideoRenderJobResult =
  | {
      readonly ok: true;
      readonly job: VideoRenderJob;
      readonly videoState: VideoStudioState;
    }
  | ServiceFailure;

export type SaveVideoArtifactResult =
  | {
      readonly ok: true;
      readonly artifact: VideoArtifact;
      readonly job: VideoRenderJob;
    }
  | ServiceFailure;

export type VideoArtifactContentResult =
  | {
      readonly ok: true;
      readonly artifact: VideoArtifact;
      readonly bytes: Uint8Array;
    }
  | ServiceFailure;

export type CostStudioServiceResult =
  | {
      readonly ok: true;
      readonly estimates: CostEstimate[];
      readonly approvals: CostApproval[];
      readonly ledger: BudgetLedgerEntry[];
      readonly budget: CostBudgetSummary;
    }
  | ServiceFailure;

export type CreateCostEstimateServiceResult =
  | {
      readonly ok: true;
      readonly estimate: CostEstimate;
      readonly estimates: CostEstimate[];
      readonly approvals: CostApproval[];
      readonly ledger: BudgetLedgerEntry[];
      readonly budget: CostBudgetSummary;
    }
  | ServiceFailure;

export type CostApprovalActionServiceResult =
  | {
      readonly ok: true;
      readonly estimate: CostEstimate;
      readonly approval: CostApproval;
      readonly ledgerEntry: BudgetLedgerEntry;
      readonly estimates: CostEstimate[];
      readonly approvals: CostApproval[];
      readonly ledger: BudgetLedgerEntry[];
      readonly budget: CostBudgetSummary;
    }
  | ServiceFailure;

export type TargetStudioServiceResult =
  | {
      readonly ok: true;
      readonly targets: ReviewTarget[];
      readonly approvals: TargetApproval[];
    }
  | ServiceFailure;

export type TargetMutationServiceResult =
  | {
      readonly ok: true;
      readonly target: ReviewTarget;
      readonly approval: TargetApproval | null;
      readonly targets: ReviewTarget[];
      readonly approvals: TargetApproval[];
    }
  | ServiceFailure;

export type QueueStudioServiceResult =
  | {
      readonly ok: true;
      readonly attempts: PublishAttempt[];
      readonly receipts: PublishReceipt[];
      readonly events: PublishEvent[];
      readonly analytics: PublishAnalytics;
    }
  | ServiceFailure;

export type QueueMutationServiceResult =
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
  | ServiceFailure;

export interface StudioService {
  listSources(workspaceId: string): ListSourcesResult;
  saveSource(workspaceId: string, payload: unknown): SaveSourceResult;
  getBrandKit(workspaceId: string): BrandKitServiceResult;
  saveBrandKit(workspaceId: string, payload: unknown): BrandKitServiceResult;
  getSettings(workspaceId: string): WorkspaceSettingsServiceResult;
  saveSettings(workspaceId: string, payload: unknown): WorkspaceSettingsServiceResult;
  resetWorkspaceConfig(workspaceId: string, payload: unknown): ResetWorkspaceConfigServiceResult;
  listDrafts(workspaceId: string): ListStoryboardDraftsResult;
  saveDraft(workspaceId: string, payload: unknown): SaveStoryboardDraftResult;
  getComposerState(workspaceId: string): ComposerStateServiceResult;
  saveComposerState(workspaceId: string, payload: unknown): ComposerStateServiceResult;
  getVideoStudio(workspaceId: string): VideoStudioServiceResult;
  saveVideoStudioState(workspaceId: string, payload: unknown): VideoStudioStateServiceResult;
  createVideoJob(workspaceId: string, payload: unknown): SaveVideoRenderJobResult;
  saveVideoArtifact(workspaceId: string, payload: unknown): SaveVideoArtifactResult;
  getVideoArtifactContent(workspaceId: string, artifactId: string): VideoArtifactContentResult;
  getCostStudio(workspaceId: string): CostStudioServiceResult;
  createCostEstimate(workspaceId: string, payload: unknown): CreateCostEstimateServiceResult;
  approveCostEstimate(workspaceId: string, payload: unknown): CostApprovalActionServiceResult;
  consumeCostApproval(workspaceId: string, payload: unknown): CostApprovalActionServiceResult;
  releaseCostApproval(workspaceId: string, payload: unknown): CostApprovalActionServiceResult;
  getTargetStudio(workspaceId: string): TargetStudioServiceResult;
  createTarget(workspaceId: string, payload: unknown): TargetMutationServiceResult;
  saveTarget(workspaceId: string, payload: unknown): TargetMutationServiceResult;
  approveTarget(workspaceId: string, payload: unknown): TargetMutationServiceResult;
  revokeTarget(workspaceId: string, payload: unknown): TargetMutationServiceResult;
  getQueueStudio(workspaceId: string): QueueStudioServiceResult;
  claimPublishTarget(workspaceId: string, payload: unknown): QueueMutationServiceResult;
  retryPublishAttempt(workspaceId: string, payload: unknown): QueueMutationServiceResult;
  reconcilePublishAttempt(workspaceId: string, payload: unknown): QueueMutationServiceResult;
  getAnalyticsStudio(workspaceId: string): QueueStudioServiceResult;
}

export interface StudioServiceOptions {
  readonly now?: () => Date;
}

function invalid(message: string, issues?: readonly string[]): ServiceFailure {
  return issues === undefined
    ? { ok: false, code: "invalid", message }
    : { ok: false, code: "invalid", message, issues };
}

function conflict(message: string): ServiceFailure {
  return { ok: false, code: "conflict", message };
}

function failureResult(result: {
  readonly ok: false;
  readonly code: "invalid" | "conflict";
  readonly message: string;
  readonly issues?: readonly string[];
}): ServiceFailure {
  return result.issues === undefined
    ? { ok: false, code: result.code, message: result.message }
    : { ok: false, code: result.code, message: result.message, issues: result.issues };
}

function explicitSampleContent(input: SourceInput): string {
  const subject = input.title ?? input.url ?? `${input.kind} source`;
  return [
    `Explicit sample for ${input.kind}: ${subject}.`,
    "Stored locally as inert sample text from an explicit sample; no page or document was fetched.",
    "Edit these facts before reuse.",
  ].join("\n");
}

function validateBrandKitInput(
  input: unknown,
):
  | { readonly ok: true; readonly value: BrandKitInput }
  | { readonly ok: false; readonly issues: readonly string[] } {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, issues: ["brand kit input must be an object"] };
  }
  const record = input as Record<string, unknown>;
  const issues: string[] = [];

  let name = "";
  if (typeof record.name !== "string") {
    issues.push("name must be a string");
  } else {
    const trimmed = record.name.trim();
    if (trimmed.length === 0) issues.push("name must not be empty");
    else if (trimmed.length > 24) issues.push("name must be at most 24 characters");
    else if (
      Array.from(trimmed).some((character) => {
        const code = character.charCodeAt(0);
        return code < 32 || code === 127;
      })
    )
      issues.push("name must not contain control characters");
    else name = trimmed;
  }

  const colors: { accent: string; ink: string; paper: string } = { accent: "", ink: "", paper: "" };
  for (const colorKey of ["accent", "ink", "paper"] as const) {
    const raw = record[colorKey];
    if (typeof raw !== "string") {
      issues.push(`${colorKey} must be a string`);
      continue;
    }
    const trimmed = raw.trim();
    if (!isHexColor(trimmed)) {
      issues.push(`${colorKey} must be a 6-digit hex color like #RRGGBB`);
      continue;
    }
    colors[colorKey] = trimmed.toUpperCase();
  }

  let tone: BrandTone = BRAND_TONES[0];
  if (!isBrandTone(record.tone)) {
    issues.push(`tone must be one of: ${BRAND_TONES.join(", ")}`);
  } else {
    tone = record.tone;
  }

  const mediaAssets: MediaAsset[] = [];
  if (!Array.isArray(record.mediaAssets)) {
    issues.push("mediaAssets must be an array");
  } else {
    if (record.mediaAssets.length > 8) {
      issues.push("mediaAssets must contain at most 8 items");
    }
    const seenFilenames = new Set<string>();
    for (let index = 0; index < record.mediaAssets.length; index += 1) {
      const rawAsset = record.mediaAssets[index];
      if (typeof rawAsset !== "object" || rawAsset === null || Array.isArray(rawAsset)) {
        issues.push(`mediaAssets[${index}] must be an object`);
        continue;
      }
      const asset = rawAsset as Record<string, unknown>;
      let kind: MediaAssetKind | null = null;
      if (!isMediaAssetKind(asset.kind)) {
        issues.push(`mediaAssets[${index}].kind must be one of: ${MEDIA_ASSET_KINDS.join(", ")}`);
      } else {
        kind = asset.kind;
      }

      let label = "";
      if (typeof asset.label !== "string") {
        issues.push(`mediaAssets[${index}].label must be a string`);
      } else {
        const trimmed = asset.label.trim();
        if (trimmed.length === 0) issues.push(`mediaAssets[${index}].label must not be empty`);
        else if (trimmed.length > 60)
          issues.push(`mediaAssets[${index}].label must be at most 60 characters`);
        else if (
          Array.from(trimmed).some((character) => {
            const code = character.charCodeAt(0);
            return code < 32 || code === 127;
          })
        )
          issues.push(`mediaAssets[${index}].label must not contain control characters`);
        else label = trimmed;
      }

      let filename = "";
      if (typeof asset.filename !== "string") {
        issues.push(`mediaAssets[${index}].filename must be a string`);
      } else {
        const trimmed = asset.filename.trim();
        if (trimmed.length === 0) issues.push(`mediaAssets[${index}].filename must not be empty`);
        else if (trimmed.length > 120)
          issues.push(`mediaAssets[${index}].filename must be at most 120 characters`);
        else if (
          Array.from(trimmed).some((character) => {
            const code = character.charCodeAt(0);
            return code < 32 || code === 127;
          })
        )
          issues.push(`mediaAssets[${index}].filename must not contain control characters`);
        else if (
          trimmed.includes("/") ||
          trimmed.includes("\\") ||
          trimmed.includes(":") ||
          trimmed.includes("?") ||
          trimmed.includes("#")
        ) {
          issues.push(
            `mediaAssets[${index}].filename must be a safe local filename without paths or URLs`,
          );
        } else if (trimmed === "." || trimmed === ".." || trimmed.startsWith(".")) {
          issues.push(
            `mediaAssets[${index}].filename must not be a relative path or start with a dot`,
          );
        } else {
          const key = trimmed.toLowerCase();
          if (seenFilenames.has(key)) {
            issues.push(`mediaAssets[${index}].filename must be unique`);
          } else {
            seenFilenames.add(key);
            filename = trimmed;
          }
        }
      }

      if (kind !== null && label !== "" && filename !== "") {
        mediaAssets.push({ kind, label, filename });
      }
    }
  }

  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: { name, accent: colors.accent, ink: colors.ink, paper: colors.paper, tone, mediaAssets },
  };
}

function validateWorkspaceSettingsInput(
  input: unknown,
):
  | { readonly ok: true; readonly value: WorkspaceSettingsInput }
  | { readonly ok: false; readonly issues: readonly string[] } {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, issues: ["settings input must be an object"] };
  }
  const record = input as Record<string, unknown>;
  const issues: string[] = [];

  let defaultFormats: DeliveryFormat[] = [];
  if (!Array.isArray(record.defaultFormats)) {
    issues.push("defaultFormats must be an array");
  } else {
    const seenFormats = new Set<string>();
    let formatsValid = true;
    for (const rawFormat of record.defaultFormats) {
      if (!isDeliveryFormat(rawFormat)) {
        issues.push(`defaultFormats must contain only: ${DELIVERY_FORMATS.join(", ")}`);
        formatsValid = false;
        break;
      }
      if (seenFormats.has(rawFormat)) {
        issues.push("defaultFormats must not contain duplicates");
        formatsValid = false;
        break;
      }
      seenFormats.add(rawFormat);
    }
    if (formatsValid) {
      if (seenFormats.size === 0) {
        issues.push("defaultFormats must contain at least one format");
      } else {
        defaultFormats = DELIVERY_FORMATS.filter((format) => seenFormats.has(format));
      }
    }
  }

  if (record.scheduleTimezone !== "Asia/Seoul") {
    issues.push("scheduleTimezone must be Asia/Seoul");
  }

  let scheduleSlotMinutes: WorkspaceSettingsInput["scheduleSlotMinutes"] = 15;
  if (!isScheduleSlotMinutes(record.scheduleSlotMinutes)) {
    issues.push("scheduleSlotMinutes must be one of: 15, 30, 60");
  } else {
    scheduleSlotMinutes = record.scheduleSlotMinutes;
  }

  const connections: { youtube: boolean; instagram: boolean; tiktok: boolean } = {
    youtube: false,
    instagram: false,
    tiktok: false,
  };
  if (
    typeof record.connections !== "object" ||
    record.connections === null ||
    Array.isArray(record.connections)
  ) {
    issues.push("connections must be an object");
  } else {
    const rawConnections = record.connections as Record<string, unknown>;
    const parsedConnections: {
      youtube?: boolean;
      instagram?: boolean;
      tiktok?: boolean;
    } = {};
    for (const service of ["youtube", "instagram", "tiktok"] as const) {
      if (typeof rawConnections[service] !== "boolean") {
        issues.push(`connections.${service} must be a boolean`);
      } else {
        parsedConnections[service] = rawConnections[service];
      }
    }
    if (
      parsedConnections.youtube !== undefined &&
      parsedConnections.instagram !== undefined &&
      parsedConnections.tiktok !== undefined
    ) {
      connections.youtube = parsedConnections.youtube;
      connections.instagram = parsedConnections.instagram;
      connections.tiktok = parsedConnections.tiktok;
    }
  }

  let monthlyBudgetKrw = 0;
  if (
    typeof record.monthlyBudgetKrw !== "number" ||
    !Number.isInteger(record.monthlyBudgetKrw) ||
    record.monthlyBudgetKrw < 0 ||
    record.monthlyBudgetKrw > 1_000_000_000
  ) {
    issues.push("monthlyBudgetKrw must be an integer between 0 and 1000000000");
  } else {
    monthlyBudgetKrw = record.monthlyBudgetKrw;
  }

  if (record.externalHosting !== false) {
    issues.push("externalHosting must remain disabled (false)");
  }

  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: {
      defaultFormats,
      scheduleTimezone: "Asia/Seoul",
      scheduleSlotMinutes,
      connections,
      monthlyBudgetKrw,
      externalHosting: false,
    },
  };
}

function hasControlCharacters(value: string): boolean {
  return Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127;
  });
}

function isResourceId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 128 &&
    !hasControlCharacters(value) &&
    value.trim() === value
  );
}

function readRequiredText(
  value: unknown,
  fieldName: string,
  maxLength: number,
  issues: string[],
): string | null {
  if (typeof value !== "string") {
    issues.push(`${fieldName} must be a string`);
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    issues.push(`${fieldName} must not be empty`);
    return null;
  }
  if (trimmed.length > maxLength) {
    issues.push(`${fieldName} must be at most ${maxLength} characters`);
    return null;
  }
  if (hasControlCharacters(trimmed)) {
    issues.push(`${fieldName} must not contain control characters`);
    return null;
  }
  return trimmed;
}

function validateStoryboardDraftInput(
  input: unknown,
):
  | { readonly ok: true; readonly value: StoryboardDraftInput }
  | { readonly ok: false; readonly issues: readonly string[] } {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, issues: ["storyboard input must be an object"] };
  }
  const record = input as Record<string, unknown>;
  const issues: string[] = [];

  const name = readRequiredText(record.name, "name", 60, issues);
  const tone = isBrandTone(record.tone) ? record.tone : null;
  if (tone === null) issues.push(`tone must be one of: ${BRAND_TONES.join(", ")}`);

  const scenes: StoryboardScene[] = [];
  if (!Array.isArray(record.scenes) || record.scenes.length !== 4) {
    issues.push("scenes must contain exactly 4 items");
  } else {
    const seenRoles = new Set<StoryboardSceneRole>();
    for (let index = 0; index < record.scenes.length; index += 1) {
      const rawScene = record.scenes[index];
      const prefix = `scenes[${index}]`;
      if (typeof rawScene !== "object" || rawScene === null || Array.isArray(rawScene)) {
        issues.push(`${prefix} must be an object`);
        continue;
      }
      const sceneRecord = rawScene as Record<string, unknown>;
      const role = isStoryboardSceneRole(sceneRecord.role) ? sceneRecord.role : null;
      if (role === null) {
        issues.push(`${prefix}.role must be one of: ${STORYBOARD_SCENE_ROLES.join(", ")}`);
      } else if (seenRoles.has(role)) {
        issues.push(`${prefix}.role must be unique`);
      } else {
        seenRoles.add(role);
      }
      const title = readRequiredText(sceneRecord.title, `${prefix}.title`, 60, issues);
      const script = readRequiredText(sceneRecord.script, `${prefix}.script`, 240, issues);
      const caption = readRequiredText(sceneRecord.caption, `${prefix}.caption`, 120, issues);
      let durationSeconds: number | null = null;
      if (
        typeof sceneRecord.durationSeconds !== "number" ||
        !Number.isInteger(sceneRecord.durationSeconds) ||
        sceneRecord.durationSeconds < 1 ||
        sceneRecord.durationSeconds > 30
      ) {
        issues.push(`${prefix}.durationSeconds must be an integer between 1 and 30`);
      } else {
        durationSeconds = sceneRecord.durationSeconds;
      }
      if (
        role !== null &&
        title !== null &&
        script !== null &&
        caption !== null &&
        durationSeconds !== null
      ) {
        scenes.push({ role, title, script, caption, durationSeconds });
      }
    }
    if (seenRoles.size !== STORYBOARD_SCENE_ROLES.length) {
      issues.push(`scenes must contain each role once: ${STORYBOARD_SCENE_ROLES.join(", ")}`);
    }
  }

  const channelCopies: Record<string, { title: string; caption: string }> = {};
  if (
    typeof record.channelCopies !== "object" ||
    record.channelCopies === null ||
    Array.isArray(record.channelCopies)
  ) {
    issues.push("channelCopies must be an object");
  } else {
    const copiesRecord = record.channelCopies as Record<string, unknown>;
    for (const channel of STORY_CHANNELS) {
      const rawCopy = copiesRecord[channel];
      const prefix = `channelCopies.${channel}`;
      if (typeof rawCopy !== "object" || rawCopy === null || Array.isArray(rawCopy)) {
        issues.push(`${prefix} must be an object`);
        continue;
      }
      const copyRecord = rawCopy as Record<string, unknown>;
      const title = readRequiredText(copyRecord.title, `${prefix}.title`, 60, issues);
      const caption = readRequiredText(copyRecord.caption, `${prefix}.caption`, 300, issues);
      if (title !== null && caption !== null) channelCopies[channel] = { title, caption };
    }
  }

  const captionsEnabled = record.captionsEnabled;
  if (typeof captionsEnabled !== "boolean") {
    issues.push("captionsEnabled must be a boolean");
  }

  if (issues.length > 0 || name === null || tone === null || typeof captionsEnabled !== "boolean") {
    return { ok: false, issues };
  }
  return {
    ok: true,
    value: {
      name,
      tone,
      scenes,
      channelCopies: channelCopies as unknown as StoryboardChannelCopies,
      captionsEnabled,
    },
  };
}

function validateComposerStateInput(
  input: unknown,
):
  | { readonly ok: true; readonly value: ComposerStateInput }
  | { readonly ok: false; readonly issues: readonly string[] } {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, issues: ["composer state input must be an object"] };
  }
  const record = input as Record<string, unknown>;
  const issues: string[] = [];
  let activeDraftId: string | null = null;
  if (record.activeDraftId !== null) {
    if (!isResourceId(record.activeDraftId)) {
      issues.push("activeDraftId must be null or a non-empty valid draft id");
    } else {
      activeDraftId = record.activeDraftId;
    }
  }
  const previewFormat = isDeliveryFormat(record.previewFormat) ? record.previewFormat : null;
  if (previewFormat === null) {
    issues.push(`previewFormat must be one of: ${DELIVERY_FORMATS.join(", ")}`);
  }
  const previewChannel = isStoryChannel(record.previewChannel) ? record.previewChannel : null;
  if (previewChannel === null) {
    issues.push(`previewChannel must be one of: ${STORY_CHANNELS.join(", ")}`);
  }
  const selectedSceneRole = isStoryboardSceneRole(record.selectedSceneRole)
    ? record.selectedSceneRole
    : null;
  if (selectedSceneRole === null) {
    issues.push(`selectedSceneRole must be one of: ${STORYBOARD_SCENE_ROLES.join(", ")}`);
  }
  if (
    issues.length > 0 ||
    previewFormat === null ||
    previewChannel === null ||
    selectedSceneRole === null
  ) {
    return { ok: false, issues };
  }
  return {
    ok: true,
    value: {
      activeDraftId,
      previewFormat,
      previewChannel,
      selectedSceneRole,
    },
  };
}

function validateVideoStudioStateInput(
  input: unknown,
):
  | { readonly ok: true; readonly value: VideoStudioStateInput }
  | { readonly ok: false; readonly issues: readonly string[] } {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, issues: ["video studio state input must be an object"] };
  }
  const record = input as Record<string, unknown>;
  const issues: string[] = [];
  let activeDraftId: string | null = null;
  if (record.activeDraftId !== null) {
    if (!isResourceId(record.activeDraftId)) {
      issues.push("activeDraftId must be null or a non-empty valid draft id");
    } else {
      activeDraftId = record.activeDraftId;
    }
  }
  let activeJobId: string | null = null;
  if (record.activeJobId !== null) {
    if (!isVideoJobId(record.activeJobId)) {
      issues.push("activeJobId must be null or a valid video job id");
    } else {
      activeJobId = record.activeJobId;
    }
  }
  const previewFormat = isDeliveryFormat(record.previewFormat) ? record.previewFormat : null;
  if (previewFormat === null) {
    issues.push(`previewFormat must be one of: ${DELIVERY_FORMATS.join(", ")}`);
  }
  const previewChannel = isStoryChannel(record.previewChannel) ? record.previewChannel : null;
  if (previewChannel === null) {
    issues.push(`previewChannel must be one of: ${STORY_CHANNELS.join(", ")}`);
  }
  const selectedSceneRole = isStoryboardSceneRole(record.selectedSceneRole)
    ? record.selectedSceneRole
    : null;
  if (selectedSceneRole === null) {
    issues.push(`selectedSceneRole must be one of: ${STORYBOARD_SCENE_ROLES.join(", ")}`);
  }
  if (
    issues.length > 0 ||
    previewFormat === null ||
    previewChannel === null ||
    selectedSceneRole === null
  ) {
    return { ok: false, issues };
  }
  return {
    ok: true,
    value: {
      activeDraftId,
      activeJobId,
      previewFormat,
      previewChannel,
      selectedSceneRole,
    },
  };
}

function hasVideoArtifactSignature(
  kind: VideoArtifactKind,
  mimeType: VideoArtifactMimeType,
  bytes: Uint8Array,
): boolean {
  if (kind === "preview-frame" || kind === "fallback-image") {
    return (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (kind === "video-export") {
    if (mimeType === "video/webm") {
      return (
        bytes.length >= 4 &&
        bytes[0] === 0x1a &&
        bytes[1] === 0x45 &&
        bytes[2] === 0xdf &&
        bytes[3] === 0xa3
      );
    }
    if (mimeType === "video/mp4") {
      return (
        bytes.length >= 12 &&
        bytes[4] === 0x66 &&
        bytes[5] === 0x74 &&
        bytes[6] === 0x79 &&
        bytes[7] === 0x70
      );
    }
  }
  return false;
}

function validateVideoArtifactPayload(record: Record<string, unknown>):
  | {
      readonly ok: true;
      readonly value: {
        readonly kind: VideoArtifactKind;
        readonly filename: string;
        readonly mimeType: VideoArtifactMimeType;
        readonly bytes: Buffer;
      };
    }
  | { readonly ok: false; readonly issues: readonly string[] } {
  const issues: string[] = [];
  const kind = isVideoArtifactKind(record.kind) ? record.kind : null;
  if (kind === null) {
    issues.push(`kind must be one of: ${VIDEO_ARTIFACT_KINDS.join(", ")}`);
  }
  const mimeType = isVideoArtifactMimeType(record.mimeType) ? record.mimeType : null;
  if (mimeType === null) {
    issues.push(`mimeType must be one of: ${VIDEO_ARTIFACT_MIME_TYPES.join(", ")}`);
  }
  let filename = "";
  if (typeof record.filename !== "string") {
    issues.push("filename must be a string");
  } else if (record.filename.length === 0) {
    issues.push("filename must not be empty");
  } else if (record.filename.length > 120) {
    issues.push("filename must be at most 120 characters");
  } else if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(record.filename)) {
    issues.push("filename must be a safe local filename without paths or URLs");
  } else {
    filename = record.filename;
  }
  if (kind !== null && mimeType !== null && filename !== "") {
    const lowerFilename = filename.toLowerCase();
    if (kind === "preview-frame" || kind === "fallback-image") {
      if (mimeType !== "image/png" || !lowerFilename.endsWith(".png")) {
        issues.push(
          "preview-frame and fallback-image artifacts must be .png images with image/png",
        );
      }
    } else if (kind === "video-export") {
      const validWebm = mimeType === "video/webm" && lowerFilename.endsWith(".webm");
      const validMp4 = mimeType === "video/mp4" && lowerFilename.endsWith(".mp4");
      if (!validWebm && !validMp4) {
        issues.push("video-export artifacts must be .webm with video/webm or .mp4 with video/mp4");
      }
    }
  }
  let bytes: Buffer | null = null;
  if (typeof record.bytesBase64 !== "string") {
    issues.push("bytesBase64 must be a base64 string");
  } else if (record.bytesBase64.length === 0) {
    issues.push("bytesBase64 must not be empty");
  } else if (record.bytesBase64.length > Math.ceil((MAX_VIDEO_ARTIFACT_BYTES * 4) / 3) + 4) {
    issues.push(`artifact bytes must be at most ${MAX_VIDEO_ARTIFACT_BYTES} bytes`);
  } else if (
    record.bytesBase64.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(record.bytesBase64)
  ) {
    issues.push("bytesBase64 must be valid base64");
  } else {
    const decoded = Buffer.from(record.bytesBase64, "base64");
    if (decoded.toString("base64") !== record.bytesBase64) {
      issues.push("bytesBase64 must be valid base64");
    } else if (decoded.byteLength === 0 || decoded.byteLength > MAX_VIDEO_ARTIFACT_BYTES) {
      issues.push(`artifact bytes must be between 1 and ${MAX_VIDEO_ARTIFACT_BYTES} bytes`);
    } else {
      bytes = decoded;
    }
  }
  if (issues.length > 0 || kind === null || mimeType === null || bytes === null) {
    return { ok: false, issues };
  }
  if (!hasVideoArtifactSignature(kind, mimeType, bytes)) {
    issues.push("artifact bytes do not match the declared kind and mime type");
    return { ok: false, issues };
  }
  return { ok: true, value: { kind, filename, mimeType, bytes } };
}

function videoJobStatusForArtifact(kind: VideoArtifactKind): VideoJobStatus {
  if (kind === "preview-frame") return "preview";
  if (kind === "video-export") return "exported";
  return "fallback";
}

function cleanTemplateText(value: string, maxLength: number): string {
  const withoutControls = Array.from(value)
    .map((character) => {
      const code = character.charCodeAt(0);
      return code < 32 || code === 127 ? " " : character;
    })
    .join("");
  const cleaned = withoutControls.replace(/\s+/g, " ").trim();
  return truncateTextUnits(cleaned, maxLength);
}

function buildBrandSnapshot(brandKit: BrandKit): BrandSnapshot {
  return {
    brandRevision: brandKit.revision,
    preset: brandKit.preset,
    name: brandKit.name,
    accent: brandKit.accent,
    ink: brandKit.ink,
    paper: brandKit.paper,
    tone: brandKit.tone,
    mediaAssets: brandKit.mediaAssets.map((asset) => ({ ...asset })),
  };
}

function buildStoryboardTemplate(
  source: Source,
  brandKit: BrandKit,
  requestedName: string | undefined,
): {
  readonly sourceTitle: string;
  readonly name: string;
  readonly tone: BrandTone;
  readonly valuePropositions: readonly StoryboardValueProposition[];
  readonly scenes: readonly StoryboardScene[];
  readonly channelCopies: StoryboardChannelCopies;
  readonly captionsEnabled: true;
  readonly brandSnapshot: BrandSnapshot;
} {
  const sourceTitle =
    cleanTemplateText(source.title ?? source.url ?? `${source.kind} source`, 120) ||
    `${source.kind} source`;
  const sourceLine =
    source.content
      .split(/\r?\n/)
      .map((line) => cleanTemplateText(line, 90))
      .find((line) => line.length > 0) ?? cleanTemplateText(source.content, 90);
  const excerpt = cleanTemplateText(sourceLine || sourceTitle, 90);
  const name = cleanTemplateText(requestedName ?? sourceTitle, 60) || "새 스토리보드";

  const tone = brandKit.tone;
  let hookTitle = "3초 안에 던지는 질문";
  let hookScript = `${sourceTitle}, 이 한 장면으로 정리합니다.`;
  let ctaTitle = "승인 전에는 비용 0원";
  let ctaScript = "견적을 확인하고 승인한 뒤에만 생성을 시작하세요.";
  if (tone === BRAND_TONES[1]) {
    hookTitle = "쉽게 시작하는 첫 장면";
    hookScript = `${sourceTitle}의 핵심을 한 문장으로 소개합니다.`;
    ctaTitle = "지금 바로 확인하세요";
    ctaScript = "필요한 채널을 골라 승인한 뒤 안전하게 이어가세요.";
  } else if (tone === BRAND_TONES[2]) {
    hookTitle = "멈추게 하는 한 문장";
    hookScript = `${sourceTitle}의 가장 강한 주장부터 시작합니다.`;
    ctaTitle = "지금 결정하세요";
    ctaScript = "승인 전에는 비용 0원, 준비되면 바로 실행하세요.";
  }

  const hookText = cleanTemplateText(hookScript, 120);
  const problemScript = cleanTemplateText(
    `리서치가 쌓일수록 채널별 편집은 더 느려집니다. ${excerpt}`,
    240,
  );
  const demoScript = cleanTemplateText(
    `${sourceTitle}의 사실을 네 장면 스토리보드로 재구성합니다.`,
    240,
  );
  const ctaText = cleanTemplateText(ctaScript, 240);
  const brandName = cleanTemplateText(brandKit.name, 24) || "Theorvane";

  const valuePropositions: StoryboardValueProposition[] = [
    {
      title: "한 소스, 네 채널",
      body:
        cleanTemplateText(
          `${sourceTitle}의 사실을 채널별 숏폼·롱폼 장면으로 재구성합니다. ${excerpt}`,
          180,
        ) || "소스의 사실을 채널별 장면으로 재구성합니다.",
    },
    {
      title: "승인 전에는 비용 0원",
      body: "견적을 확인하고 승인한 뒤에만 생성을 시작해 비용을 통제합니다.",
    },
    {
      title: "흔들리지 않는 브랜드",
      body:
        cleanTemplateText(
          `${brandName}의 팔레트·톤·보이스를 모든 장면과 캡션에 일관되게 적용합니다.`,
          180,
        ) || "브랜드의 팔레트와 톤을 모든 장면에 일관되게 적용합니다.",
    },
  ];

  const scenes: StoryboardScene[] = [
    {
      role: "hook",
      title: cleanTemplateText(hookTitle, 60),
      script: cleanTemplateText(hookScript, 240),
      caption: hookText,
      durationSeconds: 3,
    },
    {
      role: "problem",
      title: "반복되는 수작업",
      script: problemScript,
      caption: cleanTemplateText(problemScript, 120),
      durationSeconds: 6,
    },
    {
      role: "demo",
      title: "소스에서 장면으로",
      script: demoScript,
      caption: cleanTemplateText(demoScript, 120),
      durationSeconds: 8,
    },
    {
      role: "cta",
      title: cleanTemplateText(ctaTitle, 60),
      script: ctaText,
      caption: cleanTemplateText(ctaScript, 120),
      durationSeconds: 6,
    },
  ];

  const channelCopies: StoryboardChannelCopies = {
    youtube: {
      title: cleanTemplateText(`${name} | YouTube`, 60),
      caption: cleanTemplateText(`${hookScript} #Shorts #YouTube`, 300),
    },
    instagram: {
      title: cleanTemplateText(`${name} | Reels`, 60),
      caption: cleanTemplateText(`${hookScript} #Reels #Instagram`, 300),
    },
    tiktok: {
      title: cleanTemplateText(`${name} | TikTok`, 60),
      caption: cleanTemplateText(`${hookScript} #TikTok`, 300),
    },
  };

  return {
    sourceTitle,
    name,
    tone,
    valuePropositions,
    scenes,
    channelCopies,
    captionsEnabled: true,
    brandSnapshot: buildBrandSnapshot(brandKit),
  };
}

function validateTargetInputPayload(raw: unknown):
  | {
      readonly ok: true;
      readonly value: TargetInput;
      readonly scheduledDate: string;
      readonly scheduledTime: string;
      readonly scheduledAt: string;
    }
  | { readonly ok: false; readonly issues: readonly string[] } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, issues: ["target input must be an object"] };
  }
  const record = raw as Record<string, unknown>;
  const issues: string[] = [];
  const artifactId = isVideoArtifactId(record.artifactId) ? record.artifactId : null;
  if (artifactId === null) issues.push("artifactId must be a valid video artifact id");
  const format = isDeliveryFormat(record.format) ? record.format : null;
  if (format === null) issues.push(`format must be one of: ${DELIVERY_FORMATS.join(", ")}`);
  const channel = isStoryChannel(record.channel) ? record.channel : null;
  if (channel === null) issues.push(`channel must be one of: ${STORY_CHANNELS.join(", ")}`);
  const account = isTargetAccount(record.account) ? record.account : null;
  if (account === null) {
    issues.push("account must be a safe mock channel handle of at most 41 characters");
  }
  if (!isCanonicalTargetCopy(record.title, TARGET_TITLE_MAX_LENGTH)) {
    issues.push(
      `title must be a trimmed non-empty string of at most ${TARGET_TITLE_MAX_LENGTH} characters without control characters`,
    );
  }
  if (!isCanonicalTargetCopy(record.caption, TARGET_CAPTION_MAX_LENGTH)) {
    issues.push(
      `caption must be a trimmed non-empty string of at most ${TARGET_CAPTION_MAX_LENGTH} characters without control characters`,
    );
  }
  if (typeof record.scheduledDate !== "string" || typeof record.scheduledTime !== "string") {
    issues.push("scheduledDate and scheduledTime must be KST date and time strings");
  }
  const schedule =
    typeof record.scheduledDate === "string" && typeof record.scheduledTime === "string"
      ? kstScheduleToUtc(record.scheduledDate, record.scheduledTime)
      : null;
  if (schedule === null) {
    issues.push("scheduledDate must be YYYY-MM-DD and scheduledTime must be HH:mm in Asia/Seoul.");
  }
  if (
    issues.length > 0 ||
    artifactId === null ||
    format === null ||
    channel === null ||
    account === null ||
    schedule === null ||
    typeof record.title !== "string" ||
    typeof record.caption !== "string"
  ) {
    return { ok: false, issues };
  }
  return {
    ok: true,
    value: {
      artifactId,
      format,
      channel,
      account,
      title: record.title,
      caption: record.caption,
      scheduledDate: schedule.scheduledDate,
      scheduledTime: schedule.scheduledTime,
    },
    scheduledDate: schedule.scheduledDate,
    scheduledTime: schedule.scheduledTime,
    scheduledAt: schedule.scheduledAt,
  };
}

function readStudioCostData(db: DatabaseSync, workspaceId: WorkspaceId, nowIso: string) {
  return {
    estimates: listStudioCostEstimates(db, workspaceId),
    approvals: listStudioCostApprovals(db, workspaceId),
    ledger: listStudioBudgetLedgerEntries(db, workspaceId),
    budget: getStudioBudgetSummary(db, workspaceId, nowIso),
  };
}

export function createStudioService(
  db: DatabaseSync,
  options: StudioServiceOptions = {},
): StudioService {
  const clock = options.now ?? (() => new Date());
  return {
    listSources(workspaceId) {
      if (!isWorkspaceId(workspaceId)) {
        return { ok: false, code: "invalid", message: "Unknown workspace." };
      }
      return { ok: true, sources: listStudioSources(db, workspaceId) };
    },

    saveSource(workspaceId, payload) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
        return invalid("Request body must be a JSON object.");
      }

      const record = payload as Record<string, unknown>;
      const inputResult = validateSourceInput(record.input);
      if (!inputResult.ok) {
        return invalid("Source input is invalid.", inputResult.errors);
      }

      if (record.sourceId !== undefined) {
        if (
          typeof record.sourceId !== "string" ||
          record.sourceId.trim().length === 0 ||
          record.sourceId.length > 128
        ) {
          return invalid("sourceId must be a non-empty string of at most 128 characters.");
        }
      }
      if (record.expectedRevision !== undefined) {
        if (!isIncrementableRevision(record.expectedRevision)) {
          return invalid("expectedRevision must be a positive safe integer.");
        }
      }
      if (record.useSample !== undefined && typeof record.useSample !== "boolean") {
        return invalid("useSample must be a boolean.");
      }

      const sourceId = typeof record.sourceId === "string" ? record.sourceId : undefined;
      const expectedRevision =
        typeof record.expectedRevision === "number" ? record.expectedRevision : undefined;
      const useSample = record.useSample === true;

      if (sourceId === undefined && expectedRevision !== undefined) {
        return invalid("expectedRevision requires sourceId.");
      }
      if (sourceId !== undefined && expectedRevision === undefined) {
        return invalid("expectedRevision is required when editing a source.");
      }

      const input = inputResult.value;
      let content: string;
      let provenance: SourceProvenance;
      if (input.content !== undefined) {
        content = input.content;
        provenance = "pasted";
      } else if (input.url !== undefined && useSample) {
        content = explicitSampleContent(input);
        provenance = "explicit-sample";
      } else {
        return invalid("URL-only input needs pasted text or an explicit sample.", [
          "Paste facts into the content field or enable the explicit sample option.",
        ]);
      }

      const values = {
        kind: input.kind,
        url: input.url === undefined ? null : input.url,
        title: input.title === undefined ? null : input.title,
        content,
        provenance,
      };

      if (sourceId === undefined) {
        const createdAt = new Date().toISOString();
        const source: Source = {
          id: `src_${randomUUID()}`,
          workspaceId,
          ...values,
          revision: 1,
          createdAt,
          updatedAt: createdAt,
        };
        insertStudioSource(db, source);
        return { ok: true, source, created: true };
      }

      const updatedAt = new Date().toISOString();
      const source = updateStudioSource(db, {
        sourceId,
        workspaceId,
        expectedRevision: expectedRevision ?? 0,
        ...values,
        updatedAt,
      });
      if (source === null) {
        return {
          ok: false,
          code: "conflict",
          message:
            "Source was not found in the target workspace or has a stale revision. Reload and try again.",
        };
      }
      return { ok: true, source, created: false };
    },

    getBrandKit(workspaceId) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      return { ok: true, brandKit: getStudioBrandKit(db, workspaceId) };
    },

    saveBrandKit(workspaceId, payload) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
        return invalid("Request body must be a JSON object.");
      }
      const record = payload as Record<string, unknown>;
      const issues: string[] = [];
      let expectedRevision = 0;
      if (!isIncrementableRevision(record.expectedRevision)) {
        issues.push("expectedRevision must be a positive safe integer.");
      } else {
        expectedRevision = record.expectedRevision;
      }
      const inputResult = validateBrandKitInput(record.input);
      if (!inputResult.ok) {
        issues.push(...inputResult.issues);
      } else if (issues.length === 0) {
        const input = inputResult.value;
        const updated = updateStudioBrandKit(db, {
          workspaceId,
          expectedRevision,
          input,
          preset: brandPresetFor(input.accent, input.ink, input.paper, input.tone),
          updatedAt: new Date().toISOString(),
        });
        if (updated === null) {
          return conflict(
            "Brand kit revision is stale for the target workspace. Reload and try again.",
          );
        }
        return { ok: true, brandKit: updated };
      }
      return invalid("Brand kit input is invalid.", issues);
    },

    getSettings(workspaceId) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      return { ok: true, settings: getStudioWorkspaceSettings(db, workspaceId) };
    },

    saveSettings(workspaceId, payload) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
        return invalid("Request body must be a JSON object.");
      }
      const record = payload as Record<string, unknown>;
      const issues: string[] = [];
      let expectedRevision = 0;
      if (!isIncrementableRevision(record.expectedRevision)) {
        issues.push("expectedRevision must be a positive safe integer.");
      } else {
        expectedRevision = record.expectedRevision;
      }
      const inputResult = validateWorkspaceSettingsInput(record.input);
      if (!inputResult.ok) {
        issues.push(...inputResult.issues);
      } else if (issues.length === 0) {
        const updated = updateStudioWorkspaceSettings(db, {
          workspaceId,
          expectedRevision,
          input: inputResult.value,
          updatedAt: new Date().toISOString(),
        });
        if (updated === null) {
          return conflict(
            "Settings revision is stale for the target workspace. Reload and try again.",
          );
        }
        return { ok: true, settings: updated };
      }
      return invalid("Workspace settings input is invalid.", issues);
    },

    resetWorkspaceConfig(workspaceId, payload) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
        return invalid("Request body must be a JSON object.");
      }
      const record = payload as Record<string, unknown>;
      const issues: string[] = [];
      let expectedBrandRevision = 0;
      let expectedSettingsRevision = 0;
      if (!isIncrementableRevision(record.expectedBrandRevision)) {
        issues.push("expectedBrandRevision must be a positive safe integer.");
      } else {
        expectedBrandRevision = record.expectedBrandRevision;
      }
      if (!isIncrementableRevision(record.expectedSettingsRevision)) {
        issues.push("expectedSettingsRevision must be a positive safe integer.");
      } else {
        expectedSettingsRevision = record.expectedSettingsRevision;
      }
      if (issues.length > 0) return invalid("Reset request is invalid.", issues);

      const reset = resetStudioWorkspaceConfig(db, {
        workspaceId,
        expectedBrandRevision,
        expectedSettingsRevision,
        updatedAt: new Date().toISOString(),
      });
      if (reset === null) {
        return conflict(
          "Brand kit or settings revision is stale for the target workspace. Reload and try again.",
        );
      }
      return { ok: true, brandKit: reset.brandKit, settings: reset.settings };
    },

    listDrafts(workspaceId) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      return { ok: true, drafts: listStudioStoryboardDrafts(db, workspaceId) };
    },

    saveDraft(workspaceId, payload) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
        return invalid("Request body must be a JSON object.");
      }
      const record = payload as Record<string, unknown>;

      if (record.reapplyBrand === true) {
        const issues: string[] = [];
        if (!isResourceId(record.draftId)) {
          issues.push("draftId must be a non-empty valid draft id");
        }
        if (!isIncrementableRevision(record.expectedRevision)) {
          issues.push("expectedRevision must be a positive safe integer.");
        }
        if (issues.length > 0) return invalid("Brand snapshot reapply request is invalid.", issues);
        const draftId = record.draftId as string;
        const expectedRevision = record.expectedRevision as number;
        const brandKit = getStudioBrandKit(db, workspaceId);
        const updated = reapplyStudioStoryboardBrand(db, {
          workspaceId,
          draftId,
          expectedRevision,
          brandSnapshot: buildBrandSnapshot(brandKit),
          updatedAt: new Date().toISOString(),
        });
        if (updated === null) {
          return conflict(
            "Storyboard draft was not found in the target workspace or has a stale revision. Reload and try again.",
          );
        }
        return { ok: true, draft: updated, created: false };
      }

      if (record.draftId !== undefined) {
        const issues: string[] = [];
        const draftId = isResourceId(record.draftId) ? record.draftId : null;
        if (draftId === null) issues.push("draftId must be a non-empty valid draft id");
        const expectedRevision = isIncrementableRevision(record.expectedRevision)
          ? record.expectedRevision
          : null;
        if (expectedRevision === null) {
          issues.push("expectedRevision must be a positive safe integer.");
        }
        const inputResult = validateStoryboardDraftInput(record.input);
        if (!inputResult.ok) issues.push(...inputResult.issues);
        if (issues.length > 0 || draftId === null || expectedRevision === null || !inputResult.ok) {
          return invalid("Storyboard draft input is invalid.", issues);
        }
        const input = inputResult.value;
        const updated = updateStudioStoryboardDraft(db, {
          workspaceId,
          draftId,
          expectedRevision,
          name: input.name,
          tone: input.tone,
          scenes: input.scenes,
          channelCopies: input.channelCopies,
          captionsEnabled: input.captionsEnabled,
          updatedAt: new Date().toISOString(),
        });
        if (updated === null) {
          return conflict(
            "Storyboard draft was not found in the target workspace or has a stale revision. Reload and try again.",
          );
        }
        return { ok: true, draft: updated, created: false };
      }

      const issues: string[] = [];
      const sourceId = isResourceId(record.sourceId) ? record.sourceId : null;
      if (sourceId === null) issues.push("sourceId must be a non-empty valid source id");
      let requestedName: string | undefined;
      if (record.name !== undefined) {
        const parsedName = readRequiredText(record.name, "name", 60, issues);
        if (parsedName !== null) requestedName = parsedName;
      }
      if (issues.length > 0 || sourceId === null) {
        return invalid("Storyboard draft creation request is invalid.", issues);
      }
      const source = getStudioSource(db, workspaceId, sourceId);
      if (source === null) {
        return invalid("Source was not found in the target workspace.");
      }
      const brandKit = getStudioBrandKit(db, workspaceId);
      const template = buildStoryboardTemplate(source, brandKit, requestedName);
      const generatedIssues: string[] = [];
      const generatedInputResult = validateStoryboardDraftInput({
        name: template.name,
        tone: template.tone,
        scenes: template.scenes,
        channelCopies: template.channelCopies,
        captionsEnabled: template.captionsEnabled,
      });
      if (!generatedInputResult.ok) generatedIssues.push(...generatedInputResult.issues);
      if (template.valuePropositions.length !== 3) {
        generatedIssues.push("valuePropositions must contain exactly 3 items");
      }
      for (const [index, proposition] of template.valuePropositions.entries()) {
        readRequiredText(
          proposition.title,
          `valuePropositions[${index}].title`,
          60,
          generatedIssues,
        );
        readRequiredText(
          proposition.body,
          `valuePropositions[${index}].body`,
          180,
          generatedIssues,
        );
      }
      readRequiredText(template.sourceTitle, "sourceTitle", 200, generatedIssues);
      const snapshotResult = validateBrandKitInput({
        name: template.brandSnapshot.name,
        accent: template.brandSnapshot.accent,
        ink: template.brandSnapshot.ink,
        paper: template.brandSnapshot.paper,
        tone: template.brandSnapshot.tone,
        mediaAssets: template.brandSnapshot.mediaAssets,
      });
      if (!snapshotResult.ok) {
        generatedIssues.push(...snapshotResult.issues.map((issue) => `brandSnapshot: ${issue}`));
      }
      if (generatedIssues.length > 0 || !generatedInputResult.ok) {
        return invalid("Generated storyboard draft failed validation.", generatedIssues);
      }
      const generated = generatedInputResult.value;
      const timestamp = new Date().toISOString();
      const draft: StoryboardDraft = {
        id: `drf_${randomUUID()}`,
        workspaceId,
        sourceId: source.id,
        sourceKind: source.kind,
        sourceTitle: template.sourceTitle,
        name: generated.name,
        tone: generated.tone,
        valuePropositions: template.valuePropositions,
        scenes: generated.scenes,
        channelCopies: generated.channelCopies,
        captionsEnabled: generated.captionsEnabled,
        brandSnapshot: template.brandSnapshot,
        brandSnapshotStale: false,
        revision: 1,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      const inserted = insertStudioStoryboardDraft(db, draft);
      return {
        ok: true,
        draft: inserted.draft,
        created: true,
        composerState: inserted.composerState,
      };
    },

    getComposerState(workspaceId) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      return { ok: true, composerState: getStudioComposerState(db, workspaceId) };
    },

    saveComposerState(workspaceId, payload) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
        return invalid("Request body must be a JSON object.");
      }
      const record = payload as Record<string, unknown>;
      const issues: string[] = [];
      const expectedRevision = isIncrementableRevision(record.expectedRevision)
        ? record.expectedRevision
        : null;
      if (expectedRevision === null) {
        issues.push("expectedRevision must be a positive safe integer.");
      }
      const inputResult = validateComposerStateInput(record.input);
      if (!inputResult.ok) issues.push(...inputResult.issues);
      if (issues.length > 0 || expectedRevision === null || !inputResult.ok) {
        return invalid("Composer state input is invalid.", issues);
      }
      const input = inputResult.value;
      if (
        input.activeDraftId !== null &&
        getStudioStoryboardDraft(db, workspaceId, input.activeDraftId) === null
      ) {
        return invalid("Composer state input is invalid.", [
          "activeDraftId must reference a storyboard draft in the target workspace.",
        ]);
      }
      const updated = updateStudioComposerState(db, {
        workspaceId,
        expectedRevision,
        activeDraftId: input.activeDraftId,
        previewFormat: input.previewFormat,
        previewChannel: input.previewChannel,
        selectedSceneRole: input.selectedSceneRole,
        updatedAt: new Date().toISOString(),
      });
      if (updated === null) {
        return conflict(
          "Composer state revision is stale for the target workspace. Reload and try again.",
        );
      }
      return { ok: true, composerState: updated };
    },

    getVideoStudio(workspaceId) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      return {
        ok: true,
        videoState: getStudioVideoStudioState(db, workspaceId),
        jobs: listStudioVideoRenderJobs(db, workspaceId),
        artifacts: listStudioVideoArtifacts(db, workspaceId),
      };
    },

    saveVideoStudioState(workspaceId, payload) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
        return invalid("Request body must be a JSON object.");
      }
      const record = payload as Record<string, unknown>;
      const issues: string[] = [];
      const expectedRevision = isIncrementableRevision(record.expectedRevision)
        ? record.expectedRevision
        : null;
      if (expectedRevision === null) {
        issues.push("expectedRevision must be a positive safe integer.");
      }
      const inputResult = validateVideoStudioStateInput(record.input);
      if (!inputResult.ok) issues.push(...inputResult.issues);
      if (issues.length > 0 || expectedRevision === null || !inputResult.ok) {
        return invalid("Video studio state input is invalid.", issues);
      }
      const input = inputResult.value;
      if (
        input.activeDraftId !== null &&
        getStudioStoryboardDraft(db, workspaceId, input.activeDraftId) === null
      ) {
        return invalid("Video studio state input is invalid.", [
          "activeDraftId must reference a storyboard draft in the target workspace.",
        ]);
      }
      if (input.activeJobId !== null) {
        const job = getStudioVideoRenderJob(db, workspaceId, input.activeJobId);
        if (job === null || input.activeDraftId === null || job.draftId !== input.activeDraftId) {
          return invalid("Video studio state input is invalid.", [
            "activeJobId must reference a video job for the active draft in the target workspace.",
          ]);
        }
      }
      const updated = updateStudioVideoStudioState(db, {
        workspaceId,
        expectedRevision,
        activeDraftId: input.activeDraftId,
        activeJobId: input.activeJobId,
        previewFormat: input.previewFormat,
        previewChannel: input.previewChannel,
        selectedSceneRole: input.selectedSceneRole,
        updatedAt: new Date().toISOString(),
      });
      if (updated === null) {
        return conflict(
          "Video studio state revision is stale for the target workspace. Reload and try again.",
        );
      }
      return { ok: true, videoState: updated };
    },

    createVideoJob(workspaceId, payload) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
        return invalid("Request body must be a JSON object.");
      }
      const record = payload as Record<string, unknown>;
      const issues: string[] = [];
      const draftId = isResourceId(record.draftId) ? record.draftId : null;
      if (draftId === null) issues.push("draftId must be a non-empty valid draft id");
      const expectedDraftRevision = isIncrementableRevision(record.expectedDraftRevision)
        ? record.expectedDraftRevision
        : null;
      if (expectedDraftRevision === null) {
        issues.push("expectedDraftRevision must be a positive safe integer.");
      }
      const expectedBrandRevision = isIncrementableRevision(record.expectedBrandRevision)
        ? record.expectedBrandRevision
        : null;
      if (expectedBrandRevision === null) {
        issues.push("expectedBrandRevision must be a positive safe integer.");
      }
      const format = isDeliveryFormat(record.format) ? record.format : null;
      if (format === null) {
        issues.push(`format must be one of: ${DELIVERY_FORMATS.join(", ")}`);
      }
      const channel = isStoryChannel(record.channel) ? record.channel : null;
      if (channel === null) {
        issues.push(`channel must be one of: ${STORY_CHANNELS.join(", ")}`);
      }
      if (
        issues.length > 0 ||
        draftId === null ||
        expectedDraftRevision === null ||
        expectedBrandRevision === null ||
        format === null ||
        channel === null
      ) {
        return invalid("Video render job request is invalid.", issues);
      }
      const draft = getStudioStoryboardDraft(db, workspaceId, draftId);
      if (draft === null || draft.revision !== expectedDraftRevision) {
        return conflict(
          "Storyboard draft was not found in the target workspace or has a stale revision. Reload and try again.",
        );
      }
      if (draft.brandSnapshot.brandRevision !== expectedBrandRevision) {
        return conflict(
          "Brand snapshot revision is stale for the storyboard draft. Reload and try again.",
        );
      }
      const timestamp = new Date().toISOString();
      const snapshot: VideoJobSnapshot = {
        name: draft.name,
        sourceTitle: draft.sourceTitle,
        tone: draft.tone,
        scenes: draft.scenes.map((scene) => ({ ...scene })),
        channelCopies: {
          youtube: { ...draft.channelCopies.youtube },
          instagram: { ...draft.channelCopies.instagram },
          tiktok: { ...draft.channelCopies.tiktok },
        },
        captionsEnabled: draft.captionsEnabled,
        brandSnapshot: {
          ...draft.brandSnapshot,
          mediaAssets: draft.brandSnapshot.mediaAssets.map((asset) => ({ ...asset })),
        },
      };
      const job: VideoRenderJob = {
        id: `job_${randomUUID()}`,
        workspaceId,
        draftId: draft.id,
        draftRevision: expectedDraftRevision,
        brandRevision: draft.brandSnapshot.brandRevision,
        format,
        channel,
        status: "ready",
        snapshot,
        brandSnapshotStale: draft.brandSnapshotStale,
        revision: 1,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      const inserted = insertStudioVideoRenderJob(db, { job, updatedAt: timestamp });
      return { ok: true, job: inserted.job, videoState: inserted.videoState };
    },

    saveVideoArtifact(workspaceId, payload) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
        return invalid("Request body must be a JSON object.");
      }
      const record = payload as Record<string, unknown>;
      const issues: string[] = [];
      const jobId = isVideoJobId(record.jobId) ? record.jobId : null;
      if (jobId === null) issues.push("jobId must be a valid video job id");
      const expectedJobRevision = isIncrementableRevision(record.expectedJobRevision)
        ? record.expectedJobRevision
        : null;
      if (expectedJobRevision === null) {
        issues.push("expectedJobRevision must be a positive safe integer.");
      }
      const payloadResult = validateVideoArtifactPayload(record);
      if (!payloadResult.ok) issues.push(...payloadResult.issues);
      if (
        issues.length > 0 ||
        jobId === null ||
        expectedJobRevision === null ||
        !payloadResult.ok
      ) {
        return invalid("Video artifact request is invalid.", issues);
      }
      const artifactPayload = payloadResult.value;
      const job = getStudioVideoRenderJob(db, workspaceId, jobId);
      if (job === null || job.revision !== expectedJobRevision) {
        return conflict(
          "Video render job was not found in the target workspace or has a stale revision. Reload and try again.",
        );
      }
      const timestamp = new Date().toISOString();
      const artifact: VideoArtifact = {
        id: `art_${randomUUID()}`,
        workspaceId,
        jobId: job.id,
        draftId: job.draftId,
        draftRevision: job.draftRevision,
        brandRevision: job.brandRevision,
        brandSnapshot: {
          ...job.snapshot.brandSnapshot,
          mediaAssets: job.snapshot.brandSnapshot.mediaAssets.map((asset) => ({ ...asset })),
        },
        kind: artifactPayload.kind,
        mimeType: artifactPayload.mimeType,
        filename: artifactPayload.filename,
        byteSize: artifactPayload.bytes.byteLength,
        sha256: createHash("sha256").update(artifactPayload.bytes).digest("hex"),
        createdAt: timestamp,
      };
      const inserted = insertStudioVideoArtifact(db, {
        artifact,
        bytes: artifactPayload.bytes,
        expectedJobRevision,
        status: videoJobStatusForArtifact(artifactPayload.kind),
        updatedAt: timestamp,
      });
      if (inserted === null) {
        return conflict(
          "Video render job was not found in the target workspace or has a stale revision. Reload and try again.",
        );
      }
      return { ok: true, artifact: inserted.artifact, job: inserted.job };
    },

    getVideoArtifactContent(workspaceId, artifactId) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      if (!isVideoArtifactId(artifactId)) {
        return invalid("Video artifact id is invalid.");
      }
      const content = getStudioVideoArtifactContent(db, workspaceId, artifactId);
      if (content === null) {
        return invalid("Video artifact was not found in the target workspace.");
      }
      return { ok: true, artifact: content.artifact, bytes: content.bytes };
    },

    getCostStudio(workspaceId) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      const nowIso = clock().toISOString();
      if (!sweepStudioCostState(db, workspaceId, nowIso)) {
        return conflict(
          "Cost reserve ledger integrity validation failed for the target workspace. Reload and try again.",
        );
      }
      return { ok: true, ...readStudioCostData(db, workspaceId, nowIso) };
    },

    createCostEstimate(workspaceId, payload) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
        return invalid("Request body must be a JSON object.");
      }
      const record = payload as Record<string, unknown>;
      const issues: string[] = [];
      const jobId = isVideoJobId(record.jobId) ? record.jobId : null;
      if (jobId === null) issues.push("jobId must be a valid video job id");
      const expectedJobRevision = isIncrementableRevision(record.expectedJobRevision)
        ? record.expectedJobRevision
        : null;
      if (expectedJobRevision === null) {
        issues.push("expectedJobRevision must be a positive safe integer.");
      }
      const expectedDraftRevision = isIncrementableRevision(record.expectedDraftRevision)
        ? record.expectedDraftRevision
        : null;
      if (expectedDraftRevision === null) {
        issues.push("expectedDraftRevision must be a positive safe integer.");
      }
      const expectedBrandRevision = isIncrementableRevision(record.expectedBrandRevision)
        ? record.expectedBrandRevision
        : null;
      if (expectedBrandRevision === null) {
        issues.push("expectedBrandRevision must be a positive safe integer.");
      }
      if (
        issues.length > 0 ||
        jobId === null ||
        expectedJobRevision === null ||
        expectedDraftRevision === null ||
        expectedBrandRevision === null
      ) {
        return invalid("Cost estimate request is invalid.", issues);
      }
      const observed = clock();
      const nowIso = observed.toISOString();
      if (!sweepStudioCostState(db, workspaceId, nowIso)) {
        return conflict(
          "Cost reserve ledger integrity validation failed for the target workspace. Reload and try again.",
        );
      }
      const job = getStudioVideoRenderJob(db, workspaceId, jobId);
      if (job === null || job.revision !== expectedJobRevision) {
        return conflict(
          "Video render job was not found in the target workspace or has a stale revision. Reload and try again.",
        );
      }
      const draft = getStudioStoryboardDraft(db, workspaceId, job.draftId);
      if (
        draft === null ||
        job.draftRevision !== expectedDraftRevision ||
        draft.revision !== expectedDraftRevision
      ) {
        return conflict(
          "Storyboard draft was not found in the target workspace or has a stale revision. Reload and try again.",
        );
      }
      const brandKit = getStudioBrandKit(db, workspaceId);
      if (
        brandKit.revision !== expectedBrandRevision ||
        job.brandRevision !== expectedBrandRevision
      ) {
        return conflict(
          "Brand kit revision is stale for the target workspace. Reload and try again.",
        );
      }
      const estimate: CostEstimate = {
        id: `est_${randomUUID()}`,
        workspaceId,
        jobId: job.id,
        jobRevision: job.revision,
        draftId: job.draftId,
        draftRevision: job.draftRevision,
        brandRevision: job.brandRevision,
        bindingSha256: costBindingSha256(job),
        executionMode: COST_EXECUTION_MODE,
        items: COST_MOCK_LINE_ITEMS.map((item) => ({ ...item })),
        totalKrw: COST_MOCK_TOTAL_KRW,
        freePathKrw: COST_FREE_PATH_KRW,
        status: "pending",
        approvalId: null,
        revision: 1,
        expiresAt: new Date(observed.getTime() + COST_ESTIMATE_TTL_MS).toISOString(),
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      insertStudioCostEstimate(db, estimate);
      const stored = getStudioCostEstimate(db, workspaceId, estimate.id);
      if (stored === null) {
        throw new Error(`Inserted cost estimate ${estimate.id} was not found`);
      }
      return { ok: true, estimate: stored, ...readStudioCostData(db, workspaceId, nowIso) };
    },

    approveCostEstimate(workspaceId, payload) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
        return invalid("Request body must be a JSON object.");
      }
      const record = payload as Record<string, unknown>;
      const issues: string[] = [];
      const estimateId = isCostEstimateId(record.estimateId) ? record.estimateId : null;
      if (estimateId === null) issues.push("estimateId must be a valid cost estimate id");
      const expectedRevision = isIncrementableRevision(record.expectedRevision)
        ? record.expectedRevision
        : null;
      if (expectedRevision === null) {
        issues.push("expectedRevision must be a positive safe integer.");
      }
      if (record.executionMode !== COST_EXECUTION_MODE) {
        issues.push("executionMode must be simulated; real paid generation is disabled.");
      }
      const confirmedTotalKrw =
        typeof record.confirmedTotalKrw === "number" &&
        Number.isInteger(record.confirmedTotalKrw) &&
        record.confirmedTotalKrw >= 0 &&
        record.confirmedTotalKrw <= 1_000_000_000
          ? record.confirmedTotalKrw
          : null;
      if (confirmedTotalKrw === null) {
        issues.push("confirmedTotalKrw must be an integer between 0 and 1000000000.");
      }
      if (
        issues.length > 0 ||
        estimateId === null ||
        expectedRevision === null ||
        confirmedTotalKrw === null
      ) {
        return invalid("Cost approval request is invalid.", issues);
      }
      const nowIso = clock().toISOString();
      if (!sweepStudioCostState(db, workspaceId, nowIso)) {
        return conflict(
          "Cost reserve ledger integrity validation failed for the target workspace. Reload and try again.",
        );
      }
      const estimate = getStudioCostEstimate(db, workspaceId, estimateId);
      if (
        estimate === null ||
        estimate.revision !== expectedRevision ||
        estimate.status !== "pending"
      ) {
        return conflict(
          "Cost estimate was not found in the target workspace, is not pending, or has a stale revision. Reload and try again.",
        );
      }
      if (!isStudioCostEstimateBindingCurrent(db, workspaceId, estimate)) {
        sweepStudioCostState(db, workspaceId, nowIso);
        return conflict(
          "Cost estimate binding changed after the estimate was created. Create a fresh estimate and approval.",
        );
      }
      if (confirmedTotalKrw !== estimate.totalKrw) {
        return invalid("Cost approval confirmation does not match the estimate total.", [
          "confirmedTotalKrw must equal the current estimate totalKrw.",
        ]);
      }
      const reserved = reserveStudioCostApproval(db, {
        workspaceId,
        estimateId,
        expectedEstimateRevision: expectedRevision,
        nowIso,
      });
      if (!reserved.ok) {
        return conflict(
          reserved.reason === "budget"
            ? "Insufficient available monthly budget to reserve this cost estimate for the target workspace."
            : "Cost estimate is no longer pending or is already approved for the target workspace. Reload and try again.",
        );
      }
      return {
        ok: true,
        estimate: reserved.estimate,
        approval: reserved.approval,
        ledgerEntry: reserved.reserveEntry,
        ...readStudioCostData(db, workspaceId, nowIso),
      };
    },

    consumeCostApproval(workspaceId, payload) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
        return invalid("Request body must be a JSON object.");
      }
      const record = payload as Record<string, unknown>;
      const issues: string[] = [];
      const approvalId = isCostApprovalId(record.approvalId) ? record.approvalId : null;
      if (approvalId === null) issues.push("approvalId must be a valid cost approval id");
      const expectedRevision = isIncrementableRevision(record.expectedRevision)
        ? record.expectedRevision
        : null;
      if (expectedRevision === null) {
        issues.push("expectedRevision must be a positive safe integer.");
      }
      if (record.executionMode !== COST_EXECUTION_MODE) {
        issues.push("executionMode must be simulated; real paid generation is disabled.");
      }
      if (issues.length > 0 || approvalId === null || expectedRevision === null) {
        return invalid("Cost consumption request is invalid.", issues);
      }
      const nowIso = clock().toISOString();
      if (!sweepStudioCostState(db, workspaceId, nowIso)) {
        return conflict(
          "Cost reserve ledger integrity validation failed for the target workspace. Reload and try again.",
        );
      }
      const approval = getStudioCostApproval(db, workspaceId, approvalId);
      if (
        approval === null ||
        approval.revision !== expectedRevision ||
        approval.status !== "reserved"
      ) {
        return conflict(
          "Cost approval was not found in the target workspace, is not reserved, or has already been consumed, released, expired, invalidated, or updated. Reload and try again.",
        );
      }
      const estimate = getStudioCostEstimate(db, workspaceId, approval.estimateId);
      if (
        estimate === null ||
        estimate.status !== "approved" ||
        !isStudioCostEstimateBindingCurrent(db, workspaceId, estimate)
      ) {
        sweepStudioCostState(db, workspaceId, nowIso);
        return conflict(
          "Cost approval binding is no longer current for the target workspace. Create a fresh estimate and approval.",
        );
      }
      const consumed = consumeStudioCostApproval(db, {
        workspaceId,
        approvalId,
        expectedRevision,
        nowIso,
      });
      if (!consumed.ok) {
        return conflict(
          consumed.reason === "budget"
            ? "Consuming this cost approval would exceed the current KST monthly budget for the target workspace."
            : "Cost approval is no longer reserved or has already been settled. Reload and try again.",
        );
      }
      return {
        ok: true,
        estimate: consumed.estimate,
        approval: consumed.approval,
        ledgerEntry: consumed.ledgerEntry,
        ...readStudioCostData(db, workspaceId, nowIso),
      };
    },

    releaseCostApproval(workspaceId, payload) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
        return invalid("Request body must be a JSON object.");
      }
      const record = payload as Record<string, unknown>;
      const issues: string[] = [];
      const approvalId = isCostApprovalId(record.approvalId) ? record.approvalId : null;
      if (approvalId === null) issues.push("approvalId must be a valid cost approval id");
      const expectedRevision = isIncrementableRevision(record.expectedRevision)
        ? record.expectedRevision
        : null;
      if (expectedRevision === null) {
        issues.push("expectedRevision must be a positive safe integer.");
      }
      const disposition: CostReleaseDisposition | null =
        record.disposition === undefined
          ? "released"
          : isCostReleaseDisposition(record.disposition)
            ? record.disposition
            : null;
      if (disposition === null) {
        issues.push("disposition must be one of: declined, released");
      }
      if (
        issues.length > 0 ||
        approvalId === null ||
        expectedRevision === null ||
        disposition === null
      ) {
        return invalid("Cost release request is invalid.", issues);
      }
      const nowIso = clock().toISOString();
      if (!sweepStudioCostState(db, workspaceId, nowIso)) {
        return conflict(
          "Cost reserve ledger integrity validation failed for the target workspace. Reload and try again.",
        );
      }
      const approval = getStudioCostApproval(db, workspaceId, approvalId);
      if (
        approval === null ||
        approval.revision !== expectedRevision ||
        approval.status !== "reserved"
      ) {
        return conflict(
          "Cost approval was not found in the target workspace, is not reserved, or has already been settled or updated. Reload and try again.",
        );
      }
      const estimate = getStudioCostEstimate(db, workspaceId, approval.estimateId);
      if (
        estimate === null ||
        estimate.status !== "approved" ||
        !isStudioCostEstimateBindingCurrent(db, workspaceId, estimate)
      ) {
        sweepStudioCostState(db, workspaceId, nowIso);
        return conflict(
          "Cost approval binding is no longer current for the target workspace. Create a fresh estimate and approval.",
        );
      }
      const released = releaseStudioCostApproval(db, {
        workspaceId,
        approvalId,
        expectedRevision,
        disposition,
        nowIso,
      });
      if (!released.ok) {
        return conflict(
          "Cost approval is no longer reserved or has already been settled. Reload and try again.",
        );
      }
      return {
        ok: true,
        estimate: released.estimate,
        approval: released.approval,
        ledgerEntry: released.ledgerEntry,
        ...readStudioCostData(db, workspaceId, nowIso),
      };
    },

    getTargetStudio(workspaceId) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      const nowIso = clock().toISOString();
      const result = getStudioTargetStudioData(db, workspaceId, nowIso);
      if (!result.ok) {
        return result.issues === undefined
          ? { ok: false, code: result.code, message: result.message }
          : { ok: false, code: result.code, message: result.message, issues: result.issues };
      }
      return { ok: true, targets: result.targets, approvals: result.approvals };
    },

    createTarget(workspaceId, payload) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
        return invalid("Request body must be a JSON object.");
      }
      const record = payload as Record<string, unknown>;
      const issues: string[] = [];
      const jobId = isVideoJobId(record.jobId) ? record.jobId : null;
      if (jobId === null) issues.push("jobId must be a valid video job id");
      const expectedJobRevision = isIncrementableRevision(record.expectedJobRevision)
        ? record.expectedJobRevision
        : null;
      if (expectedJobRevision === null) {
        issues.push("expectedJobRevision must be a positive safe integer.");
      }
      const expectedDraftRevision = isIncrementableRevision(record.expectedDraftRevision)
        ? record.expectedDraftRevision
        : null;
      if (expectedDraftRevision === null) {
        issues.push("expectedDraftRevision must be a positive safe integer.");
      }
      const expectedBrandRevision = isIncrementableRevision(record.expectedBrandRevision)
        ? record.expectedBrandRevision
        : null;
      if (expectedBrandRevision === null) {
        issues.push("expectedBrandRevision must be a positive safe integer.");
      }
      const inputResult = validateTargetInputPayload(record.input);
      if (!inputResult.ok) issues.push(...inputResult.issues);
      if (
        issues.length > 0 ||
        jobId === null ||
        expectedJobRevision === null ||
        expectedDraftRevision === null ||
        expectedBrandRevision === null ||
        !inputResult.ok
      ) {
        return invalid("Target creation request is invalid.", issues);
      }
      const nowIso = clock().toISOString();
      const result = createStudioTarget(db, {
        workspaceId,
        jobId,
        expectedJobRevision,
        expectedDraftRevision,
        expectedBrandRevision,
        input: inputResult.value,
        scheduledDate: inputResult.scheduledDate,
        scheduledTime: inputResult.scheduledTime,
        scheduledAt: inputResult.scheduledAt,
        nowIso,
      });
      if (!result.ok) {
        return result.issues === undefined
          ? { ok: false, code: result.code, message: result.message }
          : { ok: false, code: result.code, message: result.message, issues: result.issues };
      }
      return {
        ok: true,
        target: result.target,
        approval: result.approval,
        targets: result.targets,
        approvals: result.approvals,
      };
    },

    saveTarget(workspaceId, payload) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
        return invalid("Request body must be a JSON object.");
      }
      const record = payload as Record<string, unknown>;
      const issues: string[] = [];
      const targetId = isTargetId(record.targetId) ? record.targetId : null;
      if (targetId === null) issues.push("targetId must be a valid target id");
      const expectedRevision = isIncrementableRevision(record.expectedRevision)
        ? record.expectedRevision
        : null;
      if (expectedRevision === null) {
        issues.push("expectedRevision must be a positive safe integer.");
      }
      const inputResult = validateTargetInputPayload(record.input);
      if (!inputResult.ok) issues.push(...inputResult.issues);
      if (issues.length > 0 || targetId === null || expectedRevision === null || !inputResult.ok) {
        return invalid("Target save request is invalid.", issues);
      }
      const nowIso = clock().toISOString();
      const result = updateStudioTarget(db, {
        workspaceId,
        targetId,
        expectedRevision,
        input: inputResult.value,
        scheduledDate: inputResult.scheduledDate,
        scheduledTime: inputResult.scheduledTime,
        scheduledAt: inputResult.scheduledAt,
        nowIso,
      });
      if (!result.ok) {
        return result.issues === undefined
          ? { ok: false, code: result.code, message: result.message }
          : { ok: false, code: result.code, message: result.message, issues: result.issues };
      }
      return {
        ok: true,
        target: result.target,
        approval: result.approval,
        targets: result.targets,
        approvals: result.approvals,
      };
    },

    approveTarget(workspaceId, payload) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
        return invalid("Request body must be a JSON object.");
      }
      const record = payload as Record<string, unknown>;
      const issues: string[] = [];
      const targetId = isTargetId(record.targetId) ? record.targetId : null;
      if (targetId === null) issues.push("targetId must be a valid target id");
      const expectedRevision = isIncrementableRevision(record.expectedRevision)
        ? record.expectedRevision
        : null;
      if (expectedRevision === null) {
        issues.push("expectedRevision must be a positive safe integer.");
      }
      const confirmedBindingSha256 =
        typeof record.confirmedBindingSha256 === "string" &&
        /^[0-9a-f]{64}$/.test(record.confirmedBindingSha256)
          ? record.confirmedBindingSha256
          : null;
      if (confirmedBindingSha256 === null) {
        issues.push("confirmedBindingSha256 must be a 64-character lowercase hex digest.");
      }
      if (
        issues.length > 0 ||
        targetId === null ||
        expectedRevision === null ||
        confirmedBindingSha256 === null
      ) {
        return invalid("Target approval request is invalid.", issues);
      }
      const nowIso = clock().toISOString();
      const result = approveStudioTarget(db, {
        workspaceId,
        targetId,
        expectedRevision,
        confirmedBindingSha256,
        nowIso,
      });
      if (!result.ok) {
        return result.issues === undefined
          ? { ok: false, code: result.code, message: result.message }
          : { ok: false, code: result.code, message: result.message, issues: result.issues };
      }
      return {
        ok: true,
        target: result.target,
        approval: result.approval,
        targets: result.targets,
        approvals: result.approvals,
      };
    },

    revokeTarget(workspaceId, payload) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
        return invalid("Request body must be a JSON object.");
      }
      const record = payload as Record<string, unknown>;
      const issues: string[] = [];
      const targetId = isTargetId(record.targetId) ? record.targetId : null;
      if (targetId === null) issues.push("targetId must be a valid target id");
      const expectedRevision = isIncrementableRevision(record.expectedRevision)
        ? record.expectedRevision
        : null;
      if (expectedRevision === null) {
        issues.push("expectedRevision must be a positive safe integer.");
      }
      if (issues.length > 0 || targetId === null || expectedRevision === null) {
        return invalid("Target revocation request is invalid.", issues);
      }
      const nowIso = clock().toISOString();
      const result = revokeStudioTarget(db, {
        workspaceId,
        targetId,
        expectedRevision,
        nowIso,
      });
      if (!result.ok) {
        return result.issues === undefined
          ? { ok: false, code: result.code, message: result.message }
          : { ok: false, code: result.code, message: result.message, issues: result.issues };
      }
      return {
        ok: true,
        target: result.target,
        approval: result.approval,
        targets: result.targets,
        approvals: result.approvals,
      };
    },

    getQueueStudio(workspaceId) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      const result = getStudioQueueStudioData(db, workspaceId, clock().toISOString());
      if (!result.ok) return failureResult(result);
      return {
        ok: true,
        attempts: result.attempts,
        receipts: result.receipts,
        events: result.events,
        analytics: result.analytics,
      };
    },

    claimPublishTarget(workspaceId, payload) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
        return invalid("Request body must be a JSON object.");
      }
      const record = payload as Record<string, unknown>;
      const issues: string[] = [];
      const targetId = isTargetId(record.targetId) ? record.targetId : null;
      if (targetId === null) issues.push("targetId must be a valid target id");
      const expectedRevision = isIncrementableRevision(record.expectedRevision)
        ? record.expectedRevision
        : null;
      if (expectedRevision === null) {
        issues.push("expectedRevision must be a positive safe integer.");
      }
      const confirmedBindingSha256 =
        typeof record.confirmedBindingSha256 === "string" &&
        /^[0-9a-f]{64}$/.test(record.confirmedBindingSha256)
          ? record.confirmedBindingSha256
          : null;
      if (confirmedBindingSha256 === null) {
        issues.push("confirmedBindingSha256 must be a 64-character lowercase hex digest.");
      }
      const idempotencyKey = isPublishIdempotencyKey(record.idempotencyKey)
        ? record.idempotencyKey
        : null;
      if (idempotencyKey === null) {
        issues.push("idempotencyKey must be a valid publish idempotency key.");
      }
      let simulatedOutcome: PublishOutcome | undefined;
      if (record.simulatedOutcome !== undefined) {
        if (isPublishOutcome(record.simulatedOutcome)) {
          simulatedOutcome = record.simulatedOutcome;
        } else {
          issues.push(
            "simulatedOutcome must be one of: uploaded, published, inbox-draft, failed, unknown.",
          );
        }
      }
      if (
        issues.length > 0 ||
        targetId === null ||
        expectedRevision === null ||
        confirmedBindingSha256 === null ||
        idempotencyKey === null
      ) {
        return invalid("Publish claim request is invalid.", issues);
      }
      const result = claimStudioPublishTarget(db, {
        workspaceId,
        targetId,
        expectedRevision,
        confirmedBindingSha256,
        idempotencyKey,
        ...(simulatedOutcome === undefined ? {} : { simulatedOutcome }),
        nowIso: clock().toISOString(),
      });
      if (!result.ok) return failureResult(result);
      return {
        ok: true,
        applied: result.applied,
        attempt: result.attempt,
        receipt: result.receipt,
        attempts: result.attempts,
        receipts: result.receipts,
        events: result.events,
        analytics: result.analytics,
      };
    },

    retryPublishAttempt(workspaceId, payload) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
        return invalid("Request body must be a JSON object.");
      }
      const record = payload as Record<string, unknown>;
      const issues: string[] = [];
      const attemptId = isPublishAttemptId(record.attemptId) ? record.attemptId : null;
      if (attemptId === null) issues.push("attemptId must be a valid publish attempt id");
      const expectedAttemptRevision = isIncrementableRevision(record.expectedAttemptRevision)
        ? record.expectedAttemptRevision
        : null;
      if (expectedAttemptRevision === null) {
        issues.push("expectedAttemptRevision must be a positive safe integer.");
      }
      const idempotencyKey = isPublishIdempotencyKey(record.idempotencyKey)
        ? record.idempotencyKey
        : null;
      if (idempotencyKey === null) {
        issues.push("idempotencyKey must be a valid publish idempotency key.");
      }
      let simulatedOutcome: PublishOutcome | undefined;
      if (record.simulatedOutcome !== undefined) {
        if (isPublishOutcome(record.simulatedOutcome)) {
          simulatedOutcome = record.simulatedOutcome;
        } else {
          issues.push(
            "simulatedOutcome must be one of: uploaded, published, inbox-draft, failed, unknown.",
          );
        }
      }
      if (
        issues.length > 0 ||
        attemptId === null ||
        expectedAttemptRevision === null ||
        idempotencyKey === null
      ) {
        return invalid("Publish retry request is invalid.", issues);
      }
      const result = retryStudioPublishAttempt(db, {
        workspaceId,
        attemptId,
        expectedAttemptRevision,
        idempotencyKey,
        ...(simulatedOutcome === undefined ? {} : { simulatedOutcome }),
        nowIso: clock().toISOString(),
      });
      if (!result.ok) return failureResult(result);
      return {
        ok: true,
        applied: result.applied,
        attempt: result.attempt,
        receipt: result.receipt,
        attempts: result.attempts,
        receipts: result.receipts,
        events: result.events,
        analytics: result.analytics,
      };
    },

    reconcilePublishAttempt(workspaceId, payload) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
        return invalid("Request body must be a JSON object.");
      }
      const record = payload as Record<string, unknown>;
      const issues: string[] = [];
      const attemptId = isPublishAttemptId(record.attemptId) ? record.attemptId : null;
      if (attemptId === null) issues.push("attemptId must be a valid publish attempt id");
      const expectedAttemptRevision = isIncrementableRevision(record.expectedAttemptRevision)
        ? record.expectedAttemptRevision
        : null;
      if (expectedAttemptRevision === null) {
        issues.push("expectedAttemptRevision must be a positive safe integer.");
      }
      const idempotencyKey = isPublishIdempotencyKey(record.idempotencyKey)
        ? record.idempotencyKey
        : null;
      if (idempotencyKey === null) {
        issues.push("idempotencyKey must be a valid publish idempotency key.");
      }
      const resolvedOutcome = isPublishResolutionOutcome(record.resolvedOutcome)
        ? (record.resolvedOutcome as PublishResolutionOutcome)
        : null;
      if (resolvedOutcome === null) {
        issues.push("resolvedOutcome must be one of: uploaded, published, inbox-draft, failed.");
      }
      if (
        issues.length > 0 ||
        attemptId === null ||
        expectedAttemptRevision === null ||
        idempotencyKey === null ||
        resolvedOutcome === null
      ) {
        return invalid("Publish reconciliation request is invalid.", issues);
      }
      const result = reconcileStudioPublishAttempt(db, {
        workspaceId,
        attemptId,
        expectedAttemptRevision,
        idempotencyKey,
        resolvedOutcome,
        nowIso: clock().toISOString(),
      });
      if (!result.ok) return failureResult(result);
      return {
        ok: true,
        applied: result.applied,
        attempt: result.attempt,
        receipt: result.receipt,
        attempts: result.attempts,
        receipts: result.receipts,
        events: result.events,
        analytics: result.analytics,
      };
    },

    getAnalyticsStudio(workspaceId) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      const result = getStudioQueueStudioData(db, workspaceId, clock().toISOString());
      if (!result.ok) return failureResult(result);
      return {
        ok: true,
        attempts: result.attempts,
        receipts: result.receipts,
        events: result.events,
        analytics: result.analytics,
      };
    },
  };
}
