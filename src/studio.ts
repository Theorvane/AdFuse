import { SOURCE_KINDS, type SourceInput, type SourceKind } from "./index.ts";
import { sha256HexUtf8 } from "./sha256.ts";

export { SOURCE_KINDS, type SourceInput, type SourceKind, sha256HexUtf8 };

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

export const TARGET_STATUSES = ["draft", "approved", "revoked"] as const;
export type TargetStatus = (typeof TARGET_STATUSES)[number];

export const TARGET_APPROVAL_STATUSES = ["approved", "revoked"] as const;
export type TargetApprovalStatus = (typeof TARGET_APPROVAL_STATUSES)[number];

export const TARGET_REVOKE_REASONS = ["changed", "channel-disconnected", "manual"] as const;
export type TargetRevokeReason = (typeof TARGET_REVOKE_REASONS)[number];

export const TARGET_TITLE_MAX_LENGTH = 100;
export const TARGET_CAPTION_MAX_LENGTH = 500;
export const TARGET_ACCOUNT_MAX_LENGTH = 41;

export function isTargetId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^tgt_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
  );
}

export function isTargetApprovalId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^tap_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
  );
}

export function isTargetStatus(value: unknown): value is TargetStatus {
  return typeof value === "string" && (TARGET_STATUSES as readonly string[]).includes(value);
}

export function isTargetApprovalStatus(value: unknown): value is TargetApprovalStatus {
  return (
    typeof value === "string" && (TARGET_APPROVAL_STATUSES as readonly string[]).includes(value)
  );
}

export function isTargetRevokeReason(value: unknown): value is TargetRevokeReason {
  return typeof value === "string" && (TARGET_REVOKE_REASONS as readonly string[]).includes(value);
}

export function isTargetAccount(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value === value.trim() &&
    value.length <= TARGET_ACCOUNT_MAX_LENGTH &&
    /^@?[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/.test(value)
  );
}

export function isCanonicalTargetCopy(value: unknown, maxLength: number): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > maxLength) return false;
  if (value.trim() !== value) return false;
  return !Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127;
  });
}

export interface TargetScheduleParts {
  readonly scheduledDate: string;
  readonly scheduledTime: string;
  readonly scheduledAt: string;
}

/**
 * Convert an Asia/Seoul (KST, UTC+9) calendar date and HH:mm time into the
 * canonical UTC timestamp persisted alongside the KST scheduling state.
 */
export function kstScheduleToUtc(date: string, time: string): TargetScheduleParts | null {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const timeMatch = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (dateMatch === null || timeMatch === null) return null;
  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  const localProbe = new Date(Date.UTC(year, month - 1, day, hour, minute, 0, 0));
  if (
    localProbe.getUTCFullYear() !== year ||
    localProbe.getUTCMonth() !== month - 1 ||
    localProbe.getUTCDate() !== day
  ) {
    return null;
  }
  const utcMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0) - KST_UTC_OFFSET_MS;
  const scheduledAt = new Date(utcMs).toISOString();
  const parsed = kstScheduleFromUtc(scheduledAt);
  if (parsed === null || parsed.scheduledDate !== date || parsed.scheduledTime !== time)
    return null;
  return { scheduledDate: date, scheduledTime: time, scheduledAt };
}

export function kstScheduleFromUtc(scheduledAt: string): {
  readonly scheduledDate: string;
  readonly scheduledTime: string;
} | null {
  if (typeof scheduledAt !== "string") return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(scheduledAt)) return null;
  const timestamp = Date.parse(scheduledAt);
  if (!Number.isFinite(timestamp)) return null;
  if (new Date(timestamp).toISOString() !== scheduledAt) return null;
  const kst = new Date(timestamp + KST_UTC_OFFSET_MS);
  const date = `${String(kst.getUTCFullYear()).padStart(4, "0")}-${String(kst.getUTCMonth() + 1).padStart(2, "0")}-${String(kst.getUTCDate()).padStart(2, "0")}`;
  const time = `${String(kst.getUTCHours()).padStart(2, "0")}:${String(kst.getUTCMinutes()).padStart(2, "0")}`;
  return { scheduledDate: date, scheduledTime: time };
}

export function isKstSlotAligned(scheduledTime: string, slotMinutes: ScheduleSlotMinutes): boolean {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(scheduledTime);
  if (match === null) return false;
  return (Number(match[1]) * 60 + Number(match[2])) % slotMinutes === 0;
}

export function kstSlotLabel(date: string, time: string): string {
  return `${date} ${time} KST`;
}

export interface TargetBindingFields {
  readonly workspaceId: WorkspaceId;
  readonly jobId: string;
  readonly jobRevision: number;
  readonly draftId: string;
  readonly draftRevision: number;
  readonly brandRevision: number;
  readonly artifactId: string;
  readonly mediaSha256: string;
  readonly mediaByteSize: number;
  readonly mediaKind: VideoArtifactKind;
  readonly mediaMimeType: VideoArtifactMimeType;
  readonly mediaFilename: string;
  readonly format: DeliveryFormat;
  readonly channel: StoryChannel;
  readonly account: string;
  readonly title: string;
  readonly caption: string;
  readonly scheduledDate: string;
  readonly scheduledTime: string;
  readonly scheduledTimezone: ScheduleTimezone;
  readonly scheduledAt: string;
}

/** Canonical tuple hashed into bindingSha256 for exact snapshot-bound approvals. */
export function targetBindingTuple(target: TargetBindingFields): readonly unknown[] {
  return [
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
  ];
}

export function targetBindingSha256(target: TargetBindingFields): string {
  return sha256HexUtf8(JSON.stringify(targetBindingTuple(target)));
}

export interface TargetInput {
  readonly artifactId: string;
  readonly format: DeliveryFormat;
  readonly channel: StoryChannel;
  readonly account: string;
  readonly title: string;
  readonly caption: string;
  readonly scheduledDate: string;
  readonly scheduledTime: string;
}

export interface CreateTargetRequest {
  readonly jobId: string;
  readonly expectedJobRevision: number;
  readonly expectedDraftRevision: number;
  readonly expectedBrandRevision: number;
  readonly input: TargetInput;
}

export interface SaveTargetRequest {
  readonly targetId: string;
  readonly expectedRevision: number;
  readonly input: TargetInput;
}

export interface TargetApprovalRequest {
  readonly targetId: string;
  readonly expectedRevision: number;
  readonly confirmedBindingSha256: string;
}

export interface TargetRevocationRequest {
  readonly targetId: string;
  readonly expectedRevision: number;
}

export interface ReviewTarget {
  readonly id: string;
  readonly workspaceId: WorkspaceId;
  readonly jobId: string;
  readonly jobRevision: number;
  readonly draftId: string;
  readonly draftRevision: number;
  readonly brandRevision: number;
  readonly artifactId: string;
  readonly mediaSha256: string;
  readonly mediaByteSize: number;
  readonly mediaKind: VideoArtifactKind;
  readonly mediaMimeType: VideoArtifactMimeType;
  readonly mediaFilename: string;
  readonly format: DeliveryFormat;
  readonly channel: StoryChannel;
  readonly account: string;
  readonly title: string;
  readonly caption: string;
  readonly scheduledDate: string;
  readonly scheduledTime: string;
  readonly scheduledTimezone: ScheduleTimezone;
  readonly scheduledAt: string;
  readonly status: TargetStatus;
  readonly bindingSha256: string;
  readonly approvalId: string | null;
  readonly revision: number;
  readonly approvedAt: string | null;
  readonly revokedAt: string | null;
  readonly revokedReason: TargetRevokeReason | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface TargetApproval {
  readonly id: string;
  readonly workspaceId: WorkspaceId;
  readonly targetId: string;
  readonly targetRevision: number;
  readonly bindingSha256: string;
  readonly status: TargetApprovalStatus;
  readonly revokeReason: TargetRevokeReason | null;
  readonly approvedAt: string;
  readonly revokedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface TargetStudioData {
  readonly targets: readonly ReviewTarget[];
  readonly approvals: readonly TargetApproval[];
}

export interface TargetStudioResponse {
  readonly targets: readonly ReviewTarget[];
  readonly approvals: readonly TargetApproval[];
}

export interface TargetMutationResponse extends TargetStudioData {
  readonly target: ReviewTarget;
  readonly approval: TargetApproval | null;
}

export interface TargetStudioDataInput {
  readonly targets: readonly ReviewTarget[];
  readonly approvals: readonly TargetApproval[];
}

export const PUBLISH_OUTCOMES = [
  "uploaded",
  "published",
  "inbox-draft",
  "failed",
  "unknown",
] as const;
export type PublishOutcome = (typeof PUBLISH_OUTCOMES)[number];

export const PUBLISH_RESOLUTION_OUTCOMES = [
  "uploaded",
  "published",
  "inbox-draft",
  "failed",
] as const;
export type PublishResolutionOutcome = (typeof PUBLISH_RESOLUTION_OUTCOMES)[number];

export const PUBLISH_ATTEMPT_STATUSES = ["completed", "failed", "unknown"] as const;
export type PublishAttemptStatus = (typeof PUBLISH_ATTEMPT_STATUSES)[number];

export const PUBLISH_EVENT_KINDS = [
  "attempt-claimed",
  "attempt-retried",
  "receipt-recorded",
  "receipt-reconciled",
] as const;
export type PublishEventKind = (typeof PUBLISH_EVENT_KINDS)[number];

export const PUBLISH_MAX_ATTEMPTS = 3;
export const PUBLISH_REFERENCE_MAX_LENGTH = 160;
export const PUBLISH_MESSAGE_MAX_LENGTH = 500;

export function isPublishAttemptId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^att_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
  );
}

export function isPublishReceiptId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^rcp_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
  );
}

export function isPublishEventId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^evt_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
  );
}

export function isPublishReceiptReference(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^sim_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
  );
}

export function isPublishIdempotencyKey(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length >= 12 &&
    value.length <= 80 &&
    /^idem_[A-Za-z0-9][A-Za-z0-9._-]{6,74}$/.test(value)
  );
}

export function isPublishOutcome(value: unknown): value is PublishOutcome {
  return typeof value === "string" && (PUBLISH_OUTCOMES as readonly string[]).includes(value);
}

export function isPublishResolutionOutcome(value: unknown): value is PublishResolutionOutcome {
  return (
    typeof value === "string" && (PUBLISH_RESOLUTION_OUTCOMES as readonly string[]).includes(value)
  );
}

export function isPublishAttemptStatus(value: unknown): value is PublishAttemptStatus {
  return (
    typeof value === "string" && (PUBLISH_ATTEMPT_STATUSES as readonly string[]).includes(value)
  );
}

export function isPublishEventKind(value: unknown): value is PublishEventKind {
  return typeof value === "string" && (PUBLISH_EVENT_KINDS as readonly string[]).includes(value);
}

export function kstDateKeyForIso(value: string): string | null {
  if (typeof value !== "string") return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return null;
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== value) return null;
  const kst = new Date(timestamp + KST_UTC_OFFSET_MS);
  const year = String(kst.getUTCFullYear()).padStart(4, "0");
  const month = String(kst.getUTCMonth() + 1).padStart(2, "0");
  const day = String(kst.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Deterministic offline simulator outcome used when no explicit outcome is requested. */
export function publishDefaultOutcomeForChannel(channel: StoryChannel): PublishOutcome {
  if (channel === "youtube") return "published";
  if (channel === "instagram") return "uploaded";
  return "inbox-draft";
}

export function publishAttemptStatusForOutcome(outcome: PublishOutcome): PublishAttemptStatus {
  if (outcome === "unknown") return "unknown";
  if (outcome === "failed") return "failed";
  return "completed";
}

export function isPublishSuccessOutcome(
  outcome: PublishOutcome,
): outcome is Exclude<PublishOutcome, "failed" | "unknown"> {
  return outcome === "uploaded" || outcome === "published" || outcome === "inbox-draft";
}

export interface PublishAttempt {
  readonly id: string;
  readonly workspaceId: WorkspaceId;
  readonly targetId: string;
  readonly parentAttemptId: string | null;
  readonly targetRevision: number;
  readonly bindingSha256: string;
  readonly channel: StoryChannel;
  readonly format: DeliveryFormat;
  readonly title: string;
  readonly account: string;
  readonly idempotencyKey: string;
  readonly attemptNumber: number;
  readonly status: PublishAttemptStatus;
  readonly simulatedOnly: true;
  readonly revision: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface PublishReceipt {
  readonly id: string;
  readonly workspaceId: WorkspaceId;
  readonly attemptId: string;
  readonly targetId: string;
  readonly targetRevision: number;
  readonly bindingSha256: string;
  readonly channel: StoryChannel;
  readonly format: DeliveryFormat;
  readonly title: string;
  readonly account: string;
  readonly idempotencyKey: string;
  readonly outcome: PublishOutcome;
  readonly retryable: boolean;
  readonly simulatedOnly: true;
  readonly reference: string;
  readonly message: string;
  readonly reconciledFromUnknown: boolean;
  readonly reconciledAt: string | null;
  readonly reconciliationIdempotencyKey: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface PublishEvent {
  readonly id: string;
  readonly workspaceId: WorkspaceId;
  readonly attemptId: string;
  readonly targetId: string;
  readonly kind: PublishEventKind;
  readonly outcome: PublishOutcome;
  readonly message: string;
  readonly occurredAt: string;
}

export const PUBLISH_ANALYTICS_SERIES_BASIS = "receipt-created-at-kst-date" as const;
export type PublishAnalyticsSeriesBasis = typeof PUBLISH_ANALYTICS_SERIES_BASIS;

export interface PublishOutcomeCounts {
  readonly uploaded: number;
  readonly published: number;
  readonly "inbox-draft": number;
  readonly failed: number;
  readonly unknown: number;
}

export interface PublishChannelAnalytics {
  readonly channel: StoryChannel;
  readonly totalAttempts: number;
  readonly totalReceipts: number;
  readonly totalRetries: number;
  readonly totalReconciliations: number;
  readonly pendingUnknown: number;
  readonly outcomes: PublishOutcomeCounts;
}

export interface PublishDailySeriesPoint {
  /** KST calendar date of receipt.createdAt ("receipt day"), not event/reconciledAt day. */
  readonly date: string;
  readonly channel: StoryChannel;
  readonly totalAttempts: number;
  readonly totalReceipts: number;
  readonly totalRetries: number;
  readonly totalReconciliations: number;
  readonly pendingUnknown: number;
  readonly outcomes: PublishOutcomeCounts;
}

export interface PublishAnalytics {
  readonly workspaceId: WorkspaceId;
  readonly generatedAt: string;
  /** All daily series values are aggregated on receipt creation KST date (receipt day). */
  readonly seriesBasis: PublishAnalyticsSeriesBasis;
  readonly totalAttempts: number;
  readonly totalReceipts: number;
  readonly totalRetries: number;
  readonly totalReconciliations: number;
  readonly pendingUnknown: number;
  readonly outcomes: PublishOutcomeCounts;
  readonly channels: readonly PublishChannelAnalytics[];
  readonly series: readonly PublishDailySeriesPoint[];
}

function emptyPublishOutcomeCounts(): {
  uploaded: number;
  published: number;
  "inbox-draft": number;
  failed: number;
  unknown: number;
} {
  return { uploaded: 0, published: 0, "inbox-draft": 0, failed: 0, unknown: 0 };
}

function countPublishOutcome(
  counts: Record<PublishOutcome, number>,
  outcome: PublishOutcome,
): void {
  counts[outcome] += 1;
}

/**
 * Derive local analytics strictly from validated local attempts, receipts, and
 * events. Daily series are receipt-day (receipt-created-at KST date) buckets:
 * every attempt/retry/receipt/outcome/reconciliation count is attributed to the
 * receipt creation KST date, never to the reconciliation event date even when
 * reconciledAt falls on a later KST day. Events are validated audit history for
 * lifecycle detail and are not re-bucketed into event-day analytics series.
 */
export function computePublishAnalytics(
  workspaceId: WorkspaceId,
  attempts: readonly PublishAttempt[],
  receipts: readonly PublishReceipt[],
  _events: readonly PublishEvent[],
  generatedAt: string,
): PublishAnalytics {
  const totals = emptyPublishOutcomeCounts();
  const channelMap = new Map<
    StoryChannel,
    {
      totalAttempts: number;
      totalReceipts: number;
      totalRetries: number;
      totalReconciliations: number;
      pendingUnknown: number;
      outcomes: Record<PublishOutcome, number>;
    }
  >();
  for (const channel of STORY_CHANNELS) {
    channelMap.set(channel, {
      totalAttempts: 0,
      totalReceipts: 0,
      totalRetries: 0,
      totalReconciliations: 0,
      pendingUnknown: 0,
      outcomes: emptyPublishOutcomeCounts(),
    });
  }
  const seriesMap = new Map<
    string,
    {
      date: string;
      channel: StoryChannel;
      totalAttempts: number;
      totalReceipts: number;
      totalRetries: number;
      totalReconciliations: number;
      pendingUnknown: number;
      outcomes: Record<PublishOutcome, number>;
    }
  >();
  const seriesKey = (date: string, channel: StoryChannel) => `${date}|${channel}`;
  const ensureSeries = (date: string, channel: StoryChannel) => {
    const key = seriesKey(date, channel);
    let entry = seriesMap.get(key);
    if (entry === undefined) {
      entry = {
        date,
        channel,
        totalAttempts: 0,
        totalReceipts: 0,
        totalRetries: 0,
        totalReconciliations: 0,
        pendingUnknown: 0,
        outcomes: emptyPublishOutcomeCounts(),
      };
      seriesMap.set(key, entry);
    }
    return entry;
  };
  let totalRetries = 0;
  for (const attempt of attempts) {
    const channel = channelMap.get(attempt.channel);
    if (channel !== undefined) channel.totalAttempts += 1;
    const date = kstDateKeyForIso(attempt.createdAt);
    if (date !== null) ensureSeries(date, attempt.channel).totalAttempts += 1;
    if (attempt.attemptNumber > 1) {
      totalRetries += 1;
      if (channel !== undefined) channel.totalRetries += 1;
      if (date !== null) ensureSeries(date, attempt.channel).totalRetries += 1;
    }
  }
  let totalReconciliations = 0;
  let pendingUnknown = 0;
  for (const receipt of receipts) {
    countPublishOutcome(totals, receipt.outcome);
    const channel = channelMap.get(receipt.channel);
    if (channel !== undefined) {
      channel.totalReceipts += 1;
      countPublishOutcome(channel.outcomes, receipt.outcome);
      if (receipt.outcome === "unknown") channel.pendingUnknown += 1;
    }
    if (receipt.outcome === "unknown") pendingUnknown += 1;
    if (receipt.reconciledFromUnknown) {
      totalReconciliations += 1;
      if (channel !== undefined) channel.totalReconciliations += 1;
    }
    // Receipt-day bucket: final outcome and reconciliation counts stay on the
    // receipt creation KST date rather than moving to receipt.reconciledAt day.
    const date = kstDateKeyForIso(receipt.createdAt);
    if (date !== null) {
      const entry = ensureSeries(date, receipt.channel);
      entry.totalReceipts += 1;
      countPublishOutcome(entry.outcomes, receipt.outcome);
      if (receipt.outcome === "unknown") entry.pendingUnknown += 1;
      if (receipt.reconciledFromUnknown) entry.totalReconciliations += 1;
    }
  }
  const channels: PublishChannelAnalytics[] = STORY_CHANNELS.map((channel) => {
    const entry = channelMap.get(channel);
    if (entry === undefined) {
      return {
        channel,
        totalAttempts: 0,
        totalReceipts: 0,
        totalRetries: 0,
        totalReconciliations: 0,
        pendingUnknown: 0,
        outcomes: emptyPublishOutcomeCounts(),
      };
    }
    return {
      channel,
      totalAttempts: entry.totalAttempts,
      totalReceipts: entry.totalReceipts,
      totalRetries: entry.totalRetries,
      totalReconciliations: entry.totalReconciliations,
      pendingUnknown: entry.pendingUnknown,
      outcomes: entry.outcomes,
    };
  });
  const channelOrder = new Map(STORY_CHANNELS.map((channel, index) => [channel, index]));
  const series: PublishDailySeriesPoint[] = [...seriesMap.values()]
    .sort(
      (left, right) =>
        left.date.localeCompare(right.date) ||
        (channelOrder.get(left.channel) ?? 0) - (channelOrder.get(right.channel) ?? 0),
    )
    .map((entry) => ({
      date: entry.date,
      channel: entry.channel,
      totalAttempts: entry.totalAttempts,
      totalReceipts: entry.totalReceipts,
      totalRetries: entry.totalRetries,
      totalReconciliations: entry.totalReconciliations,
      pendingUnknown: entry.pendingUnknown,
      outcomes: entry.outcomes,
    }));
  return {
    workspaceId,
    generatedAt,
    seriesBasis: PUBLISH_ANALYTICS_SERIES_BASIS,
    totalAttempts: attempts.length,
    totalReceipts: receipts.length,
    totalRetries,
    totalReconciliations,
    pendingUnknown,
    outcomes: totals,
    channels,
    series,
  };
}

export interface ClaimPublishRequest {
  readonly targetId: string;
  readonly expectedRevision: number;
  readonly confirmedBindingSha256: string;
  readonly idempotencyKey: string;
  readonly simulatedOutcome?: PublishOutcome;
}

export interface RetryPublishRequest {
  readonly attemptId: string;
  readonly expectedAttemptRevision: number;
  readonly idempotencyKey: string;
  readonly simulatedOutcome?: PublishOutcome;
}

export interface ReconcilePublishRequest {
  readonly attemptId: string;
  readonly expectedAttemptRevision: number;
  readonly idempotencyKey: string;
  readonly resolvedOutcome: PublishResolutionOutcome;
}

export interface QueueStudioData {
  readonly attempts: readonly PublishAttempt[];
  readonly receipts: readonly PublishReceipt[];
  readonly events: readonly PublishEvent[];
  readonly analytics: PublishAnalytics;
}

export type AnalyticsStudioData = QueueStudioData;

export interface QueueMutationResponse extends QueueStudioData {
  readonly attempt: PublishAttempt;
  readonly receipt: PublishReceipt;
  readonly applied: boolean;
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
