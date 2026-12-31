import type { StudioPreloadBridge } from "../../../desktop/preload.ts";
import { isPlainRecord, isStudioErrorCode } from "../../../src/desktop-contract.ts";
import type { StudioErrorCode } from "../../../src/studio.ts";
import { type AuthClient, createAuthClient } from "../auth/auth-client.ts";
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

function parseBody(init: RequestInit | undefined): unknown {
  if (init?.body === undefined || init.body === null) return {};
  if (typeof init.body !== "string") return Symbol.for("adfuse-auth-invalid-body");
  try {
    return JSON.parse(init.body) as unknown;
  } catch {
    return Symbol.for("adfuse-auth-invalid-json");
  }
}

function createAuthIpcFetch(bridge: StudioPreloadBridge): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const rawUrl =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? "GET").toUpperCase();
    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch {
      return errorResponse("invalid", "Auth API route is not valid.");
    }
    const routeMatch = /^(?:\/studio)?\/api\/(.+?)\/?$/.exec(url.pathname);
    if (routeMatch === null) return errorResponse("invalid", "Auth API route not found.");
    const route = routeMatch[1] ?? "";

    try {
      if (method === "GET" && route === "auth/status") {
        return jsonResponse(await bridge.getStatus());
      }
      if (method === "GET" && route === "admin/settings") {
        return jsonResponse(await bridge.getAdminSettings());
      }
      if (method !== "POST") {
        return errorResponse("invalid", `Method ${method} is not allowed for this route.`);
      }
      const body = parseBody(init);
      if (body === Symbol.for("adfuse-auth-invalid-json")) {
        return errorResponse("invalid", "Request body must be valid JSON.");
      }
      if (body === Symbol.for("adfuse-auth-invalid-body") || !isPlainRecord(body)) {
        return errorResponse("invalid", "Request body must be a JSON object.");
      }
      if (route === "auth/register" || route === "auth/login") {
        if (typeof body.email !== "string" || typeof body.password !== "string") {
          return errorResponse("invalid", "Request body must contain email and password.");
        }
        const result =
          route === "auth/register"
            ? await bridge.register(body.email, body.password)
            : await bridge.login(body.email, body.password);
        return jsonResponse(result);
      }
      if (route === "auth/logout") {
        await bridge.logout();
        return jsonResponse({ ok: true });
      }
      if (route === "admin/settings") {
        if (typeof body.allowSignup !== "boolean") {
          return errorResponse("invalid", "allowSignup must be a boolean.");
        }
        return jsonResponse(await bridge.updateAdminSettings(body.allowSignup));
      }
      return errorResponse("invalid", "Auth API route not found.");
    } catch (error) {
      const ipcError = normalizeIpcError(error);
      if (ipcError !== null) {
        return errorResponse(ipcError.code, ipcError.message, ipcError.issues);
      }
      throw error;
    }
  }) as typeof fetch;
}

export interface DesktopAuthClientOptions {
  readonly documentBase?: string;
}

export function createDesktopAuthClient(
  bridge: StudioPreloadBridge,
  options: DesktopAuthClientOptions = {},
): AuthClient {
  if (!isDesktopBridge(bridge)) {
    throw new Error("Desktop Studio preload bridge is unavailable.");
  }
  const providedBase = options.documentBase;
  const documentBase =
    providedBase !== undefined && /^https?:\/\//i.test(providedBase)
      ? providedBase
      : SYNTHETIC_DESKTOP_DOCUMENT_BASE;
  return createAuthClient({
    fetch: createAuthIpcFetch(bridge),
    apiBase: "./api/",
    documentBase,
  });
}
