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

export const STUDIO_ERROR_CODES = ["invalid", "conflict", "unavailable"] as const;
export type StudioErrorCode = (typeof STUDIO_ERROR_CODES)[number];

export interface StudioApiError {
  readonly code: StudioErrorCode;
  readonly message: string;
  readonly issues?: readonly string[];
}

export interface StudioErrorResponse {
  readonly error: StudioApiError;
}
