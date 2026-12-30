import {
  type BrandKit,
  type BrandKitInput,
  brandPresetFor,
  type ChannelConnections,
  type DeliveryFormat,
  isBrandPresetId,
  isBrandTone,
  isDeliveryFormat,
  isHexColor,
  isIncrementableRevision,
  isMediaAssetKind,
  isPositiveSafeRevision,
  isScheduleSlotMinutes,
  isSourceProvenance,
  isWorkspaceId,
  type MediaAsset,
  type MediaAssetKind,
  type ResetWorkspaceConfigRequest,
  type SaveBrandKitRequest,
  type SaveSourceOptions,
  type SaveSourceRequest,
  type SaveWorkspaceSettingsRequest,
  SOURCE_KINDS,
  type Source,
  type SourceInput,
  type SourceKind,
  type StudioApiError,
  type StudioErrorCode,
  type WorkspaceSettings,
  type WorkspaceSettingsInput,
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
  getBrandKit(workspaceId: string): Promise<BrandKit>;
  saveBrandKit(
    workspaceId: string,
    input: BrandKitInput,
    options: { readonly expectedRevision: number },
  ): Promise<BrandKit>;
  getSettings(workspaceId: string): Promise<WorkspaceSettings>;
  saveSettings(
    workspaceId: string,
    input: WorkspaceSettingsInput,
    options: { readonly expectedRevision: number },
  ): Promise<WorkspaceSettings>;
  resetWorkspaceConfig(
    workspaceId: string,
    options: { readonly expectedBrandRevision: number; readonly expectedSettingsRevision: number },
  ): Promise<{ readonly brandKit: BrandKit; readonly settings: WorkspaceSettings }>;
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
  if (!isPositiveSafeRevision(revision)) return null;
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

function hasControlCharacter(value: string): boolean {
  return Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127;
  });
}

function isCanonicalMediaText(value: unknown, maxLength: number): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= maxLength &&
    value.trim() === value &&
    !hasControlCharacter(value)
  );
}

function isSafeLocalFilename(value: string): boolean {
  return value !== "." && value !== ".." && !value.startsWith(".") && !/[/\\:?#]/.test(value);
}

function parseMediaAsset(value: unknown): MediaAsset | null {
  if (!isRecord(value)) return null;
  if (!isMediaAssetKind(value.kind)) return null;
  if (!isCanonicalMediaText(value.label, 60)) return null;
  if (!isCanonicalMediaText(value.filename, 120) || !isSafeLocalFilename(value.filename)) {
    return null;
  }
  return {
    kind: value.kind as MediaAssetKind,
    label: value.label,
    filename: value.filename,
  };
}

function parseBrandKit(value: unknown): BrandKit | null {
  if (!isRecord(value)) return null;
  const {
    workspaceId,
    preset,
    name,
    accent,
    ink,
    paper,
    tone,
    mediaAssets,
    revision,
    createdAt,
    updatedAt,
  } = value;
  if (!isWorkspaceId(workspaceId)) return null;
  if (!isBrandPresetId(preset)) return null;
  if (typeof name !== "string" || name.length === 0) return null;
  if (!isHexColor(accent) || !isHexColor(ink) || !isHexColor(paper)) return null;
  if (!isBrandTone(tone)) return null;
  if (!Array.isArray(mediaAssets) || mediaAssets.length > 8) return null;
  const parsedAssets: MediaAsset[] = [];
  const seenFilenames = new Set<string>();
  for (const candidate of mediaAssets) {
    const asset = parseMediaAsset(candidate);
    if (asset === null) return null;
    const filenameKey = asset.filename.toLowerCase();
    if (seenFilenames.has(filenameKey)) return null;
    seenFilenames.add(filenameKey);
    parsedAssets.push(asset);
  }
  if (!isPositiveSafeRevision(revision)) return null;
  if (typeof createdAt !== "string" || typeof updatedAt !== "string") return null;
  if (preset !== brandPresetFor(accent, ink, paper, tone)) return null;
  return {
    workspaceId,
    preset,
    name,
    accent,
    ink,
    paper,
    tone,
    mediaAssets: parsedAssets,
    revision,
    createdAt,
    updatedAt,
  };
}

function parseConnections(value: unknown): ChannelConnections | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.youtube !== "boolean" ||
    typeof value.instagram !== "boolean" ||
    typeof value.tiktok !== "boolean"
  ) {
    return null;
  }
  return { youtube: value.youtube, instagram: value.instagram, tiktok: value.tiktok };
}

function parseWorkspaceSettings(value: unknown): WorkspaceSettings | null {
  if (!isRecord(value)) return null;
  const {
    workspaceId,
    defaultFormats,
    scheduleTimezone,
    scheduleSlotMinutes,
    connections,
    monthlyBudgetKrw,
    externalHosting,
    revision,
    createdAt,
    updatedAt,
  } = value;
  if (!isWorkspaceId(workspaceId)) return null;
  if (!Array.isArray(defaultFormats) || defaultFormats.length === 0) return null;
  const parsedFormats: DeliveryFormat[] = [];
  for (const candidate of defaultFormats) {
    if (!isDeliveryFormat(candidate)) return null;
    parsedFormats.push(candidate);
  }
  if (new Set(parsedFormats).size !== parsedFormats.length) return null;
  if (scheduleTimezone !== "Asia/Seoul") return null;
  if (!isScheduleSlotMinutes(scheduleSlotMinutes)) return null;
  const parsedConnections = parseConnections(connections);
  if (parsedConnections === null) return null;
  if (
    typeof monthlyBudgetKrw !== "number" ||
    !Number.isInteger(monthlyBudgetKrw) ||
    monthlyBudgetKrw < 0 ||
    monthlyBudgetKrw > 1_000_000_000
  ) {
    return null;
  }
  if (externalHosting !== false) return null;
  if (!isPositiveSafeRevision(revision)) return null;
  if (typeof createdAt !== "string" || typeof updatedAt !== "string") return null;
  return {
    workspaceId,
    defaultFormats: parsedFormats,
    scheduleTimezone,
    scheduleSlotMinutes,
    connections: parsedConnections,
    monthlyBudgetKrw,
    externalHosting: false,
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
      throw new StudioClientError("conflict", "Revision conflict.");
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

  function workspaceResourceUrl(
    workspaceId: string,
    resource: "sources" | "brand" | "settings" | "reset",
  ): URL {
    return new URL(`workspaces/${encodeURIComponent(workspaceId)}/${resource}`, baseUrl);
  }

  return {
    async listSources(workspaceId) {
      const payload = await requestJson(
        options.fetch,
        workspaceResourceUrl(workspaceId, "sources"),
        {
          method: "GET",
          headers: { Accept: "application/json" },
          credentials: "same-origin",
        },
      );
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
      const payload = await requestJson(
        options.fetch,
        workspaceResourceUrl(workspaceId, "sources"),
        {
          method: "POST",
          headers: { Accept: "application/json", "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify(request),
        },
      );
      if (!isRecord(payload)) throw unexpectedResponse();
      const source = parseSource(payload.source);
      if (source === null || source.workspaceId !== workspaceId) throw unexpectedResponse();
      const editedSourceId = saveOptions?.sourceId;
      const expectedRevision = saveOptions?.expectedRevision;
      if (editedSourceId !== undefined || expectedRevision !== undefined) {
        if (
          editedSourceId === undefined ||
          expectedRevision === undefined ||
          !isIncrementableRevision(expectedRevision) ||
          source.id !== editedSourceId ||
          source.revision !== expectedRevision + 1
        ) {
          throw unexpectedResponse();
        }
      }
      return source;
    },

    async getBrandKit(workspaceId) {
      const payload = await requestJson(options.fetch, workspaceResourceUrl(workspaceId, "brand"), {
        method: "GET",
        headers: { Accept: "application/json" },
        credentials: "same-origin",
      });
      if (!isRecord(payload)) throw unexpectedResponse();
      const brandKit = parseBrandKit(payload.brandKit);
      if (brandKit === null || brandKit.workspaceId !== workspaceId) throw unexpectedResponse();
      return brandKit;
    },

    async saveBrandKit(workspaceId, input, saveOptions) {
      const request: SaveBrandKitRequest = {
        expectedRevision: saveOptions.expectedRevision,
        input,
      };
      const payload = await requestJson(options.fetch, workspaceResourceUrl(workspaceId, "brand"), {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(request),
      });
      if (!isRecord(payload)) throw unexpectedResponse();
      const brandKit = parseBrandKit(payload.brandKit);
      if (
        brandKit === null ||
        brandKit.workspaceId !== workspaceId ||
        !isIncrementableRevision(saveOptions.expectedRevision) ||
        brandKit.revision !== saveOptions.expectedRevision + 1
      ) {
        throw unexpectedResponse();
      }
      return brandKit;
    },

    async getSettings(workspaceId) {
      const payload = await requestJson(
        options.fetch,
        workspaceResourceUrl(workspaceId, "settings"),
        {
          method: "GET",
          headers: { Accept: "application/json" },
          credentials: "same-origin",
        },
      );
      if (!isRecord(payload)) throw unexpectedResponse();
      const settings = parseWorkspaceSettings(payload.settings);
      if (settings === null || settings.workspaceId !== workspaceId) throw unexpectedResponse();
      return settings;
    },

    async saveSettings(workspaceId, input, saveOptions) {
      const request: SaveWorkspaceSettingsRequest = {
        expectedRevision: saveOptions.expectedRevision,
        input,
      };
      const payload = await requestJson(
        options.fetch,
        workspaceResourceUrl(workspaceId, "settings"),
        {
          method: "POST",
          headers: { Accept: "application/json", "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify(request),
        },
      );
      if (!isRecord(payload)) throw unexpectedResponse();
      const settings = parseWorkspaceSettings(payload.settings);
      if (
        settings === null ||
        settings.workspaceId !== workspaceId ||
        !isIncrementableRevision(saveOptions.expectedRevision) ||
        settings.revision !== saveOptions.expectedRevision + 1
      ) {
        throw unexpectedResponse();
      }
      return settings;
    },

    async resetWorkspaceConfig(workspaceId, resetOptions) {
      const request: ResetWorkspaceConfigRequest = {
        expectedBrandRevision: resetOptions.expectedBrandRevision,
        expectedSettingsRevision: resetOptions.expectedSettingsRevision,
      };
      const payload = await requestJson(options.fetch, workspaceResourceUrl(workspaceId, "reset"), {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(request),
      });
      if (!isRecord(payload)) throw unexpectedResponse();
      const brandKit = parseBrandKit(payload.brandKit);
      const settings = parseWorkspaceSettings(payload.settings);
      if (
        brandKit === null ||
        settings === null ||
        brandKit.workspaceId !== workspaceId ||
        settings.workspaceId !== workspaceId ||
        !isIncrementableRevision(resetOptions.expectedBrandRevision) ||
        !isIncrementableRevision(resetOptions.expectedSettingsRevision) ||
        brandKit.revision !== resetOptions.expectedBrandRevision + 1 ||
        settings.revision !== resetOptions.expectedSettingsRevision + 1
      ) {
        throw unexpectedResponse();
      }
      return { brandKit, settings };
    },
  };
}
