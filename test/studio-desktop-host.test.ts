import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { createDesktopHarness, type DesktopHarness } from "../desktop/harness.ts";
import {
  createDesktopHost,
  type DesktopSender,
  registerStudioIpcHandler,
} from "../desktop/host.ts";
import {
  createStudioPreloadBridge,
  DesktopIpcError,
  type DesktopIpcRendererLike,
  installStudioPreloadBridge,
  isDesktopIpcError,
} from "../desktop/preload.ts";
import type { StudioService } from "../server/studio-service.ts";
import {
  DESKTOP_BRIDGE_GLOBAL,
  DESKTOP_BRIDGE_METHODS,
  DESKTOP_IPC_CHANNELS,
  DESKTOP_OFFLINE_POLICY,
  type DesktopIpcResponse,
  MAX_DESKTOP_PAYLOAD_BYTES,
  MAX_DESKTOP_VIDEO_PAYLOAD_BYTES,
} from "../src/desktop-contract.ts";

const APP_SENDER: DesktopSender = {
  frameUrl: "adfuse://app/index.html",
  isMainFrame: true,
};

interface RecordedInvoke {
  readonly channel: string;
  readonly request: unknown;
}

function createFakeIpc(
  handler: (channel: string, request: unknown) => unknown | Promise<unknown>,
): {
  readonly ipcRenderer: DesktopIpcRendererLike;
  readonly calls: RecordedInvoke[];
} {
  const calls: RecordedInvoke[] = [];
  return {
    calls,
    ipcRenderer: {
      async invoke(channel: string, ...args: unknown[]): Promise<unknown> {
        calls.push({ channel, request: args[0] });
        return await handler(channel, args[0]);
      },
    },
  };
}

function okEnvelope(value: unknown): DesktopIpcResponse {
  return { ok: true, value };
}

function makeHarness(
  t: TestContext,
  options: {
    readonly allowedOrigins?: readonly string[];
    readonly allowedWorkspaces?: readonly string[];
    readonly now?: () => Date;
  } = {},
): DesktopHarness {
  const dir = mkdtempSync(join(tmpdir(), "adfuse-desktop-host-"));
  const harness = createDesktopHarness({
    dbPath: join(dir, "studio.sqlite"),
    ...(options.now === undefined ? {} : { now: options.now }),
    ...(options.allowedOrigins === undefined ? {} : { allowedOrigins: options.allowedOrigins }),
    ...(options.allowedWorkspaces === undefined
      ? {}
      : { allowedWorkspaces: options.allowedWorkspaces }),
  });
  t.after(() => {
    harness.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });
  return harness;
}

function rawBridgeCall(
  bridge: ReturnType<typeof createStudioPreloadBridge>,
  method: string,
  args: readonly unknown[],
): Promise<unknown> {
  const fn = (bridge as unknown as Record<string, (...input: unknown[]) => Promise<unknown>>)[
    method
  ];
  assert.ok(fn !== undefined, `missing method ${method}`);
  if (fn === undefined) throw new Error("missing method");
  return fn(...args);
}

describe("Studio preload bridge contract", () => {
  it("exposes exactly the 33 allowlisted named operations and never raw ipcRenderer", () => {
    const ipc = createFakeIpc(() => okEnvelope({ sources: [] }));
    const bridge = createStudioPreloadBridge({ ipcRenderer: ipc.ipcRenderer });
    assert.equal(Object.isFrozen(bridge), true);
    assert.deepEqual(Object.keys(bridge).sort(), [...DESKTOP_BRIDGE_METHODS].sort());
    const record = bridge as unknown as Record<string, unknown>;
    for (const method of DESKTOP_BRIDGE_METHODS) {
      assert.equal(typeof record[method], "function");
    }
    assert.equal("invoke" in record, false);
    assert.equal("ipcRenderer" in record, false);
    assert.equal("send" in record, false);
    assert.equal("exec" in record, false);
    assert.throws(() => createStudioPreloadBridge({ ipcRenderer: {} as never }), /ipcRenderer/);
    assert.throws(() => createStudioPreloadBridge({} as never), /preload bridge/i);

    const exposed: Array<{ readonly key: string; readonly api: unknown }> = [];
    const installed = installStudioPreloadBridge({
      contextBridge: {
        exposeInMainWorld(key: string, api: unknown): void {
          exposed.push({ key, api });
        },
      },
      ipcRenderer: ipc.ipcRenderer,
    });
    assert.equal(exposed.length, 1);
    assert.equal(exposed[0]?.key, DESKTOP_BRIDGE_GLOBAL);
    assert.equal(exposed[0]?.api, installed);
    assert.equal(Object.isFrozen(installed), true);
    assert.equal("invoke" in (installed as unknown as Record<string, unknown>), false);
    assert.throws(
      () =>
        installStudioPreloadBridge({
          contextBridge: {} as never,
          ipcRenderer: ipc.ipcRenderer,
        }),
      /contextBridge/,
    );
  });

  it("routes every named operation through its allowlisted studio:* channel and request envelope", async () => {
    const cases: readonly {
      readonly method: string;
      readonly args: readonly unknown[];
      readonly response: unknown;
      readonly hasPayload: boolean;
    }[] = [
      { method: "listSources", args: ["growth"], response: { sources: [] }, hasPayload: false },
      {
        method: "saveSource",
        args: ["growth", { kind: "manual", content: "x" }],
        response: { source: {} },
        hasPayload: true,
      },
      { method: "getBrandKit", args: ["growth"], response: { brandKit: {} }, hasPayload: false },
      {
        method: "saveBrandKit",
        args: ["growth", {}, { expectedRevision: 1 }],
        response: { brandKit: {} },
        hasPayload: true,
      },
      { method: "getSettings", args: ["growth"], response: { settings: {} }, hasPayload: false },
      {
        method: "saveSettings",
        args: ["growth", {}, { expectedRevision: 1 }],
        response: { settings: {} },
        hasPayload: true,
      },
      {
        method: "resetWorkspaceConfig",
        args: ["growth", { expectedBrandRevision: 1, expectedSettingsRevision: 1 }],
        response: { brandKit: {}, settings: {} },
        hasPayload: true,
      },
      { method: "listDrafts", args: ["growth"], response: { drafts: [] }, hasPayload: false },
      {
        method: "createDraft",
        args: ["growth", { sourceId: "src_1" }],
        response: { draft: {}, composerState: {} },
        hasPayload: true,
      },
      {
        method: "saveDraft",
        args: ["growth", {}, { draftId: "drf_1", expectedRevision: 1 }],
        response: { draft: {} },
        hasPayload: true,
      },
      {
        method: "reapplyDraftBrand",
        args: ["growth", { draftId: "drf_1", expectedRevision: 1 }],
        response: { draft: {} },
        hasPayload: true,
      },
      {
        method: "getComposerState",
        args: ["growth"],
        response: { composerState: {} },
        hasPayload: false,
      },
      {
        method: "saveComposerState",
        args: ["growth", {}, { expectedRevision: 1 }],
        response: { composerState: {} },
        hasPayload: true,
      },
      {
        method: "getVideoStudio",
        args: ["growth"],
        response: { videoState: {}, jobs: [], artifacts: [] },
        hasPayload: false,
      },
      {
        method: "saveVideoStudioState",
        args: ["growth", {}, { expectedRevision: 1 }],
        response: { videoState: {} },
        hasPayload: true,
      },
      {
        method: "createVideoJob",
        args: ["growth", {}],
        response: { job: {}, videoState: {} },
        hasPayload: true,
      },
      {
        method: "saveVideoArtifact",
        args: [
          "growth",
          {
            kind: "fallback-image",
            filename: "a.png",
            mimeType: "image/png",
            bytesBase64: "iVBORw0KGgo=",
          },
          { jobId: "job_1", expectedJobRevision: 1 },
        ],
        response: { artifact: {}, job: {} },
        hasPayload: true,
      },
      {
        method: "getVideoArtifactContent",
        args: ["growth", "art_1"],
        response: new Uint8Array([1, 2, 3]),
        hasPayload: true,
      },
      { method: "getCostStudio", args: ["growth"], response: {}, hasPayload: false },
      { method: "createCostEstimate", args: ["growth", {}], response: {}, hasPayload: true },
      { method: "approveCostEstimate", args: ["growth", {}], response: {}, hasPayload: true },
      { method: "consumeCostApproval", args: ["growth", {}], response: {}, hasPayload: true },
      { method: "releaseCostApproval", args: ["growth", {}], response: {}, hasPayload: true },
      { method: "getTargetStudio", args: ["growth"], response: {}, hasPayload: false },
      { method: "createTarget", args: ["growth", {}], response: {}, hasPayload: true },
      { method: "saveTarget", args: ["growth", {}], response: {}, hasPayload: true },
      { method: "approveTarget", args: ["growth", {}], response: {}, hasPayload: true },
      { method: "revokeTarget", args: ["growth", {}], response: {}, hasPayload: true },
      { method: "getQueueStudio", args: ["growth"], response: {}, hasPayload: false },
      { method: "claimPublishTarget", args: ["growth", {}], response: {}, hasPayload: true },
      { method: "retryPublishAttempt", args: ["growth", {}], response: {}, hasPayload: true },
      { method: "reconcilePublishAttempt", args: ["growth", {}], response: {}, hasPayload: true },
      { method: "getAnalyticsStudio", args: ["growth"], response: {}, hasPayload: false },
    ];
    assert.equal(cases.length, 33);
    for (const testCase of cases) {
      const ipc = createFakeIpc(() => okEnvelope(testCase.response));
      const bridge = createStudioPreloadBridge({ ipcRenderer: ipc.ipcRenderer });
      await rawBridgeCall(bridge, testCase.method, testCase.args);
      assert.equal(ipc.calls.length, 1, testCase.method);
      assert.equal(ipc.calls[0]?.channel, `studio:${testCase.method}`);
      const request = ipc.calls[0]?.request as Record<string, unknown>;
      assert.equal(request.workspaceId, "growth");
      if (testCase.hasPayload) {
        assert.equal(typeof request.payload, "object");
      } else {
        assert.equal(Object.hasOwn(request, "payload"), false);
      }
      assert.deepEqual(
        Object.keys(request).sort(),
        testCase.hasPayload ? ["payload", "workspaceId"] : ["workspaceId"],
      );
      assert.ok(DESKTOP_IPC_CHANNELS.includes(ipc.calls[0]?.channel as never));
    }
  });

  it("rejects malformed arguments, disallowed workspaces, and oversized payloads before IPC", async () => {
    const ipc = createFakeIpc(() => okEnvelope({ sources: [] }));
    const bridge = createStudioPreloadBridge({ ipcRenderer: ipc.ipcRenderer });
    const rejectInvalid = async (method: string, args: readonly unknown[], pattern: RegExp) => {
      await assert.rejects(
        () => rawBridgeCall(bridge, method, args),
        (error: unknown) =>
          error instanceof DesktopIpcError &&
          error.code === "invalid" &&
          pattern.test(error.message),
        `${method} ${JSON.stringify(args).slice(0, 120)}`,
      );
    };
    await rejectInvalid("listSources", [], /arguments/);
    await rejectInvalid("listSources", ["growth", "extra"], /arguments/);
    await rejectInvalid("listSources", ["evil"], /Workspace is not allowed/);
    await rejectInvalid("listSources", [42], /Workspace is not allowed/);
    await rejectInvalid("saveSource", ["growth"], /arguments/);
    await rejectInvalid(
      "saveSource",
      ["growth", { kind: "manual", content: "x" }, { bogus: true }],
      /unexpected fields/,
    );
    await rejectInvalid(
      "saveBrandKit",
      ["growth", {}, { expectedRevision: 1, extra: true }],
      /unexpected fields/,
    );
    await rejectInvalid("resetWorkspaceConfig", ["growth", []], /plain object/);
    await rejectInvalid(
      "saveVideoArtifact",
      ["growth", { evil: true }, { jobId: "j", expectedJobRevision: 1 }],
      /unexpected fields/,
    );
    await rejectInvalid("getVideoArtifactContent", ["growth", 42], /artifact id must be a string/);
    await rejectInvalid(
      "getVideoArtifactContent",
      ["growth", "art_1", { byteSize: 0, sha256: "0".repeat(64) }],
      /byte size/,
    );
    await rejectInvalid(
      "getVideoArtifactContent",
      ["growth", "art_1", { byteSize: 1, sha256: "bad" }],
      /SHA-256/,
    );
    await rejectInvalid(
      "getVideoArtifactContent",
      ["growth", "art_1", { byteSize: 1, sha256: "0".repeat(64), extra: true }],
      /unexpected fields/,
    );
    await assert.rejects(
      () =>
        rawBridgeCall(bridge, "saveSource", [
          "growth",
          { kind: "manual", content: "x".repeat(MAX_DESKTOP_PAYLOAD_BYTES + 1) },
        ]),
      (error: unknown) =>
        error instanceof DesktopIpcError &&
        error.code === "invalid" &&
        error.message === "Request body is too large.",
    );
    assert.equal(ipc.calls.length, 0, "rejected payloads never reach ipcRenderer.invoke");
  });

  it("unboxes envelopes, maps structured service failures, and rejects malformed responses", async () => {
    let nextResponse: unknown = okEnvelope({ brandKit: { workspaceId: "growth" } });
    let shouldThrow = false;
    const ipc = createFakeIpc(() => {
      if (shouldThrow) throw new Error("ipc failed");
      return nextResponse;
    });
    const bridge = createStudioPreloadBridge({ ipcRenderer: ipc.ipcRenderer });
    assert.deepEqual(
      await rawBridgeCall(bridge, "saveBrandKit", [
        "growth",
        { name: "x" },
        { expectedRevision: 1 },
      ]),
      { workspaceId: "growth" },
    );

    nextResponse = { ok: true, value: null };
    await assert.rejects(
      () => rawBridgeCall(bridge, "saveSource", ["growth", { kind: "manual", content: "x" }]),
      (error: unknown) =>
        error instanceof DesktopIpcError &&
        error.code === "unavailable" &&
        error.message === "Unexpected response from the local Studio service.",
    );

    for (const malformed of [
      undefined,
      null,
      {},
      { ok: "yes", value: [] },
      { ok: true },
      { ok: true, value: [], extra: true },
      { ok: false },
      { ok: false, error: { code: "nope", message: "bad" } },
      { ok: false, error: { code: "invalid", message: "" } },
      { ok: false, error: { code: "invalid", message: "bad", issues: [42] } },
      { ok: false, error: { code: "invalid", message: "bad", extra: true } },
    ]) {
      nextResponse = malformed;
      await assert.rejects(
        () => rawBridgeCall(bridge, "listSources", ["growth"]),
        (error: unknown) =>
          error instanceof DesktopIpcError &&
          error.code === "unavailable" &&
          error.message === "Unexpected response from the local Studio service.",
      );
    }

    nextResponse = {
      ok: false,
      error: { code: "conflict", message: "Revision conflict.", issues: ["stale"] },
    };
    await assert.rejects(
      () => rawBridgeCall(bridge, "listSources", ["growth"]),
      (error: unknown) =>
        error instanceof DesktopIpcError &&
        error.code === "conflict" &&
        error.message === "Revision conflict." &&
        error.issues?.[0] === "stale",
    );
    assert.equal(isDesktopIpcError({ code: "conflict", message: "x", issues: ["a"] }), true);
    assert.equal(isDesktopIpcError({ code: "conflict", message: "x", issues: "a" }), false);

    shouldThrow = true;
    await assert.rejects(
      () => rawBridgeCall(bridge, "listSources", ["growth"]),
      (error: unknown) =>
        error instanceof DesktopIpcError &&
        error.code === "unavailable" &&
        error.message === "Unable to reach the local desktop host.",
    );
  });
});

describe("desktop IPC host validation and service parity", () => {
  it("enforces explicit origin/workspace allowlists, sender frame checks, and strict envelopes", (t) => {
    const harness = makeHarness(t, {
      allowedOrigins: ["http://127.0.0.1:4317"],
    });
    const host = harness.host;
    const sender: DesktopSender = {
      frameUrl: "http://127.0.0.1:4317/studio/#/sources",
      isMainFrame: true,
      webContentsId: 7,
    };
    assert.equal(host.offlinePolicy, DESKTOP_OFFLINE_POLICY);
    assert.equal(host.channelAllowlist.length, 33);
    const ok = host.handleInvoke("studio:listSources", { workspaceId: "growth" }, sender);
    assert.equal(ok.ok, true);
    if (ok.ok) {
      const value = ok.value as { readonly sources: readonly unknown[] };
      assert.equal(Array.isArray(value.sources), true);
      assert.equal(value.sources.length, 2);
    }

    const senderRejections: unknown[] = [
      null,
      {},
      { frameUrl: "http://127.0.0.1:4317/", isMainFrame: false },
      { frameUrl: "http://127.0.0.1:4318/", isMainFrame: true },
      { frameUrl: "https://example.com/", isMainFrame: true },
      { frameUrl: "https://127.0.0.1:4317/", isMainFrame: true },
      { frameUrl: "file:///tmp/index.html", isMainFrame: true },
      { frameUrl: "http://user:pass@127.0.0.1:4317/", isMainFrame: true },
      { frameUrl: "", isMainFrame: true },
    ];
    for (const badSender of senderRejections) {
      const result = host.handleInvoke("studio:listSources", { workspaceId: "growth" }, badSender);
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.error.code, "invalid");
    }

    const requestRejections: Array<{
      readonly channel: string;
      readonly request: unknown;
      readonly message: RegExp;
    }> = [
      {
        channel: "studio:invoke",
        request: { workspaceId: "growth" },
        message: /channel is not allowlisted/,
      },
      {
        channel: "eval",
        request: { workspaceId: "growth" },
        message: /channel is not allowlisted/,
      },
      { channel: "studio:listSources", request: null, message: /request must be an object/ },
      { channel: "studio:listSources", request: [], message: /request must be an object/ },
      {
        channel: "studio:listSources",
        request: { workspaceId: "growth", extra: true },
        message: /unexpected fields/,
      },
      {
        channel: "studio:listSources",
        request: { workspaceId: "evil" },
        message: /Workspace is not allowed/,
      },
      {
        channel: "studio:listSources",
        request: { workspaceId: 7 },
        message: /Workspace is not allowed/,
      },
      {
        channel: "studio:listSources",
        request: { workspaceId: "growth", payload: {} },
        message: /unexpected fields/,
      },
      {
        channel: "studio:saveSource",
        request: { workspaceId: "growth" },
        message: /payload is required/,
      },
      {
        channel: "studio:saveSource",
        request: { workspaceId: "growth", payload: null },
        message: /payload must be an object/,
      },
      {
        channel: "studio:saveSource",
        request: { workspaceId: "growth", payload: [] },
        message: /payload must be an object/,
      },
      {
        channel: "studio:saveSource",
        request: { workspaceId: "growth", payload: "x" },
        message: /payload must be an object/,
      },
      {
        channel: "studio:saveSource",
        request: {
          workspaceId: "growth",
          payload: { input: { kind: "manual", content: "x" }, sql: "DROP TABLE sources" },
        },
        message: /unexpected fields/,
      },
      {
        channel: "studio:saveSource",
        request: {
          workspaceId: "growth",
          payload: { input: { kind: "manual", content: "x", fn: () => 1 } },
        },
        message: /JSON-compatible/,
      },
      {
        channel: "studio:saveSource",
        request: {
          workspaceId: "growth",
          payload: { input: { kind: "manual", content: "x", big: 1n } },
        },
        message: /JSON-compatible/,
      },
    ];
    for (const testCase of requestRejections) {
      const result = host.handleInvoke(testCase.channel, testCase.request, sender);
      assert.equal(result.ok, false, testCase.channel);
      if (!result.ok) {
        assert.equal(result.error.code, "invalid", testCase.channel);
        assert.match(result.error.message, testCase.message, testCase.channel);
      }
    }
    const cyclic: Record<string, unknown> = { input: {} };
    (cyclic.input as Record<string, unknown>).self = cyclic;
    const cyclicResult = host.handleInvoke(
      "studio:saveSource",
      { workspaceId: "growth", payload: cyclic },
      sender,
    );
    assert.equal(cyclicResult.ok, false);
    if (!cyclicResult.ok) assert.match(cyclicResult.error.message, /JSON-compatible/);

    const oversized = host.handleInvoke(
      "studio:saveSource",
      {
        workspaceId: "growth",
        payload: { input: { kind: "manual", content: "x".repeat(MAX_DESKTOP_PAYLOAD_BYTES + 1) } },
      },
      sender,
    );
    assert.equal(oversized.ok, false);
    if (!oversized.ok) assert.equal(oversized.error.message, "Request body is too large.");

    const videoWithinCap = host.handleInvoke(
      "studio:saveVideoArtifact",
      {
        workspaceId: "growth",
        payload: {
          jobId: "job_bad",
          expectedJobRevision: 1,
          kind: "fallback-image",
          filename: "a.png",
          mimeType: "image/png",
          bytesBase64: "a".repeat(2 * 1024 * 1024),
        },
      },
      sender,
    );
    assert.equal(videoWithinCap.ok, false);
    if (!videoWithinCap.ok)
      assert.notEqual(videoWithinCap.error.message, "Request body is too large.");

    const videoOversized = host.handleInvoke(
      "studio:saveVideoArtifact",
      {
        workspaceId: "growth",
        payload: { bytesBase64: "a".repeat(MAX_DESKTOP_VIDEO_PAYLOAD_BYTES + 1) },
      },
      sender,
    );
    assert.equal(videoOversized.ok, false);
    if (!videoOversized.ok)
      assert.equal(videoOversized.error.message, "Request body is too large.");

    const limitedWorkspaceHost = createDesktopHost({
      service: harness.service,
      allowedOrigins: ["http://127.0.0.1:4317"],
      allowedWorkspaces: ["growth"],
    });
    const limited = limitedWorkspaceHost.handleInvoke(
      "studio:listSources",
      { workspaceId: "launch" },
      sender,
    );
    assert.equal(limited.ok, false);
    if (!limited.ok) assert.equal(limited.error.message, "Workspace is not allowed.");
    assert.equal(harness.service.listSources("launch").ok, true);
  });

  it("rejects invalid host configuration and fails closed on non-loopback origins", (t) => {
    const harness = makeHarness(t);
    for (const allowedOrigins of [
      [],
      ["https://example.com"],
      ["file:///tmp"],
      [" http://127.0.0.1:4317"],
    ]) {
      assert.throws(
        () => createDesktopHost({ service: harness.service, allowedOrigins }),
        /origin allowlist/,
        JSON.stringify(allowedOrigins),
      );
    }
    assert.throws(
      () =>
        createDesktopHost({
          service: harness.service,
          allowedOrigins: ["adfuse://app"],
          allowedWorkspaces: ["evil"],
        }),
      /workspace allowlist/,
    );
    assert.throws(
      () =>
        createDesktopHost({
          service: harness.service,
          allowedOrigins: ["adfuse://app"],
          allowedWorkspaces: [],
        }),
      /workspace allowlist/,
    );
    assert.throws(
      () => createDesktopHost({ service: null as never, allowedOrigins: ["adfuse://app"] }),
      /Studio service/,
    );
  });

  it("returns the same invalid/conflict service failures as the HTTP transport", (t) => {
    const harness = makeHarness(t);
    const host = harness.host;
    const brand = host.handleInvoke("studio:getBrandKit", { workspaceId: "growth" }, APP_SENDER);
    assert.equal(brand.ok, true);
    if (!brand.ok) return;
    const brandKit = (brand.value as { readonly brandKit: Record<string, unknown> }).brandKit;
    const stale = host.handleInvoke(
      "studio:saveBrandKit",
      {
        workspaceId: "growth",
        payload: {
          expectedRevision: 99,
          input: {
            name: "Stale",
            accent: "#EA1C6F",
            ink: "#17131A",
            paper: "#F7F3EC",
            tone: "단정하고 단호한 에디토리얼",
            mediaAssets: [],
          },
        },
      },
      APP_SENDER,
    );
    assert.equal(stale.ok, false);
    if (!stale.ok) {
      assert.equal(stale.error.code, "conflict");
      assert.match(stale.error.message, /Brand kit revision is stale/);
    }
    assert.equal(brandKit.revision, 1);

    const settings = harness.service.getSettings("growth");
    assert.equal(settings.ok, true);
    if (!settings.ok) return;
    const invalidSettings = host.handleInvoke(
      "studio:saveSettings",
      {
        workspaceId: "growth",
        payload: {
          expectedRevision: settings.settings.revision,
          input: {
            defaultFormats: settings.settings.defaultFormats,
            scheduleTimezone: "Asia/Seoul",
            scheduleSlotMinutes: 15,
            connections: settings.settings.connections,
            monthlyBudgetKrw: 300000,
            externalHosting: true,
          },
        },
      },
      APP_SENDER,
    );
    assert.equal(invalidSettings.ok, false);
    if (!invalidSettings.ok) {
      assert.equal(invalidSettings.error.code, "invalid");
      assert.equal(invalidSettings.error.message, "Workspace settings input is invalid.");
      assert.ok(invalidSettings.error.issues?.some((issue) => issue.includes("externalHosting")));
    }
    const afterSettings = harness.service.getSettings("growth");
    assert.equal(afterSettings.ok, true);
    if (afterSettings.ok) {
      assert.equal(afterSettings.settings.revision, settings.settings.revision);
      assert.equal(afterSettings.settings.externalHosting, false);
    }

    const approvalError = host.handleInvoke(
      "studio:approveCostEstimate",
      {
        workspaceId: "growth",
        payload: {
          estimateId: "est_00000000-0000-4000-8000-000000000000",
          expectedRevision: 1,
          executionMode: "real",
          confirmedTotalKrw: 29000,
        },
      },
      APP_SENDER,
    );
    assert.equal(approvalError.ok, false);
    if (!approvalError.ok) {
      assert.equal(approvalError.error.code, "invalid");
      assert.equal(approvalError.error.message, "Cost approval request is invalid.");
      assert.ok(approvalError.error.issues?.some((issue) => issue.includes("simulated")));
    }
  });

  it("maps thrown target and queue service conflicts with the same messages as HTTP", (t) => {
    const harness = makeHarness(t);
    const throwingService = {
      ...harness.service,
      createTarget() {
        throw new Error("boom");
      },
      saveTarget() {
        throw new Error("boom");
      },
      approveTarget() {
        throw new Error("boom");
      },
      revokeTarget() {
        throw new Error("boom");
      },
      claimPublishTarget() {
        throw new Error("boom");
      },
      retryPublishAttempt() {
        throw new Error("boom");
      },
      reconcilePublishAttempt() {
        throw new Error("boom");
      },
    } as StudioService;
    const host = createDesktopHost({
      service: throwingService,
      allowedOrigins: ["adfuse://app"],
    });
    const expected: readonly [string, string][] = [
      [
        "studio:createTarget",
        "Target operation conflicted with concurrent or damaged workspace state. Reload and try again.",
      ],
      [
        "studio:saveTarget",
        "Target operation conflicted with concurrent or damaged workspace state. Reload and try again.",
      ],
      [
        "studio:approveTarget",
        "Target approval conflicted with concurrent or damaged workspace state. Reload and try again.",
      ],
      [
        "studio:revokeTarget",
        "Target revocation conflicted with concurrent or damaged workspace state. Reload and try again.",
      ],
      [
        "studio:claimPublishTarget",
        "Publish queue operation conflicted with concurrent or damaged workspace state. Reload and try again.",
      ],
      [
        "studio:retryPublishAttempt",
        "Publish queue operation conflicted with concurrent or damaged workspace state. Reload and try again.",
      ],
      [
        "studio:reconcilePublishAttempt",
        "Publish queue operation conflicted with concurrent or damaged workspace state. Reload and try again.",
      ],
    ];
    for (const [channel, message] of expected) {
      const result = host.handleInvoke(channel, { workspaceId: "growth", payload: {} }, APP_SENDER);
      assert.equal(result.ok, false, channel);
      if (!result.ok) {
        assert.equal(result.error.code, "conflict", channel);
        assert.equal(result.error.message, message, channel);
      }
    }
  });

  it("registers only allowlisted channels and validates Electron frame senders", (t) => {
    const harness = makeHarness(t, { allowedOrigins: ["http://127.0.0.1:4317"] });
    const handlers = new Map<string, (event: unknown, request: unknown) => unknown>();
    const fakeIpcMain = {
      handle(channel: string, listener: (event: unknown, request: unknown) => unknown): void {
        handlers.set(channel, listener);
      },
    };
    registerStudioIpcHandler(fakeIpcMain, harness.host);
    assert.deepEqual([...handlers.keys()].sort(), [...DESKTOP_IPC_CHANNELS].sort());
    assert.equal(handlers.has("studio:invoke"), false);
    const listener = handlers.get("studio:listSources");
    assert.ok(listener !== undefined);
    if (listener === undefined) return;
    const mainFrameEvent = {
      senderFrame: { url: "http://127.0.0.1:4317/index.html", parent: null },
      sender: { id: 11 },
    };
    const success = listener(mainFrameEvent, { workspaceId: "growth" }) as DesktopIpcResponse;
    assert.equal(success.ok, true);
    const subframe = listener(
      { senderFrame: { url: "http://127.0.0.1:4317/index.html", parent: {} } },
      { workspaceId: "growth" },
    ) as DesktopIpcResponse;
    assert.equal(subframe.ok, false);
    if (!subframe.ok) assert.equal(subframe.error.code, "invalid");
    const missingSender = listener({}, { workspaceId: "growth" }) as DesktopIpcResponse;
    assert.equal(missingSender.ok, false);
    const wrongOrigin = listener(
      { senderFrame: { url: "http://127.0.0.1:4318/index.html", parent: null } },
      { workspaceId: "growth" },
    ) as DesktopIpcResponse;
    assert.equal(wrongOrigin.ok, false);
    assert.throws(() => registerStudioIpcHandler({} as never, harness.host), /ipcMain/);
  });

  it("validates artifact content expectations and returns raw bytes", async (t) => {
    const harness = makeHarness(t);
    const bridge = harness.bridge;
    const source = harness.service.saveSource("growth", {
      input: { kind: "manual", content: "artifact host source" },
    });
    assert.equal(source.ok, true);
    if (!source.ok) return;
    const draft = harness.service.saveDraft("growth", { sourceId: source.source.id });
    assert.equal(draft.ok, true);
    if (!draft.ok) return;
    const job = harness.service.createVideoJob("growth", {
      draftId: draft.draft.id,
      expectedDraftRevision: draft.draft.revision,
      expectedBrandRevision: draft.draft.brandSnapshot.brandRevision,
      format: "9:16",
      channel: "youtube",
    });
    assert.equal(job.ok, true);
    if (!job.ok) return;
    const artifact = harness.service.saveVideoArtifact("growth", {
      jobId: job.job.id,
      expectedJobRevision: job.job.revision,
      kind: "fallback-image",
      filename: "host.png",
      mimeType: "image/png",
      bytesBase64: "iVBORw0KGgo=",
    });
    assert.equal(artifact.ok, true);
    if (!artifact.ok) return;
    const bytes = await bridge.getVideoArtifactContent("growth", artifact.artifact.id, {
      byteSize: artifact.artifact.byteSize,
      sha256: artifact.artifact.sha256,
    });
    assert.deepEqual([...bytes], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    await assert.rejects(
      () =>
        bridge.getVideoArtifactContent("growth", artifact.artifact.id, {
          byteSize: artifact.artifact.byteSize,
          sha256: "0".repeat(64),
        }),
      (error: unknown) =>
        error instanceof DesktopIpcError &&
        error.code === "conflict" &&
        /expected size or SHA-256/.test(error.message),
    );
    const wrongShape = harness.host.handleInvoke(
      "studio:getVideoArtifactContent",
      {
        workspaceId: "growth",
        payload: { artifactId: artifact.artifact.id, expected: { byteSize: 1 } },
      },
      APP_SENDER,
    );
    assert.equal(wrongShape.ok, false);
    if (!wrongShape.ok) assert.equal(wrongShape.error.code, "invalid");
    const badId = harness.host.handleInvoke(
      "studio:getVideoArtifactContent",
      { workspaceId: "growth", payload: { artifactId: "../etc/passwd" } },
      APP_SENDER,
    );
    assert.equal(badId.ok, false);
    if (!badId.ok) assert.equal(badId.error.code, "invalid");
  });
});
