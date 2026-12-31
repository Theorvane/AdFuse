import {
  isLoopbackHostname,
  isWorkspaceId,
  MAX_VIDEO_ARTIFACT_BYTES,
  STUDIO_ERROR_CODES,
  type StudioErrorCode,
} from "./studio.ts";

export const DESKTOP_BRIDGE_GLOBAL = "adfuseStudio" as const;

export const MAX_DESKTOP_PAYLOAD_BYTES = 1024 * 1024;
export const MAX_DESKTOP_VIDEO_PAYLOAD_BYTES = 8 * 1024 * 1024;

export const DESKTOP_BRIDGE_METHODS = [
  "listSources",
  "saveSource",
  "getBrandKit",
  "saveBrandKit",
  "getSettings",
  "saveSettings",
  "resetWorkspaceConfig",
  "listDrafts",
  "createDraft",
  "saveDraft",
  "reapplyDraftBrand",
  "getComposerState",
  "saveComposerState",
  "getVideoStudio",
  "saveVideoStudioState",
  "createVideoJob",
  "saveVideoArtifact",
  "getVideoArtifactContent",
  "getCostStudio",
  "createCostEstimate",
  "approveCostEstimate",
  "consumeCostApproval",
  "releaseCostApproval",
  "getTargetStudio",
  "createTarget",
  "saveTarget",
  "approveTarget",
  "revokeTarget",
  "getQueueStudio",
  "claimPublishTarget",
  "retryPublishAttempt",
  "reconcilePublishAttempt",
  "getAnalyticsStudio",
  "getStatus",
  "register",
  "login",
  "logout",
  "getAdminSettings",
  "updateAdminSettings",
] as const;
export type DesktopBridgeMethod = (typeof DESKTOP_BRIDGE_METHODS)[number];

export const DESKTOP_IPC_CHANNELS = [
  "studio:listSources",
  "studio:saveSource",
  "studio:getBrandKit",
  "studio:saveBrandKit",
  "studio:getSettings",
  "studio:saveSettings",
  "studio:resetWorkspaceConfig",
  "studio:listDrafts",
  "studio:createDraft",
  "studio:saveDraft",
  "studio:reapplyDraftBrand",
  "studio:getComposerState",
  "studio:saveComposerState",
  "studio:getVideoStudio",
  "studio:saveVideoStudioState",
  "studio:createVideoJob",
  "studio:saveVideoArtifact",
  "studio:getVideoArtifactContent",
  "studio:getCostStudio",
  "studio:createCostEstimate",
  "studio:approveCostEstimate",
  "studio:consumeCostApproval",
  "studio:releaseCostApproval",
  "studio:getTargetStudio",
  "studio:createTarget",
  "studio:saveTarget",
  "studio:approveTarget",
  "studio:revokeTarget",
  "studio:getQueueStudio",
  "studio:claimPublishTarget",
  "studio:retryPublishAttempt",
  "studio:reconcilePublishAttempt",
  "studio:getAnalyticsStudio",
  "studio:getStatus",
  "studio:register",
  "studio:login",
  "studio:logout",
  "studio:getAdminSettings",
  "studio:updateAdminSettings",
] as const;
export type DesktopIpcChannel = (typeof DESKTOP_IPC_CHANNELS)[number];

export type DesktopOperationKind = "read" | "write" | "content" | "auth";

export interface DesktopOperationDescriptor {
  readonly channel: DesktopIpcChannel;
  readonly method: DesktopBridgeMethod;
  readonly kind: DesktopOperationKind;
  readonly payloadKeys: readonly string[];
  readonly maxPayloadBytes: number;
}

export const DESKTOP_OPERATIONS: readonly DesktopOperationDescriptor[] = [
  {
    channel: "studio:listSources",
    method: "listSources",
    kind: "read",
    payloadKeys: [],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:saveSource",
    method: "saveSource",
    kind: "write",
    payloadKeys: ["input", "sourceId", "expectedRevision", "useSample"],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:getBrandKit",
    method: "getBrandKit",
    kind: "read",
    payloadKeys: [],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:saveBrandKit",
    method: "saveBrandKit",
    kind: "write",
    payloadKeys: ["input", "expectedRevision"],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:getSettings",
    method: "getSettings",
    kind: "read",
    payloadKeys: [],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:saveSettings",
    method: "saveSettings",
    kind: "write",
    payloadKeys: ["input", "expectedRevision"],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:resetWorkspaceConfig",
    method: "resetWorkspaceConfig",
    kind: "write",
    payloadKeys: ["expectedBrandRevision", "expectedSettingsRevision"],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:listDrafts",
    method: "listDrafts",
    kind: "read",
    payloadKeys: [],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:createDraft",
    method: "createDraft",
    kind: "write",
    payloadKeys: ["sourceId", "name"],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:saveDraft",
    method: "saveDraft",
    kind: "write",
    payloadKeys: ["draftId", "expectedRevision", "input"],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:reapplyDraftBrand",
    method: "reapplyDraftBrand",
    kind: "write",
    payloadKeys: ["draftId", "expectedRevision", "reapplyBrand"],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:getComposerState",
    method: "getComposerState",
    kind: "read",
    payloadKeys: [],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:saveComposerState",
    method: "saveComposerState",
    kind: "write",
    payloadKeys: ["input", "expectedRevision"],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:getVideoStudio",
    method: "getVideoStudio",
    kind: "read",
    payloadKeys: [],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:saveVideoStudioState",
    method: "saveVideoStudioState",
    kind: "write",
    payloadKeys: ["input", "expectedRevision"],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:createVideoJob",
    method: "createVideoJob",
    kind: "write",
    payloadKeys: ["draftId", "expectedDraftRevision", "expectedBrandRevision", "format", "channel"],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:saveVideoArtifact",
    method: "saveVideoArtifact",
    kind: "write",
    payloadKeys: ["jobId", "expectedJobRevision", "kind", "filename", "mimeType", "bytesBase64"],
    maxPayloadBytes: MAX_DESKTOP_VIDEO_PAYLOAD_BYTES,
  },
  {
    channel: "studio:getVideoArtifactContent",
    method: "getVideoArtifactContent",
    kind: "content",
    payloadKeys: ["artifactId", "expected"],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:getCostStudio",
    method: "getCostStudio",
    kind: "read",
    payloadKeys: [],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:createCostEstimate",
    method: "createCostEstimate",
    kind: "write",
    payloadKeys: ["jobId", "expectedJobRevision", "expectedDraftRevision", "expectedBrandRevision"],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:approveCostEstimate",
    method: "approveCostEstimate",
    kind: "write",
    payloadKeys: ["estimateId", "expectedRevision", "executionMode", "confirmedTotalKrw"],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:consumeCostApproval",
    method: "consumeCostApproval",
    kind: "write",
    payloadKeys: ["approvalId", "expectedRevision", "executionMode"],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:releaseCostApproval",
    method: "releaseCostApproval",
    kind: "write",
    payloadKeys: ["approvalId", "expectedRevision", "disposition"],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:getTargetStudio",
    method: "getTargetStudio",
    kind: "read",
    payloadKeys: [],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:createTarget",
    method: "createTarget",
    kind: "write",
    payloadKeys: [
      "jobId",
      "expectedJobRevision",
      "expectedDraftRevision",
      "expectedBrandRevision",
      "input",
    ],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:saveTarget",
    method: "saveTarget",
    kind: "write",
    payloadKeys: ["targetId", "expectedRevision", "input"],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:approveTarget",
    method: "approveTarget",
    kind: "write",
    payloadKeys: ["targetId", "expectedRevision", "confirmedBindingSha256"],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:revokeTarget",
    method: "revokeTarget",
    kind: "write",
    payloadKeys: ["targetId", "expectedRevision"],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:getQueueStudio",
    method: "getQueueStudio",
    kind: "read",
    payloadKeys: [],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:claimPublishTarget",
    method: "claimPublishTarget",
    kind: "write",
    payloadKeys: [
      "targetId",
      "expectedRevision",
      "confirmedBindingSha256",
      "idempotencyKey",
      "simulatedOutcome",
    ],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:retryPublishAttempt",
    method: "retryPublishAttempt",
    kind: "write",
    payloadKeys: ["attemptId", "expectedAttemptRevision", "idempotencyKey", "simulatedOutcome"],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:reconcilePublishAttempt",
    method: "reconcilePublishAttempt",
    kind: "write",
    payloadKeys: ["attemptId", "expectedAttemptRevision", "idempotencyKey", "resolvedOutcome"],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:getAnalyticsStudio",
    method: "getAnalyticsStudio",
    kind: "read",
    payloadKeys: [],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:getStatus",
    method: "getStatus",
    kind: "auth",
    payloadKeys: [],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:register",
    method: "register",
    kind: "auth",
    payloadKeys: ["email", "password"],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:login",
    method: "login",
    kind: "auth",
    payloadKeys: ["email", "password"],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:logout",
    method: "logout",
    kind: "auth",
    payloadKeys: [],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:getAdminSettings",
    method: "getAdminSettings",
    kind: "auth",
    payloadKeys: [],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
  {
    channel: "studio:updateAdminSettings",
    method: "updateAdminSettings",
    kind: "auth",
    payloadKeys: ["allowSignup"],
    maxPayloadBytes: MAX_DESKTOP_PAYLOAD_BYTES,
  },
];

const OPERATIONS_BY_CHANNEL = new Map<string, DesktopOperationDescriptor>(
  DESKTOP_OPERATIONS.map((operation) => [operation.channel, operation]),
);
const OPERATIONS_BY_METHOD = new Map<string, DesktopOperationDescriptor>(
  DESKTOP_OPERATIONS.map((operation) => [operation.method, operation]),
);
export const DESKTOP_IPC_CHANNEL_SET: ReadonlySet<string> = new Set(DESKTOP_IPC_CHANNELS);
export const DESKTOP_BRIDGE_METHOD_SET: ReadonlySet<string> = new Set(DESKTOP_BRIDGE_METHODS);

export function desktopOperationForChannel(channel: unknown): DesktopOperationDescriptor | null {
  return typeof channel === "string" ? (OPERATIONS_BY_CHANNEL.get(channel) ?? null) : null;
}

export function desktopOperationForMethod(method: unknown): DesktopOperationDescriptor | null {
  return typeof method === "string" ? (OPERATIONS_BY_METHOD.get(method) ?? null) : null;
}

export function isDesktopIpcChannel(value: unknown): value is DesktopIpcChannel {
  return typeof value === "string" && DESKTOP_IPC_CHANNEL_SET.has(value);
}

export function isStudioErrorCode(value: unknown): value is StudioErrorCode {
  return typeof value === "string" && (STUDIO_ERROR_CODES as readonly string[]).includes(value);
}

export interface DesktopIpcFailure {
  readonly code: StudioErrorCode;
  readonly message: string;
  readonly issues?: readonly string[];
}

export type DesktopIpcResponse =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly error: DesktopIpcFailure };

export const DESKTOP_SECURITY_POSTURE = Object.freeze({
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  webSecurity: true,
  allowRunningInsecureContent: false,
});

export interface DesktopWebPreferencesLike {
  readonly contextIsolation?: unknown;
  readonly sandbox?: unknown;
  readonly nodeIntegration?: unknown;
  readonly webSecurity?: unknown;
  readonly allowRunningInsecureContent?: unknown;
}

export function assertDesktopSecurityPosture(preferences: DesktopWebPreferencesLike): void {
  if (!isPlainRecord(preferences)) {
    throw new Error("Desktop host web preferences are required.");
  }
  for (const [key, expected] of Object.entries(DESKTOP_SECURITY_POSTURE)) {
    if (preferences[key as keyof DesktopWebPreferencesLike] !== expected) {
      throw new Error(`Desktop host web preference ${key} must be ${String(expected)}.`);
    }
  }
}

export const DESKTOP_OFFLINE_POLICY = Object.freeze({
  externalHosting: false,
  paidCalls: false,
  externalNetwork: false,
  uploads: false,
});

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value) as object | null;
  return prototype === Object.prototype || prototype === null;
}

const utf8Encoder = new TextEncoder();

export type JsonPayloadValidation =
  { readonly ok: true; readonly bytes: number } | { readonly ok: false; readonly message: string };

export function validateJsonPayload(value: unknown, maxBytes: number): JsonPayloadValidation {
  const seen = new WeakSet<object>();
  let approximateBytes = 0;
  let invalid = false;

  const visit = (candidate: unknown, depth: number): void => {
    if (invalid) return;
    if (depth > 32) {
      invalid = true;
      return;
    }
    if (candidate === null) {
      approximateBytes += 4;
      return;
    }
    if (typeof candidate === "boolean") {
      approximateBytes += candidate ? 4 : 5;
      return;
    }
    if (typeof candidate === "number") {
      if (!Number.isFinite(candidate)) {
        invalid = true;
        return;
      }
      approximateBytes += 24;
      return;
    }
    if (typeof candidate === "string") {
      approximateBytes += utf8Encoder.encode(candidate).byteLength + 2;
      return;
    }
    if (typeof candidate !== "object") {
      invalid = true;
      return;
    }
    if (seen.has(candidate)) {
      invalid = true;
      return;
    }
    seen.add(candidate);
    if (Array.isArray(candidate)) {
      approximateBytes += 2;
      for (const item of candidate) visit(item, depth + 1);
      return;
    }
    if (!isPlainRecord(candidate)) {
      invalid = true;
      return;
    }
    approximateBytes += 2;
    for (const [key, entry] of Object.entries(candidate)) {
      approximateBytes += utf8Encoder.encode(key).byteLength + 3;
      visit(entry, depth + 1);
      if (invalid) return;
    }
  };

  visit(value, 0);
  if (invalid) {
    return { ok: false, message: "IPC payload must be JSON-compatible." };
  }
  if (approximateBytes > maxBytes) {
    return { ok: false, message: "Request body is too large." };
  }
  let serialized: string;
  try {
    serialized = JSON.stringify(value);
  } catch {
    return { ok: false, message: "IPC payload must be JSON-compatible." };
  }
  if (serialized === undefined) {
    return { ok: false, message: "IPC payload must be JSON-compatible." };
  }
  const bytes = utf8Encoder.encode(serialized).byteLength;
  if (bytes > maxBytes) {
    return { ok: false, message: "Request body is too large." };
  }
  return { ok: true, bytes };
}

export function isDesktopIpcFailure(value: unknown): value is DesktopIpcFailure {
  if (!isPlainRecord(value)) return false;
  const keys = Object.keys(value);
  if (keys.some((key) => key !== "code" && key !== "message" && key !== "issues")) return false;
  if (!isStudioErrorCode(value.code)) return false;
  if (typeof value.message !== "string" || value.message.length === 0) return false;
  if (value.issues !== undefined) {
    if (!Array.isArray(value.issues) || !value.issues.every((issue) => typeof issue === "string")) {
      return false;
    }
  }
  return true;
}

export function isDesktopIpcResponse(value: unknown): value is DesktopIpcResponse {
  if (!isPlainRecord(value) || typeof value.ok !== "boolean") return false;
  const keys = Object.keys(value);
  if (value.ok) {
    return keys.length === 2 && keys.includes("ok") && keys.includes("value");
  }
  return (
    keys.length === 2 &&
    keys.includes("ok") &&
    keys.includes("error") &&
    isDesktopIpcFailure(value.error)
  );
}

/** Normalize an allowlisted desktop host origin: loopback http(s) or the local adfuse://app protocol. */
export function normalizeDesktopOrigin(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed !== value) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.username.length > 0 || parsed.password.length > 0) return null;
  if (parsed.search.length > 0 || parsed.hash.length > 0) return null;
  if (parsed.protocol === "http:" || parsed.protocol === "https:") {
    if (parsed.pathname !== "/") return null;
    if (!isLoopbackHostname(parsed.hostname)) return null;
    return parsed.origin;
  }
  if (parsed.protocol === "adfuse:") {
    if (parsed.hostname !== "app" || parsed.port.length > 0) return null;
    if (parsed.pathname !== "" && parsed.pathname !== "/") return null;
    return "adfuse://app";
  }
  return null;
}

export function senderOriginFromUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0) return null;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }
  if (parsed.username.length > 0 || parsed.password.length > 0) return null;
  if (parsed.protocol === "http:" || parsed.protocol === "https:") {
    return normalizeDesktopOrigin(parsed.origin);
  }
  if (parsed.protocol === "adfuse:") {
    if (parsed.hostname !== "app" || parsed.port.length > 0) return null;
    return "adfuse://app";
  }
  return null;
}

export function isAllowedDesktopWorkspace(value: unknown): value is string {
  return isWorkspaceId(value);
}

export function allowedDesktopWorkspaces(
  workspaces: readonly string[] | undefined,
): readonly string[] {
  if (workspaces === undefined) return ["growth", "launch"];
  const normalized: string[] = [];
  for (const workspace of workspaces) {
    if (!isWorkspaceId(workspace)) {
      throw new Error("Desktop host workspace allowlist contains an unknown workspace.");
    }
    if (!normalized.includes(workspace)) normalized.push(workspace);
  }
  if (normalized.length === 0) {
    throw new Error("Desktop host workspace allowlist must not be empty.");
  }
  return normalized;
}

export function maxVideoArtifactExpectedBytes(): number {
  return MAX_VIDEO_ARTIFACT_BYTES;
}
