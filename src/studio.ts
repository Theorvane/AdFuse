import { SOURCE_KINDS, type SourceInput, type SourceKind } from "./index.ts";

export { SOURCE_KINDS, type SourceInput, type SourceKind };

export const WORKSPACE_IDS = ["growth", "launch"] as const;
export type WorkspaceId = (typeof WORKSPACE_IDS)[number];

export const SOURCE_PROVENANCES = ["pasted", "explicit-sample", "demo-seed"] as const;
export type SourceProvenance = (typeof SOURCE_PROVENANCES)[number];

export function isWorkspaceId(value: unknown): value is WorkspaceId {
  return typeof value === "string" && (WORKSPACE_IDS as readonly string[]).includes(value);
}

export function isSourceProvenance(value: unknown): value is SourceProvenance {
  return typeof value === "string" && (SOURCE_PROVENANCES as readonly string[]).includes(value);
}

export function isPositiveSafeRevision(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}

export function isIncrementableRevision(value: unknown): value is number {
  return isPositiveSafeRevision(value) && value < Number.MAX_SAFE_INTEGER;
}

/** Loopback hostnames allowed for the local Studio service and its dev proxy. */
export function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  const bare =
    normalized.startsWith("[") && normalized.endsWith("]") ? normalized.slice(1, -1) : normalized;
  if (bare === "localhost" || bare === "::1") return true;
  const parts = bare.split(".");
  if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/.test(part))) return false;
  return Number(parts[0]) === 127 && parts.every((part) => Number(part) <= 255);
}

export interface Source {
  readonly id: string;
  readonly workspaceId: WorkspaceId;
  readonly kind: SourceKind;
  readonly url: string | null;
  readonly title: string | null;
  readonly content: string;
  readonly provenance: SourceProvenance;
  readonly revision: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ListSourcesResponse {
  readonly sources: readonly Source[];
}

export interface SaveSourceOptions {
  readonly sourceId?: string;
  readonly expectedRevision?: number;
  readonly useSample?: boolean;
}

export interface SaveSourceRequest extends SaveSourceOptions {
  readonly input: SourceInput;
}

export interface SaveSourceResponse {
  readonly source: Source;
}

export const BRAND_TONES = [
  "단정하고 단호한 에디토리얼",
  "친근하고 명확한 설명형",
  "과감하고 리듬감 있는 캠페인",
] as const;
export type BrandTone = (typeof BRAND_TONES)[number];

export const BRAND_PRESETS = {
  theorvane: {
    id: "theorvane",
    name: "Theorvane",
    label: "Theorvane — Signal Pink",
    accent: "#EA1C6F",
    ink: "#17131A",
    paper: "#F7F3EC",
    tone: "단정하고 단호한 에디토리얼",
  },
  mono: {
    id: "mono",
    name: "Theorvane Mono",
    label: "Theorvane Mono — Editorial",
    accent: "#262229",
    ink: "#17131A",
    paper: "#F2EEE6",
    tone: "과감하고 리듬감 있는 캠페인",
  },
} as const;
export type BrandPresetKey = keyof typeof BRAND_PRESETS;

export const BRAND_PRESET_IDS = ["theorvane", "mono", "custom"] as const;
export type BrandPresetId = (typeof BRAND_PRESET_IDS)[number];

export const MEDIA_ASSET_KINDS = ["logo", "image", "document"] as const;
export type MediaAssetKind = (typeof MEDIA_ASSET_KINDS)[number];

export interface MediaAsset {
  readonly kind: MediaAssetKind;
  readonly label: string;
  readonly filename: string;
}

export const DELIVERY_FORMATS = ["9:16", "16:9", "1:1", "4:5"] as const;
export type DeliveryFormat = (typeof DELIVERY_FORMATS)[number];

export const SCHEDULE_TIMEZONE = "Asia/Seoul" as const;
export type ScheduleTimezone = typeof SCHEDULE_TIMEZONE;

export const SCHEDULE_SLOT_MINUTES = [15, 30, 60] as const;
export type ScheduleSlotMinutes = (typeof SCHEDULE_SLOT_MINUTES)[number];

export const CONNECTION_SERVICES = ["youtube", "instagram", "tiktok"] as const;
export type ConnectionServiceId = (typeof CONNECTION_SERVICES)[number];

export interface ChannelConnections {
  readonly youtube: boolean;
  readonly instagram: boolean;
  readonly tiktok: boolean;
}

export interface BrandKit {
  readonly workspaceId: WorkspaceId;
  readonly preset: BrandPresetId;
  readonly name: string;
  readonly accent: string;
  readonly ink: string;
  readonly paper: string;
  readonly tone: BrandTone;
  readonly mediaAssets: readonly MediaAsset[];
  readonly revision: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface BrandKitInput {
  readonly name: string;
  readonly accent: string;
  readonly ink: string;
  readonly paper: string;
  readonly tone: BrandTone;
  readonly mediaAssets: readonly MediaAsset[];
}

export interface SaveBrandKitRequest {
  readonly expectedRevision: number;
  readonly input: BrandKitInput;
}

export interface BrandKitResponse {
  readonly brandKit: BrandKit;
}

export interface WorkspaceSettings {
  readonly workspaceId: WorkspaceId;
  readonly defaultFormats: readonly DeliveryFormat[];
  readonly scheduleTimezone: ScheduleTimezone;
  readonly scheduleSlotMinutes: ScheduleSlotMinutes;
  readonly connections: ChannelConnections;
  readonly monthlyBudgetKrw: number;
  readonly externalHosting: false;
  readonly revision: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface WorkspaceSettingsInput {
  readonly defaultFormats: readonly DeliveryFormat[];
  readonly scheduleTimezone: ScheduleTimezone;
  readonly scheduleSlotMinutes: ScheduleSlotMinutes;
  readonly connections: ChannelConnections;
  readonly monthlyBudgetKrw: number;
  readonly externalHosting: false;
}

export interface SaveWorkspaceSettingsRequest {
  readonly expectedRevision: number;
  readonly input: WorkspaceSettingsInput;
}

export interface WorkspaceSettingsResponse {
  readonly settings: WorkspaceSettings;
}

export interface ResetWorkspaceConfigRequest {
  readonly expectedBrandRevision: number;
  readonly expectedSettingsRevision: number;
}

export interface ResetWorkspaceConfigResponse {
  readonly brandKit: BrandKit;
  readonly settings: WorkspaceSettings;
}

export const STORYBOARD_SCENE_ROLES = ["hook", "problem", "demo", "cta"] as const;
export type StoryboardSceneRole = (typeof STORYBOARD_SCENE_ROLES)[number];

export const STORY_CHANNELS = ["youtube", "instagram", "tiktok"] as const;
export type StoryChannel = (typeof STORY_CHANNELS)[number];

export interface StoryboardValueProposition {
  readonly title: string;
  readonly body: string;
}

export interface StoryboardScene {
  readonly role: StoryboardSceneRole;
  readonly title: string;
  readonly script: string;
  readonly caption: string;
  readonly durationSeconds: number;
}

export interface StoryChannelCopy {
  readonly title: string;
  readonly caption: string;
}

export interface StoryboardChannelCopies {
  readonly youtube: StoryChannelCopy;
  readonly instagram: StoryChannelCopy;
  readonly tiktok: StoryChannelCopy;
}

export interface BrandSnapshot {
  readonly brandRevision: number;
  readonly preset: BrandPresetId;
  readonly name: string;
  readonly accent: string;
  readonly ink: string;
  readonly paper: string;
  readonly tone: BrandTone;
  readonly mediaAssets: readonly MediaAsset[];
}

export interface StoryboardDraft {
  readonly id: string;
  readonly workspaceId: WorkspaceId;
  readonly sourceId: string;
  readonly sourceKind: SourceKind;
  readonly sourceTitle: string;
  readonly name: string;
  readonly tone: BrandTone;
  readonly valuePropositions: readonly StoryboardValueProposition[];
  readonly scenes: readonly StoryboardScene[];
  readonly channelCopies: StoryboardChannelCopies;
  readonly captionsEnabled: boolean;
  readonly brandSnapshot: BrandSnapshot;
  readonly brandSnapshotStale: boolean;
  readonly revision: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface StoryboardDraftInput {
  readonly name: string;
  readonly tone: BrandTone;
  readonly scenes: readonly StoryboardScene[];
  readonly channelCopies: StoryboardChannelCopies;
  readonly captionsEnabled: boolean;
}

export interface CreateStoryboardDraftRequest {
  readonly sourceId: string;
  readonly name?: string;
}

export interface SaveStoryboardDraftRequest {
  readonly draftId: string;
  readonly expectedRevision: number;
  readonly input: StoryboardDraftInput;
}

export interface ReapplyBrandSnapshotRequest {
  readonly draftId: string;
  readonly expectedRevision: number;
  readonly reapplyBrand: true;
}

export interface ListStoryboardDraftsResponse {
  readonly drafts: readonly StoryboardDraft[];
}

export interface StoryboardDraftResponse {
  readonly draft: StoryboardDraft;
}

export interface CreateStoryboardDraftResponse extends StoryboardDraftResponse {
  readonly composerState: ComposerState;
}

export interface ComposerState {
  readonly workspaceId: WorkspaceId;
  readonly activeDraftId: string | null;
  readonly previewFormat: DeliveryFormat;
  readonly previewChannel: StoryChannel;
  readonly selectedSceneRole: StoryboardSceneRole;
  readonly revision: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ComposerStateInput {
  readonly activeDraftId: string | null;
  readonly previewFormat: DeliveryFormat;
  readonly previewChannel: StoryChannel;
  readonly selectedSceneRole: StoryboardSceneRole;
}

export interface SaveComposerStateRequest {
  readonly expectedRevision: number;
  readonly input: ComposerStateInput;
}

export interface ComposerStateResponse {
  readonly composerState: ComposerState;
}

export const VIDEO_JOB_STATUSES = ["ready", "preview", "exported", "fallback"] as const;
export type VideoJobStatus = (typeof VIDEO_JOB_STATUSES)[number];

export const VIDEO_ARTIFACT_KINDS = ["preview-frame", "video-export", "fallback-image"] as const;
export type VideoArtifactKind = (typeof VIDEO_ARTIFACT_KINDS)[number];

export const VIDEO_ARTIFACT_MIME_TYPES = ["image/png", "video/webm", "video/mp4"] as const;
export type VideoArtifactMimeType = (typeof VIDEO_ARTIFACT_MIME_TYPES)[number];

export const MAX_VIDEO_ARTIFACT_BYTES = 4 * 1024 * 1024;

export function isVideoJobId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^job_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
  );
}

export function isVideoArtifactId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^art_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
  );
}

export function isVideoJobStatus(value: unknown): value is VideoJobStatus {
  return typeof value === "string" && (VIDEO_JOB_STATUSES as readonly string[]).includes(value);
}

export function isVideoArtifactKind(value: unknown): value is VideoArtifactKind {
  return typeof value === "string" && (VIDEO_ARTIFACT_KINDS as readonly string[]).includes(value);
}

export function isVideoArtifactMimeType(value: unknown): value is VideoArtifactMimeType {
  return (
    typeof value === "string" && (VIDEO_ARTIFACT_MIME_TYPES as readonly string[]).includes(value)
  );
}

export interface VideoStudioState {
  readonly workspaceId: WorkspaceId;
  readonly activeDraftId: string | null;
  readonly activeJobId: string | null;
  readonly previewFormat: DeliveryFormat;
  readonly previewChannel: StoryChannel;
  readonly selectedSceneRole: StoryboardSceneRole;
  readonly revision: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface VideoStudioStateInput {
  readonly activeDraftId: string | null;
  readonly activeJobId: string | null;
  readonly previewFormat: DeliveryFormat;
  readonly previewChannel: StoryChannel;
  readonly selectedSceneRole: StoryboardSceneRole;
}

export interface SaveVideoStudioStateRequest {
  readonly expectedRevision: number;
  readonly input: VideoStudioStateInput;
}

export interface VideoStudioStateResponse {
  readonly videoState: VideoStudioState;
}

export interface VideoJobSnapshot {
  readonly name: string;
  readonly sourceTitle: string;
  readonly tone: BrandTone;
  readonly scenes: readonly StoryboardScene[];
  readonly channelCopies: StoryboardChannelCopies;
  readonly captionsEnabled: boolean;
  readonly brandSnapshot: BrandSnapshot;
}

export interface VideoRenderJob {
  readonly id: string;
  readonly workspaceId: WorkspaceId;
  readonly draftId: string;
  readonly draftRevision: number;
  readonly brandRevision: number;
  readonly format: DeliveryFormat;
  readonly channel: StoryChannel;
  readonly status: VideoJobStatus;
  readonly snapshot: VideoJobSnapshot;
  readonly brandSnapshotStale: boolean;
  readonly revision: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface VideoArtifact {
  readonly id: string;
  readonly workspaceId: WorkspaceId;
  readonly jobId: string;
  readonly draftId: string;
  readonly draftRevision: number;
  readonly brandRevision: number;
  readonly brandSnapshot: BrandSnapshot;
  readonly kind: VideoArtifactKind;
  readonly mimeType: VideoArtifactMimeType;
  readonly filename: string;
  readonly byteSize: number;
  readonly sha256: string;
  readonly createdAt: string;
}

export interface VideoStudioData {
  readonly videoState: VideoStudioState;
  readonly jobs: readonly VideoRenderJob[];
  readonly artifacts: readonly VideoArtifact[];
}

export interface VideoStudioResponse {
  readonly videoState: VideoStudioState;
  readonly jobs: readonly VideoRenderJob[];
  readonly artifacts: readonly VideoArtifact[];
}

export interface CreateVideoRenderJobRequest {
  readonly draftId: string;
  readonly expectedDraftRevision: number;
  readonly expectedBrandRevision: number;
  readonly format: DeliveryFormat;
  readonly channel: StoryChannel;
}

export interface CreateVideoRenderJobResponse {
  readonly job: VideoRenderJob;
  readonly videoState: VideoStudioState;
}

export interface VideoArtifactInput {
  readonly kind: VideoArtifactKind;
  readonly filename: string;
  readonly mimeType: VideoArtifactMimeType;
  readonly bytesBase64: string;
}

export interface SaveVideoArtifactRequest {
  readonly jobId: string;
  readonly expectedJobRevision: number;
  readonly kind: VideoArtifactKind;
  readonly filename: string;
  readonly mimeType: VideoArtifactMimeType;
  readonly bytesBase64: string;
}

export interface SaveVideoArtifactResponse {
  readonly artifact: VideoArtifact;
  readonly job: VideoRenderJob;
}

export function isStoryboardSceneRole(value: unknown): value is StoryboardSceneRole {
  return typeof value === "string" && (STORYBOARD_SCENE_ROLES as readonly string[]).includes(value);
}

export function isStoryChannel(value: unknown): value is StoryChannel {
  return typeof value === "string" && (STORY_CHANNELS as readonly string[]).includes(value);
}

export function storyboardTotalDuration(scenes: readonly StoryboardScene[]): number {
  return scenes.reduce((total, scene) => total + scene.durationSeconds, 0);
}

export function truncateTextUnits(value: string, maxLength: number): string {
  if (maxLength <= 0) return "";
  if (value.length <= maxLength) return value;
  let end = maxLength;
  const lastCode = value.charCodeAt(end - 1);
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) end -= 1;
  return value.slice(0, end).trim();
}

export function isBrandTone(value: unknown): value is BrandTone {
  return typeof value === "string" && (BRAND_TONES as readonly string[]).includes(value);
}

export function isBrandPresetId(value: unknown): value is BrandPresetId {
  return typeof value === "string" && (BRAND_PRESET_IDS as readonly string[]).includes(value);
}

export function isMediaAssetKind(value: unknown): value is MediaAssetKind {
  return typeof value === "string" && (MEDIA_ASSET_KINDS as readonly string[]).includes(value);
}

export function isDeliveryFormat(value: unknown): value is DeliveryFormat {
  return typeof value === "string" && (DELIVERY_FORMATS as readonly string[]).includes(value);
}

export function isScheduleSlotMinutes(value: unknown): value is ScheduleSlotMinutes {
  return typeof value === "number" && (SCHEDULE_SLOT_MINUTES as readonly number[]).includes(value);
}

export function isHexColor(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9A-Fa-f]{6}$/.test(value);
}

export function brandPresetFor(
  accent: string,
  ink: string,
  paper: string,
  tone: string,
): BrandPresetId {
  for (const preset of Object.values(BRAND_PRESETS)) {
    if (
      accent.toUpperCase() === preset.accent &&
      ink.toUpperCase() === preset.ink &&
      paper.toUpperCase() === preset.paper &&
      tone === preset.tone
    ) {
      return preset.id;
    }
  }
  return "custom";
}

function relativeLuminance(hex: string): number | null {
  if (!isHexColor(hex)) return null;
  const channels = [1, 3, 5].map(
    (offset) => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255,
  );
  const linear = channels.map((channel) =>
    channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  );
  const [red = 0, green = 0, blue = 0] = linear;
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

export function contrastRatio(foregroundHex: string, backgroundHex: string): number | null {
  const foreground = relativeLuminance(foregroundHex);
  const background = relativeLuminance(backgroundHex);
  if (foreground === null || background === null) return null;
  return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
}

export function contrastFeedbackLabel(ratio: number): string {
  if (ratio >= 4.5) return "AA";
  if (ratio >= 3) return "큰 텍스트 AA";
  return "대비 낮음";
}

export const COST_EXECUTION_MODE = "simulated" as const;
export type CostExecutionMode = typeof COST_EXECUTION_MODE;

export const COST_SPEND_KINDS = ["simulated", "real"] as const;
export type CostSpendKind = (typeof COST_SPEND_KINDS)[number];

export const COST_LINE_ITEM_KINDS = ["video", "speech", "keyframes"] as const;
export type CostLineItemKind = (typeof COST_LINE_ITEM_KINDS)[number];

export const COST_ESTIMATE_STATUSES = [
  "pending",
  "approved",
  "consumed",
  "declined",
  "released",
  "expired",
  "invalidated",
] as const;
export type CostEstimateStatus = (typeof COST_ESTIMATE_STATUSES)[number];

export const COST_APPROVAL_STATUSES = [
  "reserved",
  "consumed",
  "declined",
  "released",
  "expired",
  "invalidated",
] as const;
export type CostApprovalStatus = (typeof COST_APPROVAL_STATUSES)[number];

export const COST_RELEASE_DISPOSITIONS = ["declined", "released"] as const;
export type CostReleaseDisposition = (typeof COST_RELEASE_DISPOSITIONS)[number];

export const BUDGET_LEDGER_ENTRY_TYPES = ["reserve", "consume", "release"] as const;
export type BudgetLedgerEntryType = (typeof BUDGET_LEDGER_ENTRY_TYPES)[number];

export const COST_ESTIMATE_TTL_MS = 15 * 60 * 1000;
export const COST_FREE_PATH_KRW = 0;
const KST_UTC_OFFSET_MS = 9 * 60 * 60 * 1000;

export function isKstMonthKey(value: unknown): value is string {
  return typeof value === "string" && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(value);
}

export function kstMonthBoundsFor(month: string): {
  readonly startIso: string;
  readonly endIso: string;
} | null {
  if (!isKstMonthKey(month)) return null;
  const year = Number(month.slice(0, 4));
  const monthIndex = Number(month.slice(5, 7)) - 1;
  const startMs = Date.UTC(year, monthIndex, 1) - KST_UTC_OFFSET_MS;
  const endMs = Date.UTC(year, monthIndex + 1, 1) - KST_UTC_OFFSET_MS;
  return {
    startIso: new Date(startMs).toISOString(),
    endIso: new Date(endMs).toISOString(),
  };
}

export function kstMonthKeyForIso(value: string): string | null {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return null;
  const kst = new Date(timestamp + KST_UTC_OFFSET_MS);
  const year = String(kst.getUTCFullYear()).padStart(4, "0");
  const month = String(kst.getUTCMonth() + 1).padStart(2, "0");
  const key = `${year}-${month}`;
  return isKstMonthKey(key) ? key : null;
}

export interface CostLineItem {
  readonly kind: CostLineItemKind;
  readonly label: string;
  readonly unit: string;
  readonly quantity: number;
  readonly unitPriceKrw: number;
  readonly amountKrw: number;
  readonly spendKind: CostSpendKind;
  readonly approvalRequired: true;
}

export const COST_MOCK_LINE_ITEMS: readonly CostLineItem[] = [
  {
    kind: "video",
    label: "영상 생성",
    unit: "클립",
    quantity: 1,
    unitPriceKrw: 18000,
    amountKrw: 18000,
    spendKind: "simulated",
    approvalRequired: true,
  },
  {
    kind: "speech",
    label: "음성 합성",
    unit: "트랙",
    quantity: 1,
    unitPriceKrw: 6000,
    amountKrw: 6000,
    spendKind: "simulated",
    approvalRequired: true,
  },
  {
    kind: "keyframes",
    label: "키프레임 생성",
    unit: "세트",
    quantity: 1,
    unitPriceKrw: 5000,
    amountKrw: 5000,
    spendKind: "simulated",
    approvalRequired: true,
  },
];

export const COST_MOCK_TOTAL_KRW = COST_MOCK_LINE_ITEMS.reduce(
  (total, item) => total + item.amountKrw,
  0,
);

export function isCostEstimateId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^est_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
  );
}

export function isCostApprovalId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^apr_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
  );
}

export function isBudgetLedgerEntryId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^led_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
  );
}

export function isCostSpendKind(value: unknown): value is CostSpendKind {
  return typeof value === "string" && (COST_SPEND_KINDS as readonly string[]).includes(value);
}

export function isCostLineItemKind(value: unknown): value is CostLineItemKind {
  return typeof value === "string" && (COST_LINE_ITEM_KINDS as readonly string[]).includes(value);
}

export function isCostEstimateStatus(value: unknown): value is CostEstimateStatus {
  return typeof value === "string" && (COST_ESTIMATE_STATUSES as readonly string[]).includes(value);
}

export function isCostApprovalStatus(value: unknown): value is CostApprovalStatus {
  return typeof value === "string" && (COST_APPROVAL_STATUSES as readonly string[]).includes(value);
}

export function isCostReleaseDisposition(value: unknown): value is CostReleaseDisposition {
  return (
    typeof value === "string" && (COST_RELEASE_DISPOSITIONS as readonly string[]).includes(value)
  );
}

export function isBudgetLedgerEntryType(value: unknown): value is BudgetLedgerEntryType {
  return (
    typeof value === "string" && (BUDGET_LEDGER_ENTRY_TYPES as readonly string[]).includes(value)
  );
}

export interface CostEstimate {
  readonly id: string;
  readonly workspaceId: WorkspaceId;
  readonly jobId: string;
  readonly jobRevision: number;
  readonly draftId: string;
  readonly draftRevision: number;
  readonly brandRevision: number;
  readonly bindingSha256: string;
  readonly executionMode: CostExecutionMode;
  readonly items: readonly CostLineItem[];
  readonly totalKrw: number;
  readonly freePathKrw: number;
  readonly status: CostEstimateStatus;
  readonly approvalId: string | null;
  readonly revision: number;
  readonly expiresAt: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CostApproval {
  readonly id: string;
  readonly workspaceId: WorkspaceId;
  readonly estimateId: string;
  readonly jobId: string;
  readonly jobRevision: number;
  readonly draftId: string;
  readonly draftRevision: number;
  readonly brandRevision: number;
  readonly bindingSha256: string;
  readonly executionMode: CostExecutionMode;
  readonly spendKind: CostSpendKind;
  readonly amountKrw: number;
  readonly status: CostApprovalStatus;
  readonly revision: number;
  readonly expiresAt: string;
  readonly approvedAt: string;
  readonly settledAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface BudgetLedgerEntry {
  readonly id: string;
  readonly workspaceId: WorkspaceId;
  readonly estimateId: string;
  readonly approvalId: string;
  readonly jobId: string;
  readonly entryType: BudgetLedgerEntryType;
  readonly spendKind: CostSpendKind;
  readonly amountKrw: number;
  readonly note: string | null;
  readonly createdAt: string;
}

export interface CostBudgetSummary {
  readonly workspaceId: WorkspaceId;
  readonly month: string;
  readonly monthlyBudgetKrw: number;
  readonly spentKrw: number;
  readonly reservedKrw: number;
  readonly availableKrw: number;
  readonly simulatedSpentKrw: number;
  readonly realSpentKrw: number;
  readonly currency: "KRW";
}

export interface CostStudioData {
  readonly estimates: readonly CostEstimate[];
  readonly approvals: readonly CostApproval[];
  readonly ledger: readonly BudgetLedgerEntry[];
  readonly budget: CostBudgetSummary;
}

export interface CreateCostEstimateRequest {
  readonly jobId: string;
  readonly expectedJobRevision: number;
  readonly expectedDraftRevision: number;
  readonly expectedBrandRevision: number;
}

export interface CostEstimateResponse extends CostStudioData {
  readonly estimate: CostEstimate;
}

export interface ApproveCostEstimateRequest {
  readonly estimateId: string;
  readonly expectedRevision: number;
  readonly executionMode: CostExecutionMode;
  readonly confirmedTotalKrw: number;
}

export interface ConsumeCostApprovalRequest {
  readonly approvalId: string;
  readonly expectedRevision: number;
  readonly executionMode: CostExecutionMode;
}

export interface ReleaseCostApprovalRequest {
  readonly approvalId: string;
  readonly expectedRevision: number;
  readonly disposition?: CostReleaseDisposition;
}

export interface CostApprovalActionResponse extends CostStudioData {
  readonly estimate: CostEstimate;
  readonly approval: CostApproval;
  readonly ledgerEntry: BudgetLedgerEntry;
}

export const STUDIO_ERROR_CODES = [
  "invalid",
  "conflict",
  "unauthorized",
  "forbidden",
  "unavailable",
] as const;
export type StudioErrorCode = (typeof STUDIO_ERROR_CODES)[number];

export interface StudioApiError {
  readonly code: StudioErrorCode;
  readonly message: string;
  readonly issues?: readonly string[];
}

export interface StudioErrorResponse {
  readonly error: StudioApiError;
}

export const USER_ROLES = ["admin", "user"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export function isUserRole(value: unknown): value is UserRole {
  return typeof value === "string" && (USER_ROLES as readonly string[]).includes(value);
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  if (email.length < 3 || email.length > 254) return false;
  if (/\s/.test(email)) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export interface AuthUser {
  readonly id: string;
  readonly email: string;
  readonly role: UserRole;
  readonly createdAt: string;
}

export interface AuthStatusResponse {
  readonly authenticated: boolean;
  readonly user: AuthUser | null;
  readonly allowSignup: boolean;
  readonly hasUsers: boolean;
}

export interface AuthSessionResponse {
  readonly user: AuthUser;
  readonly allowSignup: boolean;
  readonly hasUsers: boolean;
}

export interface AuthCredentialsRequest {
  readonly email: string;
  readonly password: string;
}

export interface AdminSettingsResponse {
  readonly allowSignup: boolean;
  readonly users: readonly AuthUser[];
}

export interface UpdateAdminSettingsRequest {
  readonly allowSignup: boolean;
}
