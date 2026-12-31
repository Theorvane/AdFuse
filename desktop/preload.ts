import {
  DESKTOP_BRIDGE_GLOBAL,
  DESKTOP_BRIDGE_METHODS,
  type DesktopIpcFailure,
  desktopOperationForMethod,
  isDesktopIpcResponse,
  isPlainRecord,
  isStudioErrorCode,
  validateJsonPayload,
} from "../src/desktop-contract.ts";
import {
  type AdminSettingsResponse,
  type AnalyticsStudioData,
  type ApproveCostEstimateRequest,
  type AuthSessionResponse,
  type AuthStatusResponse,
  type BrandKit,
  type BrandKitInput,
  type ClaimPublishRequest,
  type ComposerState,
  type ComposerStateInput,
  type ConsumeCostApprovalRequest,
  type CostApprovalActionResponse,
  type CostEstimateResponse,
  type CostStudioData,
  type CreateCostEstimateRequest,
  type CreateStoryboardDraftRequest,
  type CreateStoryboardDraftResponse,
  type CreateTargetRequest,
  type CreateVideoRenderJobRequest,
  type CreateVideoRenderJobResponse,
  isWorkspaceId,
  MAX_VIDEO_ARTIFACT_BYTES,
  type QueueMutationResponse,
  type QueueStudioData,
  type ReconcilePublishRequest,
  type ReleaseCostApprovalRequest,
  type RetryPublishRequest,
  type SaveSourceOptions,
  type SaveTargetRequest,
  type SaveVideoArtifactResponse,
  type Source,
  type SourceInput,
  type StoryboardDraft,
  type StoryboardDraftInput,
  type StudioErrorCode,
  type TargetApprovalRequest,
  type TargetMutationResponse,
  type TargetRevocationRequest,
  type TargetStudioData,
  type VideoArtifactInput,
  type VideoStudioData,
  type VideoStudioState,
  type VideoStudioStateInput,
  type WorkspaceSettings,
  type WorkspaceSettingsInput,
} from "../src/studio.ts";

export interface StudioPreloadBridge {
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
  listDrafts(workspaceId: string): Promise<StoryboardDraft[]>;
  createDraft(
    workspaceId: string,
    input: CreateStoryboardDraftRequest,
  ): Promise<CreateStoryboardDraftResponse>;
  saveDraft(
    workspaceId: string,
    input: StoryboardDraftInput,
    options: { readonly draftId: string; readonly expectedRevision: number },
  ): Promise<StoryboardDraft>;
  reapplyDraftBrand(
    workspaceId: string,
    options: { readonly draftId: string; readonly expectedRevision: number },
  ): Promise<StoryboardDraft>;
  getComposerState(workspaceId: string): Promise<ComposerState>;
  saveComposerState(
    workspaceId: string,
    input: ComposerStateInput,
    options: { readonly expectedRevision: number },
  ): Promise<ComposerState>;
  getVideoStudio(workspaceId: string): Promise<VideoStudioData>;
  saveVideoStudioState(
    workspaceId: string,
    input: VideoStudioStateInput,
    options: { readonly expectedRevision: number },
  ): Promise<VideoStudioState>;
  createVideoJob(
    workspaceId: string,
    input: CreateVideoRenderJobRequest,
  ): Promise<CreateVideoRenderJobResponse>;
  saveVideoArtifact(
    workspaceId: string,
    input: VideoArtifactInput,
    options: { readonly jobId: string; readonly expectedJobRevision: number },
  ): Promise<SaveVideoArtifactResponse>;
  getVideoArtifactContent(
    workspaceId: string,
    artifactId: string,
    expected?: { readonly byteSize: number; readonly sha256: string },
  ): Promise<Uint8Array>;
  getCostStudio(workspaceId: string): Promise<CostStudioData>;
  createCostEstimate(
    workspaceId: string,
    input: CreateCostEstimateRequest,
  ): Promise<CostEstimateResponse>;
  approveCostEstimate(
    workspaceId: string,
    input: ApproveCostEstimateRequest,
  ): Promise<CostApprovalActionResponse>;
  consumeCostApproval(
    workspaceId: string,
    input: ConsumeCostApprovalRequest,
  ): Promise<CostApprovalActionResponse>;
  releaseCostApproval(
    workspaceId: string,
    input: ReleaseCostApprovalRequest,
  ): Promise<CostApprovalActionResponse>;
  getTargetStudio(workspaceId: string): Promise<TargetStudioData>;
  createTarget(workspaceId: string, input: CreateTargetRequest): Promise<TargetMutationResponse>;
  saveTarget(workspaceId: string, input: SaveTargetRequest): Promise<TargetMutationResponse>;
  approveTarget(workspaceId: string, input: TargetApprovalRequest): Promise<TargetMutationResponse>;
  revokeTarget(
    workspaceId: string,
    input: TargetRevocationRequest,
  ): Promise<TargetMutationResponse>;
  getQueueStudio(workspaceId: string): Promise<QueueStudioData>;
  claimPublishTarget(
    workspaceId: string,
    input: ClaimPublishRequest,
  ): Promise<QueueMutationResponse>;
  retryPublishAttempt(
    workspaceId: string,
    input: RetryPublishRequest,
  ): Promise<QueueMutationResponse>;
  reconcilePublishAttempt(
    workspaceId: string,
    input: ReconcilePublishRequest,
  ): Promise<QueueMutationResponse>;
  getAnalyticsStudio(workspaceId: string): Promise<AnalyticsStudioData>;
  getStatus(): Promise<AuthStatusResponse>;
  register(email: string, password: string): Promise<AuthSessionResponse>;
  login(email: string, password: string): Promise<AuthSessionResponse>;
  logout(): Promise<void>;
  getAdminSettings(): Promise<AdminSettingsResponse>;
  updateAdminSettings(allowSignup: boolean): Promise<AdminSettingsResponse>;
}

export interface DesktopIpcRendererLike {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>;
}

export interface DesktopContextBridgeLike {
  exposeInMainWorld(key: string, api: unknown): void;
}

export class DesktopIpcError extends Error {
  readonly code: StudioErrorCode;
  readonly issues?: readonly string[];

  constructor(code: StudioErrorCode, message: string, issues?: readonly string[]) {
    super(message);
    this.name = "DesktopIpcError";
    this.code = code;
    if (issues !== undefined) this.issues = issues;
  }
}

export function isDesktopIpcError(value: unknown): value is DesktopIpcFailure {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    isStudioErrorCode(record.code) &&
    typeof record.message === "string" &&
    record.message.length > 0 &&
    (record.issues === undefined ||
      (Array.isArray(record.issues) && record.issues.every((issue) => typeof issue === "string")))
  );
}

function ipcError(
  code: StudioErrorCode,
  message: string,
  issues?: readonly string[],
): DesktopIpcError {
  return new DesktopIpcError(code, message, issues);
}

function isObjectLike(value: unknown): value is Record<string, unknown> {
  return (typeof value === "object" && value !== null) || typeof value === "function";
}

function expectArgs(method: string, args: readonly unknown[], min: number, max: number): void {
  if (args.length < min || args.length > max) {
    throw ipcError("invalid", `IPC arguments for ${method} are invalid.`);
  }
}

function requireWorkspace(_method: string, args: readonly unknown[]): string {
  const workspaceId = args[0];
  if (!isWorkspaceId(workspaceId)) {
    throw ipcError("invalid", "Workspace is not allowed.");
  }
  return workspaceId;
}

function readEnvelopeField(value: unknown, field: string): unknown {
  if (!isPlainRecord(value) || !Object.hasOwn(value, field)) {
    throw ipcError("unavailable", "Unexpected response from the local Studio service.");
  }
  return value[field];
}

function requirePlainObject(value: unknown, label: string): Record<string, unknown> {
  if (!isPlainRecord(value)) {
    throw ipcError("invalid", `${label} must be a plain object.`);
  }
  return value;
}

function assertKnownKeys(
  record: Record<string, unknown>,
  allowedKeys: readonly string[],
  label: string,
): void {
  if (Object.keys(record).some((key) => !allowedKeys.includes(key))) {
    throw ipcError("invalid", `${label} contains unexpected fields.`);
  }
}

function pickDefined(
  record: Record<string, unknown> | undefined,
  keys: readonly string[],
): Record<string, unknown> {
  const picked: Record<string, unknown> = {};
  if (record === undefined) return picked;
  for (const key of keys) {
    if (Object.hasOwn(record, key) && record[key] !== undefined) {
      picked[key] = record[key];
    }
  }
  return picked;
}

function copyDefined(record: Record<string, unknown>): Record<string, unknown> {
  const copied: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (value !== undefined) copied[key] = value;
  }
  return copied;
}

function expectPlainInput(method: string, args: readonly unknown[]): Record<string, unknown> {
  if (args.length < 2) {
    throw ipcError("invalid", `IPC arguments for ${method} are invalid.`);
  }
  return requirePlainObject(args[1], "IPC input");
}

function expectOptions(
  method: string,
  args: readonly unknown[],
  allowedKeys: readonly string[],
): Record<string, unknown> {
  if (args.length < 3) {
    throw ipcError("invalid", `IPC arguments for ${method} are invalid.`);
  }
  const options = requirePlainObject(args[2], "IPC options");
  assertKnownKeys(options, allowedKeys, "IPC options");
  return pickDefined(options, allowedKeys);
}

function readExpectedContent(
  value: unknown,
): { readonly byteSize: number; readonly sha256: string } | undefined {
  if (value === undefined) return undefined;
  const expected = requirePlainObject(value, "Artifact expectation");
  assertKnownKeys(expected, ["byteSize", "sha256"], "Artifact expectation");
  if (
    typeof expected.byteSize !== "number" ||
    !Number.isSafeInteger(expected.byteSize) ||
    expected.byteSize < 1 ||
    expected.byteSize > MAX_VIDEO_ARTIFACT_BYTES
  ) {
    throw ipcError("invalid", "Artifact expected byte size is invalid.");
  }
  if (typeof expected.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(expected.sha256)) {
    throw ipcError("invalid", "Artifact expected SHA-256 is invalid.");
  }
  return { byteSize: expected.byteSize, sha256: expected.sha256 };
}

export function createStudioPreloadBridge(deps: {
  readonly ipcRenderer: DesktopIpcRendererLike;
}): StudioPreloadBridge {
  if (
    !isPlainRecord(deps) ||
    !isObjectLike(deps.ipcRenderer) ||
    typeof deps.ipcRenderer.invoke !== "function"
  ) {
    throw new Error("Studio preload bridge requires an ipcRenderer invoke transport.");
  }
  const ipcRenderer = deps.ipcRenderer;
  let authToken: string | null = null;

  async function invokeOperation(
    method: string,
    request: Record<string, unknown>,
    payload?: Record<string, unknown>,
  ): Promise<unknown> {
    const operation = desktopOperationForMethod(method);
    if (operation === null) {
      throw ipcError("invalid", "IPC channel is not allowlisted.");
    }
    if (payload !== undefined) {
      const serialized = validateJsonPayload(payload, operation.maxPayloadBytes);
      if (!serialized.ok) throw ipcError("invalid", serialized.message);
    }
    let response: unknown;
    try {
      response = await ipcRenderer.invoke(operation.channel, request);
    } catch {
      throw ipcError("unavailable", "Unable to reach the local desktop host.");
    }
    if (!isDesktopIpcResponse(response)) {
      throw ipcError("unavailable", "Unexpected response from the local Studio service.");
    }
    if (!response.ok) {
      throw ipcError(response.error.code, response.error.message, response.error.issues);
    }
    return response.value;
  }

  async function invokeChannel(
    method: string,
    workspaceId: string,
    payload?: Record<string, unknown>,
  ): Promise<unknown> {
    const request: Record<string, unknown> = {
      ...(authToken === null ? {} : { token: authToken }),
      workspaceId,
      ...(payload === undefined ? {} : { payload }),
    };
    return await invokeOperation(method, request, payload);
  }

  async function invokeAuthChannel(
    method: string,
    payload?: Record<string, unknown>,
  ): Promise<unknown> {
    const operation = desktopOperationForMethod(method);
    if (operation === null || operation.kind !== "auth") {
      throw ipcError("invalid", "IPC channel is not allowlisted.");
    }
    const request: Record<string, unknown> = {
      ...(authToken === null ? {} : { token: authToken }),
      ...(payload === undefined ? {} : { payload }),
    };
    return await invokeOperation(method, request, payload);
  }

  function readAuthSession(value: unknown): {
    readonly response: AuthSessionResponse;
    readonly token: string;
  } {
    if (!isPlainRecord(value)) {
      throw ipcError("unavailable", "Unexpected response from the local Studio service.");
    }
    const keys = Object.keys(value).sort();
    if (
      keys.length !== 4 ||
      keys[0] !== "allowSignup" ||
      keys[1] !== "hasUsers" ||
      keys[2] !== "sessionToken" ||
      keys[3] !== "user" ||
      typeof value.sessionToken !== "string" ||
      value.sessionToken.length === 0 ||
      typeof value.allowSignup !== "boolean" ||
      typeof value.hasUsers !== "boolean" ||
      !isPlainRecord(value.user)
    ) {
      throw ipcError("unavailable", "Unexpected response from the local Studio service.");
    }
    return {
      token: value.sessionToken,
      response: {
        user: value.user as unknown as AuthSessionResponse["user"],
        allowSignup: value.allowSignup,
        hasUsers: value.hasUsers,
      },
    };
  }

  function readObjectValue(value: unknown): Record<string, unknown> {
    if (!isPlainRecord(value)) {
      throw ipcError("unavailable", "Unexpected response from the local Studio service.");
    }
    return value;
  }

  const rawApi = {
    async listSources(...args: unknown[]): Promise<Source[]> {
      expectArgs("listSources", args, 1, 1);
      const workspaceId = requireWorkspace("listSources", args);
      const value = await invokeChannel("listSources", workspaceId);
      const sources = readEnvelopeField(value, "sources");
      if (!Array.isArray(sources)) {
        throw ipcError("unavailable", "Unexpected response from the local Studio service.");
      }
      return sources as Source[];
    },
    async saveSource(...args: unknown[]): Promise<Source> {
      expectArgs("saveSource", args, 2, 3);
      const workspaceId = requireWorkspace("saveSource", args);
      const input = args[1];
      let options: Record<string, unknown> = {};
      if (args.length === 3) {
        const rawOptions = requirePlainObject(args[2], "IPC options");
        assertKnownKeys(rawOptions, ["sourceId", "expectedRevision", "useSample"], "IPC options");
        options = pickDefined(rawOptions, ["sourceId", "expectedRevision", "useSample"]);
      }
      const payload: Record<string, unknown> = { ...options };
      if (input !== undefined) payload.input = input;
      const value = await invokeChannel("saveSource", workspaceId, payload);
      return readEnvelopeField(value, "source") as Source;
    },
    async getBrandKit(...args: unknown[]): Promise<BrandKit> {
      expectArgs("getBrandKit", args, 1, 1);
      const workspaceId = requireWorkspace("getBrandKit", args);
      const value = await invokeChannel("getBrandKit", workspaceId);
      return readEnvelopeField(value, "brandKit") as BrandKit;
    },
    async saveBrandKit(...args: unknown[]): Promise<BrandKit> {
      expectArgs("saveBrandKit", args, 3, 3);
      const workspaceId = requireWorkspace("saveBrandKit", args);
      const input = args[1];
      const options = expectOptions("saveBrandKit", args, ["expectedRevision"]);
      const payload: Record<string, unknown> = { ...options };
      if (input !== undefined) payload.input = input;
      const value = await invokeChannel("saveBrandKit", workspaceId, payload);
      return readEnvelopeField(value, "brandKit") as BrandKit;
    },
    async getSettings(...args: unknown[]): Promise<WorkspaceSettings> {
      expectArgs("getSettings", args, 1, 1);
      const workspaceId = requireWorkspace("getSettings", args);
      const value = await invokeChannel("getSettings", workspaceId);
      return readEnvelopeField(value, "settings") as WorkspaceSettings;
    },
    async saveSettings(...args: unknown[]): Promise<WorkspaceSettings> {
      expectArgs("saveSettings", args, 3, 3);
      const workspaceId = requireWorkspace("saveSettings", args);
      const input = args[1];
      const options = expectOptions("saveSettings", args, ["expectedRevision"]);
      const payload: Record<string, unknown> = { ...options };
      if (input !== undefined) payload.input = input;
      const value = await invokeChannel("saveSettings", workspaceId, payload);
      return readEnvelopeField(value, "settings") as WorkspaceSettings;
    },
    async resetWorkspaceConfig(...args: unknown[]): Promise<{
      readonly brandKit: BrandKit;
      readonly settings: WorkspaceSettings;
    }> {
      expectArgs("resetWorkspaceConfig", args, 2, 2);
      const workspaceId = requireWorkspace("resetWorkspaceConfig", args);
      const options = requirePlainObject(args[1], "IPC options");
      assertKnownKeys(
        options,
        ["expectedBrandRevision", "expectedSettingsRevision"],
        "IPC options",
      );
      const payload = pickDefined(options, ["expectedBrandRevision", "expectedSettingsRevision"]);
      const value = await invokeChannel("resetWorkspaceConfig", workspaceId, payload);
      return {
        brandKit: readEnvelopeField(value, "brandKit") as BrandKit,
        settings: readEnvelopeField(value, "settings") as WorkspaceSettings,
      };
    },
    async listDrafts(...args: unknown[]): Promise<StoryboardDraft[]> {
      expectArgs("listDrafts", args, 1, 1);
      const workspaceId = requireWorkspace("listDrafts", args);
      const value = await invokeChannel("listDrafts", workspaceId);
      const drafts = readEnvelopeField(value, "drafts");
      if (!Array.isArray(drafts)) {
        throw ipcError("unavailable", "Unexpected response from the local Studio service.");
      }
      return drafts as StoryboardDraft[];
    },
    async createDraft(...args: unknown[]): Promise<CreateStoryboardDraftResponse> {
      expectArgs("createDraft", args, 2, 2);
      const workspaceId = requireWorkspace("createDraft", args);
      const payload = copyDefined(expectPlainInput("createDraft", args));
      return (await invokeChannel(
        "createDraft",
        workspaceId,
        payload,
      )) as CreateStoryboardDraftResponse;
    },
    async saveDraft(...args: unknown[]): Promise<StoryboardDraft> {
      expectArgs("saveDraft", args, 3, 3);
      const workspaceId = requireWorkspace("saveDraft", args);
      const input = args[1];
      const options = expectOptions("saveDraft", args, ["draftId", "expectedRevision"]);
      const payload: Record<string, unknown> = { ...options };
      if (input !== undefined) payload.input = input;
      const value = await invokeChannel("saveDraft", workspaceId, payload);
      return readEnvelopeField(value, "draft") as StoryboardDraft;
    },
    async reapplyDraftBrand(...args: unknown[]): Promise<StoryboardDraft> {
      expectArgs("reapplyDraftBrand", args, 2, 2);
      const workspaceId = requireWorkspace("reapplyDraftBrand", args);
      const options = requirePlainObject(args[1], "IPC options");
      assertKnownKeys(options, ["draftId", "expectedRevision"], "IPC options");
      const payload: Record<string, unknown> = {
        ...pickDefined(options, ["draftId", "expectedRevision"]),
        reapplyBrand: true,
      };
      const value = await invokeChannel("reapplyDraftBrand", workspaceId, payload);
      return readEnvelopeField(value, "draft") as StoryboardDraft;
    },
    async getComposerState(...args: unknown[]): Promise<ComposerState> {
      expectArgs("getComposerState", args, 1, 1);
      const workspaceId = requireWorkspace("getComposerState", args);
      const value = await invokeChannel("getComposerState", workspaceId);
      return readEnvelopeField(value, "composerState") as ComposerState;
    },
    async saveComposerState(...args: unknown[]): Promise<ComposerState> {
      expectArgs("saveComposerState", args, 3, 3);
      const workspaceId = requireWorkspace("saveComposerState", args);
      const input = args[1];
      const options = expectOptions("saveComposerState", args, ["expectedRevision"]);
      const payload: Record<string, unknown> = { ...options };
      if (input !== undefined) payload.input = input;
      const value = await invokeChannel("saveComposerState", workspaceId, payload);
      return readEnvelopeField(value, "composerState") as ComposerState;
    },
    async getVideoStudio(...args: unknown[]): Promise<VideoStudioData> {
      expectArgs("getVideoStudio", args, 1, 1);
      const workspaceId = requireWorkspace("getVideoStudio", args);
      return (await invokeChannel("getVideoStudio", workspaceId)) as VideoStudioData;
    },
    async saveVideoStudioState(...args: unknown[]): Promise<VideoStudioState> {
      expectArgs("saveVideoStudioState", args, 3, 3);
      const workspaceId = requireWorkspace("saveVideoStudioState", args);
      const input = args[1];
      const options = expectOptions("saveVideoStudioState", args, ["expectedRevision"]);
      const payload: Record<string, unknown> = { ...options };
      if (input !== undefined) payload.input = input;
      const value = await invokeChannel("saveVideoStudioState", workspaceId, payload);
      return readEnvelopeField(value, "videoState") as VideoStudioState;
    },
    async createVideoJob(...args: unknown[]): Promise<CreateVideoRenderJobResponse> {
      expectArgs("createVideoJob", args, 2, 2);
      const workspaceId = requireWorkspace("createVideoJob", args);
      const payload = copyDefined(expectPlainInput("createVideoJob", args));
      return (await invokeChannel(
        "createVideoJob",
        workspaceId,
        payload,
      )) as CreateVideoRenderJobResponse;
    },
    async saveVideoArtifact(...args: unknown[]): Promise<SaveVideoArtifactResponse> {
      expectArgs("saveVideoArtifact", args, 3, 3);
      const workspaceId = requireWorkspace("saveVideoArtifact", args);
      const input = expectPlainInput("saveVideoArtifact", args);
      assertKnownKeys(input, ["kind", "filename", "mimeType", "bytesBase64"], "IPC input");
      const options = expectOptions("saveVideoArtifact", args, ["jobId", "expectedJobRevision"]);
      const payload: Record<string, unknown> = { ...options };
      for (const key of ["kind", "filename", "mimeType", "bytesBase64"]) {
        if (Object.hasOwn(input, key) && input[key] !== undefined) payload[key] = input[key];
      }
      return (await invokeChannel(
        "saveVideoArtifact",
        workspaceId,
        payload,
      )) as SaveVideoArtifactResponse;
    },
    async getVideoArtifactContent(...args: unknown[]): Promise<Uint8Array> {
      expectArgs("getVideoArtifactContent", args, 2, 3);
      const workspaceId = requireWorkspace("getVideoArtifactContent", args);
      const artifactId = args[1];
      if (typeof artifactId !== "string") {
        throw ipcError("invalid", "Video artifact id must be a string.");
      }
      const expected = readExpectedContent(args[2]);
      const payload: Record<string, unknown> = { artifactId };
      if (expected !== undefined) payload.expected = expected;
      const value = await invokeChannel("getVideoArtifactContent", workspaceId, payload);
      if (value instanceof Uint8Array) return value;
      if (value instanceof ArrayBuffer) return new Uint8Array(value);
      if (ArrayBuffer.isView(value)) {
        return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
      }
      throw ipcError("unavailable", "Unexpected response from the local Studio service.");
    },
    async getCostStudio(...args: unknown[]): Promise<CostStudioData> {
      expectArgs("getCostStudio", args, 1, 1);
      const workspaceId = requireWorkspace("getCostStudio", args);
      return (await invokeChannel("getCostStudio", workspaceId)) as CostStudioData;
    },
    async createCostEstimate(...args: unknown[]): Promise<CostEstimateResponse> {
      expectArgs("createCostEstimate", args, 2, 2);
      const workspaceId = requireWorkspace("createCostEstimate", args);
      const payload = copyDefined(expectPlainInput("createCostEstimate", args));
      return (await invokeChannel(
        "createCostEstimate",
        workspaceId,
        payload,
      )) as CostEstimateResponse;
    },
    async approveCostEstimate(...args: unknown[]): Promise<CostApprovalActionResponse> {
      expectArgs("approveCostEstimate", args, 2, 2);
      const workspaceId = requireWorkspace("approveCostEstimate", args);
      const payload = copyDefined(expectPlainInput("approveCostEstimate", args));
      return (await invokeChannel(
        "approveCostEstimate",
        workspaceId,
        payload,
      )) as CostApprovalActionResponse;
    },
    async consumeCostApproval(...args: unknown[]): Promise<CostApprovalActionResponse> {
      expectArgs("consumeCostApproval", args, 2, 2);
      const workspaceId = requireWorkspace("consumeCostApproval", args);
      const payload = copyDefined(expectPlainInput("consumeCostApproval", args));
      return (await invokeChannel(
        "consumeCostApproval",
        workspaceId,
        payload,
      )) as CostApprovalActionResponse;
    },
    async releaseCostApproval(...args: unknown[]): Promise<CostApprovalActionResponse> {
      expectArgs("releaseCostApproval", args, 2, 2);
      const workspaceId = requireWorkspace("releaseCostApproval", args);
      const payload = copyDefined(expectPlainInput("releaseCostApproval", args));
      return (await invokeChannel(
        "releaseCostApproval",
        workspaceId,
        payload,
      )) as CostApprovalActionResponse;
    },
    async getTargetStudio(...args: unknown[]): Promise<TargetStudioData> {
      expectArgs("getTargetStudio", args, 1, 1);
      const workspaceId = requireWorkspace("getTargetStudio", args);
      return (await invokeChannel("getTargetStudio", workspaceId)) as TargetStudioData;
    },
    async createTarget(...args: unknown[]): Promise<TargetMutationResponse> {
      expectArgs("createTarget", args, 2, 2);
      const workspaceId = requireWorkspace("createTarget", args);
      const payload = copyDefined(expectPlainInput("createTarget", args));
      return (await invokeChannel("createTarget", workspaceId, payload)) as TargetMutationResponse;
    },
    async saveTarget(...args: unknown[]): Promise<TargetMutationResponse> {
      expectArgs("saveTarget", args, 2, 2);
      const workspaceId = requireWorkspace("saveTarget", args);
      const payload = copyDefined(expectPlainInput("saveTarget", args));
      return (await invokeChannel("saveTarget", workspaceId, payload)) as TargetMutationResponse;
    },
    async approveTarget(...args: unknown[]): Promise<TargetMutationResponse> {
      expectArgs("approveTarget", args, 2, 2);
      const workspaceId = requireWorkspace("approveTarget", args);
      const payload = copyDefined(expectPlainInput("approveTarget", args));
      return (await invokeChannel("approveTarget", workspaceId, payload)) as TargetMutationResponse;
    },
    async revokeTarget(...args: unknown[]): Promise<TargetMutationResponse> {
      expectArgs("revokeTarget", args, 2, 2);
      const workspaceId = requireWorkspace("revokeTarget", args);
      const payload = copyDefined(expectPlainInput("revokeTarget", args));
      return (await invokeChannel("revokeTarget", workspaceId, payload)) as TargetMutationResponse;
    },
    async getQueueStudio(...args: unknown[]): Promise<QueueStudioData> {
      expectArgs("getQueueStudio", args, 1, 1);
      const workspaceId = requireWorkspace("getQueueStudio", args);
      return (await invokeChannel("getQueueStudio", workspaceId)) as QueueStudioData;
    },
    async claimPublishTarget(...args: unknown[]): Promise<QueueMutationResponse> {
      expectArgs("claimPublishTarget", args, 2, 2);
      const workspaceId = requireWorkspace("claimPublishTarget", args);
      const payload = copyDefined(expectPlainInput("claimPublishTarget", args));
      return (await invokeChannel(
        "claimPublishTarget",
        workspaceId,
        payload,
      )) as QueueMutationResponse;
    },
    async retryPublishAttempt(...args: unknown[]): Promise<QueueMutationResponse> {
      expectArgs("retryPublishAttempt", args, 2, 2);
      const workspaceId = requireWorkspace("retryPublishAttempt", args);
      const payload = copyDefined(expectPlainInput("retryPublishAttempt", args));
      return (await invokeChannel(
        "retryPublishAttempt",
        workspaceId,
        payload,
      )) as QueueMutationResponse;
    },
    async reconcilePublishAttempt(...args: unknown[]): Promise<QueueMutationResponse> {
      expectArgs("reconcilePublishAttempt", args, 2, 2);
      const workspaceId = requireWorkspace("reconcilePublishAttempt", args);
      const payload = copyDefined(expectPlainInput("reconcilePublishAttempt", args));
      return (await invokeChannel(
        "reconcilePublishAttempt",
        workspaceId,
        payload,
      )) as QueueMutationResponse;
    },
    async getAnalyticsStudio(...args: unknown[]): Promise<AnalyticsStudioData> {
      expectArgs("getAnalyticsStudio", args, 1, 1);
      const workspaceId = requireWorkspace("getAnalyticsStudio", args);
      return (await invokeChannel("getAnalyticsStudio", workspaceId)) as AnalyticsStudioData;
    },
    async getStatus(...args: unknown[]): Promise<AuthStatusResponse> {
      expectArgs("getStatus", args, 0, 0);
      const value = await invokeAuthChannel("getStatus");
      return readObjectValue(value) as unknown as AuthStatusResponse;
    },
    async register(...args: unknown[]): Promise<AuthSessionResponse> {
      expectArgs("register", args, 2, 2);
      if (typeof args[0] !== "string" || typeof args[1] !== "string") {
        throw ipcError("invalid", "IPC arguments for register are invalid.");
      }
      const value = await invokeAuthChannel("register", { email: args[0], password: args[1] });
      const session = readAuthSession(value);
      authToken = session.token;
      return session.response;
    },
    async login(...args: unknown[]): Promise<AuthSessionResponse> {
      expectArgs("login", args, 2, 2);
      if (typeof args[0] !== "string" || typeof args[1] !== "string") {
        throw ipcError("invalid", "IPC arguments for login are invalid.");
      }
      const value = await invokeAuthChannel("login", { email: args[0], password: args[1] });
      const session = readAuthSession(value);
      authToken = session.token;
      return session.response;
    },
    async logout(...args: unknown[]): Promise<void> {
      expectArgs("logout", args, 0, 0);
      await invokeAuthChannel("logout");
      authToken = null;
    },
    async getAdminSettings(...args: unknown[]): Promise<AdminSettingsResponse> {
      expectArgs("getAdminSettings", args, 0, 0);
      const value = await invokeAuthChannel("getAdminSettings");
      return readObjectValue(value) as unknown as AdminSettingsResponse;
    },
    async updateAdminSettings(...args: unknown[]): Promise<AdminSettingsResponse> {
      expectArgs("updateAdminSettings", args, 1, 1);
      if (typeof args[0] !== "boolean") {
        throw ipcError("invalid", "IPC arguments for updateAdminSettings are invalid.");
      }
      const value = await invokeAuthChannel("updateAdminSettings", { allowSignup: args[0] });
      return readObjectValue(value) as unknown as AdminSettingsResponse;
    },
  };

  const api = rawApi as unknown as StudioPreloadBridge;
  const ownKeys = Object.keys(api).sort();
  const expectedKeys = [...DESKTOP_BRIDGE_METHODS].sort();
  if (
    ownKeys.length !== expectedKeys.length ||
    ownKeys.some((key, index) => key !== expectedKeys[index])
  ) {
    throw new Error("Studio preload bridge must expose exactly the allowlisted operations.");
  }
  return Object.freeze(api) as StudioPreloadBridge;
}

export function installStudioPreloadBridge(deps: {
  readonly contextBridge: DesktopContextBridgeLike;
  readonly ipcRenderer: DesktopIpcRendererLike;
}): StudioPreloadBridge {
  if (
    !isPlainRecord(deps) ||
    !isObjectLike(deps.contextBridge) ||
    typeof deps.contextBridge.exposeInMainWorld !== "function"
  ) {
    throw new Error("Studio preload installation requires a contextBridge.");
  }
  const bridge = createStudioPreloadBridge({ ipcRenderer: deps.ipcRenderer });
  deps.contextBridge.exposeInMainWorld(DESKTOP_BRIDGE_GLOBAL, bridge);
  return bridge;
}
