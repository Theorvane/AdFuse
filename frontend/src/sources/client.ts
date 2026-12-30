import {
  isSourceProvenance,
  isWorkspaceId,
  type SaveSourceOptions,
  type SaveSourceRequest,
  SOURCE_KINDS,
  type Source,
  type SourceInput,
  type SourceKind,
  type StudioApiError,
  type StudioErrorCode,
} from "../../../src/studio.ts";

export class StudioClientError extends Error {
  readonly code: StudioErrorCode;
  readonly issues?: readonly string[];

  constructor(code: StudioErrorCode, message: string, issues?: readonly string[]) {
    super(message);
    this.name = "StudioClientError";
    this.code = code;
    if (issues !== undefined) this.issues = issues;
  }
}

export interface StudioClient {
  listSources(workspaceId: string): Promise<Source[]>;
  saveSource(workspaceId: string, input: SourceInput, options?: SaveSourceOptions): Promise<Source>;
}

export interface StudioClientOptions {
  readonly fetch: typeof fetch;
  readonly apiBase?: string | undefined;
  readonly documentBase: string;
}

function normalizeApiBase(configuredBase: string | undefined, documentBase: string): URL {
  const baseText = (configuredBase ?? "./api/").trim();
  if (baseText.length === 0) throw new Error("Studio API base must not be empty.");
  if (
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(baseText) ||
    baseText.startsWith("//") ||
    baseText.includes("\\")
  ) {
    throw new Error("Studio API base must be a same-origin relative path.");
  }

  let documentUrl: URL;
  try {
    documentUrl = new URL(documentBase);
  } catch {
    throw new Error("Document base URL is invalid.");
  }
  if (documentUrl.protocol !== "http:" && documentUrl.protocol !== "https:") {
    throw new Error("Studio API base requires an http(s) document base.");
  }

  const resolved = new URL(baseText, documentUrl);
  if (
    resolved.origin !== documentUrl.origin ||
    resolved.username.length > 0 ||
    resolved.password.length > 0
  ) {
    throw new Error("Studio API base must stay on the same origin.");
  }
  if (resolved.search.length > 0 || resolved.hash.length > 0) {
    throw new Error("Studio API base must not include a query or hash.");
  }
  if (!resolved.pathname.endsWith("/")) {
    resolved.pathname = `${resolved.pathname}/`;
  }
  return resolved;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseSource(value: unknown): Source | null {
  if (!isRecord(value)) return null;
  const { id, workspaceId, kind, url, title, content, provenance, revision, createdAt, updatedAt } =
    value;
  if (typeof id !== "string" || id.length === 0) return null;
  if (!isWorkspaceId(workspaceId)) return null;
  if (typeof kind !== "string" || !(SOURCE_KINDS as readonly string[]).includes(kind)) return null;
  if (url !== null && typeof url !== "string") return null;
  if (title !== null && typeof title !== "string") return null;
  if (typeof content !== "string" || content.length === 0) return null;
  if (!isSourceProvenance(provenance)) return null;
  if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 1) return null;
  if (typeof createdAt !== "string" || typeof updatedAt !== "string") return null;
  return {
    id,
    workspaceId,
    kind: kind as SourceKind,
    url,
    title,
    content,
    provenance,
    revision,
    createdAt,
    updatedAt,
  };
}

function parseApiError(value: unknown): StudioApiError | null {
  if (!isRecord(value) || !isRecord(value.error)) return null;
  const { code, message, issues } = value.error;
  if (code !== "invalid" && code !== "conflict" && code !== "unavailable") return null;
  if (typeof message !== "string" || message.length === 0) return null;
  if (
    issues !== undefined &&
    (!Array.isArray(issues) || !issues.every((issue) => typeof issue === "string"))
  ) {
    return null;
  }
  return issues === undefined ? { code, message } : { code, message, issues };
}

function unexpectedResponse(): StudioClientError {
  return new StudioClientError("unavailable", "Unexpected response from the local Studio service.");
}

async function requestJson(fetchFn: typeof fetch, url: URL, init: RequestInit): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchFn(url.toString(), init);
  } catch {
    throw new StudioClientError("unavailable", "Unable to reach the local Studio service.");
  }

  let payload: unknown;
  let parsed = false;
  try {
    const text = await response.text();
    if (text.length > 0) {
      payload = JSON.parse(text) as unknown;
      parsed = true;
    }
  } catch {
    parsed = false;
  }

  if (!response.ok) {
    const apiError = parsed ? parseApiError(payload) : null;
    if (apiError !== null) {
      throw new StudioClientError(apiError.code, apiError.message, apiError.issues);
    }
    if (response.status === 409) {
      throw new StudioClientError("conflict", "Source revision conflict.");
    }
    if (response.status >= 400 && response.status < 500) {
      throw new StudioClientError("invalid", "Local Studio service rejected the request.");
    }
    throw new StudioClientError("unavailable", "Local Studio service request failed.");
  }
  if (!parsed) throw unexpectedResponse();
  return payload;
}

export function createStudioClient(options: StudioClientOptions): StudioClient {
  const baseUrl = normalizeApiBase(options.apiBase, options.documentBase);

  function sourcesUrl(workspaceId: string): URL {
    return new URL(`workspaces/${encodeURIComponent(workspaceId)}/sources`, baseUrl);
  }

  return {
    async listSources(workspaceId) {
      const payload = await requestJson(options.fetch, sourcesUrl(workspaceId), {
        method: "GET",
        headers: { Accept: "application/json" },
        credentials: "same-origin",
      });
      if (!isRecord(payload) || !Array.isArray(payload.sources)) throw unexpectedResponse();
      const sources: Source[] = [];
      for (const candidate of payload.sources) {
        const source = parseSource(candidate);
        if (source === null || source.workspaceId !== workspaceId) throw unexpectedResponse();
        sources.push(source);
      }
      return sources;
    },

    async saveSource(workspaceId, input, saveOptions) {
      const request: SaveSourceRequest = {
        input,
        ...(saveOptions?.sourceId === undefined ? {} : { sourceId: saveOptions.sourceId }),
        ...(saveOptions?.expectedRevision === undefined
          ? {}
          : { expectedRevision: saveOptions.expectedRevision }),
        ...(saveOptions?.useSample === undefined ? {} : { useSample: saveOptions.useSample }),
      };
      const payload = await requestJson(options.fetch, sourcesUrl(workspaceId), {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(request),
      });
      if (!isRecord(payload)) throw unexpectedResponse();
      const source = parseSource(payload.source);
      if (source === null || source.workspaceId !== workspaceId) throw unexpectedResponse();
      const editedSourceId = saveOptions?.sourceId;
      const expectedRevision = saveOptions?.expectedRevision;
      if (editedSourceId !== undefined || expectedRevision !== undefined) {
        if (
          editedSourceId === undefined ||
          expectedRevision === undefined ||
          !Number.isInteger(expectedRevision) ||
          source.id !== editedSourceId ||
          source.revision !== expectedRevision + 1
        ) {
          throw unexpectedResponse();
        }
      }
      return source;
    },
  };
}
