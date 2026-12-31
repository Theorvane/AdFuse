import {
  type AnalyticsStudioData,
  type ApproveCostEstimateRequest,
  type BrandKit,
  type BrandKitInput,
  type BrandSnapshot,
  type BudgetLedgerEntry,
  brandPresetFor,
  type ChannelConnections,
  type ClaimPublishRequest,
  COST_ESTIMATE_TTL_MS,
  COST_EXECUTION_MODE,
  COST_MOCK_LINE_ITEMS,
  COST_MOCK_TOTAL_KRW,
  type ComposerState,
  type ComposerStateInput,
  type ConsumeCostApprovalRequest,
  type CostApproval,
  type CostApprovalActionResponse,
  type CostBudgetSummary,
  type CostEstimate,
  type CostEstimateResponse,
  type CostLineItem,
  type CostReleaseDisposition,
  type CostStudioData,
  type CreateCostEstimateRequest,
  type CreateStoryboardDraftRequest,
  type CreateStoryboardDraftResponse,
  type CreateTargetRequest,
  type CreateVideoRenderJobRequest,
  type CreateVideoRenderJobResponse,
  computePublishAnalytics,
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
  isCostReleaseDisposition,
  isCostSpendKind,
  isDeliveryFormat,
  isHexColor,
  isIncrementableRevision,
  isKstMonthKey,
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
  isPublishResolutionOutcome,
  isScheduleSlotMinutes,
  isSourceProvenance,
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
  kstScheduleFromUtc,
  kstScheduleToUtc,
  MAX_VIDEO_ARTIFACT_BYTES,
  type MediaAsset,
  type MediaAssetKind,
  PUBLISH_ANALYTICS_SERIES_BASIS,
  PUBLISH_MAX_ATTEMPTS,
  PUBLISH_MESSAGE_MAX_LENGTH,
  type PublishAnalytics,
  type PublishAttempt,
  type PublishChannelAnalytics,
  type PublishDailySeriesPoint,
  type PublishEvent,
  type PublishEventKind,
  type PublishOutcomeCounts,
  type PublishReceipt,
  publishAttemptStatusForOutcome,
  publishDefaultOutcomeForChannel,
  type QueueMutationResponse,
  type QueueStudioData,
  type ReapplyBrandSnapshotRequest,
  type ReconcilePublishRequest,
  type ReleaseCostApprovalRequest,
  type ResetWorkspaceConfigRequest,
  type RetryPublishRequest,
  type ReviewTarget,
  type SaveBrandKitRequest,
  type SaveComposerStateRequest,
  type SaveSourceOptions,
  type SaveSourceRequest,
  type SaveStoryboardDraftRequest,
  type SaveTargetRequest,
  type SaveVideoArtifactRequest,
  type SaveVideoArtifactResponse,
  type SaveVideoStudioStateRequest,
  type SaveWorkspaceSettingsRequest,
  SOURCE_KINDS,
  type Source,
  type SourceInput,
  type SourceKind,
  STORY_CHANNELS,
  STORYBOARD_SCENE_ROLES,
  STUDIO_ERROR_CODES,
  type StoryboardChannelCopies,
  type StoryboardDraft,
  type StoryboardDraftInput,
  type StoryboardDraftResponse,
  type StoryboardScene,
  type StoryboardValueProposition,
  type StoryChannelCopy,
  type StudioApiError,
  type StudioErrorCode,
  TARGET_CAPTION_MAX_LENGTH,
  TARGET_TITLE_MAX_LENGTH,
  type TargetApproval,
  type TargetApprovalRequest,
  type TargetInput,
  type TargetMutationResponse,
  type TargetRevocationRequest,
  type TargetStudioData,
  targetBindingSha256,
  type VideoArtifact,
  type VideoArtifactInput,
  type VideoArtifactKind,
  type VideoArtifactMimeType,
  type VideoJobSnapshot,
  type VideoRenderJob,
  type VideoStudioData,
  type VideoStudioResponse,
  type VideoStudioState,
  type VideoStudioStateInput,
  type VideoStudioStateResponse,
  type WorkspaceSettings,
  type WorkspaceSettingsInput,
} from "../../../src/studio.ts";

export class StudioClientError extends Error {
  readonly code: StudioErrorCode;
  readonly issues?: readonly string[];

  constructor(code: StudioErrorCode, message: string, issues?: readonly string[]) {
    super(message);
    this.name = "StudioClientError";
    this.code = code;
    if (issues !== undefined) this.issues = issues;
  }
}

export interface StudioClient {
  listSources(workspaceId: string): Promise<Source[]>;
  saveSource(workspaceId: string, input: SourceInput, options?: SaveSourceOptions): Promise<Source>;
  getBrandKit(workspaceId: string): Promise<BrandKit>;
  saveBrandKit(
    workspaceId: string,
    input: BrandKitInput,
    options: { readonly expectedRevision: number },
  ): Promise<BrandKit>;
  getSettings(workspaceId: string): Promise<WorkspaceSettings>;
  saveSettings(
    workspaceId: string,
    input: WorkspaceSettingsInput,
    options: { readonly expectedRevision: number },
  ): Promise<WorkspaceSettings>;
  resetWorkspaceConfig(
    workspaceId: string,
    options: { readonly expectedBrandRevision: number; readonly expectedSettingsRevision: number },
  ): Promise<{ readonly brandKit: BrandKit; readonly settings: WorkspaceSettings }>;
  listDrafts(workspaceId: string): Promise<StoryboardDraft[]>;
  createDraft(
    workspaceId: string,
    input: CreateStoryboardDraftRequest,
  ): Promise<CreateStoryboardDraftResponse>;
  saveDraft(
    workspaceId: string,
    input: StoryboardDraftInput,
    options: { readonly draftId: string; readonly expectedRevision: number },
  ): Promise<StoryboardDraft>;
  reapplyDraftBrand(
    workspaceId: string,
    options: { readonly draftId: string; readonly expectedRevision: number },
  ): Promise<StoryboardDraft>;
  getComposerState(workspaceId: string): Promise<ComposerState>;
  saveComposerState(
    workspaceId: string,
    input: ComposerStateInput,
    options: { readonly expectedRevision: number },
  ): Promise<ComposerState>;
  getVideoStudio(workspaceId: string): Promise<VideoStudioData>;
  saveVideoStudioState(
    workspaceId: string,
    input: VideoStudioStateInput,
    options: { readonly expectedRevision: number },
  ): Promise<VideoStudioState>;
  createVideoJob(
    workspaceId: string,
    input: CreateVideoRenderJobRequest,
  ): Promise<CreateVideoRenderJobResponse>;
  saveVideoArtifact(
    workspaceId: string,
    input: VideoArtifactInput,
    options: { readonly jobId: string; readonly expectedJobRevision: number },
  ): Promise<SaveVideoArtifactResponse>;
  getVideoArtifactContent(
    workspaceId: string,
    artifactId: string,
    expected?: { readonly byteSize: number; readonly sha256: string },
  ): Promise<Uint8Array>;
  getCostStudio(workspaceId: string): Promise<CostStudioData>;
  createCostEstimate(
    workspaceId: string,
    input: CreateCostEstimateRequest,
  ): Promise<CostEstimateResponse>;
  approveCostEstimate(
    workspaceId: string,
    input: ApproveCostEstimateRequest,
  ): Promise<CostApprovalActionResponse>;
  consumeCostApproval(
    workspaceId: string,
    input: ConsumeCostApprovalRequest,
  ): Promise<CostApprovalActionResponse>;
  releaseCostApproval(
    workspaceId: string,
    input: ReleaseCostApprovalRequest,
  ): Promise<CostApprovalActionResponse>;
  getTargetStudio(workspaceId: string): Promise<TargetStudioData>;
  createTarget(workspaceId: string, input: CreateTargetRequest): Promise<TargetMutationResponse>;
  saveTarget(workspaceId: string, input: SaveTargetRequest): Promise<TargetMutationResponse>;
  approveTarget(workspaceId: string, input: TargetApprovalRequest): Promise<TargetMutationResponse>;
  revokeTarget(
    workspaceId: string,
    input: TargetRevocationRequest,
  ): Promise<TargetMutationResponse>;
  getQueueStudio(workspaceId: string): Promise<QueueStudioData>;
  claimPublishTarget(
    workspaceId: string,
    input: ClaimPublishRequest,
  ): Promise<QueueMutationResponse>;
  retryPublishAttempt(
    workspaceId: string,
    input: RetryPublishRequest,
  ): Promise<QueueMutationResponse>;
  reconcilePublishAttempt(
    workspaceId: string,
    input: ReconcilePublishRequest,
  ): Promise<QueueMutationResponse>;
  getAnalyticsStudio(workspaceId: string): Promise<AnalyticsStudioData>;
}

export interface StudioClientOptions {
  readonly fetch: typeof fetch;
  readonly apiBase?: string | undefined;
  readonly documentBase: string;
  readonly getAuthEpoch?: () => number;
  readonly onUnauthorized?: (requestEpoch?: number) => void;
}

function normalizeApiBase(configuredBase: string | undefined, documentBase: string): URL {
  const baseText = (configuredBase ?? "./api/").trim();
  if (baseText.length === 0) throw new Error("Studio API base must not be empty.");
  if (
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(baseText) ||
    baseText.startsWith("//") ||
    baseText.includes("\\")
  ) {
    throw new Error("Studio API base must be a same-origin relative path.");
  }

  let documentUrl: URL;
  try {
    documentUrl = new URL(documentBase);
  } catch {
    throw new Error("Document base URL is invalid.");
  }
  if (documentUrl.protocol !== "http:" && documentUrl.protocol !== "https:") {
    throw new Error("Studio API base requires an http(s) document base.");
  }

  const resolved = new URL(baseText, documentUrl);
  if (
    resolved.origin !== documentUrl.origin ||
    resolved.username.length > 0 ||
    resolved.password.length > 0
  ) {
    throw new Error("Studio API base must stay on the same origin.");
  }
  if (resolved.search.length > 0 || resolved.hash.length > 0) {
    throw new Error("Studio API base must not include a query or hash.");
  }
  if (!resolved.pathname.endsWith("/")) {
    resolved.pathname = `${resolved.pathname}/`;
  }
  return resolved;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseSource(value: unknown): Source | null {
  if (!isRecord(value)) return null;
  const { id, workspaceId, kind, url, title, content, provenance, revision, createdAt, updatedAt } =
    value;
  if (typeof id !== "string" || id.length === 0) return null;
  if (!isWorkspaceId(workspaceId)) return null;
  if (typeof kind !== "string" || !(SOURCE_KINDS as readonly string[]).includes(kind)) return null;
  if (url !== null && typeof url !== "string") return null;
  if (title !== null && typeof title !== "string") return null;
  if (typeof content !== "string" || content.length === 0) return null;
  if (!isSourceProvenance(provenance)) return null;
  if (!isPositiveSafeRevision(revision)) return null;
  if (typeof createdAt !== "string" || typeof updatedAt !== "string") return null;
  return {
    id,
    workspaceId,
    kind: kind as SourceKind,
    url,
    title,
    content,
    provenance,
    revision,
    createdAt,
    updatedAt,
  };
}

function hasControlCharacter(value: string): boolean {
  return Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127;
  });
}

function isCanonicalText(value: unknown, maxLength: number): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= maxLength &&
    value.trim() === value &&
    !hasControlCharacter(value)
  );
}

function isResourceId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 128 &&
    value.trim() === value &&
    !hasControlCharacter(value)
  );
}

function isSafeLocalFilename(value: string): boolean {
  return value !== "." && value !== ".." && !value.startsWith(".") && !/[/\\:?#]/.test(value);
}

function parseMediaAsset(value: unknown): MediaAsset | null {
  if (!isRecord(value)) return null;
  if (!isMediaAssetKind(value.kind)) return null;
  if (!isCanonicalText(value.label, 60)) return null;
  if (!isCanonicalText(value.filename, 120) || !isSafeLocalFilename(value.filename)) {
    return null;
  }
  return {
    kind: value.kind as MediaAssetKind,
    label: value.label,
    filename: value.filename,
  };
}

function parseBrandKit(value: unknown): BrandKit | null {
  if (!isRecord(value)) return null;
  const {
    workspaceId,
    preset,
    name,
    accent,
    ink,
    paper,
    tone,
    mediaAssets,
    revision,
    createdAt,
    updatedAt,
  } = value;
  if (!isWorkspaceId(workspaceId)) return null;
  if (!isBrandPresetId(preset)) return null;
  if (typeof name !== "string" || name.length === 0) return null;
  if (!isHexColor(accent) || !isHexColor(ink) || !isHexColor(paper)) return null;
  if (!isBrandTone(tone)) return null;
  if (!Array.isArray(mediaAssets) || mediaAssets.length > 8) return null;
  const parsedAssets: MediaAsset[] = [];
  const seenFilenames = new Set<string>();
  for (const candidate of mediaAssets) {
    const asset = parseMediaAsset(candidate);
    if (asset === null) return null;
    const filenameKey = asset.filename.toLowerCase();
    if (seenFilenames.has(filenameKey)) return null;
    seenFilenames.add(filenameKey);
    parsedAssets.push(asset);
  }
  if (!isPositiveSafeRevision(revision)) return null;
  if (typeof createdAt !== "string" || typeof updatedAt !== "string") return null;
  if (preset !== brandPresetFor(accent, ink, paper, tone)) return null;
  return {
    workspaceId,
    preset,
    name,
    accent,
    ink,
    paper,
    tone,
    mediaAssets: parsedAssets,
    revision,
    createdAt,
    updatedAt,
  };
}

function parseConnections(value: unknown): ChannelConnections | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.youtube !== "boolean" ||
    typeof value.instagram !== "boolean" ||
    typeof value.tiktok !== "boolean"
  ) {
    return null;
  }
  return { youtube: value.youtube, instagram: value.instagram, tiktok: value.tiktok };
}

function parseWorkspaceSettings(value: unknown): WorkspaceSettings | null {
  if (!isRecord(value)) return null;
  const {
    workspaceId,
    defaultFormats,
    scheduleTimezone,
    scheduleSlotMinutes,
    connections,
    monthlyBudgetKrw,
    externalHosting,
    revision,
    createdAt,
    updatedAt,
  } = value;
  if (!isWorkspaceId(workspaceId)) return null;
  if (!Array.isArray(defaultFormats) || defaultFormats.length === 0) return null;
  const parsedFormats: DeliveryFormat[] = [];
  for (const candidate of defaultFormats) {
    if (!isDeliveryFormat(candidate)) return null;
    parsedFormats.push(candidate);
  }
  if (new Set(parsedFormats).size !== parsedFormats.length) return null;
  if (scheduleTimezone !== "Asia/Seoul") return null;
  if (!isScheduleSlotMinutes(scheduleSlotMinutes)) return null;
  const parsedConnections = parseConnections(connections);
  if (parsedConnections === null) return null;
  if (
    typeof monthlyBudgetKrw !== "number" ||
    !Number.isInteger(monthlyBudgetKrw) ||
    monthlyBudgetKrw < 0 ||
    monthlyBudgetKrw > 1_000_000_000
  ) {
    return null;
  }
  if (externalHosting !== false) return null;
  if (!isPositiveSafeRevision(revision)) return null;
  if (typeof createdAt !== "string" || typeof updatedAt !== "string") return null;
  return {
    workspaceId,
    defaultFormats: parsedFormats,
    scheduleTimezone,
    scheduleSlotMinutes,
    connections: parsedConnections,
    monthlyBudgetKrw,
    externalHosting: false,
    revision,
    createdAt,
    updatedAt,
  };
}

function parseBrandSnapshot(value: unknown): BrandSnapshot | null {
  if (!isRecord(value)) return null;
  const { brandRevision, preset, name, accent, ink, paper, tone, mediaAssets } = value;
  if (!isPositiveSafeRevision(brandRevision)) return null;
  if (!isBrandPresetId(preset)) return null;
  if (!isCanonicalText(name, 24)) return null;
  if (!isHexColor(accent) || !isHexColor(ink) || !isHexColor(paper)) return null;
  if (!isBrandTone(tone)) return null;
  if (!Array.isArray(mediaAssets) || mediaAssets.length > 8) return null;
  const parsedAssets: MediaAsset[] = [];
  const seenFilenames = new Set<string>();
  for (const candidate of mediaAssets) {
    const asset = parseMediaAsset(candidate);
    if (asset === null) return null;
    const filenameKey = asset.filename.toLowerCase();
    if (seenFilenames.has(filenameKey)) return null;
    seenFilenames.add(filenameKey);
    parsedAssets.push(asset);
  }
  if (preset !== brandPresetFor(accent, ink, paper, tone)) return null;
  return {
    brandRevision,
    preset,
    name,
    accent,
    ink,
    paper,
    tone,
    mediaAssets: parsedAssets,
  };
}

function parseStoryboardValueProposition(value: unknown): StoryboardValueProposition | null {
  if (!isRecord(value)) return null;
  if (!isCanonicalText(value.title, 60) || !isCanonicalText(value.body, 180)) return null;
  return { title: value.title, body: value.body };
}

function parseStoryboardScene(value: unknown): StoryboardScene | null {
  if (!isRecord(value)) return null;
  if (!isStoryboardSceneRole(value.role)) return null;
  if (
    !isCanonicalText(value.title, 60) ||
    !isCanonicalText(value.script, 240) ||
    !isCanonicalText(value.caption, 120) ||
    typeof value.durationSeconds !== "number" ||
    !Number.isInteger(value.durationSeconds) ||
    value.durationSeconds < 1 ||
    value.durationSeconds > 30
  ) {
    return null;
  }
  return {
    role: value.role,
    title: value.title,
    script: value.script,
    caption: value.caption,
    durationSeconds: value.durationSeconds,
  };
}

function parseStoryChannelCopy(value: unknown): StoryChannelCopy | null {
  if (!isRecord(value)) return null;
  if (!isCanonicalText(value.title, 60) || !isCanonicalText(value.caption, 300)) return null;
  return { title: value.title, caption: value.caption };
}

function parseStoryboardChannelCopies(value: unknown): StoryboardChannelCopies | null {
  if (!isRecord(value)) return null;
  const parsed: Record<string, StoryChannelCopy> = {};
  for (const channel of STORY_CHANNELS) {
    const copy = parseStoryChannelCopy(value[channel]);
    if (copy === null) return null;
    parsed[channel] = copy;
  }
  return parsed as unknown as StoryboardChannelCopies;
}

function parseStoryboardDraft(value: unknown): StoryboardDraft | null {
  if (!isRecord(value)) return null;
  const {
    id,
    workspaceId,
    sourceId,
    sourceKind,
    sourceTitle,
    name,
    tone,
    valuePropositions,
    scenes,
    channelCopies,
    captionsEnabled,
    brandSnapshot,
    brandSnapshotStale,
    revision,
    createdAt,
    updatedAt,
  } = value;
  if (!isResourceId(id) || !isWorkspaceId(workspaceId) || !isResourceId(sourceId)) return null;
  if (typeof sourceKind !== "string" || !(SOURCE_KINDS as readonly string[]).includes(sourceKind)) {
    return null;
  }
  if (!isCanonicalText(sourceTitle, 200) || !isCanonicalText(name, 60)) return null;
  if (!isBrandTone(tone)) return null;
  if (!Array.isArray(valuePropositions) || valuePropositions.length !== 3) return null;
  const parsedValues: StoryboardValueProposition[] = [];
  for (const candidate of valuePropositions) {
    const prop = parseStoryboardValueProposition(candidate);
    if (prop === null) return null;
    parsedValues.push(prop);
  }
  if (!Array.isArray(scenes) || scenes.length !== STORYBOARD_SCENE_ROLES.length) return null;
  const parsedScenes: StoryboardScene[] = [];
  const seenRoles = new Set<string>();
  for (const candidate of scenes) {
    const scene = parseStoryboardScene(candidate);
    if (scene === null || seenRoles.has(scene.role)) return null;
    seenRoles.add(scene.role);
    parsedScenes.push(scene);
  }
  if (seenRoles.size !== STORYBOARD_SCENE_ROLES.length) return null;
  const parsedChannelCopies = parseStoryboardChannelCopies(channelCopies);
  if (parsedChannelCopies === null) return null;
  if (typeof captionsEnabled !== "boolean") return null;
  const parsedSnapshot = parseBrandSnapshot(brandSnapshot);
  if (parsedSnapshot === null || typeof brandSnapshotStale !== "boolean") return null;
  if (!isPositiveSafeRevision(revision)) return null;
  if (typeof createdAt !== "string" || typeof updatedAt !== "string") return null;
  return {
    id,
    workspaceId,
    sourceId,
    sourceKind: sourceKind as SourceKind,
    sourceTitle,
    name,
    tone,
    valuePropositions: parsedValues,
    scenes: parsedScenes,
    channelCopies: parsedChannelCopies,
    captionsEnabled,
    brandSnapshot: parsedSnapshot,
    brandSnapshotStale,
    revision,
    createdAt,
    updatedAt,
  };
}

function parseComposerState(value: unknown): ComposerState | null {
  if (!isRecord(value)) return null;
  const {
    workspaceId,
    activeDraftId,
    previewFormat,
    previewChannel,
    selectedSceneRole,
    revision,
    createdAt,
    updatedAt,
  } = value;
  if (!isWorkspaceId(workspaceId)) return null;
  if (activeDraftId !== null && !isResourceId(activeDraftId)) return null;
  if (!isDeliveryFormat(previewFormat)) return null;
  if (!isStoryChannel(previewChannel) || !isStoryboardSceneRole(selectedSceneRole)) return null;
  if (!isPositiveSafeRevision(revision)) return null;
  if (typeof createdAt !== "string" || typeof updatedAt !== "string") return null;
  return {
    workspaceId,
    activeDraftId,
    previewFormat,
    previewChannel,
    selectedSceneRole,
    revision,
    createdAt,
    updatedAt,
  };
}

function parseVideoStudioState(value: unknown): VideoStudioState | null {
  if (!isRecord(value)) return null;
  const {
    workspaceId,
    activeDraftId,
    activeJobId,
    previewFormat,
    previewChannel,
    selectedSceneRole,
    revision,
    createdAt,
    updatedAt,
  } = value;
  if (!isWorkspaceId(workspaceId)) return null;
  if (activeDraftId !== null && !isResourceId(activeDraftId)) return null;
  if (activeJobId !== null && !isVideoJobId(activeJobId)) return null;
  if (!isDeliveryFormat(previewFormat)) return null;
  if (!isStoryChannel(previewChannel) || !isStoryboardSceneRole(selectedSceneRole)) return null;
  if (!isPositiveSafeRevision(revision)) return null;
  if (typeof createdAt !== "string" || typeof updatedAt !== "string") return null;
  return {
    workspaceId,
    activeDraftId,
    activeJobId,
    previewFormat,
    previewChannel,
    selectedSceneRole,
    revision,
    createdAt,
    updatedAt,
  };
}

function parseVideoJobSnapshot(value: unknown): VideoJobSnapshot | null {
  if (!isRecord(value)) return null;
  if (!isCanonicalText(value.name, 60) || !isCanonicalText(value.sourceTitle, 200)) return null;
  if (!isBrandTone(value.tone)) return null;
  if (!Array.isArray(value.scenes) || value.scenes.length !== STORYBOARD_SCENE_ROLES.length) {
    return null;
  }
  const scenes: StoryboardScene[] = [];
  const seenRoles = new Set<string>();
  for (const candidate of value.scenes) {
    const scene = parseStoryboardScene(candidate);
    if (scene === null || seenRoles.has(scene.role)) return null;
    seenRoles.add(scene.role);
    scenes.push(scene);
  }
  if (seenRoles.size !== STORYBOARD_SCENE_ROLES.length) return null;
  const channelCopies = parseStoryboardChannelCopies(value.channelCopies);
  if (channelCopies === null || typeof value.captionsEnabled !== "boolean") return null;
  const brandSnapshot = parseBrandSnapshot(value.brandSnapshot);
  if (brandSnapshot === null) return null;
  return {
    name: value.name,
    sourceTitle: value.sourceTitle,
    tone: value.tone,
    scenes,
    channelCopies,
    captionsEnabled: value.captionsEnabled,
    brandSnapshot,
  };
}

function parseVideoRenderJob(value: unknown): VideoRenderJob | null {
  if (!isRecord(value)) return null;
  const {
    id,
    workspaceId,
    draftId,
    draftRevision,
    brandRevision,
    format,
    channel,
    status,
    snapshot,
    brandSnapshotStale,
    revision,
    createdAt,
    updatedAt,
  } = value;
  if (!isVideoJobId(id) || !isWorkspaceId(workspaceId) || !isResourceId(draftId)) return null;
  if (!isPositiveSafeRevision(draftRevision) || !isPositiveSafeRevision(brandRevision)) {
    return null;
  }
  if (!isDeliveryFormat(format) || !isStoryChannel(channel) || !isVideoJobStatus(status)) {
    return null;
  }
  const parsedSnapshot = parseVideoJobSnapshot(snapshot);
  if (parsedSnapshot === null) return null;
  if (parsedSnapshot.brandSnapshot.brandRevision !== brandRevision) return null;
  if (typeof brandSnapshotStale !== "boolean" || !isPositiveSafeRevision(revision)) return null;
  if (typeof createdAt !== "string" || typeof updatedAt !== "string") return null;
  return {
    id,
    workspaceId,
    draftId,
    draftRevision,
    brandRevision,
    format,
    channel,
    status,
    snapshot: parsedSnapshot,
    brandSnapshotStale,
    revision,
    createdAt,
    updatedAt,
  };
}

function isVideoArtifactFilename(
  filename: string,
  kind: VideoArtifactKind,
  mimeType: VideoArtifactMimeType,
): boolean {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(filename)) return false;
  const lower = filename.toLowerCase();
  if (kind === "preview-frame" || kind === "fallback-image") {
    return mimeType === "image/png" && lower.endsWith(".png");
  }
  return (
    (mimeType === "video/webm" && lower.endsWith(".webm")) ||
    (mimeType === "video/mp4" && lower.endsWith(".mp4"))
  );
}

function parseVideoArtifact(value: unknown): VideoArtifact | null {
  if (!isRecord(value)) return null;
  const {
    id,
    workspaceId,
    jobId,
    draftId,
    draftRevision,
    brandRevision,
    brandSnapshot,
    kind,
    mimeType,
    filename,
    byteSize,
    sha256,
    createdAt,
  } = value;
  if (!isVideoArtifactId(id) || !isWorkspaceId(workspaceId) || !isVideoJobId(jobId)) return null;
  if (!isResourceId(draftId)) return null;
  if (!isPositiveSafeRevision(draftRevision) || !isPositiveSafeRevision(brandRevision)) {
    return null;
  }
  if (!isVideoArtifactKind(kind) || !isVideoArtifactMimeType(mimeType)) return null;
  if (typeof filename !== "string" || !isVideoArtifactFilename(filename, kind, mimeType))
    return null;
  if (
    typeof byteSize !== "number" ||
    !Number.isSafeInteger(byteSize) ||
    byteSize < 1 ||
    byteSize > MAX_VIDEO_ARTIFACT_BYTES
  ) {
    return null;
  }
  if (typeof sha256 !== "string" || !/^[0-9a-f]{64}$/.test(sha256)) return null;
  if (typeof createdAt !== "string") return null;
  const parsedSnapshot = parseBrandSnapshot(brandSnapshot);
  if (parsedSnapshot === null || parsedSnapshot.brandRevision !== brandRevision) return null;
  return {
    id,
    workspaceId,
    jobId,
    draftId,
    draftRevision,
    brandRevision,
    brandSnapshot: parsedSnapshot,
    kind,
    mimeType,
    filename,
    byteSize,
    sha256,
    createdAt,
  };
}

function isNonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isCanonicalIsoTimestamp(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString() === value;
}

function parseCostLineItem(value: unknown): CostLineItem | null {
  if (!isRecord(value)) return null;
  if (!isCostLineItemKind(value.kind)) return null;
  if (!isCanonicalText(value.label, 60) || !isCanonicalText(value.unit, 20)) return null;
  if (
    typeof value.quantity !== "number" ||
    !Number.isSafeInteger(value.quantity) ||
    value.quantity < 1 ||
    !isNonNegativeSafeInteger(value.unitPriceKrw) ||
    !isNonNegativeSafeInteger(value.amountKrw) ||
    value.amountKrw !== value.quantity * value.unitPriceKrw
  ) {
    return null;
  }
  if (!isCostSpendKind(value.spendKind) || value.spendKind !== "simulated") return null;
  if (value.approvalRequired !== true) return null;
  return {
    kind: value.kind,
    label: value.label,
    unit: value.unit,
    quantity: value.quantity,
    unitPriceKrw: value.unitPriceKrw,
    amountKrw: value.amountKrw,
    spendKind: "simulated",
    approvalRequired: true,
  };
}

function sameCostLineItem(left: CostLineItem, right: CostLineItem): boolean {
  return (
    left.kind === right.kind &&
    left.label === right.label &&
    left.unit === right.unit &&
    left.quantity === right.quantity &&
    left.unitPriceKrw === right.unitPriceKrw &&
    left.amountKrw === right.amountKrw &&
    left.spendKind === right.spendKind &&
    left.approvalRequired === right.approvalRequired
  );
}

function parseCostLineItems(value: unknown): CostLineItem[] | null {
  if (!Array.isArray(value) || value.length !== COST_MOCK_LINE_ITEMS.length) return null;
  const items: CostLineItem[] = [];
  const seenKinds = new Set<string>();
  const mockByKind = new Map(COST_MOCK_LINE_ITEMS.map((item) => [item.kind, item]));
  for (const candidate of value) {
    const item = parseCostLineItem(candidate);
    if (item === null || seenKinds.has(item.kind)) return null;
    const mock = mockByKind.get(item.kind);
    if (mock === undefined || !sameCostLineItem(item, mock)) return null;
    seenKinds.add(item.kind);
    items.push(item);
  }
  if (seenKinds.size !== COST_MOCK_LINE_ITEMS.length) return null;
  return items;
}

function parseCostEstimate(value: unknown): CostEstimate | null {
  if (!isRecord(value)) return null;
  const {
    id,
    workspaceId,
    jobId,
    jobRevision,
    draftId,
    draftRevision,
    brandRevision,
    bindingSha256,
    executionMode,
    items,
    totalKrw,
    freePathKrw,
    status,
    approvalId,
    revision,
    expiresAt,
    createdAt,
    updatedAt,
  } = value;
  if (
    !isCostEstimateId(id) ||
    !isWorkspaceId(workspaceId) ||
    !isVideoJobId(jobId) ||
    !isResourceId(draftId) ||
    !isPositiveSafeRevision(jobRevision) ||
    !isPositiveSafeRevision(draftRevision) ||
    !isPositiveSafeRevision(brandRevision) ||
    typeof bindingSha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(bindingSha256) ||
    executionMode !== COST_EXECUTION_MODE ||
    totalKrw !== COST_MOCK_TOTAL_KRW ||
    freePathKrw !== 0 ||
    !isCostEstimateStatus(status) ||
    !isPositiveSafeRevision(revision) ||
    !isCanonicalIsoTimestamp(expiresAt) ||
    !isCanonicalIsoTimestamp(createdAt) ||
    !isCanonicalIsoTimestamp(updatedAt)
  ) {
    return null;
  }
  const createdAtMs = Date.parse(createdAt);
  if (
    Date.parse(expiresAt) !== createdAtMs + COST_ESTIMATE_TTL_MS ||
    Date.parse(updatedAt) < createdAtMs
  ) {
    return null;
  }
  const parsedItems = parseCostLineItems(items);
  if (parsedItems === null) return null;
  if (approvalId !== null && !isCostApprovalId(approvalId)) return null;
  if (status === "pending" && approvalId !== null) return null;
  if (
    (status === "approved" ||
      status === "consumed" ||
      status === "declined" ||
      status === "released") &&
    approvalId === null
  ) {
    return null;
  }
  if (status === "pending" && (revision !== 1 || updatedAt !== createdAt)) return null;
  return {
    id,
    workspaceId,
    jobId,
    jobRevision,
    draftId,
    draftRevision,
    brandRevision,
    bindingSha256,
    executionMode: COST_EXECUTION_MODE,
    items: parsedItems,
    totalKrw: COST_MOCK_TOTAL_KRW,
    freePathKrw: 0,
    status,
    approvalId,
    revision,
    expiresAt,
    createdAt,
    updatedAt,
  };
}

function parseCostApproval(value: unknown): CostApproval | null {
  if (!isRecord(value)) return null;
  const {
    id,
    workspaceId,
    estimateId,
    jobId,
    jobRevision,
    draftId,
    draftRevision,
    brandRevision,
    bindingSha256,
    executionMode,
    spendKind,
    amountKrw,
    status,
    revision,
    expiresAt,
    approvedAt,
    settledAt,
    createdAt,
    updatedAt,
  } = value;
  if (
    !isCostApprovalId(id) ||
    !isWorkspaceId(workspaceId) ||
    !isCostEstimateId(estimateId) ||
    !isVideoJobId(jobId) ||
    !isResourceId(draftId) ||
    !isPositiveSafeRevision(jobRevision) ||
    !isPositiveSafeRevision(draftRevision) ||
    !isPositiveSafeRevision(brandRevision) ||
    typeof bindingSha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(bindingSha256) ||
    executionMode !== COST_EXECUTION_MODE ||
    !isCostSpendKind(spendKind) ||
    !isNonNegativeSafeInteger(amountKrw) ||
    !isCostApprovalStatus(status) ||
    !isPositiveSafeRevision(revision) ||
    !isCanonicalIsoTimestamp(expiresAt) ||
    !isCanonicalIsoTimestamp(approvedAt) ||
    !isCanonicalIsoTimestamp(createdAt) ||
    !isCanonicalIsoTimestamp(updatedAt)
  ) {
    return null;
  }
  if (settledAt !== null && !isCanonicalIsoTimestamp(settledAt)) return null;
  const approvedAtMs = Date.parse(approvedAt);
  if (
    Date.parse(expiresAt) <= approvedAtMs ||
    createdAt !== approvedAt ||
    Date.parse(updatedAt) < Date.parse(createdAt)
  ) {
    return null;
  }
  const settledAtValue: string | null = settledAt === null ? null : settledAt;
  if (status === "reserved" ? settledAtValue !== null : settledAtValue === null) return null;
  if (status === "reserved") {
    if (updatedAt !== createdAt) return null;
  } else if (updatedAt !== settledAtValue) {
    return null;
  }
  return {
    id,
    workspaceId,
    estimateId,
    jobId,
    jobRevision,
    draftId,
    draftRevision,
    brandRevision,
    bindingSha256,
    executionMode: COST_EXECUTION_MODE,
    spendKind,
    amountKrw,
    status,
    revision,
    expiresAt,
    approvedAt,
    settledAt: settledAtValue,
    createdAt,
    updatedAt,
  };
}

function parseBudgetLedgerEntry(value: unknown): BudgetLedgerEntry | null {
  if (!isRecord(value)) return null;
  const {
    id,
    workspaceId,
    estimateId,
    approvalId,
    jobId,
    entryType,
    spendKind,
    amountKrw,
    note,
    createdAt,
  } = value;
  if (
    !isBudgetLedgerEntryId(id) ||
    !isWorkspaceId(workspaceId) ||
    !isCostEstimateId(estimateId) ||
    !isCostApprovalId(approvalId) ||
    !isVideoJobId(jobId) ||
    !isBudgetLedgerEntryType(entryType) ||
    !isCostSpendKind(spendKind) ||
    !isNonNegativeSafeInteger(amountKrw) ||
    (note !== null && typeof note !== "string") ||
    !isCanonicalIsoTimestamp(createdAt)
  ) {
    return null;
  }
  return {
    id,
    workspaceId,
    estimateId,
    approvalId,
    jobId,
    entryType,
    spendKind,
    amountKrw,
    note,
    createdAt,
  };
}

function parseCostBudgetSummary(value: unknown): CostBudgetSummary | null {
  if (!isRecord(value)) return null;
  const {
    workspaceId,
    month,
    monthlyBudgetKrw,
    spentKrw,
    reservedKrw,
    availableKrw,
    simulatedSpentKrw,
    realSpentKrw,
    currency,
  } = value;
  if (
    !isWorkspaceId(workspaceId) ||
    !isKstMonthKey(month) ||
    kstMonthBoundsFor(month) === null ||
    typeof monthlyBudgetKrw !== "number" ||
    !Number.isInteger(monthlyBudgetKrw) ||
    monthlyBudgetKrw < 0 ||
    monthlyBudgetKrw > 1_000_000_000 ||
    !isNonNegativeSafeInteger(spentKrw) ||
    !isNonNegativeSafeInteger(reservedKrw) ||
    !isNonNegativeSafeInteger(availableKrw) ||
    !isNonNegativeSafeInteger(simulatedSpentKrw) ||
    !isNonNegativeSafeInteger(realSpentKrw) ||
    currency !== "KRW"
  ) {
    return null;
  }
  if (simulatedSpentKrw + realSpentKrw !== spentKrw) return null;
  if (availableKrw !== Math.max(0, monthlyBudgetKrw - spentKrw - reservedKrw)) return null;
  return {
    workspaceId,
    month,
    monthlyBudgetKrw,
    spentKrw,
    reservedKrw,
    availableKrw,
    simulatedSpentKrw,
    realSpentKrw,
    currency: "KRW",
  };
}

function parseCostStudioData(value: unknown, workspaceId: string): CostStudioData | null {
  if (
    !isRecord(value) ||
    !Array.isArray(value.estimates) ||
    !Array.isArray(value.approvals) ||
    !Array.isArray(value.ledger)
  ) {
    return null;
  }
  const budget = parseCostBudgetSummary(value.budget);
  if (budget === null || budget.workspaceId !== workspaceId) return null;

  const estimates: CostEstimate[] = [];
  const estimateById = new Map<string, CostEstimate>();
  for (const candidate of value.estimates) {
    const estimate = parseCostEstimate(candidate);
    if (
      estimate === null ||
      estimate.workspaceId !== workspaceId ||
      estimateById.has(estimate.id)
    ) {
      return null;
    }
    estimates.push(estimate);
    estimateById.set(estimate.id, estimate);
  }

  const approvals: CostApproval[] = [];
  const approvalById = new Map<string, CostApproval>();
  for (const candidate of value.approvals) {
    const approval = parseCostApproval(candidate);
    if (
      approval === null ||
      approval.workspaceId !== workspaceId ||
      approvalById.has(approval.id)
    ) {
      return null;
    }
    approvals.push(approval);
    approvalById.set(approval.id, approval);
  }

  for (const approval of approvals) {
    const estimate = estimateById.get(approval.estimateId);
    if (estimate === undefined || estimate.approvalId !== approval.id) return null;
    if (
      approval.jobId !== estimate.jobId ||
      approval.jobRevision !== estimate.jobRevision ||
      approval.draftId !== estimate.draftId ||
      approval.draftRevision !== estimate.draftRevision ||
      approval.brandRevision !== estimate.brandRevision ||
      approval.bindingSha256 !== estimate.bindingSha256 ||
      approval.executionMode !== estimate.executionMode ||
      approval.spendKind !== "simulated" ||
      approval.amountKrw !== estimate.totalKrw ||
      approval.expiresAt !== estimate.expiresAt
    ) {
      return null;
    }
    const approvedAtMs = Date.parse(approval.approvedAt);
    const expiresAtMs = Date.parse(approval.expiresAt);
    if (approvedAtMs < Date.parse(estimate.createdAt)) return null;
    if (estimate.status === "approved") {
      if (estimate.updatedAt !== approval.createdAt) return null;
    } else if (estimate.approvalId !== null) {
      if (approval.settledAt === null || estimate.updatedAt !== approval.settledAt) return null;
    }
    if (approval.settledAt !== null) {
      const settledAtMs = Date.parse(approval.settledAt);
      if (settledAtMs < approvedAtMs) return null;
      if (
        (approval.status === "consumed" ||
          approval.status === "declined" ||
          approval.status === "released" ||
          approval.status === "invalidated") &&
        settledAtMs >= expiresAtMs
      ) {
        return null;
      }
      if (approval.status === "expired" && settledAtMs < expiresAtMs) return null;
    }
    const expectedApprovalStatus =
      estimate.status === "approved"
        ? "reserved"
        : estimate.status === "consumed"
          ? "consumed"
          : estimate.status === "declined"
            ? "declined"
            : estimate.status === "released"
              ? "released"
              : estimate.status === "expired"
                ? "expired"
                : estimate.status === "invalidated"
                  ? "invalidated"
                  : null;
    if (expectedApprovalStatus !== approval.status) return null;
  }
  for (const estimate of estimates) {
    if (estimate.approvalId === null) continue;
    const approval = approvalById.get(estimate.approvalId);
    if (
      approval === undefined ||
      approval.id !== estimate.approvalId ||
      approval.estimateId !== estimate.id
    ) {
      return null;
    }
  }

  const ledger: BudgetLedgerEntry[] = [];
  const ledgerIds = new Set<string>();
  const entryTypesByApproval = new Map<string, Set<string>>();
  for (const candidate of value.ledger) {
    const entry = parseBudgetLedgerEntry(candidate);
    if (entry === null || entry.workspaceId !== workspaceId || ledgerIds.has(entry.id)) {
      return null;
    }
    const approval = approvalById.get(entry.approvalId);
    if (approval === undefined) return null;
    if (
      entry.estimateId !== approval.estimateId ||
      entry.jobId !== approval.jobId ||
      entry.spendKind !== approval.spendKind ||
      entry.amountKrw !== approval.amountKrw
    ) {
      return null;
    }
    if (entry.entryType === "reserve") {
      if (
        entry.note !== null ||
        entry.createdAt !== approval.createdAt ||
        entry.createdAt !== approval.approvedAt
      ) {
        return null;
      }
    } else {
      if (approval.settledAt === null || entry.createdAt !== approval.settledAt) return null;
      if (entry.entryType === "consume") {
        if (entry.note !== null) return null;
      } else if (entry.note !== approval.status) {
        return null;
      }
    }
    const types = entryTypesByApproval.get(entry.approvalId) ?? new Set<string>();
    if (types.has(entry.entryType)) return null;
    types.add(entry.entryType);
    entryTypesByApproval.set(entry.approvalId, types);
    ledgerIds.add(entry.id);
    ledger.push(entry);
  }
  for (const approval of approvals) {
    const types = entryTypesByApproval.get(approval.id) ?? new Set<string>();
    if (!types.has("reserve")) return null;
    if (approval.status === "reserved") {
      if (types.has("consume") || types.has("release")) return null;
    } else if (approval.status === "consumed") {
      if (!types.has("consume") || types.has("release")) return null;
    } else if (!types.has("release") || types.has("consume")) {
      return null;
    }
  }

  const monthBounds = kstMonthBoundsFor(budget.month);
  if (monthBounds === null) return null;
  const reserveCreatedAtByApproval = new Map<string, string>();
  for (const entry of ledger) {
    if (entry.entryType === "reserve") {
      reserveCreatedAtByApproval.set(entry.approvalId, entry.createdAt);
    }
  }
  let reserveTotal = 0;
  let releaseTotal = 0;
  let reservedConsumedTotal = 0;
  let spentTotal = 0;
  let simulatedSpent = 0;
  let realSpent = 0;
  for (const entry of ledger) {
    if (
      entry.entryType === "consume" &&
      entry.createdAt >= monthBounds.startIso &&
      entry.createdAt < monthBounds.endIso
    ) {
      spentTotal += entry.amountKrw;
      if (entry.spendKind === "simulated") simulatedSpent += entry.amountKrw;
      else realSpent += entry.amountKrw;
    }
    const reserveCreatedAt = reserveCreatedAtByApproval.get(entry.approvalId);
    if (
      reserveCreatedAt === undefined ||
      reserveCreatedAt < monthBounds.startIso ||
      reserveCreatedAt >= monthBounds.endIso
    ) {
      continue;
    }
    if (entry.entryType === "reserve") {
      reserveTotal += entry.amountKrw;
    } else if (entry.entryType === "release") {
      releaseTotal += entry.amountKrw;
    } else {
      reservedConsumedTotal += entry.amountKrw;
    }
  }
  const reservedTotal = reserveTotal - releaseTotal - reservedConsumedTotal;
  if (
    reservedTotal < 0 ||
    budget.spentKrw !== spentTotal ||
    budget.reservedKrw !== reservedTotal ||
    budget.simulatedSpentKrw !== simulatedSpent ||
    budget.realSpentKrw !== realSpent ||
    budget.availableKrw !== Math.max(0, budget.monthlyBudgetKrw - spentTotal - reservedTotal)
  ) {
    return null;
  }
  return { estimates, approvals, ledger, budget };
}

function sameJsonValue(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function parseCostEstimateResponse(
  value: unknown,
  workspaceId: string,
): CostEstimateResponse | null {
  if (!isRecord(value)) return null;
  const data = parseCostStudioData(value, workspaceId);
  if (data === null) return null;
  const estimate = parseCostEstimate(value.estimate);
  if (estimate === null || estimate.workspaceId !== workspaceId) return null;
  const stored = data.estimates.find((candidate) => candidate.id === estimate.id);
  if (stored === undefined || !sameJsonValue(stored, estimate)) return null;
  return { ...data, estimate };
}

function parseCostApprovalActionResponse(
  value: unknown,
  workspaceId: string,
): CostApprovalActionResponse | null {
  if (!isRecord(value)) return null;
  const data = parseCostStudioData(value, workspaceId);
  if (data === null) return null;
  const estimate = parseCostEstimate(value.estimate);
  const approval = parseCostApproval(value.approval);
  const ledgerEntry = parseBudgetLedgerEntry(value.ledgerEntry);
  if (
    estimate === null ||
    approval === null ||
    ledgerEntry === null ||
    estimate.workspaceId !== workspaceId ||
    approval.workspaceId !== workspaceId ||
    ledgerEntry.workspaceId !== workspaceId
  ) {
    return null;
  }
  const storedEstimate = data.estimates.find((candidate) => candidate.id === estimate.id);
  const storedApproval = data.approvals.find((candidate) => candidate.id === approval.id);
  const storedEntry = data.ledger.find((candidate) => candidate.id === ledgerEntry.id);
  if (
    storedEstimate === undefined ||
    storedApproval === undefined ||
    storedEntry === undefined ||
    approval.estimateId !== estimate.id ||
    approval.id !== estimate.approvalId ||
    ledgerEntry.approvalId !== approval.id ||
    ledgerEntry.estimateId !== estimate.id ||
    ledgerEntry.jobId !== approval.jobId ||
    !sameJsonValue(storedEstimate, estimate) ||
    !sameJsonValue(storedApproval, approval) ||
    !sameJsonValue(storedEntry, ledgerEntry)
  ) {
    return null;
  }
  return { ...data, estimate, approval, ledgerEntry };
}

function parseReviewTarget(value: unknown): ReviewTarget | null {
  if (!isRecord(value)) return null;
  const {
    id,
    workspaceId,
    jobId,
    jobRevision,
    draftId,
    draftRevision,
    brandRevision,
    artifactId,
    mediaSha256,
    mediaByteSize,
    mediaKind,
    mediaMimeType,
    mediaFilename,
    format,
    channel,
    account,
    title,
    caption,
    scheduledDate,
    scheduledTime,
    scheduledTimezone,
    scheduledAt,
    status,
    bindingSha256,
    approvalId,
    revision,
    approvedAt,
    revokedAt,
    revokedReason,
    createdAt,
    updatedAt,
  } = value;
  if (
    !isTargetId(id) ||
    !isWorkspaceId(workspaceId) ||
    !isVideoJobId(jobId) ||
    !isPositiveSafeRevision(jobRevision) ||
    !isResourceId(draftId) ||
    !isPositiveSafeRevision(draftRevision) ||
    !isPositiveSafeRevision(brandRevision) ||
    !isVideoArtifactId(artifactId) ||
    typeof mediaSha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(mediaSha256) ||
    typeof mediaByteSize !== "number" ||
    !Number.isSafeInteger(mediaByteSize) ||
    mediaByteSize <= 0 ||
    !isVideoArtifactKind(mediaKind) ||
    !isVideoArtifactMimeType(mediaMimeType) ||
    typeof mediaFilename !== "string" ||
    !isCanonicalText(mediaFilename, 160) ||
    !isDeliveryFormat(format) ||
    !isStoryChannel(channel) ||
    !isTargetAccount(account) ||
    !isCanonicalText(title, TARGET_TITLE_MAX_LENGTH) ||
    !isCanonicalText(caption, TARGET_CAPTION_MAX_LENGTH) ||
    scheduledTimezone !== "Asia/Seoul" ||
    !isTargetStatus(status) ||
    typeof bindingSha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(bindingSha256) ||
    (approvalId !== null && !isTargetApprovalId(approvalId)) ||
    !isPositiveSafeRevision(revision) ||
    !isCanonicalIsoTimestamp(createdAt) ||
    !isCanonicalIsoTimestamp(updatedAt) ||
    !isCanonicalIsoTimestamp(scheduledAt) ||
    (approvedAt !== null && !isCanonicalIsoTimestamp(approvedAt)) ||
    (revokedAt !== null && !isCanonicalIsoTimestamp(revokedAt)) ||
    (revokedReason !== null && !isTargetRevokeReason(revokedReason))
  ) {
    return null;
  }
  if (!isVideoArtifactFilename(mediaFilename, mediaKind, mediaMimeType)) return null;
  if (typeof scheduledDate !== "string" || typeof scheduledTime !== "string") return null;
  const schedule = kstScheduleFromUtc(scheduledAt);
  const canonicalSchedule = kstScheduleToUtc(scheduledDate, scheduledTime);
  if (
    schedule === null ||
    canonicalSchedule === null ||
    schedule.scheduledDate !== scheduledDate ||
    schedule.scheduledTime !== scheduledTime ||
    canonicalSchedule.scheduledAt !== scheduledAt ||
    !isKstSlotAligned(scheduledTime, 15)
  ) {
    return null;
  }
  const createdAtMs = Date.parse(createdAt);
  const updatedAtMs = Date.parse(updatedAt);
  if (updatedAtMs < createdAtMs) return null;
  if (status === "draft") {
    if (
      approvalId !== null ||
      approvedAt !== null ||
      revokedAt !== null ||
      revokedReason !== null
    ) {
      return null;
    }
  } else if (status === "approved") {
    if (
      approvalId === null ||
      approvedAt === null ||
      revokedAt !== null ||
      revokedReason !== null ||
      updatedAt !== approvedAt ||
      revision < 2 ||
      Date.parse(approvedAt) < createdAtMs
    ) {
      return null;
    }
  } else if (approvalId === null) {
    if (
      approvedAt !== null ||
      revokedAt === null ||
      revokedReason === null ||
      updatedAt !== revokedAt ||
      revision < 2 ||
      Date.parse(revokedAt) < createdAtMs
    ) {
      return null;
    }
  } else {
    if (
      approvedAt === null ||
      revokedAt === null ||
      revokedReason === null ||
      revision < 3 ||
      Date.parse(approvedAt) < createdAtMs ||
      Date.parse(revokedAt) < Date.parse(approvedAt) ||
      updatedAtMs < Date.parse(revokedAt)
    ) {
      return null;
    }
  }
  const target: ReviewTarget = {
    id,
    workspaceId,
    jobId,
    jobRevision,
    draftId,
    draftRevision,
    brandRevision,
    artifactId,
    mediaSha256,
    mediaByteSize,
    mediaKind,
    mediaMimeType,
    mediaFilename,
    format,
    channel,
    account,
    title,
    caption,
    scheduledDate,
    scheduledTime,
    scheduledTimezone: "Asia/Seoul",
    scheduledAt,
    status,
    bindingSha256,
    approvalId,
    revision,
    approvedAt,
    revokedAt,
    revokedReason,
    createdAt,
    updatedAt,
  };
  if (targetBindingSha256(target) !== target.bindingSha256) return null;
  return target;
}

function parseTargetApproval(value: unknown): TargetApproval | null {
  if (!isRecord(value)) return null;
  const {
    id,
    workspaceId,
    targetId,
    targetRevision,
    bindingSha256,
    status,
    revokeReason,
    approvedAt,
    revokedAt,
    createdAt,
    updatedAt,
  } = value;
  if (
    !isTargetApprovalId(id) ||
    !isWorkspaceId(workspaceId) ||
    !isTargetId(targetId) ||
    !isPositiveSafeRevision(targetRevision) ||
    targetRevision < 2 ||
    typeof bindingSha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(bindingSha256) ||
    !isTargetApprovalStatus(status) ||
    (revokeReason !== null && !isTargetRevokeReason(revokeReason)) ||
    !isCanonicalIsoTimestamp(approvedAt) ||
    !isCanonicalIsoTimestamp(createdAt) ||
    !isCanonicalIsoTimestamp(updatedAt) ||
    (revokedAt !== null && !isCanonicalIsoTimestamp(revokedAt)) ||
    createdAt !== approvedAt
  ) {
    return null;
  }
  if (status === "approved") {
    if (revokedAt !== null || revokeReason !== null || updatedAt !== approvedAt) {
      return null;
    }
  } else if (
    revokedAt === null ||
    revokeReason === null ||
    updatedAt !== revokedAt ||
    Date.parse(revokedAt) < Date.parse(approvedAt)
  ) {
    return null;
  }
  return {
    id,
    workspaceId,
    targetId,
    targetRevision,
    bindingSha256,
    status,
    revokeReason,
    approvedAt,
    revokedAt,
    createdAt,
    updatedAt,
  };
}

function parseTargetStudioData(value: unknown, workspaceId: string): TargetStudioData | null {
  if (!isRecord(value) || !Array.isArray(value.targets) || !Array.isArray(value.approvals)) {
    return null;
  }
  const targets: ReviewTarget[] = [];
  const targetsById = new Map<string, ReviewTarget>();
  for (const candidate of value.targets) {
    const target = parseReviewTarget(candidate);
    if (target === null || target.workspaceId !== workspaceId || targetsById.has(target.id)) {
      return null;
    }
    targets.push(target);
    targetsById.set(target.id, target);
  }
  const approvals: TargetApproval[] = [];
  const approvalsById = new Map<string, TargetApproval>();
  const revisionKeys = new Set<string>();
  const approvalRevisionsByTarget = new Map<string, number[]>();
  for (const candidate of value.approvals) {
    const approval = parseTargetApproval(candidate);
    if (
      approval === null ||
      approval.workspaceId !== workspaceId ||
      approvalsById.has(approval.id)
    ) {
      return null;
    }
    const target = targetsById.get(approval.targetId);
    if (target === undefined) return null;
    if (
      (approval.status === "approved" &&
        (target.status !== "approved" ||
          target.approvalId !== approval.id ||
          approval.targetRevision !== target.revision ||
          approval.bindingSha256 !== target.bindingSha256)) ||
      (approval.status === "revoked" && approval.targetRevision >= target.revision)
    ) {
      return null;
    }
    const revisionKey = `${approval.targetId}:${approval.targetRevision}`;
    if (revisionKeys.has(revisionKey)) return null;
    revisionKeys.add(revisionKey);
    const revisions = approvalRevisionsByTarget.get(approval.targetId) ?? [];
    revisions.push(approval.targetRevision);
    approvalRevisionsByTarget.set(approval.targetId, revisions);
    approvals.push(approval);
    approvalsById.set(approval.id, approval);
  }
  for (const revisions of approvalRevisionsByTarget.values()) {
    const sorted = [...revisions].sort((left, right) => left - right);
    for (let index = 1; index < sorted.length; index += 1) {
      if ((sorted[index] ?? 0) - (sorted[index - 1] ?? 0) < 2) return null;
    }
  }
  for (const target of targets) {
    if (target.status === "draft") {
      if (target.approvalId !== null) return null;
      continue;
    }
    if (target.status === "revoked" && target.approvalId === null) continue;
    const approval = target.approvalId === null ? undefined : approvalsById.get(target.approvalId);
    if (approval === undefined || approval.targetId !== target.id) return null;
    if (target.approvedAt !== approval.approvedAt) return null;
    if (target.status === "approved") {
      if (
        approval.status !== "approved" ||
        approval.targetRevision !== target.revision ||
        approval.bindingSha256 !== target.bindingSha256
      ) {
        return null;
      }
    } else if (
      approval.status !== "revoked" ||
      approval.revokedAt !== target.revokedAt ||
      approval.revokeReason !== target.revokedReason
    ) {
      return null;
    }
  }
  return { targets, approvals };
}

function parseTargetMutationResponse(
  value: unknown,
  workspaceId: string,
): TargetMutationResponse | null {
  if (!isRecord(value)) return null;
  const data = parseTargetStudioData(value, workspaceId);
  if (data === null) return null;
  const target = parseReviewTarget(value.target);
  if (target === null || target.workspaceId !== workspaceId) return null;
  const stored = data.targets.find((candidate) => candidate.id === target.id);
  if (stored === undefined || !sameJsonValue(stored, target)) return null;
  const approval = value.approval === null ? null : parseTargetApproval(value.approval);
  if (value.approval !== null && approval === null) return null;
  if (approval !== null) {
    if (approval.workspaceId !== workspaceId) return null;
    const storedApproval = data.approvals.find((candidate) => candidate.id === approval.id);
    if (
      storedApproval === undefined ||
      !sameJsonValue(storedApproval, approval) ||
      approval.targetId !== target.id ||
      target.approvalId !== approval.id
    ) {
      return null;
    }
  } else if (target.approvalId !== null) {
    return null;
  }
  return { ...data, target, approval };
}

function parsePublishAttempt(value: unknown): PublishAttempt | null {
  if (!isRecord(value)) return null;
  const {
    id,
    workspaceId,
    targetId,
    parentAttemptId,
    targetRevision,
    bindingSha256,
    channel,
    format,
    title,
    account,
    idempotencyKey,
    attemptNumber,
    status,
    simulatedOnly,
    revision,
    createdAt,
    updatedAt,
  } = value;
  if (
    !isPublishAttemptId(id) ||
    !isWorkspaceId(workspaceId) ||
    !isTargetId(targetId) ||
    (parentAttemptId !== null && !isPublishAttemptId(parentAttemptId)) ||
    !isPositiveSafeRevision(targetRevision) ||
    typeof bindingSha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(bindingSha256) ||
    !isStoryChannel(channel) ||
    !isDeliveryFormat(format) ||
    !isCanonicalText(title, TARGET_TITLE_MAX_LENGTH) ||
    !isTargetAccount(account) ||
    !isPublishIdempotencyKey(idempotencyKey) ||
    typeof attemptNumber !== "number" ||
    !Number.isSafeInteger(attemptNumber) ||
    attemptNumber < 1 ||
    attemptNumber > PUBLISH_MAX_ATTEMPTS ||
    !isPublishAttemptStatus(status) ||
    simulatedOnly !== true ||
    !isPositiveSafeRevision(revision) ||
    !isCanonicalIsoTimestamp(createdAt) ||
    !isCanonicalIsoTimestamp(updatedAt)
  ) {
    return null;
  }
  if (Date.parse(updatedAt) < Date.parse(createdAt)) return null;
  if ((attemptNumber === 1) !== (parentAttemptId === null)) return null;
  return {
    id,
    workspaceId,
    targetId,
    parentAttemptId,
    targetRevision,
    bindingSha256,
    channel,
    format,
    title,
    account,
    idempotencyKey,
    attemptNumber,
    status,
    simulatedOnly: true,
    revision,
    createdAt,
    updatedAt,
  };
}

function parsePublishReceipt(value: unknown): PublishReceipt | null {
  if (!isRecord(value)) return null;
  const {
    id,
    workspaceId,
    attemptId,
    targetId,
    targetRevision,
    bindingSha256,
    channel,
    format,
    title,
    account,
    idempotencyKey,
    outcome,
    retryable,
    simulatedOnly,
    reference,
    message,
    reconciledFromUnknown,
    reconciledAt,
    reconciliationIdempotencyKey,
    createdAt,
    updatedAt,
  } = value;
  if (
    !isPublishReceiptId(id) ||
    !isWorkspaceId(workspaceId) ||
    !isPublishAttemptId(attemptId) ||
    !isTargetId(targetId) ||
    !isPositiveSafeRevision(targetRevision) ||
    typeof bindingSha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(bindingSha256) ||
    !isStoryChannel(channel) ||
    !isDeliveryFormat(format) ||
    !isCanonicalText(title, TARGET_TITLE_MAX_LENGTH) ||
    !isTargetAccount(account) ||
    !isPublishIdempotencyKey(idempotencyKey) ||
    !isPublishOutcome(outcome) ||
    typeof retryable !== "boolean" ||
    simulatedOnly !== true ||
    !isPublishReceiptReference(reference) ||
    !isCanonicalText(message, PUBLISH_MESSAGE_MAX_LENGTH) ||
    typeof reconciledFromUnknown !== "boolean" ||
    (reconciledAt !== null && !isCanonicalIsoTimestamp(reconciledAt)) ||
    (reconciliationIdempotencyKey !== null &&
      !isPublishIdempotencyKey(reconciliationIdempotencyKey)) ||
    !isCanonicalIsoTimestamp(createdAt) ||
    !isCanonicalIsoTimestamp(updatedAt)
  ) {
    return null;
  }
  if (Date.parse(updatedAt) < Date.parse(createdAt)) return null;
  if (retryable !== (outcome === "failed")) return null;
  if (reconciledFromUnknown) {
    if (
      outcome === "unknown" ||
      reconciledAt === null ||
      reconciliationIdempotencyKey === null ||
      updatedAt !== reconciledAt ||
      Date.parse(reconciledAt) < Date.parse(createdAt)
    ) {
      return null;
    }
  } else if (
    reconciledAt !== null ||
    reconciliationIdempotencyKey !== null ||
    updatedAt !== createdAt
  ) {
    return null;
  }
  return {
    id,
    workspaceId,
    attemptId,
    targetId,
    targetRevision,
    bindingSha256,
    channel,
    format,
    title,
    account,
    idempotencyKey,
    outcome,
    retryable,
    simulatedOnly: true,
    reference,
    message,
    reconciledFromUnknown,
    reconciledAt,
    reconciliationIdempotencyKey,
    createdAt,
    updatedAt,
  };
}

function parsePublishEvent(value: unknown): PublishEvent | null {
  if (!isRecord(value)) return null;
  const { id, workspaceId, attemptId, targetId, kind, outcome, message, occurredAt } = value;
  if (
    !isPublishEventId(id) ||
    !isWorkspaceId(workspaceId) ||
    !isPublishAttemptId(attemptId) ||
    !isTargetId(targetId) ||
    !isPublishEventKind(kind) ||
    !isPublishOutcome(outcome) ||
    !isCanonicalText(message, PUBLISH_MESSAGE_MAX_LENGTH) ||
    !isCanonicalIsoTimestamp(occurredAt)
  ) {
    return null;
  }
  return { id, workspaceId, attemptId, targetId, kind, outcome, message, occurredAt };
}

function parsePublishOutcomeCounts(value: unknown): PublishOutcomeCounts | null {
  if (!isRecord(value)) return null;
  const { uploaded, published, failed, unknown } = value;
  const inboxDraft = value["inbox-draft"];
  const counts = [uploaded, published, inboxDraft, failed, unknown];
  if (
    !counts.every((count) => typeof count === "number" && Number.isSafeInteger(count) && count >= 0)
  ) {
    return null;
  }
  return {
    uploaded: uploaded as number,
    published: published as number,
    "inbox-draft": inboxDraft as number,
    failed: failed as number,
    unknown: unknown as number,
  };
}

function parseNonNegativeCount(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function parsePublishAnalytics(
  value: unknown,
  workspaceId: string,
  attempts: readonly PublishAttempt[],
  receipts: readonly PublishReceipt[],
  events: readonly PublishEvent[],
): PublishAnalytics | null {
  if (!isRecord(value) || !isWorkspaceId(value.workspaceId)) return null;
  if (
    value.workspaceId !== workspaceId ||
    !isCanonicalIsoTimestamp(value.generatedAt) ||
    value.seriesBasis !== PUBLISH_ANALYTICS_SERIES_BASIS
  ) {
    return null;
  }
  const totalAttempts = parseNonNegativeCount(value.totalAttempts);
  const totalReceipts = parseNonNegativeCount(value.totalReceipts);
  const totalRetries = parseNonNegativeCount(value.totalRetries);
  const totalReconciliations = parseNonNegativeCount(value.totalReconciliations);
  const pendingUnknown = parseNonNegativeCount(value.pendingUnknown);
  const outcomes = parsePublishOutcomeCounts(value.outcomes);
  if (
    totalAttempts === null ||
    totalReceipts === null ||
    totalRetries === null ||
    totalReconciliations === null ||
    pendingUnknown === null ||
    outcomes === null ||
    !Array.isArray(value.channels) ||
    !Array.isArray(value.series)
  ) {
    return null;
  }
  const channels: PublishChannelAnalytics[] = [];
  for (const candidate of value.channels) {
    if (!isRecord(candidate) || !isStoryChannel(candidate.channel)) return null;
    const channelAttempts = parseNonNegativeCount(candidate.totalAttempts);
    const channelReceipts = parseNonNegativeCount(candidate.totalReceipts);
    const channelRetries = parseNonNegativeCount(candidate.totalRetries);
    const channelReconciliations = parseNonNegativeCount(candidate.totalReconciliations);
    const channelUnknown = parseNonNegativeCount(candidate.pendingUnknown);
    const channelOutcomes = parsePublishOutcomeCounts(candidate.outcomes);
    if (
      channelAttempts === null ||
      channelReceipts === null ||
      channelRetries === null ||
      channelReconciliations === null ||
      channelUnknown === null ||
      channelOutcomes === null
    ) {
      return null;
    }
    channels.push({
      channel: candidate.channel,
      totalAttempts: channelAttempts,
      totalReceipts: channelReceipts,
      totalRetries: channelRetries,
      totalReconciliations: channelReconciliations,
      pendingUnknown: channelUnknown,
      outcomes: channelOutcomes,
    });
  }
  const series: PublishDailySeriesPoint[] = [];
  for (const candidate of value.series) {
    if (
      !isRecord(candidate) ||
      typeof candidate.date !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(candidate.date) ||
      !isStoryChannel(candidate.channel)
    ) {
      return null;
    }
    const pointAttempts = parseNonNegativeCount(candidate.totalAttempts);
    const pointReceipts = parseNonNegativeCount(candidate.totalReceipts);
    const pointRetries = parseNonNegativeCount(candidate.totalRetries);
    const pointReconciliations = parseNonNegativeCount(candidate.totalReconciliations);
    const pointUnknown = parseNonNegativeCount(candidate.pendingUnknown);
    const pointOutcomes = parsePublishOutcomeCounts(candidate.outcomes);
    if (
      pointAttempts === null ||
      pointReceipts === null ||
      pointRetries === null ||
      pointReconciliations === null ||
      pointUnknown === null ||
      pointOutcomes === null
    ) {
      return null;
    }
    series.push({
      date: candidate.date,
      channel: candidate.channel,
      totalAttempts: pointAttempts,
      totalReceipts: pointReceipts,
      totalRetries: pointRetries,
      totalReconciliations: pointReconciliations,
      pendingUnknown: pointUnknown,
      outcomes: pointOutcomes,
    });
  }
  const analytics: PublishAnalytics = {
    workspaceId,
    generatedAt: value.generatedAt,
    seriesBasis: PUBLISH_ANALYTICS_SERIES_BASIS,
    totalAttempts,
    totalReceipts,
    totalRetries,
    totalReconciliations,
    pendingUnknown,
    outcomes,
    channels,
    series,
  };
  if (!sameJsonValue(value, analytics)) return null;
  const computed = computePublishAnalytics(
    workspaceId,
    attempts,
    receipts,
    events,
    value.generatedAt,
  );
  if (!sameJsonValue(analytics, computed)) return null;
  return analytics;
}

function parseQueueStudioData(value: unknown, workspaceId: string): QueueStudioData | null {
  if (
    !isRecord(value) ||
    !Array.isArray(value.attempts) ||
    !Array.isArray(value.receipts) ||
    !Array.isArray(value.events)
  ) {
    return null;
  }
  const attempts: PublishAttempt[] = [];
  const attemptsById = new Map<string, PublishAttempt>();
  const attemptsByKey = new Map<string, PublishAttempt>();
  for (const candidate of value.attempts) {
    const attempt = parsePublishAttempt(candidate);
    if (
      attempt === null ||
      attempt.workspaceId !== workspaceId ||
      attemptsById.has(attempt.id) ||
      attemptsByKey.has(attempt.idempotencyKey)
    ) {
      return null;
    }
    attempts.push(attempt);
    attemptsById.set(attempt.id, attempt);
    attemptsByKey.set(attempt.idempotencyKey, attempt);
  }
  const receipts: PublishReceipt[] = [];
  const receiptsById = new Map<string, PublishReceipt>();
  const receiptsByAttemptId = new Map<string, PublishReceipt>();
  const receiptsByReconciliationKey = new Map<string, PublishReceipt>();
  for (const candidate of value.receipts) {
    const receipt = parsePublishReceipt(candidate);
    if (
      receipt === null ||
      receipt.workspaceId !== workspaceId ||
      receiptsById.has(receipt.id) ||
      receiptsByAttemptId.has(receipt.attemptId) ||
      (receipt.reconciliationIdempotencyKey !== null &&
        receiptsByReconciliationKey.has(receipt.reconciliationIdempotencyKey))
    ) {
      return null;
    }
    const attempt = attemptsById.get(receipt.attemptId);
    if (
      attempt === undefined ||
      receipt.targetId !== attempt.targetId ||
      receipt.targetRevision !== attempt.targetRevision ||
      receipt.bindingSha256 !== attempt.bindingSha256 ||
      receipt.channel !== attempt.channel ||
      receipt.format !== attempt.format ||
      receipt.title !== attempt.title ||
      receipt.account !== attempt.account ||
      receipt.idempotencyKey !== attempt.idempotencyKey ||
      receipt.createdAt !== attempt.createdAt ||
      attempt.status !== publishAttemptStatusForOutcome(receipt.outcome)
    ) {
      return null;
    }
    if (receipt.reconciledFromUnknown) {
      if (
        attempt.revision !== 2 ||
        attempt.updatedAt !== receipt.updatedAt ||
        attempt.updatedAt !== receipt.reconciledAt
      ) {
        return null;
      }
    } else if (
      attempt.revision !== 1 ||
      attempt.updatedAt !== attempt.createdAt ||
      receipt.updatedAt !== receipt.createdAt
    ) {
      return null;
    }
    receipts.push(receipt);
    receiptsById.set(receipt.id, receipt);
    receiptsByAttemptId.set(receipt.attemptId, receipt);
    if (receipt.reconciliationIdempotencyKey !== null) {
      receiptsByReconciliationKey.set(receipt.reconciliationIdempotencyKey, receipt);
    }
  }
  if (receipts.length !== attempts.length) return null;
  const attemptGroups = new Map<string, PublishAttempt[]>();
  for (const attempt of attempts) {
    const key = `${attempt.targetId}|${attempt.targetRevision}`;
    const group = attemptGroups.get(key);
    if (group === undefined) attemptGroups.set(key, [attempt]);
    else group.push(attempt);
  }
  for (const group of attemptGroups.values()) {
    const sorted = [...group].sort((left, right) => left.attemptNumber - right.attemptNumber);
    const reference = sorted[0];
    if (reference === undefined) return null;
    for (const [index, attempt] of sorted.entries()) {
      const expectedNumber = index + 1;
      if (
        attempt.attemptNumber !== expectedNumber ||
        expectedNumber > PUBLISH_MAX_ATTEMPTS ||
        attempt.channel !== reference.channel ||
        attempt.format !== reference.format ||
        attempt.title !== reference.title ||
        attempt.account !== reference.account ||
        attempt.bindingSha256 !== reference.bindingSha256
      ) {
        return null;
      }
      if (expectedNumber === 1) {
        if (attempt.parentAttemptId !== null) return null;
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
        return null;
      }
    }
  }
  const events: PublishEvent[] = [];
  const eventsById = new Map<string, PublishEvent>();
  const eventsByAttemptId = new Map<string, Map<PublishEventKind, PublishEvent>>();
  for (const candidate of value.events) {
    const event = parsePublishEvent(candidate);
    if (
      event === null ||
      event.workspaceId !== workspaceId ||
      eventsById.has(event.id) ||
      attemptsById.get(event.attemptId)?.targetId !== event.targetId
    ) {
      return null;
    }
    const byKind = eventsByAttemptId.get(event.attemptId) ?? new Map();
    if (byKind.has(event.kind)) return null;
    byKind.set(event.kind, event);
    eventsByAttemptId.set(event.attemptId, byKind);
    events.push(event);
    eventsById.set(event.id, event);
  }
  for (const attempt of attempts) {
    const receipt = receiptsByAttemptId.get(attempt.id);
    const byKind = eventsByAttemptId.get(attempt.id);
    if (receipt === undefined || byKind === undefined) return null;
    const creationKind: PublishEventKind =
      attempt.attemptNumber === 1 ? "attempt-claimed" : "attempt-retried";
    const initialOutcome = receipt.reconciledFromUnknown ? "unknown" : receipt.outcome;
    const expectedCount = receipt.reconciledFromUnknown ? 3 : 2;
    const claimed = byKind.get(creationKind);
    const recorded = byKind.get("receipt-recorded");
    const reconciled = byKind.get("receipt-reconciled");
    if (
      byKind.size !== expectedCount ||
      claimed === undefined ||
      claimed.outcome !== initialOutcome ||
      claimed.occurredAt !== attempt.createdAt ||
      recorded === undefined ||
      recorded.outcome !== initialOutcome ||
      recorded.occurredAt !== receipt.createdAt
    ) {
      return null;
    }
    if (receipt.reconciledFromUnknown) {
      if (
        reconciled === undefined ||
        receipt.reconciledAt === null ||
        reconciled.outcome !== receipt.outcome ||
        reconciled.occurredAt !== receipt.reconciledAt
      ) {
        return null;
      }
    } else if (reconciled !== undefined) {
      return null;
    }
  }
  const analytics = parsePublishAnalytics(value.analytics, workspaceId, attempts, receipts, events);
  if (analytics === null) return null;
  return { attempts, receipts, events, analytics };
}

function parseQueueMutationResponse(
  value: unknown,
  workspaceId: string,
): QueueMutationResponse | null {
  if (!isRecord(value) || typeof value.applied !== "boolean") return null;
  const data = parseQueueStudioData(value, workspaceId);
  if (data === null) return null;
  const attempt = parsePublishAttempt(value.attempt);
  const receipt = parsePublishReceipt(value.receipt);
  if (attempt === null || receipt === null || attempt.workspaceId !== workspaceId) return null;
  const storedAttempt = data.attempts.find((candidate) => candidate.id === attempt.id);
  const storedReceipt = data.receipts.find((candidate) => candidate.id === receipt.id);
  if (
    storedAttempt === undefined ||
    storedReceipt === undefined ||
    !sameJsonValue(storedAttempt, attempt) ||
    !sameJsonValue(storedReceipt, receipt) ||
    receipt.attemptId !== attempt.id
  ) {
    return null;
  }
  return { ...data, attempt, receipt, applied: value.applied };
}

function validateTargetInputInput(input: TargetInput): string {
  if (
    !isRecord(input) ||
    !isVideoArtifactId(input.artifactId) ||
    !isDeliveryFormat(input.format) ||
    !isStoryChannel(input.channel) ||
    !isTargetAccount(input.account) ||
    !isCanonicalText(input.title, TARGET_TITLE_MAX_LENGTH) ||
    !isCanonicalText(input.caption, TARGET_CAPTION_MAX_LENGTH) ||
    typeof input.scheduledDate !== "string" ||
    typeof input.scheduledTime !== "string"
  ) {
    throw new StudioClientError("invalid", "Target input is invalid.");
  }
  const schedule = kstScheduleToUtc(input.scheduledDate, input.scheduledTime);
  if (schedule === null || !isKstSlotAligned(input.scheduledTime, 15)) {
    throw new StudioClientError(
      "invalid",
      "Scheduled date and time must be a valid future-aligned KST slot.",
    );
  }
  return schedule.scheduledAt;
}

function parseApiError(value: unknown): StudioApiError | null {
  if (!isRecord(value) || !isRecord(value.error)) return null;
  const { code, message, issues } = value.error;
  if (typeof code !== "string" || !(STUDIO_ERROR_CODES as readonly string[]).includes(code)) {
    return null;
  }
  if (typeof message !== "string" || message.length === 0) return null;
  if (
    issues !== undefined &&
    (!Array.isArray(issues) || !issues.every((issue) => typeof issue === "string"))
  ) {
    return null;
  }
  const parsedCode = code as StudioErrorCode;
  return issues === undefined
    ? { code: parsedCode, message }
    : { code: parsedCode, message, issues };
}

function unexpectedResponse(): StudioClientError {
  return new StudioClientError("unavailable", "Unexpected response from the local Studio service.");
}

async function requestJson(
  options: StudioClientOptions,
  url: URL,
  init: RequestInit,
): Promise<unknown> {
  let response: Response;
  const requestEpoch = options.getAuthEpoch?.();
  try {
    response = await options.fetch(url.toString(), init);
  } catch {
    throw new StudioClientError("unavailable", "Unable to reach the local Studio service.");
  }
  if (response.status === 401) {
    options.onUnauthorized?.(requestEpoch);
  }

  let payload: unknown;
  let parsed = false;
  try {
    const text = await response.text();
    if (text.length > 0) {
      payload = JSON.parse(text) as unknown;
      parsed = true;
    }
  } catch {
    parsed = false;
  }

  if (!response.ok) {
    const apiError = parsed ? parseApiError(payload) : null;
    if (apiError !== null) {
      throw new StudioClientError(apiError.code, apiError.message, apiError.issues);
    }
    if (response.status === 401) {
      throw new StudioClientError("unauthorized", "로그인이 필요합니다.");
    }
    if (response.status === 403) {
      throw new StudioClientError("forbidden", "접근 권한이 없습니다.");
    }
    if (response.status === 409) {
      throw new StudioClientError("conflict", "Revision conflict.");
    }
    if (response.status >= 400 && response.status < 500) {
      throw new StudioClientError("invalid", "Local Studio service rejected the request.");
    }
    throw new StudioClientError("unavailable", "Local Studio service request failed.");
  }
  if (!parsed) throw unexpectedResponse();
  return payload;
}

export function createStudioClient(options: StudioClientOptions): StudioClient {
  const baseUrl = normalizeApiBase(options.apiBase, options.documentBase);

  function workspaceResourceUrl(
    workspaceId: string,
    resource:
      | "sources"
      | "brand"
      | "settings"
      | "reset"
      | "drafts"
      | "composer"
      | "video"
      | "cost"
      | "targets"
      | "queue"
      | "analytics",
  ): URL {
    return new URL(`workspaces/${encodeURIComponent(workspaceId)}/${resource}`, baseUrl);
  }

  return {
    async listSources(workspaceId) {
      const payload = await requestJson(options, workspaceResourceUrl(workspaceId, "sources"), {
        method: "GET",
        headers: { Accept: "application/json" },
        credentials: "same-origin",
      });
      if (!isRecord(payload) || !Array.isArray(payload.sources)) throw unexpectedResponse();
      const sources: Source[] = [];
      for (const candidate of payload.sources) {
        const source = parseSource(candidate);
        if (source === null || source.workspaceId !== workspaceId) throw unexpectedResponse();
        sources.push(source);
      }
      return sources;
    },

    async saveSource(workspaceId, input, saveOptions) {
      const request: SaveSourceRequest = {
        input,
        ...(saveOptions?.sourceId === undefined ? {} : { sourceId: saveOptions.sourceId }),
        ...(saveOptions?.expectedRevision === undefined
          ? {}
          : { expectedRevision: saveOptions.expectedRevision }),
        ...(saveOptions?.useSample === undefined ? {} : { useSample: saveOptions.useSample }),
      };
      const payload = await requestJson(options, workspaceResourceUrl(workspaceId, "sources"), {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(request),
      });
      if (!isRecord(payload)) throw unexpectedResponse();
      const source = parseSource(payload.source);
      if (source === null || source.workspaceId !== workspaceId) throw unexpectedResponse();
      const editedSourceId = saveOptions?.sourceId;
      const expectedRevision = saveOptions?.expectedRevision;
      if (editedSourceId !== undefined || expectedRevision !== undefined) {
        if (
          editedSourceId === undefined ||
          expectedRevision === undefined ||
          !isIncrementableRevision(expectedRevision) ||
          source.id !== editedSourceId ||
          source.revision !== expectedRevision + 1
        ) {
          throw unexpectedResponse();
        }
      }
      return source;
    },

    async getBrandKit(workspaceId) {
      const payload = await requestJson(options, workspaceResourceUrl(workspaceId, "brand"), {
        method: "GET",
        headers: { Accept: "application/json" },
        credentials: "same-origin",
      });
      if (!isRecord(payload)) throw unexpectedResponse();
      const brandKit = parseBrandKit(payload.brandKit);
      if (brandKit === null || brandKit.workspaceId !== workspaceId) throw unexpectedResponse();
      return brandKit;
    },

    async saveBrandKit(workspaceId, input, saveOptions) {
      const request: SaveBrandKitRequest = {
        expectedRevision: saveOptions.expectedRevision,
        input,
      };
      const payload = await requestJson(options, workspaceResourceUrl(workspaceId, "brand"), {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(request),
      });
      if (!isRecord(payload)) throw unexpectedResponse();
      const brandKit = parseBrandKit(payload.brandKit);
      if (
        brandKit === null ||
        brandKit.workspaceId !== workspaceId ||
        !isIncrementableRevision(saveOptions.expectedRevision) ||
        brandKit.revision !== saveOptions.expectedRevision + 1
      ) {
        throw unexpectedResponse();
      }
      return brandKit;
    },

    async getSettings(workspaceId) {
      const payload = await requestJson(options, workspaceResourceUrl(workspaceId, "settings"), {
        method: "GET",
        headers: { Accept: "application/json" },
        credentials: "same-origin",
      });
      if (!isRecord(payload)) throw unexpectedResponse();
      const settings = parseWorkspaceSettings(payload.settings);
      if (settings === null || settings.workspaceId !== workspaceId) throw unexpectedResponse();
      return settings;
    },

    async saveSettings(workspaceId, input, saveOptions) {
      const request: SaveWorkspaceSettingsRequest = {
        expectedRevision: saveOptions.expectedRevision,
        input,
      };
      const payload = await requestJson(options, workspaceResourceUrl(workspaceId, "settings"), {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(request),
      });
      if (!isRecord(payload)) throw unexpectedResponse();
      const settings = parseWorkspaceSettings(payload.settings);
      if (
        settings === null ||
        settings.workspaceId !== workspaceId ||
        !isIncrementableRevision(saveOptions.expectedRevision) ||
        settings.revision !== saveOptions.expectedRevision + 1
      ) {
        throw unexpectedResponse();
      }
      return settings;
    },

    async resetWorkspaceConfig(workspaceId, resetOptions) {
      const request: ResetWorkspaceConfigRequest = {
        expectedBrandRevision: resetOptions.expectedBrandRevision,
        expectedSettingsRevision: resetOptions.expectedSettingsRevision,
      };
      const payload = await requestJson(options, workspaceResourceUrl(workspaceId, "reset"), {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(request),
      });
      if (!isRecord(payload)) throw unexpectedResponse();
      const brandKit = parseBrandKit(payload.brandKit);
      const settings = parseWorkspaceSettings(payload.settings);
      if (
        brandKit === null ||
        settings === null ||
        brandKit.workspaceId !== workspaceId ||
        settings.workspaceId !== workspaceId ||
        !isIncrementableRevision(resetOptions.expectedBrandRevision) ||
        !isIncrementableRevision(resetOptions.expectedSettingsRevision) ||
        brandKit.revision !== resetOptions.expectedBrandRevision + 1 ||
        settings.revision !== resetOptions.expectedSettingsRevision + 1
      ) {
        throw unexpectedResponse();
      }
      return { brandKit, settings };
    },

    async listDrafts(workspaceId) {
      const payload = await requestJson(options, workspaceResourceUrl(workspaceId, "drafts"), {
        method: "GET",
        headers: { Accept: "application/json" },
        credentials: "same-origin",
      });
      if (!isRecord(payload) || !Array.isArray(payload.drafts)) throw unexpectedResponse();
      const drafts: StoryboardDraft[] = [];
      for (const candidate of payload.drafts) {
        const draft = parseStoryboardDraft(candidate);
        if (draft === null || draft.workspaceId !== workspaceId) throw unexpectedResponse();
        drafts.push(draft);
      }
      return drafts;
    },

    async createDraft(workspaceId, input) {
      const request: CreateStoryboardDraftRequest = {
        sourceId: input.sourceId,
        ...(input.name === undefined ? {} : { name: input.name }),
      };
      const payload = await requestJson(options, workspaceResourceUrl(workspaceId, "drafts"), {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(request),
      });
      if (!isRecord(payload)) throw unexpectedResponse();
      const draft = parseStoryboardDraft(payload.draft);
      const composerState = parseComposerState(payload.composerState);
      if (
        draft === null ||
        composerState === null ||
        draft.workspaceId !== workspaceId ||
        draft.sourceId !== input.sourceId ||
        draft.revision !== 1 ||
        composerState.workspaceId !== workspaceId ||
        composerState.activeDraftId !== draft.id
      ) {
        throw unexpectedResponse();
      }
      const response: CreateStoryboardDraftResponse = { draft, composerState };
      return response;
    },

    async saveDraft(workspaceId, input, saveOptions) {
      const request: SaveStoryboardDraftRequest = {
        draftId: saveOptions.draftId,
        expectedRevision: saveOptions.expectedRevision,
        input,
      };
      const payload = await requestJson(options, workspaceResourceUrl(workspaceId, "drafts"), {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(request),
      });
      if (!isRecord(payload)) throw unexpectedResponse();
      const draft = parseStoryboardDraft(payload.draft);
      if (
        draft === null ||
        draft.workspaceId !== workspaceId ||
        draft.id !== saveOptions.draftId ||
        !isIncrementableRevision(saveOptions.expectedRevision) ||
        draft.revision !== saveOptions.expectedRevision + 1
      ) {
        throw unexpectedResponse();
      }
      const response: StoryboardDraftResponse = { draft };
      return response.draft;
    },

    async reapplyDraftBrand(workspaceId, reapplyOptions) {
      const request: ReapplyBrandSnapshotRequest = {
        draftId: reapplyOptions.draftId,
        expectedRevision: reapplyOptions.expectedRevision,
        reapplyBrand: true,
      };
      const payload = await requestJson(options, workspaceResourceUrl(workspaceId, "drafts"), {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(request),
      });
      if (!isRecord(payload)) throw unexpectedResponse();
      const draft = parseStoryboardDraft(payload.draft);
      if (
        draft === null ||
        draft.workspaceId !== workspaceId ||
        draft.id !== reapplyOptions.draftId ||
        !isIncrementableRevision(reapplyOptions.expectedRevision) ||
        draft.revision !== reapplyOptions.expectedRevision + 1
      ) {
        throw unexpectedResponse();
      }
      return draft;
    },

    async getComposerState(workspaceId) {
      const payload = await requestJson(options, workspaceResourceUrl(workspaceId, "composer"), {
        method: "GET",
        headers: { Accept: "application/json" },
        credentials: "same-origin",
      });
      if (!isRecord(payload)) throw unexpectedResponse();
      const composerState = parseComposerState(payload.composerState);
      if (composerState === null || composerState.workspaceId !== workspaceId) {
        throw unexpectedResponse();
      }
      return composerState;
    },

    async saveComposerState(workspaceId, input, saveOptions) {
      const request: SaveComposerStateRequest = {
        expectedRevision: saveOptions.expectedRevision,
        input,
      };
      const payload = await requestJson(options, workspaceResourceUrl(workspaceId, "composer"), {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(request),
      });
      if (!isRecord(payload)) throw unexpectedResponse();
      const composerState = parseComposerState(payload.composerState);
      if (
        composerState === null ||
        composerState.workspaceId !== workspaceId ||
        !isIncrementableRevision(saveOptions.expectedRevision) ||
        composerState.revision !== saveOptions.expectedRevision + 1 ||
        composerState.activeDraftId !== input.activeDraftId ||
        composerState.previewFormat !== input.previewFormat ||
        composerState.previewChannel !== input.previewChannel ||
        composerState.selectedSceneRole !== input.selectedSceneRole
      ) {
        throw unexpectedResponse();
      }
      return composerState;
    },

    async getVideoStudio(workspaceId) {
      const payload = await requestJson(options, workspaceResourceUrl(workspaceId, "video"), {
        method: "GET",
        headers: { Accept: "application/json" },
        credentials: "same-origin",
      });
      if (!isRecord(payload) || !Array.isArray(payload.jobs) || !Array.isArray(payload.artifacts)) {
        throw unexpectedResponse();
      }
      const videoState = parseVideoStudioState(payload.videoState);
      if (videoState === null || videoState.workspaceId !== workspaceId) {
        throw unexpectedResponse();
      }
      const jobs: VideoRenderJob[] = [];
      const jobById = new Map<string, VideoRenderJob>();
      for (const candidate of payload.jobs) {
        const job = parseVideoRenderJob(candidate);
        if (job === null || job.workspaceId !== workspaceId || jobById.has(job.id)) {
          throw unexpectedResponse();
        }
        jobs.push(job);
        jobById.set(job.id, job);
      }
      const artifacts: VideoArtifact[] = [];
      const seenArtifacts = new Set<string>();
      for (const candidate of payload.artifacts) {
        const artifact = parseVideoArtifact(candidate);
        if (
          artifact === null ||
          artifact.workspaceId !== workspaceId ||
          seenArtifacts.has(artifact.id)
        ) {
          throw unexpectedResponse();
        }
        const job = jobById.get(artifact.jobId);
        if (
          job === undefined ||
          artifact.draftId !== job.draftId ||
          artifact.draftRevision !== job.draftRevision ||
          artifact.brandRevision !== job.brandRevision ||
          JSON.stringify(artifact.brandSnapshot) !== JSON.stringify(job.snapshot.brandSnapshot)
        ) {
          throw unexpectedResponse();
        }
        seenArtifacts.add(artifact.id);
        artifacts.push(artifact);
      }
      if (videoState.activeJobId !== null) {
        const activeJob = jobById.get(videoState.activeJobId);
        if (
          activeJob === undefined ||
          videoState.activeDraftId === null ||
          activeJob.draftId !== videoState.activeDraftId
        ) {
          throw unexpectedResponse();
        }
      }
      const response: VideoStudioResponse = { videoState, jobs, artifacts };
      return response;
    },

    async saveVideoStudioState(workspaceId, input, saveOptions) {
      const request: SaveVideoStudioStateRequest = {
        expectedRevision: saveOptions.expectedRevision,
        input,
      };
      const payload = await requestJson(options, workspaceResourceUrl(workspaceId, "video"), {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(request),
      });
      if (!isRecord(payload)) throw unexpectedResponse();
      const videoState = parseVideoStudioState(payload.videoState);
      if (
        videoState === null ||
        videoState.workspaceId !== workspaceId ||
        !isIncrementableRevision(saveOptions.expectedRevision) ||
        videoState.revision !== saveOptions.expectedRevision + 1 ||
        videoState.activeDraftId !== input.activeDraftId ||
        videoState.activeJobId !== input.activeJobId ||
        videoState.previewFormat !== input.previewFormat ||
        videoState.previewChannel !== input.previewChannel ||
        videoState.selectedSceneRole !== input.selectedSceneRole
      ) {
        throw unexpectedResponse();
      }
      const response: VideoStudioStateResponse = { videoState };
      return response.videoState;
    },

    async createVideoJob(workspaceId, input) {
      const request: CreateVideoRenderJobRequest = {
        draftId: input.draftId,
        expectedDraftRevision: input.expectedDraftRevision,
        expectedBrandRevision: input.expectedBrandRevision,
        format: input.format,
        channel: input.channel,
      };
      const payload = await requestJson(
        options,
        new URL(`workspaces/${encodeURIComponent(workspaceId)}/video/jobs`, baseUrl),
        {
          method: "POST",
          headers: { Accept: "application/json", "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify(request),
        },
      );
      if (!isRecord(payload)) throw unexpectedResponse();
      const job = parseVideoRenderJob(payload.job);
      const videoState = parseVideoStudioState(payload.videoState);
      if (
        job === null ||
        videoState === null ||
        job.workspaceId !== workspaceId ||
        job.draftId !== input.draftId ||
        job.draftRevision !== input.expectedDraftRevision ||
        job.brandRevision !== input.expectedBrandRevision ||
        job.format !== input.format ||
        job.channel !== input.channel ||
        job.status !== "ready" ||
        job.revision !== 1 ||
        videoState.workspaceId !== workspaceId ||
        videoState.activeDraftId !== job.draftId ||
        videoState.activeJobId !== job.id ||
        videoState.previewFormat !== job.format ||
        videoState.previewChannel !== job.channel
      ) {
        throw unexpectedResponse();
      }
      const response: CreateVideoRenderJobResponse = { job, videoState };
      return response;
    },

    async saveVideoArtifact(workspaceId, input, saveOptions) {
      const request: SaveVideoArtifactRequest = {
        jobId: saveOptions.jobId,
        expectedJobRevision: saveOptions.expectedJobRevision,
        kind: input.kind,
        filename: input.filename,
        mimeType: input.mimeType,
        bytesBase64: input.bytesBase64,
      };
      const payload = await requestJson(
        options,
        new URL(`workspaces/${encodeURIComponent(workspaceId)}/video/artifacts`, baseUrl),
        {
          method: "POST",
          headers: { Accept: "application/json", "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify(request),
        },
      );
      if (!isRecord(payload)) throw unexpectedResponse();
      const artifact = parseVideoArtifact(payload.artifact);
      const job = parseVideoRenderJob(payload.job);
      if (
        artifact === null ||
        job === null ||
        artifact.workspaceId !== workspaceId ||
        job.workspaceId !== workspaceId ||
        job.id !== saveOptions.jobId ||
        !isIncrementableRevision(saveOptions.expectedJobRevision) ||
        job.revision !== saveOptions.expectedJobRevision + 1 ||
        artifact.jobId !== job.id ||
        artifact.draftId !== job.draftId ||
        artifact.draftRevision !== job.draftRevision ||
        artifact.brandRevision !== job.brandRevision ||
        JSON.stringify(artifact.brandSnapshot) !== JSON.stringify(job.snapshot.brandSnapshot) ||
        artifact.kind !== input.kind ||
        artifact.filename !== input.filename ||
        artifact.mimeType !== input.mimeType ||
        job.status !==
          (input.kind === "preview-frame"
            ? "preview"
            : input.kind === "video-export"
              ? "exported"
              : "fallback")
      ) {
        throw unexpectedResponse();
      }
      const response: SaveVideoArtifactResponse = { artifact, job };
      return response;
    },

    async getVideoArtifactContent(workspaceId, artifactId, expected) {
      const url = new URL(
        `workspaces/${encodeURIComponent(workspaceId)}/video/artifacts/${encodeURIComponent(artifactId)}/content`,
        baseUrl,
      );
      let response: Response;
      const requestEpoch = options.getAuthEpoch?.();
      try {
        response = await options.fetch(url.toString(), {
          method: "GET",
          headers: { Accept: "*/*" },
          credentials: "same-origin",
        });
      } catch {
        throw new StudioClientError("unavailable", "Unable to reach the local Studio service.");
      }
      if (response.status === 401) {
        options.onUnauthorized?.(requestEpoch);
      }
      if (!response.ok) {
        let payload: unknown;
        let parsed = false;
        try {
          const text = await response.text();
          if (text.length > 0) {
            payload = JSON.parse(text) as unknown;
            parsed = true;
          }
        } catch {
          parsed = false;
        }
        const apiError = parsed ? parseApiError(payload) : null;
        if (apiError !== null) {
          throw new StudioClientError(apiError.code, apiError.message, apiError.issues);
        }
        if (response.status === 401) {
          throw new StudioClientError("unauthorized", "로그인이 필요합니다.");
        }
        if (response.status === 403) {
          throw new StudioClientError("forbidden", "접근 권한이 없습니다.");
        }
        if (response.status === 409) {
          throw new StudioClientError("conflict", "Revision conflict.");
        }
        if (response.status >= 400 && response.status < 500) {
          throw new StudioClientError("invalid", "Local Studio service rejected the request.");
        }
        throw new StudioClientError("unavailable", "Local Studio service request failed.");
      }
      let bytes: Uint8Array;
      try {
        bytes = new Uint8Array(await response.arrayBuffer());
      } catch {
        throw unexpectedResponse();
      }
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_VIDEO_ARTIFACT_BYTES) {
        throw unexpectedResponse();
      }
      if (expected !== undefined) {
        if (bytes.byteLength !== expected.byteSize) throw unexpectedResponse();
        const subtle = (
          globalThis as {
            readonly crypto?: {
              readonly subtle?: {
                digest(algorithm: string, data: Uint8Array): Promise<ArrayBuffer>;
              };
            };
          }
        ).crypto?.subtle;
        if (subtle === undefined) throw unexpectedResponse();
        const digest = await subtle.digest("SHA-256", bytes);
        const hex = Array.from(new Uint8Array(digest))
          .map((byte) => byte.toString(16).padStart(2, "0"))
          .join("");
        if (hex !== expected.sha256) throw unexpectedResponse();
      }
      return bytes;
    },

    async getCostStudio(workspaceId) {
      const payload = await requestJson(options, workspaceResourceUrl(workspaceId, "cost"), {
        method: "GET",
        headers: { Accept: "application/json" },
        credentials: "same-origin",
      });
      const data = parseCostStudioData(payload, workspaceId);
      if (data === null) throw unexpectedResponse();
      return data;
    },

    async createCostEstimate(workspaceId, input) {
      const request: CreateCostEstimateRequest = {
        jobId: input.jobId,
        expectedJobRevision: input.expectedJobRevision,
        expectedDraftRevision: input.expectedDraftRevision,
        expectedBrandRevision: input.expectedBrandRevision,
      };
      const payload = await requestJson(
        options,
        new URL(`workspaces/${encodeURIComponent(workspaceId)}/cost/estimates`, baseUrl),
        {
          method: "POST",
          headers: { Accept: "application/json", "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify(request),
        },
      );
      const response = parseCostEstimateResponse(payload, workspaceId);
      if (
        response === null ||
        response.estimate.jobId !== input.jobId ||
        response.estimate.jobRevision !== input.expectedJobRevision ||
        response.estimate.draftRevision !== input.expectedDraftRevision ||
        response.estimate.brandRevision !== input.expectedBrandRevision ||
        response.estimate.status !== "pending" ||
        response.estimate.revision !== 1 ||
        response.estimate.approvalId !== null
      ) {
        throw unexpectedResponse();
      }
      return response;
    },

    async approveCostEstimate(workspaceId, input) {
      if (input.executionMode !== COST_EXECUTION_MODE) {
        throw new StudioClientError("invalid", "Only simulated execution mode is supported.");
      }
      const request: ApproveCostEstimateRequest = {
        estimateId: input.estimateId,
        expectedRevision: input.expectedRevision,
        executionMode: input.executionMode,
        confirmedTotalKrw: input.confirmedTotalKrw,
      };
      const payload = await requestJson(
        options,
        new URL(`workspaces/${encodeURIComponent(workspaceId)}/cost/approvals`, baseUrl),
        {
          method: "POST",
          headers: { Accept: "application/json", "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify(request),
        },
      );
      const response = parseCostApprovalActionResponse(payload, workspaceId);
      if (
        response === null ||
        response.approval.estimateId !== input.estimateId ||
        response.approval.status !== "reserved" ||
        response.approval.revision !== 1 ||
        response.approval.amountKrw !== input.confirmedTotalKrw ||
        response.approval.spendKind !== "simulated" ||
        response.estimate.status !== "approved" ||
        response.estimate.approvalId !== response.approval.id ||
        !isIncrementableRevision(input.expectedRevision) ||
        response.estimate.revision !== input.expectedRevision + 1 ||
        response.ledgerEntry.entryType !== "reserve" ||
        response.ledgerEntry.approvalId !== response.approval.id
      ) {
        throw unexpectedResponse();
      }
      return response;
    },

    async consumeCostApproval(workspaceId, input) {
      if (input.executionMode !== COST_EXECUTION_MODE) {
        throw new StudioClientError("invalid", "Only simulated execution mode is supported.");
      }
      const request: ConsumeCostApprovalRequest = {
        approvalId: input.approvalId,
        expectedRevision: input.expectedRevision,
        executionMode: input.executionMode,
      };
      const payload = await requestJson(
        options,
        new URL(`workspaces/${encodeURIComponent(workspaceId)}/cost/consumptions`, baseUrl),
        {
          method: "POST",
          headers: { Accept: "application/json", "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify(request),
        },
      );
      const response = parseCostApprovalActionResponse(payload, workspaceId);
      if (
        response === null ||
        response.approval.id !== input.approvalId ||
        response.approval.status !== "consumed" ||
        !isIncrementableRevision(input.expectedRevision) ||
        response.approval.revision !== input.expectedRevision + 1 ||
        response.estimate.status !== "consumed" ||
        response.estimate.approvalId !== response.approval.id ||
        response.ledgerEntry.entryType !== "consume" ||
        response.ledgerEntry.approvalId !== response.approval.id
      ) {
        throw unexpectedResponse();
      }
      return response;
    },

    async releaseCostApproval(workspaceId, input) {
      const disposition: CostReleaseDisposition = input.disposition ?? "released";
      if (!isCostReleaseDisposition(disposition)) {
        throw new StudioClientError("invalid", "Release disposition must be declined or released.");
      }
      const request: ReleaseCostApprovalRequest = {
        approvalId: input.approvalId,
        expectedRevision: input.expectedRevision,
        ...(input.disposition === undefined ? {} : { disposition: input.disposition }),
      };
      const payload = await requestJson(
        options,
        new URL(`workspaces/${encodeURIComponent(workspaceId)}/cost/releases`, baseUrl),
        {
          method: "POST",
          headers: { Accept: "application/json", "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify(request),
        },
      );
      const response = parseCostApprovalActionResponse(payload, workspaceId);
      if (
        response === null ||
        response.approval.id !== input.approvalId ||
        response.approval.status !== disposition ||
        !isIncrementableRevision(input.expectedRevision) ||
        response.approval.revision !== input.expectedRevision + 1 ||
        response.estimate.status !== disposition ||
        response.estimate.approvalId !== response.approval.id ||
        response.ledgerEntry.entryType !== "release" ||
        response.ledgerEntry.approvalId !== response.approval.id
      ) {
        throw unexpectedResponse();
      }
      return response;
    },

    async getTargetStudio(workspaceId) {
      const payload = await requestJson(options, workspaceResourceUrl(workspaceId, "targets"), {
        method: "GET",
        headers: { Accept: "application/json" },
        credentials: "same-origin",
      });
      const data = parseTargetStudioData(payload, workspaceId);
      if (data === null) throw unexpectedResponse();
      return data;
    },

    async createTarget(workspaceId, input) {
      if (!isVideoJobId(input.jobId)) {
        throw new StudioClientError("invalid", "jobId must be a valid video job id.");
      }
      if (
        !isIncrementableRevision(input.expectedJobRevision) ||
        !isIncrementableRevision(input.expectedDraftRevision) ||
        !isIncrementableRevision(input.expectedBrandRevision)
      ) {
        throw new StudioClientError(
          "invalid",
          "Expected snapshot revisions must be positive safe integers.",
        );
      }
      const scheduledAt = validateTargetInputInput(input.input);
      const request: CreateTargetRequest = {
        jobId: input.jobId,
        expectedJobRevision: input.expectedJobRevision,
        expectedDraftRevision: input.expectedDraftRevision,
        expectedBrandRevision: input.expectedBrandRevision,
        input: {
          artifactId: input.input.artifactId,
          format: input.input.format,
          channel: input.input.channel,
          account: input.input.account,
          title: input.input.title,
          caption: input.input.caption,
          scheduledDate: input.input.scheduledDate,
          scheduledTime: input.input.scheduledTime,
        },
      };
      const payload = await requestJson(options, workspaceResourceUrl(workspaceId, "targets"), {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(request),
      });
      const response = parseTargetMutationResponse(payload, workspaceId);
      if (
        response === null ||
        response.approval !== null ||
        response.target.jobId !== input.jobId ||
        response.target.jobRevision !== input.expectedJobRevision ||
        response.target.draftRevision !== input.expectedDraftRevision ||
        response.target.brandRevision !== input.expectedBrandRevision ||
        response.target.artifactId !== input.input.artifactId ||
        response.target.format !== input.input.format ||
        response.target.channel !== input.input.channel ||
        response.target.account !== input.input.account ||
        response.target.title !== input.input.title ||
        response.target.caption !== input.input.caption ||
        response.target.scheduledDate !== input.input.scheduledDate ||
        response.target.scheduledTime !== input.input.scheduledTime ||
        response.target.scheduledAt !== scheduledAt ||
        response.target.status !== "draft" ||
        response.target.revision !== 1 ||
        response.target.approvalId !== null ||
        !response.targets.some((target) => target.id === response.target.id)
      ) {
        throw unexpectedResponse();
      }
      return response;
    },

    async saveTarget(workspaceId, input) {
      if (!isTargetId(input.targetId) || !isIncrementableRevision(input.expectedRevision)) {
        throw new StudioClientError("invalid", "Target id or expected revision is invalid.");
      }
      const scheduledAt = validateTargetInputInput(input.input);
      const request: SaveTargetRequest = {
        targetId: input.targetId,
        expectedRevision: input.expectedRevision,
        input: {
          artifactId: input.input.artifactId,
          format: input.input.format,
          channel: input.input.channel,
          account: input.input.account,
          title: input.input.title,
          caption: input.input.caption,
          scheduledDate: input.input.scheduledDate,
          scheduledTime: input.input.scheduledTime,
        },
      };
      const payload = await requestJson(options, workspaceResourceUrl(workspaceId, "targets"), {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(request),
      });
      const response = parseTargetMutationResponse(payload, workspaceId);
      if (
        response === null ||
        response.target.id !== input.targetId ||
        response.target.revision !== input.expectedRevision + 1 ||
        response.target.artifactId !== input.input.artifactId ||
        response.target.format !== input.input.format ||
        response.target.channel !== input.input.channel ||
        response.target.account !== input.input.account ||
        response.target.title !== input.input.title ||
        response.target.caption !== input.input.caption ||
        response.target.scheduledDate !== input.input.scheduledDate ||
        response.target.scheduledTime !== input.input.scheduledTime ||
        response.target.scheduledAt !== scheduledAt ||
        response.target.status === "approved"
      ) {
        throw unexpectedResponse();
      }
      return response;
    },

    async approveTarget(workspaceId, input) {
      if (
        !isTargetId(input.targetId) ||
        !isIncrementableRevision(input.expectedRevision) ||
        typeof input.confirmedBindingSha256 !== "string" ||
        !/^[0-9a-f]{64}$/.test(input.confirmedBindingSha256)
      ) {
        throw new StudioClientError("invalid", "Target approval request is invalid.");
      }
      const request: TargetApprovalRequest = {
        targetId: input.targetId,
        expectedRevision: input.expectedRevision,
        confirmedBindingSha256: input.confirmedBindingSha256,
      };
      const payload = await requestJson(
        options,
        new URL(`workspaces/${encodeURIComponent(workspaceId)}/targets/approvals`, baseUrl),
        {
          method: "POST",
          headers: { Accept: "application/json", "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify(request),
        },
      );
      const response = parseTargetMutationResponse(payload, workspaceId);
      if (
        response === null ||
        response.approval === null ||
        response.target.id !== input.targetId ||
        response.target.revision !== input.expectedRevision + 1 ||
        response.target.status !== "approved" ||
        response.target.approvalId !== response.approval.id ||
        response.approval.status !== "approved" ||
        response.approval.targetId !== response.target.id ||
        response.approval.targetRevision !== response.target.revision ||
        response.approval.bindingSha256 !== response.target.bindingSha256 ||
        response.approval.bindingSha256 !== input.confirmedBindingSha256 ||
        response.approval.approvedAt !== response.target.approvedAt ||
        response.target.revokedAt !== null ||
        response.target.revokedReason !== null
      ) {
        throw unexpectedResponse();
      }
      return response;
    },

    async revokeTarget(workspaceId, input) {
      if (!isTargetId(input.targetId) || !isIncrementableRevision(input.expectedRevision)) {
        throw new StudioClientError("invalid", "Target revocation request is invalid.");
      }
      const request: TargetRevocationRequest = {
        targetId: input.targetId,
        expectedRevision: input.expectedRevision,
      };
      const payload = await requestJson(
        options,
        new URL(`workspaces/${encodeURIComponent(workspaceId)}/targets/revocations`, baseUrl),
        {
          method: "POST",
          headers: { Accept: "application/json", "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify(request),
        },
      );
      const response = parseTargetMutationResponse(payload, workspaceId);
      if (
        response === null ||
        response.target.id !== input.targetId ||
        response.target.revision !== input.expectedRevision + 1 ||
        response.target.status !== "revoked" ||
        response.target.revokedReason !== "manual"
      ) {
        throw unexpectedResponse();
      }
      if (response.approval === null) {
        if (
          response.target.approvalId !== null ||
          response.target.approvedAt !== null ||
          response.target.revokedAt === null
        ) {
          throw unexpectedResponse();
        }
      } else if (
        response.target.approvalId !== response.approval.id ||
        response.approval.status !== "revoked" ||
        response.approval.revokeReason !== "manual" ||
        response.approval.targetId !== response.target.id ||
        response.approval.targetRevision !== input.expectedRevision ||
        response.approval.revokedAt !== response.target.revokedAt
      ) {
        throw unexpectedResponse();
      }
      return response;
    },

    async getQueueStudio(workspaceId) {
      const payload = await requestJson(options, workspaceResourceUrl(workspaceId, "queue"), {
        method: "GET",
        headers: { Accept: "application/json" },
        credentials: "same-origin",
      });
      const data = parseQueueStudioData(payload, workspaceId);
      if (data === null) throw unexpectedResponse();
      return data;
    },

    async getAnalyticsStudio(workspaceId) {
      const payload = await requestJson(options, workspaceResourceUrl(workspaceId, "analytics"), {
        method: "GET",
        headers: { Accept: "application/json" },
        credentials: "same-origin",
      });
      const data = parseQueueStudioData(payload, workspaceId);
      if (data === null) throw unexpectedResponse();
      return data;
    },

    async claimPublishTarget(workspaceId, input) {
      if (
        !isTargetId(input.targetId) ||
        !isIncrementableRevision(input.expectedRevision) ||
        typeof input.confirmedBindingSha256 !== "string" ||
        !/^[0-9a-f]{64}$/.test(input.confirmedBindingSha256) ||
        !isPublishIdempotencyKey(input.idempotencyKey)
      ) {
        throw new StudioClientError("invalid", "Publish claim request is invalid.");
      }
      if (input.simulatedOutcome !== undefined && !isPublishOutcome(input.simulatedOutcome)) {
        throw new StudioClientError("invalid", "Publish simulated outcome is invalid.");
      }
      const request: ClaimPublishRequest = {
        targetId: input.targetId,
        expectedRevision: input.expectedRevision,
        confirmedBindingSha256: input.confirmedBindingSha256,
        idempotencyKey: input.idempotencyKey,
        ...(input.simulatedOutcome === undefined
          ? {}
          : { simulatedOutcome: input.simulatedOutcome }),
      };
      const payload = await requestJson(
        options,
        new URL(`workspaces/${encodeURIComponent(workspaceId)}/queue/claims`, baseUrl),
        {
          method: "POST",
          headers: { Accept: "application/json", "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify(request),
        },
      );
      const response = parseQueueMutationResponse(payload, workspaceId);
      const expectedOutcome =
        input.simulatedOutcome ??
        publishDefaultOutcomeForChannel(response?.receipt.channel ?? "youtube");
      if (
        response === null ||
        response.attempt.targetId !== input.targetId ||
        response.attempt.targetRevision !== input.expectedRevision ||
        response.attempt.bindingSha256 !== input.confirmedBindingSha256 ||
        response.attempt.idempotencyKey !== input.idempotencyKey ||
        response.attempt.attemptNumber !== 1 ||
        response.attempt.parentAttemptId !== null ||
        response.receipt.attemptId !== response.attempt.id ||
        response.receipt.targetId !== response.attempt.targetId ||
        response.receipt.targetRevision !== response.attempt.targetRevision ||
        response.receipt.bindingSha256 !== response.attempt.bindingSha256 ||
        response.receipt.idempotencyKey !== input.idempotencyKey ||
        response.attempt.status !== publishAttemptStatusForOutcome(response.receipt.outcome) ||
        response.attempt.title !== response.receipt.title ||
        response.attempt.account !== response.receipt.account ||
        response.attempt.channel !== response.receipt.channel ||
        response.attempt.format !== response.receipt.format ||
        response.attempt.createdAt !== response.receipt.createdAt ||
        expectedOutcome !==
          (response.receipt.reconciledFromUnknown ? "unknown" : response.receipt.outcome) ||
        (response.applied &&
          (response.attempt.revision !== 1 || response.receipt.reconciledFromUnknown))
      ) {
        throw unexpectedResponse();
      }
      return response;
    },

    async retryPublishAttempt(workspaceId, input) {
      if (
        !isPublishAttemptId(input.attemptId) ||
        !isIncrementableRevision(input.expectedAttemptRevision) ||
        input.expectedAttemptRevision > 2 ||
        !isPublishIdempotencyKey(input.idempotencyKey)
      ) {
        throw new StudioClientError("invalid", "Publish retry request is invalid.");
      }
      if (input.simulatedOutcome !== undefined && !isPublishOutcome(input.simulatedOutcome)) {
        throw new StudioClientError("invalid", "Publish simulated outcome is invalid.");
      }
      const request: RetryPublishRequest = {
        attemptId: input.attemptId,
        expectedAttemptRevision: input.expectedAttemptRevision,
        idempotencyKey: input.idempotencyKey,
        ...(input.simulatedOutcome === undefined
          ? {}
          : { simulatedOutcome: input.simulatedOutcome }),
      };
      const payload = await requestJson(
        options,
        new URL(`workspaces/${encodeURIComponent(workspaceId)}/queue/retries`, baseUrl),
        {
          method: "POST",
          headers: { Accept: "application/json", "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify(request),
        },
      );
      const response = parseQueueMutationResponse(payload, workspaceId);
      if (response === null) throw unexpectedResponse();
      const parent = response.attempts.find((attempt) => attempt.id === input.attemptId);
      const parentReceipt =
        parent === undefined
          ? undefined
          : response.receipts.find((receipt) => receipt.attemptId === parent.id);
      const expectedOutcome =
        input.simulatedOutcome ?? publishDefaultOutcomeForChannel(response.receipt.channel);
      if (
        response.attempt.parentAttemptId !== input.attemptId ||
        response.attempt.attemptNumber < 2 ||
        response.attempt.attemptNumber > PUBLISH_MAX_ATTEMPTS ||
        response.attempt.idempotencyKey !== input.idempotencyKey ||
        parent === undefined ||
        parentReceipt === undefined ||
        parent.revision !== input.expectedAttemptRevision ||
        parent.status !== "failed" ||
        parentReceipt.outcome !== "failed" ||
        (parentReceipt.reconciledFromUnknown &&
          parentReceipt.reconciledAt !== null &&
          Date.parse(response.attempt.createdAt) < Date.parse(parentReceipt.reconciledAt)) ||
        Date.parse(response.attempt.createdAt) < Date.parse(parent.updatedAt) ||
        response.attempt.targetId !== parent.targetId ||
        response.attempt.targetRevision !== parent.targetRevision ||
        response.attempt.bindingSha256 !== parent.bindingSha256 ||
        response.attempt.channel !== parent.channel ||
        response.attempt.format !== parent.format ||
        response.attempt.title !== parent.title ||
        response.attempt.account !== parent.account ||
        response.attempt.attemptNumber !== parent.attemptNumber + 1 ||
        response.receipt.attemptId !== response.attempt.id ||
        response.receipt.idempotencyKey !== input.idempotencyKey ||
        response.attempt.status !== publishAttemptStatusForOutcome(response.receipt.outcome) ||
        response.attempt.title !== response.receipt.title ||
        response.attempt.account !== response.receipt.account ||
        response.attempt.channel !== response.receipt.channel ||
        response.attempt.format !== response.receipt.format ||
        response.attempt.createdAt !== response.receipt.createdAt ||
        response.attempt.updatedAt !== response.receipt.updatedAt ||
        response.attempt.revision !== (response.receipt.reconciledFromUnknown ? 2 : 1) ||
        expectedOutcome !==
          (response.receipt.reconciledFromUnknown ? "unknown" : response.receipt.outcome) ||
        (response.applied &&
          (response.attempt.revision !== 1 || response.receipt.reconciledFromUnknown))
      ) {
        throw unexpectedResponse();
      }
      return response;
    },

    async reconcilePublishAttempt(workspaceId, input) {
      if (
        !isPublishAttemptId(input.attemptId) ||
        !isIncrementableRevision(input.expectedAttemptRevision) ||
        input.expectedAttemptRevision !== 1 ||
        !isPublishIdempotencyKey(input.idempotencyKey) ||
        !isPublishResolutionOutcome(input.resolvedOutcome)
      ) {
        throw new StudioClientError("invalid", "Publish reconciliation request is invalid.");
      }
      const request: ReconcilePublishRequest = {
        attemptId: input.attemptId,
        expectedAttemptRevision: input.expectedAttemptRevision,
        idempotencyKey: input.idempotencyKey,
        resolvedOutcome: input.resolvedOutcome,
      };
      const payload = await requestJson(
        options,
        new URL(`workspaces/${encodeURIComponent(workspaceId)}/queue/reconciliations`, baseUrl),
        {
          method: "POST",
          headers: { Accept: "application/json", "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify(request),
        },
      );
      const response = parseQueueMutationResponse(payload, workspaceId);
      if (
        response === null ||
        response.attempt.id !== input.attemptId ||
        response.receipt.attemptId !== response.attempt.id ||
        response.receipt.reconciledFromUnknown !== true ||
        response.receipt.outcome !== input.resolvedOutcome ||
        response.receipt.reconciliationIdempotencyKey !== input.idempotencyKey ||
        response.receipt.reconciledAt !== response.receipt.updatedAt ||
        response.receipt.reconciledAt !== response.attempt.updatedAt ||
        response.attempt.status !== publishAttemptStatusForOutcome(input.resolvedOutcome) ||
        response.attempt.revision !== 2 ||
        response.attempt.revision !== input.expectedAttemptRevision + 1 ||
        response.attempt.title !== response.receipt.title ||
        response.attempt.account !== response.receipt.account ||
        response.attempt.channel !== response.receipt.channel ||
        response.attempt.format !== response.receipt.format ||
        response.attempt.createdAt !== response.receipt.createdAt
      ) {
        throw unexpectedResponse();
      }
      return response;
    },
  };
}
