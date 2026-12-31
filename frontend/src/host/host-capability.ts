import type { StudioPreloadBridge } from "../../../desktop/preload.ts";
import {
  DESKTOP_BRIDGE_GLOBAL,
  DESKTOP_BRIDGE_METHOD_SET,
  DESKTOP_BRIDGE_METHODS,
  DESKTOP_OFFLINE_POLICY,
} from "../../../src/desktop-contract.ts";

export type HostMode = "browser" | "desktop";
export type HostTransport = "http" | "ipc";

export interface HostCapability {
  readonly mode: HostMode;
  readonly transport: HostTransport;
  readonly label: string;
  readonly shortLabel: string;
  readonly details: string;
  readonly offlinePolicy: typeof DESKTOP_OFFLINE_POLICY;
}

export const BROWSER_HOST_CAPABILITY: HostCapability = Object.freeze({
  mode: "browser",
  transport: "http",
  label: "브라우저 · 로컬 HTTP",
  shortLabel: "로컬 HTTP",
  details:
    "브라우저 HTTP 전송으로 로컬 루프백 Studio 서비스에 연결됩니다. 외부 호스팅·외부 전송·유료 호출은 꺼져 있습니다.",
  offlinePolicy: DESKTOP_OFFLINE_POLICY,
});

export const DESKTOP_HOST_CAPABILITY: HostCapability = Object.freeze({
  mode: "desktop",
  transport: "ipc",
  label: "데스크톱 · 로컬 IPC",
  shortLabel: "로컬 IPC",
  details:
    "preload IPC 브리지로 로컬 SQLite 호스트에 연결됩니다. 외부 호스팅·외부 전송·유료 호출은 꺼져 있습니다.",
  offlinePolicy: DESKTOP_OFFLINE_POLICY,
});

function isObjectCandidate(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isDesktopBridge(value: unknown): value is StudioPreloadBridge {
  try {
    if (!isObjectCandidate(value)) return false;
    const keys = Object.keys(value);
    if (keys.length !== DESKTOP_BRIDGE_METHODS.length) return false;
    for (const key of keys) {
      if (!DESKTOP_BRIDGE_METHOD_SET.has(key)) return false;
    }
    for (const method of DESKTOP_BRIDGE_METHODS) {
      if (typeof value[method] !== "function") return false;
    }
    if (keys.some((key) => !DESKTOP_BRIDGE_METHOD_SET.has(key))) return false;
    return true;
  } catch {
    return false;
  }
}

export interface DetectedHost {
  readonly capability: HostCapability;
  readonly bridge: StudioPreloadBridge | null;
}

export function detectDesktopHost(scope: unknown): DetectedHost {
  if (isObjectCandidate(scope)) {
    try {
      const candidate = scope[DESKTOP_BRIDGE_GLOBAL];
      if (isDesktopBridge(candidate)) {
        return { capability: DESKTOP_HOST_CAPABILITY, bridge: candidate };
      }
    } catch {
      // A hardened renderer may throw when reading globals; fall back to browser transport.
    }
  }
  return { capability: BROWSER_HOST_CAPABILITY, bridge: null };
}
