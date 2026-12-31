import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, resolve, sep } from "node:path";
import {
  type BrandKitResponse,
  type ComposerStateResponse,
  type CostApprovalActionResponse,
  type CostEstimateResponse,
  type CostStudioData,
  type CreateStoryboardDraftResponse,
  type CreateVideoRenderJobResponse,
  isLoopbackHostname,
  type ListSourcesResponse,
  type ListStoryboardDraftsResponse,
  type QueueMutationResponse,
  type QueueStudioData,
  type ResetWorkspaceConfigResponse,
  type SaveSourceResponse,
  type SaveVideoArtifactResponse,
  type StoryboardDraftResponse,
  type StudioApiError,
  type StudioErrorCode,
  type StudioErrorResponse,
  type TargetMutationResponse,
  type TargetStudioResponse,
  type VideoStudioResponse,
  type VideoStudioStateResponse,
  type WorkspaceSettingsResponse,
} from "../src/studio.ts";
import { type AuthFailure, type AuthService, SESSION_COOKIE_NAME, SESSION_TTL_MS } from "./auth.ts";
import type { ServiceFailure, StudioService } from "./studio-service.ts";

export const MAX_STUDIO_BODY_BYTES = 1024 * 1024;
export const MAX_STUDIO_VIDEO_BODY_BYTES = 8 * 1024 * 1024;

export interface StudioHttpServerOptions {
  readonly service: StudioService;
  readonly authService: AuthService;
  readonly staticDir?: string;
}

export interface StudioHttpServer {
  listen(port?: number): Promise<{ readonly port: number; readonly origin: string }>;
  close(): Promise<void>;
}

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

function sendJson(
  res: ServerResponse,
  status: number,
  payload: unknown,
  extraHeaders?: Record<string, string>,
): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(body),
    "Content-Type": "application/json; charset=utf-8",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    ...extraHeaders,
  });
  res.end(body);
}

function readSessionToken(req: IncomingMessage): string | null {
  const header = req.headers.cookie;
  if (typeof header !== "string" || header.length === 0) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const name = part.slice(0, eq).trim();
    if (name !== SESSION_COOKIE_NAME) continue;
    const rawValue = part.slice(eq + 1).trim();
    if (rawValue.length === 0) return null;
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return null;
    }
  }
  return null;
}

function sessionCookieHeader(token: string): string {
  const maxAgeSeconds = Math.floor(SESSION_TTL_MS / 1000);
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSeconds}`;
}

function clearSessionCookieHeader(): string {
  return `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
}

function httpStatusForCode(code: StudioErrorCode): number {
  switch (code) {
    case "conflict":
      return 409;
    case "unauthorized":
      return 401;
    case "forbidden":
      return 403;
    case "unavailable":
      return 503;
    default:
      return 400;
  }
}

function sendError(
  res: ServerResponse,
  status: number,
  code: StudioErrorCode,
  message: string,
  issues?: readonly string[],
): void {
  const error: StudioApiError =
    issues === undefined ? { code, message } : { code, message, issues };
  const payload: StudioErrorResponse = { error };
  sendJson(res, status, payload);
}

interface ParsedHost {
  readonly host: string;
  readonly hostname: string;
}

function parseHostHeader(hostHeader: string): ParsedHost | null {
  try {
    const parsed = new URL(`http://${hostHeader}`);
    if (
      parsed.username.length > 0 ||
      parsed.password.length > 0 ||
      parsed.pathname !== "/" ||
      parsed.search.length > 0 ||
      parsed.hash.length > 0
    ) {
      return null;
    }
    return { host: parsed.host.toLowerCase(), hostname: parsed.hostname };
  } catch {
    return null;
  }
}

function checkRequestBoundary(req: IncomingMessage): string | null {
  const hostHeader = req.headers.host;
  if (typeof hostHeader !== "string") return "Host header is required.";
  const host = parseHostHeader(hostHeader);
  if (host === null || !isLoopbackHostname(host.hostname)) {
    return "Host must be a loopback address.";
  }

  const method = (req.method ?? "GET").toUpperCase();
  const isWrite = method !== "GET" && method !== "HEAD";
  const originHeader = req.headers.origin;
  if (originHeader === undefined) {
    return isWrite ? "Origin header is required for writes." : null;
  }
  if (typeof originHeader !== "string") return "Origin header is invalid.";

  let origin: URL;
  try {
    origin = new URL(originHeader);
  } catch {
    return "Origin header is invalid.";
  }
  if (
    originHeader === "null" ||
    (origin.protocol !== "http:" && origin.protocol !== "https:") ||
    origin.username.length > 0 ||
    origin.password.length > 0 ||
    origin.pathname !== "/" ||
    origin.search.length > 0 ||
    origin.hash.length > 0 ||
    !isLoopbackHostname(origin.hostname) ||
    origin.host.toLowerCase() !== host.host
  ) {
    return "Only same-origin loopback requests are allowed.";
  }
  return null;
}

type BodyReadResult =
  | { readonly ok: true; readonly body: unknown }
  | { readonly ok: false; readonly status: number; readonly message: string };

async function readJsonBody(
  req: IncomingMessage,
  maxBytes: number = MAX_STUDIO_BODY_BYTES,
): Promise<BodyReadResult> {
  const contentType = req.headers["content-type"];
  const mediaType =
    typeof contentType === "string" ? (contentType.split(";")[0]?.trim().toLowerCase() ?? "") : "";
  if (mediaType !== "application/json") {
    req.resume();
    return { ok: false, status: 415, message: "Content-Type must be application/json." };
  }

  const contentLengthHeader = req.headers["content-length"];
  if (contentLengthHeader !== undefined) {
    const declared = Number(contentLengthHeader);
    if (!Number.isInteger(declared) || declared < 0) {
      req.resume();
      return { ok: false, status: 400, message: "Content-Length header is invalid." };
    }
    if (declared > maxBytes) {
      req.resume();
      return { ok: false, status: 413, message: "Request body is too large." };
    }
  }

  return await new Promise<BodyReadResult>((resolvePromise) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let tooLarge = false;
    req.on("data", (chunk: Buffer) => {
      if (tooLarge) return;
      total += chunk.length;
      if (total > maxBytes) {
        tooLarge = true;
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (tooLarge) {
        resolvePromise({ ok: false, status: 413, message: "Request body is too large." });
        return;
      }
      const raw = Buffer.concat(chunks).toString("utf8");
      if (raw.trim().length === 0) {
        resolvePromise({ ok: false, status: 400, message: "Request body must not be empty." });
        return;
      }
      try {
        resolvePromise({ ok: true, body: JSON.parse(raw) as unknown });
      } catch {
        resolvePromise({ ok: false, status: 400, message: "Request body must be valid JSON." });
      }
    });
    req.on("error", () => {
      resolvePromise({ ok: false, status: 400, message: "Request body could not be read." });
    });
  });
}

function toApiPath(pathname: string): string | null {
  const withoutStudio =
    pathname === "/studio" || pathname.startsWith("/studio/")
      ? pathname.slice("/studio".length)
      : pathname;
  if (withoutStudio === "/api" || withoutStudio.startsWith("/api/")) {
    return withoutStudio;
  }
  return null;
}

function sendServiceFailure(res: ServerResponse, failure: ServiceFailure | AuthFailure): void {
  sendError(res, httpStatusForCode(failure.code), failure.code, failure.message, failure.issues);
}

async function handleAuthApiRequest(
  req: IncomingMessage,
  res: ServerResponse,
  method: string,
  apiPath: string,
  authService: AuthService,
): Promise<boolean> {
  if (apiPath === "/api/auth/status" || apiPath === "/api/auth/status/") {
    if (method !== "GET") {
      res.setHeader("Allow", "GET");
      sendError(res, 405, "invalid", `Method ${method} is not allowed for this route.`);
      return true;
    }
    const status = authService.getStatus(readSessionToken(req));
    sendJson(res, 200, status);
    return true;
  }

  if (apiPath === "/api/auth/register" || apiPath === "/api/auth/register/") {
    if (method !== "POST") {
      res.setHeader("Allow", "POST");
      sendError(res, 405, "invalid", `Method ${method} is not allowed for this route.`);
      return true;
    }
    const bodyResult = await readJsonBody(req);
    if (!bodyResult.ok) {
      sendError(res, bodyResult.status, "invalid", bodyResult.message);
      return true;
    }
    const result = authService.register(bodyResult.body);
    if (!result.ok) {
      sendServiceFailure(res, result);
      return true;
    }
    sendJson(res, 201, result.response, { "Set-Cookie": sessionCookieHeader(result.token) });
    return true;
  }

  if (apiPath === "/api/auth/login" || apiPath === "/api/auth/login/") {
    if (method !== "POST") {
      res.setHeader("Allow", "POST");
      sendError(res, 405, "invalid", `Method ${method} is not allowed for this route.`);
      return true;
    }
    const bodyResult = await readJsonBody(req);
    if (!bodyResult.ok) {
      sendError(res, bodyResult.status, "invalid", bodyResult.message);
      return true;
    }
    const result = authService.login(bodyResult.body);
    if (!result.ok) {
      sendServiceFailure(res, result);
      return true;
    }
    sendJson(res, 200, result.response, { "Set-Cookie": sessionCookieHeader(result.token) });
    return true;
  }

  if (apiPath === "/api/auth/logout" || apiPath === "/api/auth/logout/") {
    if (method !== "POST") {
      res.setHeader("Allow", "POST");
      sendError(res, 405, "invalid", `Method ${method} is not allowed for this route.`);
      return true;
    }
    authService.logout(readSessionToken(req));
    sendJson(res, 200, { ok: true }, { "Set-Cookie": clearSessionCookieHeader() });
    return true;
  }

  if (apiPath === "/api/admin/settings" || apiPath === "/api/admin/settings/") {
    const actor = authService.authenticate(readSessionToken(req));
    if (method === "GET") {
      const result = authService.getAdminSettings(actor);
      if (!result.ok) {
        sendServiceFailure(res, result);
        return true;
      }
      sendJson(res, 200, result.response);
      return true;
    }
    if (method === "POST") {
      const bodyResult = await readJsonBody(req);
      if (!bodyResult.ok) {
        sendError(res, bodyResult.status, "invalid", bodyResult.message);
        return true;
      }
      const result = authService.updateAdminSettings(actor, bodyResult.body);
      if (!result.ok) {
        sendServiceFailure(res, result);
        return true;
      }
      sendJson(res, 200, result.response);
      return true;
    }
    res.setHeader("Allow", "GET, POST");
    sendError(res, 405, "invalid", `Method ${method} is not allowed for this route.`);
    return true;
  }

  return false;
}

function sendArtifactBytes(
  res: ServerResponse,
  contentType: string,
  filename: string,
  bytes: Uint8Array,
): void {
  res.writeHead(200, {
    "Cache-Control": "no-store",
    "Content-Disposition": `inline; filename="${filename}"`,
    "Content-Length": bytes.byteLength,
    "Content-Type": contentType,
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
}

async function handleApiRequest(
  req: IncomingMessage,
  res: ServerResponse,
  method: string,
  apiPath: string,
  service: StudioService,
  authService: AuthService,
): Promise<void> {
  if (await handleAuthApiRequest(req, res, method, apiPath, authService)) {
    return;
  }

  const artifactContentMatch =
    /^\/api\/workspaces\/([^/]+)\/video\/artifacts\/([^/]+)\/content\/?$/.exec(apiPath);
  if (artifactContentMatch !== null) {
    const actor = authService.authenticate(readSessionToken(req));
    if (actor === null) {
      sendError(res, 401, "unauthorized", "로그인이 필요합니다.");
      return;
    }
    let workspaceId: string;
    let artifactId: string;
    try {
      workspaceId = decodeURIComponent(artifactContentMatch[1] ?? "");
      artifactId = decodeURIComponent(artifactContentMatch[2] ?? "");
    } catch {
      sendError(res, 400, "invalid", "Workspace or artifact identifier is not valid URL encoding.");
      return;
    }
    if (method !== "GET") {
      res.setHeader("Allow", "GET");
      sendError(res, 405, "invalid", `Method ${method} is not allowed for this route.`);
      return;
    }
    const result = service.getVideoArtifactContent(workspaceId, artifactId);
    if (!result.ok) {
      sendServiceFailure(res, result);
      return;
    }
    sendArtifactBytes(res, result.artifact.mimeType, result.artifact.filename, result.bytes);
    return;
  }

  const match =
    /^\/api\/workspaces\/([^/]+)\/(sources|brand|settings|reset|drafts|composer|video(?:\/jobs|\/artifacts)?|cost(?:\/estimates|\/approvals|\/consumptions|\/releases)?|targets(?:\/approvals|\/revocations)?|queue(?:\/claims|\/retries|\/reconciliations)?|analytics)\/?$/.exec(
      apiPath,
    );
  if (match === null) {
    sendError(res, 404, "invalid", "API route not found.");
    return;
  }

  const actor = authService.authenticate(readSessionToken(req));
  if (actor === null) {
    sendError(res, 401, "unauthorized", "로그인이 필요합니다.");
    return;
  }

  let workspaceId: string;
  try {
    workspaceId = decodeURIComponent(match[1] ?? "");
  } catch {
    sendError(res, 400, "invalid", "Workspace identifier is not valid URL encoding.");
    return;
  }
  const resource = match[2];

  if (resource === "sources") {
    if (method === "GET") {
      const result = service.listSources(workspaceId);
      if (!result.ok) {
        sendError(res, 400, result.code, result.message);
        return;
      }
      const payload: ListSourcesResponse = { sources: result.sources };
      sendJson(res, 200, payload);
      return;
    }
    if (method === "POST") {
      const bodyResult = await readJsonBody(req);
      if (!bodyResult.ok) {
        sendError(res, bodyResult.status, "invalid", bodyResult.message);
        return;
      }
      const result = service.saveSource(workspaceId, bodyResult.body);
      if (!result.ok) {
        sendServiceFailure(res, result);
        return;
      }
      const payload: SaveSourceResponse = { source: result.source };
      sendJson(res, result.created ? 201 : 200, payload);
      return;
    }
    res.setHeader("Allow", "GET, POST");
    sendError(res, 405, "invalid", `Method ${method} is not allowed for this route.`);
    return;
  }

  if (resource === "brand") {
    if (method === "GET") {
      const result = service.getBrandKit(workspaceId);
      if (!result.ok) {
        sendServiceFailure(res, result);
        return;
      }
      const payload: BrandKitResponse = { brandKit: result.brandKit };
      sendJson(res, 200, payload);
      return;
    }
    if (method === "POST") {
      const bodyResult = await readJsonBody(req);
      if (!bodyResult.ok) {
        sendError(res, bodyResult.status, "invalid", bodyResult.message);
        return;
      }
      const result = service.saveBrandKit(workspaceId, bodyResult.body);
      if (!result.ok) {
        sendServiceFailure(res, result);
        return;
      }
      const payload: BrandKitResponse = { brandKit: result.brandKit };
      sendJson(res, 200, payload);
      return;
    }
    res.setHeader("Allow", "GET, POST");
    sendError(res, 405, "invalid", `Method ${method} is not allowed for this route.`);
    return;
  }

  if (resource === "settings") {
    if (method === "GET") {
      const result = service.getSettings(workspaceId);
      if (!result.ok) {
        sendServiceFailure(res, result);
        return;
      }
      const payload: WorkspaceSettingsResponse = { settings: result.settings };
      sendJson(res, 200, payload);
      return;
    }
    if (method === "POST") {
      const bodyResult = await readJsonBody(req);
      if (!bodyResult.ok) {
        sendError(res, bodyResult.status, "invalid", bodyResult.message);
        return;
      }
      const result = service.saveSettings(workspaceId, bodyResult.body);
      if (!result.ok) {
        sendServiceFailure(res, result);
        return;
      }
      const payload: WorkspaceSettingsResponse = { settings: result.settings };
      sendJson(res, 200, payload);
      return;
    }
    res.setHeader("Allow", "GET, POST");
    sendError(res, 405, "invalid", `Method ${method} is not allowed for this route.`);
    return;
  }

  if (resource === "drafts") {
    if (method === "GET") {
      const result = service.listDrafts(workspaceId);
      if (!result.ok) {
        sendServiceFailure(res, result);
        return;
      }
      const payload: ListStoryboardDraftsResponse = { drafts: result.drafts };
      sendJson(res, 200, payload);
      return;
    }
    if (method === "POST") {
      const bodyResult = await readJsonBody(req);
      if (!bodyResult.ok) {
        sendError(res, bodyResult.status, "invalid", bodyResult.message);
        return;
      }
      const result = service.saveDraft(workspaceId, bodyResult.body);
      if (!result.ok) {
        sendServiceFailure(res, result);
        return;
      }
      if (result.created && result.composerState !== undefined) {
        const payload: CreateStoryboardDraftResponse = {
          draft: result.draft,
          composerState: result.composerState,
        };
        sendJson(res, 201, payload);
        return;
      }
      const payload: StoryboardDraftResponse = { draft: result.draft };
      sendJson(res, 200, payload);
      return;
    }
    res.setHeader("Allow", "GET, POST");
    sendError(res, 405, "invalid", `Method ${method} is not allowed for this route.`);
    return;
  }

  if (resource === "composer") {
    if (method === "GET") {
      const result = service.getComposerState(workspaceId);
      if (!result.ok) {
        sendServiceFailure(res, result);
        return;
      }
      const payload: ComposerStateResponse = { composerState: result.composerState };
      sendJson(res, 200, payload);
      return;
    }
    if (method === "POST") {
      const bodyResult = await readJsonBody(req);
      if (!bodyResult.ok) {
        sendError(res, bodyResult.status, "invalid", bodyResult.message);
        return;
      }
      const result = service.saveComposerState(workspaceId, bodyResult.body);
      if (!result.ok) {
        sendServiceFailure(res, result);
        return;
      }
      const payload: ComposerStateResponse = { composerState: result.composerState };
      sendJson(res, 200, payload);
      return;
    }
    res.setHeader("Allow", "GET, POST");
    sendError(res, 405, "invalid", `Method ${method} is not allowed for this route.`);
    return;
  }

  if (resource === "video") {
    if (method === "GET") {
      const result = service.getVideoStudio(workspaceId);
      if (!result.ok) {
        sendServiceFailure(res, result);
        return;
      }
      const payload: VideoStudioResponse = {
        videoState: result.videoState,
        jobs: result.jobs,
        artifacts: result.artifacts,
      };
      sendJson(res, 200, payload);
      return;
    }
    if (method === "POST") {
      const bodyResult = await readJsonBody(req);
      if (!bodyResult.ok) {
        sendError(res, bodyResult.status, "invalid", bodyResult.message);
        return;
      }
      const result = service.saveVideoStudioState(workspaceId, bodyResult.body);
      if (!result.ok) {
        sendServiceFailure(res, result);
        return;
      }
      const payload: VideoStudioStateResponse = { videoState: result.videoState };
      sendJson(res, 200, payload);
      return;
    }
    res.setHeader("Allow", "GET, POST");
    sendError(res, 405, "invalid", `Method ${method} is not allowed for this route.`);
    return;
  }

  if (resource === "video/jobs") {
    if (method !== "POST") {
      res.setHeader("Allow", "POST");
      sendError(res, 405, "invalid", `Method ${method} is not allowed for this route.`);
      return;
    }
    const bodyResult = await readJsonBody(req);
    if (!bodyResult.ok) {
      sendError(res, bodyResult.status, "invalid", bodyResult.message);
      return;
    }
    const result = service.createVideoJob(workspaceId, bodyResult.body);
    if (!result.ok) {
      sendServiceFailure(res, result);
      return;
    }
    const payload: CreateVideoRenderJobResponse = {
      job: result.job,
      videoState: result.videoState,
    };
    sendJson(res, 201, payload);
    return;
  }

  if (resource === "video/artifacts") {
    if (method !== "POST") {
      res.setHeader("Allow", "POST");
      sendError(res, 405, "invalid", `Method ${method} is not allowed for this route.`);
      return;
    }
    const bodyResult = await readJsonBody(req, MAX_STUDIO_VIDEO_BODY_BYTES);
    if (!bodyResult.ok) {
      sendError(res, bodyResult.status, "invalid", bodyResult.message);
      return;
    }
    const result = service.saveVideoArtifact(workspaceId, bodyResult.body);
    if (!result.ok) {
      sendServiceFailure(res, result);
      return;
    }
    const payload: SaveVideoArtifactResponse = {
      artifact: result.artifact,
      job: result.job,
    };
    sendJson(res, 200, payload);
    return;
  }

  if (resource === "cost") {
    if (method === "GET") {
      const result = service.getCostStudio(workspaceId);
      if (!result.ok) {
        sendServiceFailure(res, result);
        return;
      }
      const payload: CostStudioData = {
        estimates: result.estimates,
        approvals: result.approvals,
        ledger: result.ledger,
        budget: result.budget,
      };
      sendJson(res, 200, payload);
      return;
    }
    res.setHeader("Allow", "GET");
    sendError(res, 405, "invalid", `Method ${method} is not allowed for this route.`);
    return;
  }

  if (resource === "cost/estimates") {
    if (method !== "POST") {
      res.setHeader("Allow", "POST");
      sendError(res, 405, "invalid", `Method ${method} is not allowed for this route.`);
      return;
    }
    const bodyResult = await readJsonBody(req);
    if (!bodyResult.ok) {
      sendError(res, bodyResult.status, "invalid", bodyResult.message);
      return;
    }
    const result = service.createCostEstimate(workspaceId, bodyResult.body);
    if (!result.ok) {
      sendServiceFailure(res, result);
      return;
    }
    const payload: CostEstimateResponse = {
      estimate: result.estimate,
      estimates: result.estimates,
      approvals: result.approvals,
      ledger: result.ledger,
      budget: result.budget,
    };
    sendJson(res, 201, payload);
    return;
  }

  if (resource === "cost/approvals") {
    if (method !== "POST") {
      res.setHeader("Allow", "POST");
      sendError(res, 405, "invalid", `Method ${method} is not allowed for this route.`);
      return;
    }
    const bodyResult = await readJsonBody(req);
    if (!bodyResult.ok) {
      sendError(res, bodyResult.status, "invalid", bodyResult.message);
      return;
    }
    const result = service.approveCostEstimate(workspaceId, bodyResult.body);
    if (!result.ok) {
      sendServiceFailure(res, result);
      return;
    }
    const payload: CostApprovalActionResponse = {
      estimate: result.estimate,
      approval: result.approval,
      ledgerEntry: result.ledgerEntry,
      estimates: result.estimates,
      approvals: result.approvals,
      ledger: result.ledger,
      budget: result.budget,
    };
    sendJson(res, 200, payload);
    return;
  }

  if (resource === "cost/consumptions") {
    if (method !== "POST") {
      res.setHeader("Allow", "POST");
      sendError(res, 405, "invalid", `Method ${method} is not allowed for this route.`);
      return;
    }
    const bodyResult = await readJsonBody(req);
    if (!bodyResult.ok) {
      sendError(res, bodyResult.status, "invalid", bodyResult.message);
      return;
    }
    const result = service.consumeCostApproval(workspaceId, bodyResult.body);
    if (!result.ok) {
      sendServiceFailure(res, result);
      return;
    }
    const payload: CostApprovalActionResponse = {
      estimate: result.estimate,
      approval: result.approval,
      ledgerEntry: result.ledgerEntry,
      estimates: result.estimates,
      approvals: result.approvals,
      ledger: result.ledger,
      budget: result.budget,
    };
    sendJson(res, 200, payload);
    return;
  }

  if (resource === "cost/releases") {
    if (method !== "POST") {
      res.setHeader("Allow", "POST");
      sendError(res, 405, "invalid", `Method ${method} is not allowed for this route.`);
      return;
    }
    const bodyResult = await readJsonBody(req);
    if (!bodyResult.ok) {
      sendError(res, bodyResult.status, "invalid", bodyResult.message);
      return;
    }
    const result = service.releaseCostApproval(workspaceId, bodyResult.body);
    if (!result.ok) {
      sendServiceFailure(res, result);
      return;
    }
    const payload: CostApprovalActionResponse = {
      estimate: result.estimate,
      approval: result.approval,
      ledgerEntry: result.ledgerEntry,
      estimates: result.estimates,
      approvals: result.approvals,
      ledger: result.ledger,
      budget: result.budget,
    };
    sendJson(res, 200, payload);
    return;
  }

  if (resource === "targets") {
    if (method === "GET") {
      const result = service.getTargetStudio(workspaceId);
      if (!result.ok) {
        sendServiceFailure(res, result);
        return;
      }
      const payload: TargetStudioResponse = {
        targets: result.targets,
        approvals: result.approvals,
      };
      sendJson(res, 200, payload);
      return;
    }
    if (method === "POST") {
      const bodyResult = await readJsonBody(req);
      if (!bodyResult.ok) {
        sendError(res, bodyResult.status, "invalid", bodyResult.message);
        return;
      }
      const body =
        typeof bodyResult.body === "object" &&
        bodyResult.body !== null &&
        !Array.isArray(bodyResult.body)
          ? (bodyResult.body as Record<string, unknown>)
          : null;
      const isEdit = body !== null && body.targetId !== undefined;
      let result: ReturnType<StudioService["createTarget"]>;
      try {
        result = isEdit
          ? service.saveTarget(workspaceId, bodyResult.body)
          : service.createTarget(workspaceId, bodyResult.body);
      } catch {
        sendError(
          res,
          409,
          "conflict",
          "Target operation conflicted with concurrent or damaged workspace state. Reload and try again.",
        );
        return;
      }
      if (!result.ok) {
        sendServiceFailure(res, result);
        return;
      }
      const payload: TargetMutationResponse = {
        target: result.target,
        approval: result.approval,
        targets: result.targets,
        approvals: result.approvals,
      };
      sendJson(res, isEdit ? 200 : 201, payload);
      return;
    }
    res.setHeader("Allow", "GET, POST");
    sendError(res, 405, "invalid", `Method ${method} is not allowed for this route.`);
    return;
  }

  if (resource === "targets/approvals") {
    if (method !== "POST") {
      res.setHeader("Allow", "POST");
      sendError(res, 405, "invalid", `Method ${method} is not allowed for this route.`);
      return;
    }
    const bodyResult = await readJsonBody(req);
    if (!bodyResult.ok) {
      sendError(res, bodyResult.status, "invalid", bodyResult.message);
      return;
    }
    let result: ReturnType<StudioService["approveTarget"]>;
    try {
      result = service.approveTarget(workspaceId, bodyResult.body);
    } catch {
      sendError(
        res,
        409,
        "conflict",
        "Target approval conflicted with concurrent or damaged workspace state. Reload and try again.",
      );
      return;
    }
    if (!result.ok) {
      sendServiceFailure(res, result);
      return;
    }
    const payload: TargetMutationResponse = {
      target: result.target,
      approval: result.approval,
      targets: result.targets,
      approvals: result.approvals,
    };
    sendJson(res, 200, payload);
    return;
  }

  if (resource === "targets/revocations") {
    if (method !== "POST") {
      res.setHeader("Allow", "POST");
      sendError(res, 405, "invalid", `Method ${method} is not allowed for this route.`);
      return;
    }
    const bodyResult = await readJsonBody(req);
    if (!bodyResult.ok) {
      sendError(res, bodyResult.status, "invalid", bodyResult.message);
      return;
    }
    let result: ReturnType<StudioService["revokeTarget"]>;
    try {
      result = service.revokeTarget(workspaceId, bodyResult.body);
    } catch {
      sendError(
        res,
        409,
        "conflict",
        "Target revocation conflicted with concurrent or damaged workspace state. Reload and try again.",
      );
      return;
    }
    if (!result.ok) {
      sendServiceFailure(res, result);
      return;
    }
    const payload: TargetMutationResponse = {
      target: result.target,
      approval: result.approval,
      targets: result.targets,
      approvals: result.approvals,
    };
    sendJson(res, 200, payload);
    return;
  }

  if (resource === "queue" || resource === "analytics") {
    if (method !== "GET") {
      res.setHeader("Allow", "GET");
      sendError(res, 405, "invalid", `Method ${method} is not allowed for this route.`);
      return;
    }
    const result =
      resource === "queue"
        ? service.getQueueStudio(workspaceId)
        : service.getAnalyticsStudio(workspaceId);
    if (!result.ok) {
      sendServiceFailure(res, result);
      return;
    }
    const payload: QueueStudioData = {
      attempts: result.attempts,
      receipts: result.receipts,
      events: result.events,
      analytics: result.analytics,
    };
    sendJson(res, 200, payload);
    return;
  }

  if (
    resource === "queue/claims" ||
    resource === "queue/retries" ||
    resource === "queue/reconciliations"
  ) {
    if (method !== "POST") {
      res.setHeader("Allow", "POST");
      sendError(res, 405, "invalid", `Method ${method} is not allowed for this route.`);
      return;
    }
    const bodyResult = await readJsonBody(req);
    if (!bodyResult.ok) {
      sendError(res, bodyResult.status, "invalid", bodyResult.message);
      return;
    }
    let result: ReturnType<StudioService["claimPublishTarget"]>;
    try {
      if (resource === "queue/claims") {
        result = service.claimPublishTarget(workspaceId, bodyResult.body);
      } else if (resource === "queue/retries") {
        result = service.retryPublishAttempt(workspaceId, bodyResult.body);
      } else {
        result = service.reconcilePublishAttempt(workspaceId, bodyResult.body);
      }
    } catch {
      sendError(
        res,
        409,
        "conflict",
        "Publish queue operation conflicted with concurrent or damaged workspace state. Reload and try again.",
      );
      return;
    }
    if (!result.ok) {
      sendServiceFailure(res, result);
      return;
    }
    const payload: QueueMutationResponse = {
      applied: result.applied,
      attempt: result.attempt,
      receipt: result.receipt,
      attempts: result.attempts,
      receipts: result.receipts,
      events: result.events,
      analytics: result.analytics,
    };
    const status = resource === "queue/reconciliations" ? 200 : result.applied ? 201 : 200;
    sendJson(res, status, payload);
    return;
  }

  if (method === "POST") {
    const bodyResult = await readJsonBody(req);
    if (!bodyResult.ok) {
      sendError(res, bodyResult.status, "invalid", bodyResult.message);
      return;
    }
    const result = service.resetWorkspaceConfig(workspaceId, bodyResult.body);
    if (!result.ok) {
      sendServiceFailure(res, result);
      return;
    }
    const payload: ResetWorkspaceConfigResponse = {
      brandKit: result.brandKit,
      settings: result.settings,
    };
    sendJson(res, 200, payload);
    return;
  }
  res.setHeader("Allow", "POST");
  sendError(res, 405, "invalid", `Method ${method} is not allowed for this route.`);
}

function sendStaticFile(
  res: ServerResponse,
  staticDir: string,
  pathname: string,
  method: string,
  search: string,
): void {
  if (method !== "GET" && method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    sendError(res, 405, "invalid", `Method ${method} is not allowed for this route.`);
    return;
  }
  if (pathname === "/studio") {
    res.writeHead(308, { Location: `/studio/${search}` });
    res.end();
    return;
  }

  let staticPath = pathname;
  if (staticPath.startsWith("/studio/")) {
    staticPath = staticPath.slice("/studio".length);
  }
  if (staticPath === "/" || staticPath === "") staticPath = "/index.html";

  let decoded: string;
  try {
    decoded = decodeURIComponent(staticPath);
  } catch {
    sendError(res, 400, "invalid", "Request path is not valid URL encoding.");
    return;
  }
  if (decoded.includes("\0")) {
    sendError(res, 400, "invalid", "Request path is invalid.");
    return;
  }

  const root = resolve(staticDir);
  const candidate = resolve(root, decoded.replace(/^\/+/, ""));
  if (candidate !== root && !candidate.startsWith(`${root}${sep}`)) {
    sendError(res, 404, "invalid", "Not found.");
    return;
  }
  if (!existsSync(candidate) || !statSync(candidate).isFile()) {
    sendError(res, 404, "invalid", "Not found.");
    return;
  }

  const file = readFileSync(candidate);
  const contentType = CONTENT_TYPES[extname(candidate).toLowerCase()] ?? "application/octet-stream";
  res.writeHead(200, {
    "Cache-Control": candidate.endsWith("index.html")
      ? "no-cache"
      : "public, max-age=31536000, immutable",
    "Content-Length": file.byteLength,
    "Content-Type": contentType,
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
  });
  if (method === "HEAD") res.end();
  else res.end(file);
}

async function handleRequest(
  req: IncomingMessage,
  res: ServerResponse,
  service: StudioService,
  authService: AuthService,
  staticDir: string | undefined,
): Promise<void> {
  const boundaryFailure = checkRequestBoundary(req);
  if (boundaryFailure !== null) {
    sendError(res, 403, "invalid", boundaryFailure);
    return;
  }

  let requestUrl: URL;
  try {
    requestUrl = new URL(req.url ?? "/", "http://127.0.0.1");
  } catch {
    sendError(res, 400, "invalid", "Request URL is invalid.");
    return;
  }
  const method = (req.method ?? "GET").toUpperCase();
  const apiPath = toApiPath(requestUrl.pathname);
  if (apiPath !== null) {
    await handleApiRequest(req, res, method, apiPath, service, authService);
    return;
  }
  if (staticDir !== undefined) {
    sendStaticFile(res, staticDir, requestUrl.pathname, method, requestUrl.search);
    return;
  }
  sendError(res, 404, "invalid", "Not found.");
}

export function createStudioHttpServer(options: StudioHttpServerOptions): StudioHttpServer {
  const server = createServer((req, res) => {
    void handleRequest(req, res, options.service, options.authService, options.staticDir).catch(
      () => {
        if (!res.headersSent) {
          sendError(res, 503, "unavailable", "Local Studio service is unavailable.");
        } else if (!res.writableEnded) {
          res.end();
        }
      },
    );
  });

  return {
    async listen(port = 0) {
      await new Promise<void>((resolvePromise, reject) => {
        const onError = (error: Error) => reject(error);
        server.once("error", onError);
        server.listen(port, "127.0.0.1", () => {
          server.off("error", onError);
          resolvePromise();
        });
      });
      const address = server.address();
      if (typeof address !== "object" || address === null) {
        throw new Error("Studio server did not expose a TCP address");
      }
      return { port: address.port, origin: `http://127.0.0.1:${address.port}` };
    },
    async close() {
      await new Promise<void>((resolvePromise, reject) => {
        server.close((error) => (error ? reject(error) : resolvePromise()));
        server.closeIdleConnections();
      });
    },
  };
}
