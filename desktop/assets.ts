import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { extname, resolve, sep } from "node:path";

export const DESKTOP_ASSET_ORIGIN = "adfuse://app" as const;
export const MAX_DESKTOP_ASSET_BYTES = 32 * 1024 * 1024;

const ASSET_CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

export type DesktopAssetResult =
  | {
      readonly ok: true;
      readonly filePath: string;
      readonly contentType: string;
      readonly bytes: Uint8Array;
    }
  | { readonly ok: false; readonly status: 403 | 404 | 405; readonly message: string };

function reject(status: 403 | 404, message: string): DesktopAssetResult {
  return { ok: false, status, message };
}

function resolveRelativePath(staticDir: string, decodedPath: string): string | null {
  if (decodedPath.includes("\0") || decodedPath.includes("\\")) return null;
  for (const character of decodedPath) {
    const code = character.charCodeAt(0);
    if (code < 32 || code === 127) return null;
  }
  const segments = decodedPath.split("/").filter((segment) => segment.length > 0);
  if (segments.length === 0) segments.push("index.html");
  for (const segment of segments) {
    if (segment === "." || segment === "..") return null;
    if (segment.startsWith(".")) return null;
    if (segment.includes("%")) return null;
  }
  const root = resolve(staticDir);
  const target = resolve(root, segments.join("/"));
  if (target !== root && !target.startsWith(`${root}${sep}`)) return null;
  if (!existsSync(root)) return null;
  return target;
}

export function resolveLocalAsset(staticDir: string, requestPath: string): DesktopAssetResult {
  if (
    requestPath.includes("\\") ||
    requestPath.includes("\0") ||
    requestPath.includes("?") ||
    requestPath.includes("#")
  ) {
    return reject(403, "Asset path is not allowed.");
  }
  const lowered = requestPath.toLowerCase();
  if (
    lowered.includes("%2e") ||
    lowered.includes("%2f") ||
    lowered.includes("%5c") ||
    lowered.includes("%00")
  ) {
    return reject(403, "Asset path is not allowed.");
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(requestPath);
  } catch {
    return reject(403, "Asset path is not valid URL encoding.");
  }
  if (decoded.includes("\\") || decoded.includes("\0")) {
    return reject(403, "Asset path is not allowed.");
  }
  const segments = decoded.split("/");
  if (segments.some((segment) => segment === "." || segment === "..")) {
    return reject(403, "Asset path traversal is not allowed.");
  }
  const target = resolveRelativePath(staticDir, decoded);
  if (target === null) return reject(403, "Asset path is not allowed.");
  if (!existsSync(target)) return reject(404, "Asset was not found.");
  let stats: ReturnType<typeof statSync>;
  try {
    stats = statSync(target);
  } catch {
    return reject(404, "Asset was not found.");
  }
  if (!stats.isFile()) return reject(403, "Asset path must resolve to a file.");
  if (stats.size > MAX_DESKTOP_ASSET_BYTES) return reject(403, "Asset is too large.");
  const contentType = ASSET_CONTENT_TYPES[extname(target).toLowerCase()];
  if (contentType === undefined) return reject(403, "Asset type is not allowed.");
  let realRoot: string;
  let realTarget: string;
  try {
    realRoot = realpathSync(resolve(staticDir));
    realTarget = realpathSync(target);
  } catch {
    return reject(404, "Asset was not found.");
  }
  if (realTarget !== realRoot && !realTarget.startsWith(`${realRoot}${sep}`)) {
    return reject(403, "Asset path escapes the static directory.");
  }
  try {
    const bytes = readFileSync(realTarget);
    return { ok: true, filePath: realTarget, contentType, bytes };
  } catch {
    return reject(404, "Asset was not found.");
  }
}

export interface DesktopAssetRequest {
  readonly method: string;
  readonly url: string;
}

export function createDesktopAssetProtocolHandler(options: {
  readonly staticDir: string;
}): (request: DesktopAssetRequest) => DesktopAssetResult {
  const staticDir = options.staticDir;
  if (typeof staticDir !== "string" || staticDir.length === 0) {
    throw new Error("Desktop asset handler requires a static directory.");
  }
  const root = resolve(staticDir);
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    throw new Error("Desktop asset handler static directory does not exist.");
  }
  return (request: DesktopAssetRequest): DesktopAssetResult => {
    const method = (request.method ?? "").toUpperCase();
    if (method !== "GET" && method !== "HEAD") {
      return { ok: false, status: 405, message: "Method is not allowed." };
    }
    if (typeof request.url !== "string" || request.url.length === 0) {
      return reject(403, "Asset URL is not allowed.");
    }
    if (request.url.includes("\\") || request.url.includes("\0")) {
      return reject(403, "Asset URL is not allowed.");
    }
    let parsed: URL;
    try {
      parsed = new URL(request.url);
    } catch {
      return reject(403, "Asset URL is not allowed.");
    }
    if (
      parsed.protocol !== "adfuse:" ||
      parsed.hostname !== "app" ||
      parsed.username.length > 0 ||
      parsed.password.length > 0 ||
      parsed.port.length > 0 ||
      parsed.search.length > 0 ||
      parsed.hash.length > 0
    ) {
      return reject(403, "Only the adfuse://app local asset protocol is allowed.");
    }
    const prefixMatch = /^adfuse:\/\/app(\/[^?#]*)?$/i.exec(request.url);
    if (prefixMatch === null) {
      return reject(403, "Asset URL is not allowed.");
    }
    const rawPath = prefixMatch[1] ?? "/";
    return resolveLocalAsset(root, rawPath);
  };
}
