import { createHash } from "node:crypto";
import type { AuthService } from "../server/auth.ts";
import type { ServiceFailure, StudioService } from "../server/studio-service.ts";
import {
  allowedDesktopWorkspaces,
  DESKTOP_IPC_CHANNEL_SET,
  DESKTOP_IPC_CHANNELS,
  DESKTOP_OFFLINE_POLICY,
  type DesktopIpcFailure,
  type DesktopIpcResponse,
  desktopOperationForChannel,
  isPlainRecord,
  normalizeDesktopOrigin,
  senderOriginFromUrl,
  validateJsonPayload,
} from "../src/desktop-contract.ts";
import {
  isVideoArtifactId,
  MAX_VIDEO_ARTIFACT_BYTES,
  type StudioErrorCode,
} from "../src/studio.ts";

export interface DesktopSender {
  readonly frameUrl: string;
  readonly isMainFrame: boolean;
  readonly webContentsId?: number;
}

export interface DesktopHostOptions {
  readonly service: StudioService;
  readonly authService: AuthService;
  readonly allowedOrigins: readonly string[];
  readonly allowedWorkspaces?: readonly string[];
}

export interface DesktopHost {
  readonly channelAllowlist: readonly string[];
  readonly offlinePolicy: typeof DESKTOP_OFFLINE_POLICY;
  handleInvoke(channel: unknown, request: unknown, sender: unknown): DesktopIpcResponse;
}

export interface DesktopIpcEventLike {
  readonly senderFrame?: {
    readonly url?: unknown;
    readonly parent?: unknown;
  };
  readonly sender?: {
    readonly id?: unknown;
  };
}

export interface DesktopIpcMainLike {
  handle(channel: string, listener: (event: unknown, request: unknown) => unknown): void;
}

function invalid(message: string, issues?: readonly string[]): DesktopIpcResponse {
  const error: DesktopIpcFailure =
    issues === undefined ? { code: "invalid", message } : { code: "invalid", message, issues };
  return { ok: false, error };
}

function failure(
  code: StudioErrorCode,
  message: string,
  issues?: readonly string[],
): DesktopIpcResponse {
  const error: DesktopIpcFailure =
    issues === undefined ? { code, message } : { code, message, issues };
  return { ok: false, error };
}

function fromServiceFailure(result: ServiceFailure): DesktopIpcResponse {
  return failure(result.code, result.message, result.issues);
}

function senderFromEvent(event: unknown): DesktopSender | null {
  if (!isPlainRecord(event)) return null;
  const eventLike = event as DesktopIpcEventLike;
  const frame = eventLike.senderFrame;
  if (!isPlainRecord(frame) || typeof frame.url !== "string") return null;
  const sender: DesktopSender = {
    frameUrl: frame.url,
    isMainFrame: frame.parent === null,
    ...(typeof eventLike.sender?.id === "number" ? { webContentsId: eventLike.sender.id } : {}),
  };
  return sender;
}

export function createDesktopHost(options: DesktopHostOptions): DesktopHost {
  if (!isPlainRecord(options) || typeof options.service !== "object" || options.service === null) {
    throw new Error("Desktop host requires a Studio service.");
  }
  if (
    typeof options.authService !== "object" ||
    options.authService === null ||
    typeof options.authService.getStatus !== "function" ||
    typeof options.authService.authenticate !== "function" ||
    typeof options.authService.register !== "function" ||
    typeof options.authService.login !== "function" ||
    typeof options.authService.logout !== "function" ||
    typeof options.authService.getAdminSettings !== "function" ||
    typeof options.authService.updateAdminSettings !== "function"
  ) {
    throw new Error("Desktop host requires an Auth service.");
  }
  if (!Array.isArray(options.allowedOrigins)) {
    throw new Error("Desktop host requires an explicit origin allowlist.");
  }
  const allowedOrigins = new Set<string>();
  for (const candidate of options.allowedOrigins) {
    const normalized = normalizeDesktopOrigin(candidate);
    if (normalized === null) {
      throw new Error("Desktop host origin allowlist contains an unsupported origin.");
    }
    allowedOrigins.add(normalized);
  }
  if (allowedOrigins.size === 0) {
    throw new Error("Desktop host origin allowlist must not be empty.");
  }
  const allowedWorkspaces = new Set<string>(allowedDesktopWorkspaces(options.allowedWorkspaces));
  const service = options.service;
  const authService = options.authService;

  function execute(
    channel: string,
    workspaceId: string,
    payload: Record<string, unknown> | undefined,
  ): DesktopIpcResponse {
    const operation = desktopOperationForChannel(channel);
    if (operation === null) return invalid("IPC channel is not allowlisted.");
    const body = payload ?? {};
    try {
      switch (channel) {
        case "studio:listSources": {
          const result = service.listSources(workspaceId);
          if (!result.ok) return failure(result.code, result.message);
          return { ok: true, value: { sources: result.sources } };
        }
        case "studio:saveSource": {
          const result = service.saveSource(workspaceId, body);
          if (!result.ok) return fromServiceFailure(result);
          return { ok: true, value: { source: result.source } };
        }
        case "studio:getBrandKit": {
          const result = service.getBrandKit(workspaceId);
          if (!result.ok) return fromServiceFailure(result);
          return { ok: true, value: { brandKit: result.brandKit } };
        }
        case "studio:saveBrandKit": {
          const result = service.saveBrandKit(workspaceId, body);
          if (!result.ok) return fromServiceFailure(result);
          return { ok: true, value: { brandKit: result.brandKit } };
        }
        case "studio:getSettings": {
          const result = service.getSettings(workspaceId);
          if (!result.ok) return fromServiceFailure(result);
          return { ok: true, value: { settings: result.settings } };
        }
        case "studio:saveSettings": {
          const result = service.saveSettings(workspaceId, body);
          if (!result.ok) return fromServiceFailure(result);
          return { ok: true, value: { settings: result.settings } };
        }
        case "studio:resetWorkspaceConfig": {
          const result = service.resetWorkspaceConfig(workspaceId, body);
          if (!result.ok) return fromServiceFailure(result);
          return { ok: true, value: { brandKit: result.brandKit, settings: result.settings } };
        }
        case "studio:listDrafts": {
          const result = service.listDrafts(workspaceId);
          if (!result.ok) return fromServiceFailure(result);
          return { ok: true, value: { drafts: result.drafts } };
        }
        case "studio:createDraft": {
          const result = service.saveDraft(workspaceId, body);
          if (!result.ok) return fromServiceFailure(result);
          if (result.created && result.composerState !== undefined) {
            return {
              ok: true,
              value: { draft: result.draft, composerState: result.composerState },
            };
          }
          return { ok: true, value: { draft: result.draft } };
        }
        case "studio:saveDraft":
        case "studio:reapplyDraftBrand": {
          const result = service.saveDraft(workspaceId, body);
          if (!result.ok) return fromServiceFailure(result);
          return { ok: true, value: { draft: result.draft } };
        }
        case "studio:getComposerState": {
          const result = service.getComposerState(workspaceId);
          if (!result.ok) return fromServiceFailure(result);
          return { ok: true, value: { composerState: result.composerState } };
        }
        case "studio:saveComposerState": {
          const result = service.saveComposerState(workspaceId, body);
          if (!result.ok) return fromServiceFailure(result);
          return { ok: true, value: { composerState: result.composerState } };
        }
        case "studio:getVideoStudio": {
          const result = service.getVideoStudio(workspaceId);
          if (!result.ok) return fromServiceFailure(result);
          return {
            ok: true,
            value: {
              videoState: result.videoState,
              jobs: result.jobs,
              artifacts: result.artifacts,
            },
          };
        }
        case "studio:saveVideoStudioState": {
          const result = service.saveVideoStudioState(workspaceId, body);
          if (!result.ok) return fromServiceFailure(result);
          return { ok: true, value: { videoState: result.videoState } };
        }
        case "studio:createVideoJob": {
          const result = service.createVideoJob(workspaceId, body);
          if (!result.ok) return fromServiceFailure(result);
          return { ok: true, value: { job: result.job, videoState: result.videoState } };
        }
        case "studio:saveVideoArtifact": {
          const result = service.saveVideoArtifact(workspaceId, body);
          if (!result.ok) return fromServiceFailure(result);
          return { ok: true, value: { artifact: result.artifact, job: result.job } };
        }
        case "studio:getVideoArtifactContent": {
          const artifactId = body.artifactId;
          if (typeof artifactId !== "string") {
            return invalid("Video artifact id must be a string.");
          }
          const expected = body.expected;
          let expectedBytes: number | null = null;
          let expectedSha256: string | null = null;
          if (expected !== undefined) {
            if (!isPlainRecord(expected)) return invalid("Artifact expectation must be an object.");
            const expectedKeys = Object.keys(expected);
            if (expectedKeys.some((key) => key !== "byteSize" && key !== "sha256")) {
              return invalid("Artifact expectation contains unexpected fields.");
            }
            if (
              typeof expected.byteSize !== "number" ||
              !Number.isSafeInteger(expected.byteSize) ||
              expected.byteSize < 1 ||
              expected.byteSize > MAX_VIDEO_ARTIFACT_BYTES
            ) {
              return invalid("Artifact expected byte size is invalid.");
            }
            if (typeof expected.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(expected.sha256)) {
              return invalid("Artifact expected SHA-256 is invalid.");
            }
            expectedBytes = expected.byteSize;
            expectedSha256 = expected.sha256;
          }
          if (!isVideoArtifactId(artifactId)) {
            return invalid("Video artifact id is invalid.");
          }
          const result = service.getVideoArtifactContent(workspaceId, artifactId);
          if (!result.ok) return fromServiceFailure(result);
          if (expectedBytes !== null && expectedSha256 !== null) {
            const digest = createHash("sha256").update(result.bytes).digest("hex");
            if (result.bytes.byteLength !== expectedBytes || digest !== expectedSha256) {
              return failure(
                "conflict",
                "Artifact content does not match the expected size or SHA-256.",
              );
            }
          }
          return { ok: true, value: result.bytes };
        }
        case "studio:getCostStudio": {
          const result = service.getCostStudio(workspaceId);
          if (!result.ok) return fromServiceFailure(result);
          return {
            ok: true,
            value: {
              estimates: result.estimates,
              approvals: result.approvals,
              ledger: result.ledger,
              budget: result.budget,
            },
          };
        }
        case "studio:createCostEstimate": {
          const result = service.createCostEstimate(workspaceId, body);
          if (!result.ok) return fromServiceFailure(result);
          return {
            ok: true,
            value: {
              estimate: result.estimate,
              estimates: result.estimates,
              approvals: result.approvals,
              ledger: result.ledger,
              budget: result.budget,
            },
          };
        }
        case "studio:approveCostEstimate":
        case "studio:consumeCostApproval":
        case "studio:releaseCostApproval": {
          const result =
            channel === "studio:approveCostEstimate"
              ? service.approveCostEstimate(workspaceId, body)
              : channel === "studio:consumeCostApproval"
                ? service.consumeCostApproval(workspaceId, body)
                : service.releaseCostApproval(workspaceId, body);
          if (!result.ok) return fromServiceFailure(result);
          return {
            ok: true,
            value: {
              estimate: result.estimate,
              approval: result.approval,
              ledgerEntry: result.ledgerEntry,
              estimates: result.estimates,
              approvals: result.approvals,
              ledger: result.ledger,
              budget: result.budget,
            },
          };
        }
        case "studio:getTargetStudio": {
          const result = service.getTargetStudio(workspaceId);
          if (!result.ok) return fromServiceFailure(result);
          return { ok: true, value: { targets: result.targets, approvals: result.approvals } };
        }
        case "studio:createTarget":
        case "studio:saveTarget": {
          let result: ReturnType<StudioService["createTarget"]>;
          try {
            result =
              channel === "studio:createTarget"
                ? service.createTarget(workspaceId, body)
                : service.saveTarget(workspaceId, body);
          } catch {
            return failure(
              "conflict",
              "Target operation conflicted with concurrent or damaged workspace state. Reload and try again.",
            );
          }
          if (!result.ok) return fromServiceFailure(result);
          return {
            ok: true,
            value: {
              target: result.target,
              approval: result.approval,
              targets: result.targets,
              approvals: result.approvals,
            },
          };
        }
        case "studio:approveTarget": {
          let result: ReturnType<StudioService["approveTarget"]>;
          try {
            result = service.approveTarget(workspaceId, body);
          } catch {
            return failure(
              "conflict",
              "Target approval conflicted with concurrent or damaged workspace state. Reload and try again.",
            );
          }
          if (!result.ok) return fromServiceFailure(result);
          return {
            ok: true,
            value: {
              target: result.target,
              approval: result.approval,
              targets: result.targets,
              approvals: result.approvals,
            },
          };
        }
        case "studio:revokeTarget": {
          let result: ReturnType<StudioService["revokeTarget"]>;
          try {
            result = service.revokeTarget(workspaceId, body);
          } catch {
            return failure(
              "conflict",
              "Target revocation conflicted with concurrent or damaged workspace state. Reload and try again.",
            );
          }
          if (!result.ok) return fromServiceFailure(result);
          return {
            ok: true,
            value: {
              target: result.target,
              approval: result.approval,
              targets: result.targets,
              approvals: result.approvals,
            },
          };
        }
        case "studio:getQueueStudio":
        case "studio:getAnalyticsStudio": {
          const result =
            channel === "studio:getQueueStudio"
              ? service.getQueueStudio(workspaceId)
              : service.getAnalyticsStudio(workspaceId);
          if (!result.ok) return fromServiceFailure(result);
          return {
            ok: true,
            value: {
              attempts: result.attempts,
              receipts: result.receipts,
              events: result.events,
              analytics: result.analytics,
            },
          };
        }
        case "studio:claimPublishTarget":
        case "studio:retryPublishAttempt":
        case "studio:reconcilePublishAttempt": {
          let result: ReturnType<StudioService["claimPublishTarget"]>;
          try {
            if (channel === "studio:claimPublishTarget") {
              result = service.claimPublishTarget(workspaceId, body);
            } else if (channel === "studio:retryPublishAttempt") {
              result = service.retryPublishAttempt(workspaceId, body);
            } else {
              result = service.reconcilePublishAttempt(workspaceId, body);
            }
          } catch {
            return failure(
              "conflict",
              "Publish queue operation conflicted with concurrent or damaged workspace state. Reload and try again.",
            );
          }
          if (!result.ok) return fromServiceFailure(result);
          return {
            ok: true,
            value: {
              applied: result.applied,
              attempt: result.attempt,
              receipt: result.receipt,
              attempts: result.attempts,
              receipts: result.receipts,
              events: result.events,
              analytics: result.analytics,
            },
          };
        }
        default:
          return invalid("IPC channel is not allowlisted.");
      }
    } catch {
      return failure("unavailable", "Local Studio service request failed.");
    }
  }

  function executeWorkspace(
    channel: string,
    workspaceId: string,
    payload: Record<string, unknown> | undefined,
    token: string | null,
  ): DesktopIpcResponse {
    if (authService.authenticate(token) === null) {
      return failure("unauthorized", "로그인이 필요합니다.");
    }
    return execute(channel, workspaceId, payload);
  }

  function executeAuth(
    channel: string,
    payload: Record<string, unknown> | undefined,
    token: string | null,
  ): DesktopIpcResponse {
    const body = payload ?? {};
    try {
      switch (channel) {
        case "studio:getStatus":
          return { ok: true, value: authService.getStatus(token) };
        case "studio:register":
        case "studio:login": {
          const result =
            channel === "studio:register" ? authService.register(body) : authService.login(body);
          if (!result.ok) return failure(result.code, result.message, result.issues);
          return {
            ok: true,
            value: {
              user: result.response.user,
              allowSignup: result.response.allowSignup,
              hasUsers: result.response.hasUsers,
              sessionToken: result.token,
            },
          };
        }
        case "studio:logout":
          authService.logout(token);
          return { ok: true, value: { ok: true } };
        case "studio:getAdminSettings": {
          const result = authService.getAdminSettings(authService.authenticate(token));
          if (!result.ok) return failure(result.code, result.message, result.issues);
          return { ok: true, value: result.response };
        }
        case "studio:updateAdminSettings": {
          const result = authService.updateAdminSettings(authService.authenticate(token), body);
          if (!result.ok) return failure(result.code, result.message, result.issues);
          return { ok: true, value: result.response };
        }
        default:
          return invalid("IPC channel is not allowlisted.");
      }
    } catch {
      return failure("unavailable", "Local Studio service request failed.");
    }
  }

  return {
    channelAllowlist: DESKTOP_IPC_CHANNELS,
    offlinePolicy: DESKTOP_OFFLINE_POLICY,

    handleInvoke(channel, request, sender): DesktopIpcResponse {
      if (typeof channel !== "string" || !DESKTOP_IPC_CHANNEL_SET.has(channel)) {
        return invalid("IPC channel is not allowlisted.");
      }
      const operation = desktopOperationForChannel(channel);
      if (operation === null) return invalid("IPC channel is not allowlisted.");

      if (!isPlainRecord(sender)) return invalid("IPC sender is forbidden.");
      if (sender.isMainFrame !== true) return invalid("IPC sender must be the main frame.");
      const origin = senderOriginFromUrl(sender.frameUrl);
      if (origin === null || !allowedOrigins.has(origin)) {
        return invalid("IPC sender origin is not allowed.");
      }
      if (typeof sender.frameUrl !== "string" || sender.frameUrl.length === 0) {
        return invalid("IPC sender frame is invalid.");
      }

      if (!isPlainRecord(request)) return invalid("IPC request must be an object.");
      const requestKeys = Object.keys(request);
      const allowedRequestKeys =
        operation.kind === "auth"
          ? new Set(["token", "payload"])
          : new Set(["token", "workspaceId", "payload"]);
      if (requestKeys.some((key) => !allowedRequestKeys.has(key))) {
        return invalid("IPC request contains unexpected fields.");
      }

      let token: string | null = null;
      if (Object.hasOwn(request, "token")) {
        if (
          typeof request.token !== "string" ||
          request.token.length === 0 ||
          request.token.length > 512 ||
          request.token.trim() !== request.token
        ) {
          return invalid("IPC auth token is invalid.");
        }
        token = request.token;
      }

      if (operation.kind === "auth") {
        let payload: Record<string, unknown> | undefined;
        if (operation.payloadKeys.length === 0) {
          if (Object.hasOwn(request, "payload")) {
            return invalid("IPC payload contains unexpected fields.");
          }
        } else {
          if (!Object.hasOwn(request, "payload")) return invalid("IPC payload is required.");
          if (!isPlainRecord(request.payload)) return invalid("IPC payload must be an object.");
          payload = request.payload;
          const payloadKeys = Object.keys(payload);
          if (payloadKeys.some((key) => !operation.payloadKeys.includes(key))) {
            return invalid("IPC payload contains unexpected fields.");
          }
          const validation = validateJsonPayload(payload, operation.maxPayloadBytes);
          if (!validation.ok) return invalid(validation.message);
        }
        return executeAuth(channel, payload, token);
      }

      const workspaceId = request.workspaceId;
      if (typeof workspaceId !== "string" || !allowedWorkspaces.has(workspaceId)) {
        return invalid("Workspace is not allowed.");
      }

      let payload: Record<string, unknown> | undefined;
      if (operation.kind === "read") {
        if (Object.hasOwn(request, "payload")) {
          return invalid("IPC request contains unexpected fields.");
        }
      } else {
        if (!Object.hasOwn(request, "payload")) {
          return invalid("IPC payload is required.");
        }
        if (!isPlainRecord(request.payload)) {
          return invalid("IPC payload must be an object.");
        }
        payload = request.payload;
        const payloadKeys = Object.keys(payload);
        if (payloadKeys.some((key) => !operation.payloadKeys.includes(key))) {
          return invalid("IPC payload contains unexpected fields.");
        }
        const validation = validateJsonPayload(payload, operation.maxPayloadBytes);
        if (!validation.ok) return invalid(validation.message);
      }

      return executeWorkspace(channel, workspaceId, payload, token);
    },
  };
}

export function registerStudioIpcHandler(ipcMain: DesktopIpcMainLike, host: DesktopHost): void {
  if (!isPlainRecord(ipcMain) || typeof ipcMain.handle !== "function") {
    throw new Error("Desktop host requires an Electron-like ipcMain registrar.");
  }
  for (const channel of host.channelAllowlist) {
    ipcMain.handle(channel, (event, request) => {
      const sender = senderFromEvent(event);
      if (sender === null) {
        return failure("invalid", "IPC sender is forbidden.");
      }
      return host.handleInvoke(channel, request, sender);
    });
  }
}
