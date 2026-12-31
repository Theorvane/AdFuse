import type { StudioPreloadBridge } from "../../../desktop/preload.ts";
import { isPlainRecord, isStudioErrorCode } from "../../../src/desktop-contract.ts";
import type { StudioErrorCode } from "../../../src/studio.ts";
import {
  createStudioClient,
  type StudioClient,
  type StudioClientOptions,
} from "../sources/client.ts";
import { isDesktopBridge } from "./host-capability.ts";

const SYNTHETIC_DESKTOP_DOCUMENT_BASE = "http://127.0.0.1/";

function jsonResponse(payload: unknown, status = 200): Response {
  const body = JSON.stringify(payload);
  return new Response(body === undefined ? "" : body, {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function errorResponse(
  code: StudioErrorCode,
  message: string,
  issues?: readonly string[],
): Response {
  const status =
    code === "unauthorized"
      ? 401
      : code === "forbidden"
        ? 403
        : code === "conflict"
          ? 409
          : code === "invalid"
            ? 400
            : 503;
  const error = issues === undefined ? { code, message } : { code, message, issues };
  return jsonResponse({ error }, status);
}

function isIpcErrorRecord(value: unknown): value is {
  readonly code: StudioErrorCode;
  readonly message: string;
  readonly issues?: readonly string[];
} {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  if (!isStudioErrorCode(record.code)) return false;
  if (typeof record.message !== "string" || record.message.length === 0) return false;
  if (record.issues !== undefined) {
    if (
      !Array.isArray(record.issues) ||
      !record.issues.every((issue) => typeof issue === "string")
    ) {
      return false;
    }
  }
  return true;
}

function normalizeIpcError(error: unknown): {
  readonly code: StudioErrorCode;
  readonly message: string;
  readonly issues?: readonly string[];
} | null {
  if (isIpcErrorRecord(error)) return error;
  if (typeof error === "object" && error !== null && "cause" in error) {
    const cause = (error as { readonly cause?: unknown }).cause;
    if (isIpcErrorRecord(cause)) return cause;
  }
  return null;
}

function pick(record: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  const picked: Record<string, unknown> = {};
  for (const key of keys) {
    if (Object.hasOwn(record, key) && record[key] !== undefined) picked[key] = record[key];
  }
  return picked;
}

function parseBody(init: RequestInit | undefined): unknown {
  if (init?.body === undefined || init.body === null) return undefined;
  if (typeof init.body !== "string") return Symbol.for("adfuse-ipc-invalid-body");
  try {
    return JSON.parse(init.body) as unknown;
  } catch {
    return Symbol.for("adfuse-ipc-invalid-json");
  }
}

function responseBytes(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  return null;
}

function createIpcFetch(bridge: StudioPreloadBridge): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const rawUrl =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? "GET").toUpperCase();
    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch {
      return errorResponse("invalid", "Studio API route is not valid.");
    }
    const workspaceMatch = /^(?:\/studio)?\/api\/workspaces\/([^/]+)(\/.*)?$/.exec(url.pathname);
    if (workspaceMatch === null) {
      return errorResponse("invalid", "API route not found.");
    }
    let workspaceId: string;
    try {
      workspaceId = decodeURIComponent(workspaceMatch[1] ?? "");
    } catch {
      return errorResponse("invalid", "Workspace identifier is not valid URL encoding.");
    }
    const resourcePath = (workspaceMatch[2] ?? "/").replace(/\/+$/, "") || "/";

    try {
      const contentMatch = /^\/video\/artifacts\/([^/]+)\/content$/.exec(resourcePath);
      if (contentMatch !== null) {
        if (method !== "GET") {
          return errorResponse("invalid", `Method ${method} is not allowed for this route.`);
        }
        let artifactId: string;
        try {
          artifactId = decodeURIComponent(contentMatch[1] ?? "");
        } catch {
          return errorResponse("invalid", "Artifact identifier is not valid URL encoding.");
        }
        const value = await bridge.getVideoArtifactContent(workspaceId, artifactId);
        const bytes = responseBytes(value);
        if (bytes === null) return new Response("", { status: 200 });
        const copy = new Uint8Array(bytes);
        return new Response(copy, {
          status: 200,
          headers: {
            "Content-Type": "application/octet-stream",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
          },
        });
      }

      if (method === "GET") {
        switch (resourcePath) {
          case "/sources": {
            const sources = await bridge.listSources(workspaceId);
            return jsonResponse({ sources });
          }
          case "/brand": {
            const brandKit = await bridge.getBrandKit(workspaceId);
            return jsonResponse({ brandKit });
          }
          case "/settings": {
            const settings = await bridge.getSettings(workspaceId);
            return jsonResponse({ settings });
          }
          case "/drafts": {
            const drafts = await bridge.listDrafts(workspaceId);
            return jsonResponse({ drafts });
          }
          case "/composer": {
            const composerState = await bridge.getComposerState(workspaceId);
            return jsonResponse({ composerState });
          }
          case "/video": {
            const data = await bridge.getVideoStudio(workspaceId);
            return jsonResponse(data);
          }
          case "/cost": {
            const data = await bridge.getCostStudio(workspaceId);
            return jsonResponse(data);
          }
          case "/targets": {
            const data = await bridge.getTargetStudio(workspaceId);
            return jsonResponse(data);
          }
          case "/queue": {
            const data = await bridge.getQueueStudio(workspaceId);
            return jsonResponse(data);
          }
          case "/analytics": {
            const data = await bridge.getAnalyticsStudio(workspaceId);
            return jsonResponse(data);
          }
          default:
            return errorResponse("invalid", "API route not found.");
        }
      }

      if (method !== "POST") {
        return errorResponse("invalid", `Method ${method} is not allowed for this route.`);
      }
      const body = parseBody(init);
      if (body === Symbol.for("adfuse-ipc-invalid-json")) {
        return errorResponse("invalid", "Request body must be valid JSON.");
      }
      if (body === Symbol.for("adfuse-ipc-invalid-body") || !isPlainRecord(body)) {
        return errorResponse("invalid", "Request body must be a JSON object.");
      }

      switch (resourcePath) {
        case "/sources": {
          const source = await bridge.saveSource(
            workspaceId,
            body.input as never,
            pick(body, ["sourceId", "expectedRevision", "useSample"]) as never,
          );
          return jsonResponse({ source });
        }
        case "/brand": {
          const brandKit = await bridge.saveBrandKit(
            workspaceId,
            body.input as never,
            pick(body, ["expectedRevision"]) as never,
          );
          return jsonResponse({ brandKit });
        }
        case "/settings": {
          const settings = await bridge.saveSettings(
            workspaceId,
            body.input as never,
            pick(body, ["expectedRevision"]) as never,
          );
          return jsonResponse({ settings });
        }
        case "/reset": {
          const value = await bridge.resetWorkspaceConfig(
            workspaceId,
            pick(body, ["expectedBrandRevision", "expectedSettingsRevision"]) as never,
          );
          return jsonResponse(value);
        }
        case "/drafts": {
          if (body.reapplyBrand === true) {
            const draft = await bridge.reapplyDraftBrand(
              workspaceId,
              pick(body, ["draftId", "expectedRevision"]) as never,
            );
            return jsonResponse({ draft });
          }
          if (body.draftId !== undefined) {
            const draft = await bridge.saveDraft(
              workspaceId,
              body.input as never,
              pick(body, ["draftId", "expectedRevision"]) as never,
            );
            return jsonResponse({ draft });
          }
          const value = await bridge.createDraft(
            workspaceId,
            pick(body, ["sourceId", "name"]) as never,
          );
          return jsonResponse(value);
        }
        case "/composer": {
          const composerState = await bridge.saveComposerState(
            workspaceId,
            body.input as never,
            pick(body, ["expectedRevision"]) as never,
          );
          return jsonResponse({ composerState });
        }
        case "/video": {
          const videoState = await bridge.saveVideoStudioState(
            workspaceId,
            body.input as never,
            pick(body, ["expectedRevision"]) as never,
          );
          return jsonResponse({ videoState });
        }
        case "/video/jobs": {
          const value = await bridge.createVideoJob(
            workspaceId,
            pick(body, [
              "draftId",
              "expectedDraftRevision",
              "expectedBrandRevision",
              "format",
              "channel",
            ]) as never,
          );
          return jsonResponse(value);
        }
        case "/video/artifacts": {
          const value = await bridge.saveVideoArtifact(
            workspaceId,
            pick(body, ["kind", "filename", "mimeType", "bytesBase64"]) as never,
            pick(body, ["jobId", "expectedJobRevision"]) as never,
          );
          return jsonResponse(value);
        }
        case "/cost/estimates": {
          const value = await bridge.createCostEstimate(
            workspaceId,
            pick(body, [
              "jobId",
              "expectedJobRevision",
              "expectedDraftRevision",
              "expectedBrandRevision",
            ]) as never,
          );
          return jsonResponse(value);
        }
        case "/cost/approvals": {
          const value = await bridge.approveCostEstimate(
            workspaceId,
            pick(body, [
              "estimateId",
              "expectedRevision",
              "executionMode",
              "confirmedTotalKrw",
            ]) as never,
          );
          return jsonResponse(value);
        }
        case "/cost/consumptions": {
          const value = await bridge.consumeCostApproval(
            workspaceId,
            pick(body, ["approvalId", "expectedRevision", "executionMode"]) as never,
          );
          return jsonResponse(value);
        }
        case "/cost/releases": {
          const value = await bridge.releaseCostApproval(
            workspaceId,
            pick(body, ["approvalId", "expectedRevision", "disposition"]) as never,
          );
          return jsonResponse(value);
        }
        case "/targets": {
          if (body.targetId !== undefined) {
            const value = await bridge.saveTarget(
              workspaceId,
              pick(body, ["targetId", "expectedRevision", "input"]) as never,
            );
            return jsonResponse(value);
          }
          const value = await bridge.createTarget(
            workspaceId,
            pick(body, [
              "jobId",
              "expectedJobRevision",
              "expectedDraftRevision",
              "expectedBrandRevision",
              "input",
            ]) as never,
          );
          return jsonResponse(value);
        }
        case "/targets/approvals": {
          const value = await bridge.approveTarget(
            workspaceId,
            pick(body, ["targetId", "expectedRevision", "confirmedBindingSha256"]) as never,
          );
          return jsonResponse(value);
        }
        case "/targets/revocations": {
          const value = await bridge.revokeTarget(
            workspaceId,
            pick(body, ["targetId", "expectedRevision"]) as never,
          );
          return jsonResponse(value);
        }
        case "/queue/claims": {
          const value = await bridge.claimPublishTarget(
            workspaceId,
            pick(body, [
              "targetId",
              "expectedRevision",
              "confirmedBindingSha256",
              "idempotencyKey",
              "simulatedOutcome",
            ]) as never,
          );
          return jsonResponse(value);
        }
        case "/queue/retries": {
          const value = await bridge.retryPublishAttempt(
            workspaceId,
            pick(body, [
              "attemptId",
              "expectedAttemptRevision",
              "idempotencyKey",
              "simulatedOutcome",
            ]) as never,
          );
          return jsonResponse(value);
        }
        case "/queue/reconciliations": {
          const value = await bridge.reconcilePublishAttempt(
            workspaceId,
            pick(body, [
              "attemptId",
              "expectedAttemptRevision",
              "idempotencyKey",
              "resolvedOutcome",
            ]) as never,
          );
          return jsonResponse(value);
        }
        default:
          return errorResponse("invalid", "API route not found.");
      }
    } catch (error) {
      const ipcError = normalizeIpcError(error);
      if (ipcError !== null) {
        return errorResponse(ipcError.code, ipcError.message, ipcError.issues);
      }
      throw error;
    }
  }) as typeof fetch;
}

export interface DesktopStudioClientOptions {
  readonly documentBase?: string;
  readonly getAuthEpoch?: () => number;
  readonly onUnauthorized?: (requestEpoch?: number) => void;
}

export function createDesktopStudioClient(
  bridge: StudioPreloadBridge,
  options: DesktopStudioClientOptions = {},
): StudioClient {
  if (!isDesktopBridge(bridge)) {
    throw new Error("Desktop Studio preload bridge is unavailable.");
  }
  const providedBase = options.documentBase;
  const documentBase =
    providedBase !== undefined && /^https?:\/\//i.test(providedBase)
      ? providedBase
      : SYNTHETIC_DESKTOP_DOCUMENT_BASE;
  const clientOptions: StudioClientOptions = {
    fetch: createIpcFetch(bridge),
    apiBase: "./api/",
    documentBase,
    ...(options.getAuthEpoch === undefined ? {} : { getAuthEpoch: options.getAuthEpoch }),
    ...(options.onUnauthorized === undefined ? {} : { onUnauthorized: options.onUnauthorized }),
  };
  return createStudioClient(clientOptions);
}
