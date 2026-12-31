import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { createDesktopHarness, type DesktopHarness } from "../desktop/harness.ts";
import type { StudioPreloadBridge } from "../desktop/preload.ts";
import { DesktopIpcError } from "../desktop/preload.ts";
import { AuthClientError } from "../frontend/src/auth/auth-client.ts";
import { createDesktopAuthClient } from "../frontend/src/host/desktop-auth-client.ts";
import { createDesktopStudioClient } from "../frontend/src/host/desktop-client.ts";
import {
  BROWSER_HOST_CAPABILITY,
  DESKTOP_HOST_CAPABILITY,
  detectDesktopHost,
  isDesktopBridge,
} from "../frontend/src/host/host-capability.ts";
import {
  createStudioClient,
  type StudioClient,
  StudioClientError,
} from "../frontend/src/sources/client.ts";
import { createStudioHttpServer } from "../server/http.ts";
import {
  DESKTOP_BRIDGE_GLOBAL,
  DESKTOP_BRIDGE_METHODS,
  DESKTOP_IPC_CHANNEL_SET,
  DESKTOP_OFFLINE_POLICY,
} from "../src/desktop-contract.ts";
import { BRAND_TONES, kstScheduleToUtc, type TargetStudioData } from "../src/studio.ts";

const PNG = "iVBORw0KGgo=";
const KST_MS = 9 * 60 * 60 * 1000;
const FIXED_CLOCK = Date.parse("2026-12-31T03:00:00.000Z");

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function kstSlotAt(ms: number): { readonly date: string; readonly time: string } {
  const kst = new Date(ms + KST_MS);
  const date = `${kst.getUTCFullYear()}-${pad2(kst.getUTCMonth() + 1)}-${pad2(kst.getUTCDate())}`;
  const minute = Math.floor(kst.getUTCMinutes() / 15) * 15;
  const time = `${pad2(kst.getUTCHours())}:${pad2(minute)}`;
  return { date, time };
}

function makeTempDir(t: TestContext, prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  return dir;
}

function makeHarness(
  t: TestContext,
  options: { readonly now?: () => Date; readonly allowedOrigins?: readonly string[] } = {},
): DesktopHarness {
  const dir = makeTempDir(t, "adfuse-desktop-client-");
  const harness = createDesktopHarness({
    dbPath: join(dir, "studio.sqlite"),
    ...(options.now === undefined ? {} : { now: options.now }),
    ...(options.allowedOrigins === undefined ? {} : { allowedOrigins: options.allowedOrigins }),
  });
  t.after(() => harness.close());
  return harness;
}

function createBridgeWith(
  overrides: Partial<Record<string, (...args: unknown[]) => Promise<unknown>>>,
): StudioPreloadBridge {
  const api: Record<string, (...args: unknown[]) => Promise<unknown>> = {};
  for (const method of DESKTOP_BRIDGE_METHODS) {
    api[method] = overrides[method] ?? (async () => undefined);
  }
  return Object.freeze(api) as unknown as StudioPreloadBridge;
}

function stubHttpClient(payload: unknown, status = 200): StudioClient {
  const fetchFn = (async () =>
    new Response(JSON.stringify(payload), {
      status,
      headers: { "Content-Type": "application/json" },
    })) as typeof fetch;
  return createStudioClient({
    fetch: fetchFn,
    documentBase: "http://127.0.0.1:4173/",
  });
}

async function captureClientError(operation: () => Promise<unknown>): Promise<{
  readonly name: string;
  readonly code: string;
  readonly message: string;
  readonly issues?: readonly string[];
}> {
  try {
    await operation();
  } catch (error) {
    assert.ok(
      error instanceof StudioClientError,
      `expected StudioClientError, got ${String(error)}`,
    );
    return {
      name: error.name,
      code: error.code,
      message: error.message,
      ...(error.issues === undefined ? {} : { issues: error.issues }),
    };
  }
  assert.fail("expected operation to reject");
}

describe("renderer host capability detection", () => {
  it("detects the preload bridge cleanly and falls back to loopback HTTP in browsers", () => {
    const bridge = createBridgeWith({});
    const desktop = detectDesktopHost({ [DESKTOP_BRIDGE_GLOBAL]: bridge });
    assert.equal(desktop.capability, DESKTOP_HOST_CAPABILITY);
    assert.equal(desktop.capability.mode, "desktop");
    assert.equal(desktop.capability.transport, "ipc");
    assert.equal(desktop.capability.label, "데스크톱 · 로컬 IPC");
    assert.equal(desktop.capability.shortLabel, "로컬 IPC");
    assert.match(desktop.capability.details, /preload IPC/);
    assert.equal(desktop.bridge, bridge);
    assert.deepEqual(desktop.capability.offlinePolicy, DESKTOP_OFFLINE_POLICY);

    for (const scope of [
      {},
      { [DESKTOP_BRIDGE_GLOBAL]: null },
      { [DESKTOP_BRIDGE_GLOBAL]: {} },
      { [DESKTOP_BRIDGE_GLOBAL]: { ...bridge, invoke: () => undefined } },
      { [DESKTOP_BRIDGE_GLOBAL]: { ...bridge, listSources: "not-a-function" } },
      { [DESKTOP_BRIDGE_GLOBAL]: { ...bridge, listSources: undefined } },
      {
        [DESKTOP_BRIDGE_GLOBAL]: new Proxy(
          {},
          {
            ownKeys: () => {
              throw new Error("blocked");
            },
          },
        ),
      },
      null,
      "window",
    ]) {
      const detected = detectDesktopHost(scope);
      assert.equal(detected.capability, BROWSER_HOST_CAPABILITY);
      assert.equal(detected.capability.mode, "browser");
      assert.equal(detected.capability.transport, "http");
      assert.equal(detected.capability.label, "브라우저 · 로컬 HTTP");
      assert.equal(detected.capability.shortLabel, "로컬 HTTP");
      assert.match(detected.capability.details, /로컬 루프백 Studio/);
      assert.equal(detected.bridge, null);
      assert.equal(detected.capability.offlinePolicy.externalHosting, false);
    }
    assert.equal(isDesktopBridge(bridge), true);
    assert.equal(isDesktopBridge({ ...bridge, extra: () => undefined }), false);
    const throwingScope: Record<string, unknown> = {};
    Object.defineProperty(throwingScope, DESKTOP_BRIDGE_GLOBAL, {
      get() {
        throw new Error("blocked");
      },
    });
    assert.equal(detectDesktopHost(throwingScope).capability, BROWSER_HOST_CAPABILITY);
    assert.equal(createDesktopStudioClient.length >= 1, true);
  });
});

describe("desktop StudioClient transport parity and strict validation", () => {
  it("routes client operations to named bridge methods and rejects malformed payloads exactly like HTTP", async (t) => {
    const calls: Array<{ readonly method: string; readonly args: readonly unknown[] }> = [];
    const bridge = createBridgeWith({
      listSources: async (...args) => {
        calls.push({ method: "listSources", args });
        return [];
      },
      saveBrandKit: async (...args) => {
        calls.push({ method: "saveBrandKit", args });
        return {
          workspaceId: "growth",
          preset: "theorvane",
          name: "Brand",
          accent: "#EA1C6F",
          ink: "#17131A",
          paper: "#F7F3EC",
          tone: BRAND_TONES[0],
          mediaAssets: [],
          revision: 1,
          createdAt: "2026-12-30T00:00:00.000Z",
          updatedAt: "2026-12-30T00:00:00.000Z",
        };
      },
    });
    const client = createDesktopStudioClient(bridge);
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (() => {
      throw new Error("network forbidden in desktop transport");
    }) as typeof fetch;
    try {
      assert.deepEqual(await client.listSources("growth"), []);
      assert.deepEqual(calls[0], { method: "listSources", args: ["growth"] });
      const input = {
        name: "Brand",
        accent: "#EA1C6F",
        ink: "#17131A",
        paper: "#F7F3EC",
        tone: BRAND_TONES[0],
        mediaAssets: [] as const,
      };
      await assert.rejects(
        () => client.saveBrandKit("growth", input, { expectedRevision: 1 }),
        (error: unknown) =>
          error instanceof StudioClientError &&
          error.code === "unavailable" &&
          error.message === "Unexpected response from the local Studio service.",
      );
      assert.equal(calls[1]?.method, "saveBrandKit");
      const args = calls[1]?.args as readonly [string, unknown, unknown];
      assert.equal(args[0], "growth");
      assert.deepEqual(args[1], input);
      assert.deepEqual(args[2], { expectedRevision: 1 });
    } finally {
      globalThis.fetch = originalFetch;
    }

    // ID, revision, snapshot digest, and timestamp tampering reject identically on both transports.
    const harness = makeHarness(t);
    const service = harness.service;
    const source = service.saveSource("growth", {
      input: { kind: "manual", content: "target fixture source" },
    });
    assert.equal(source.ok, true);
    if (!source.ok) return;
    const draft = service.saveDraft("growth", { sourceId: source.source.id });
    assert.equal(draft.ok, true);
    if (!draft.ok) return;
    const job = service.createVideoJob("growth", {
      draftId: draft.draft.id,
      expectedDraftRevision: draft.draft.revision,
      expectedBrandRevision: draft.draft.brandSnapshot.brandRevision,
      format: "9:16",
      channel: "youtube",
    });
    assert.equal(job.ok, true);
    if (!job.ok) return;
    const artifact = service.saveVideoArtifact("growth", {
      jobId: job.job.id,
      expectedJobRevision: job.job.revision,
      kind: "fallback-image",
      filename: "parity.png",
      mimeType: "image/png",
      bytesBase64: PNG,
    });
    assert.equal(artifact.ok, true);
    if (!artifact.ok) return;
    const slot = kstSlotAt(Date.now() + 2 * 60 * 60 * 1000);
    const createdTarget = service.createTarget("growth", {
      jobId: artifact.job.id,
      expectedJobRevision: artifact.job.revision,
      expectedDraftRevision: draft.draft.revision,
      expectedBrandRevision: draft.draft.brandSnapshot.brandRevision,
      input: {
        artifactId: artifact.artifact.id,
        format: "9:16",
        channel: "youtube",
        account: "@theorvane",
        title: "Parity target",
        caption: "Parity caption",
        scheduledDate: slot.date,
        scheduledTime: slot.time,
      },
    });
    assert.equal(createdTarget.ok, true);
    if (!createdTarget.ok) return;
    const targetData = service.getTargetStudio("growth");
    assert.equal(targetData.ok, true);
    if (!targetData.ok) return;
    const validTarget = targetData.targets[0];
    assert.ok(validTarget !== undefined);
    if (validTarget === undefined) return;

    const tamperings: Array<{
      readonly label: string;
      readonly change: Partial<typeof validTarget>;
    }> = [
      { label: "id", change: { id: "not-a-target-id" } },
      { label: "revision", change: { revision: 0 } },
      { label: "digest", change: { bindingSha256: "0".repeat(64) } },
      { label: "timestamp", change: { createdAt: "2026-12-30 00:00:00" } },
    ];
    for (const tampering of tamperings) {
      const tampered = { ...validTarget, ...tampering.change };
      const payload: TargetStudioData = { targets: [tampered], approvals: [] };
      const httpClient = stubHttpClient(payload);
      const desktopClient = createDesktopStudioClient(
        createBridgeWith({ getTargetStudio: async () => payload }),
      );
      const httpError = await captureClientError(() => httpClient.getTargetStudio("growth"));
      const desktopError = await captureClientError(() => desktopClient.getTargetStudio("growth"));
      assert.deepEqual(desktopError, httpError, tampering.label);
      assert.equal(httpError.code, "unavailable", tampering.label);
      assert.equal(
        httpError.message,
        "Unexpected response from the local Studio service.",
        tampering.label,
      );
    }

    // Revision transition mismatch (server returning an unchanged revision) rejects identically.
    const brandKit = service.getBrandKit("growth");
    assert.equal(brandKit.ok, true);
    if (!brandKit.ok) return;
    const unchangedBrandPayload = { brandKit: brandKit.brandKit };
    const httpBrand = stubHttpClient(unchangedBrandPayload);
    const desktopBrand = createDesktopStudioClient(
      createBridgeWith({ saveBrandKit: async () => brandKit.brandKit }),
    );
    const brandInput = {
      name: brandKit.brandKit.name,
      accent: brandKit.brandKit.accent,
      ink: brandKit.brandKit.ink,
      paper: brandKit.brandKit.paper,
      tone: brandKit.brandKit.tone,
      mediaAssets: brandKit.brandKit.mediaAssets,
    };
    const httpBrandError = await captureClientError(() =>
      httpBrand.saveBrandKit("growth", brandInput, { expectedRevision: 1 }),
    );
    const desktopBrandError = await captureClientError(() =>
      desktopBrand.saveBrandKit("growth", brandInput, { expectedRevision: 1 }),
    );
    assert.deepEqual(desktopBrandError, httpBrandError);
    assert.equal(httpBrandError.code, "unavailable");

    // Malformed response bodies map identically.
    const malformedHttp = stubHttpClient("not-an-object");
    const malformedDesktop = createDesktopStudioClient(
      createBridgeWith({ listSources: async () => undefined }),
    );
    const malformedHttpError = await captureClientError(() => malformedHttp.listSources("growth"));
    const malformedDesktopError = await captureClientError(() =>
      malformedDesktop.listSources("growth"),
    );
    assert.deepEqual(malformedDesktopError, malformedHttpError);
    assert.equal(malformedHttpError.code, "unavailable");
    assert.equal(malformedHttpError.message, "Unexpected response from the local Studio service.");
  });

  it("maps structured IPC errors to the same StudioClientError codes and messages as HTTP", async () => {
    const cases: readonly {
      readonly code: "invalid" | "conflict" | "unavailable";
      readonly status: number;
      readonly message: string;
      readonly issues?: readonly string[];
    }[] = [
      { code: "invalid", status: 400, message: "Bad payload.", issues: ["field is invalid"] },
      { code: "conflict", status: 409, message: "Revision conflict." },
      { code: "conflict", status: 409, message: "Stale target.", issues: ["reload"] },
      { code: "unavailable", status: 503, message: "Local Studio service request failed." },
    ];
    for (const testCase of cases) {
      const payload = {
        error: {
          code: testCase.code,
          message: testCase.message,
          ...(testCase.issues === undefined ? {} : { issues: testCase.issues }),
        },
      };
      const httpClient = stubHttpClient(payload, testCase.status);
      const desktopClient = createDesktopStudioClient(
        createBridgeWith({
          listSources: async () => {
            throw new DesktopIpcError(testCase.code, testCase.message, testCase.issues);
          },
        }),
      );
      const httpError = await captureClientError(() => httpClient.listSources("growth"));
      const desktopError = await captureClientError(() => desktopClient.listSources("growth"));
      assert.deepEqual(desktopError, httpError);
      assert.equal(httpError.code, testCase.code);
      assert.equal(httpError.message, testCase.message);
      assert.deepEqual(httpError.issues, testCase.issues);
    }
    const genericHttp = stubHttpClient({}, 409);
    const genericDesktop = createDesktopStudioClient(
      createBridgeWith({
        listSources: async () => {
          throw new DesktopIpcError("conflict", "Revision conflict.");
        },
      }),
    );
    assert.deepEqual(
      await captureClientError(() => genericDesktop.listSources("growth")),
      await captureClientError(() => genericHttp.listSources("growth")),
    );
  });
});

describe("desktop host harness full workflow and HTTP parity", () => {
  it("gates desktop Studio and auth calls through the same local session rules as HTTP", async (t) => {
    const harness = makeHarness(t);
    const client = createDesktopStudioClient(harness.bridge);
    await assert.rejects(
      () => client.listSources("growth"),
      (error: unknown) =>
        error instanceof StudioClientError &&
        error.code === "unauthorized" &&
        error.message === "로그인이 필요합니다.",
    );
    const desktopAuth = createDesktopAuthClient(harness.bridge);
    const initialStatus = await desktopAuth.getStatus();
    assert.deepEqual(initialStatus, {
      authenticated: false,
      user: null,
      allowSignup: true,
      hasUsers: false,
    });
    const registered = await desktopAuth.register(
      "desktop-auth@example.com",
      "desktop-auth-password-1",
    );
    assert.equal(registered.user.role, "admin");
    assert.equal(registered.user.email, "desktop-auth@example.com");
    assert.equal(registered.allowSignup, true);
    assert.equal(registered.hasUsers, true);
    assert.equal("sessionToken" in (registered as unknown as Record<string, unknown>), false);
    const authedStatus = await desktopAuth.getStatus();
    assert.equal(authedStatus.authenticated, true);
    assert.equal(authedStatus.user?.email, "desktop-auth@example.com");
    const serviceSources = harness.service.listSources("growth");
    assert.equal(serviceSources.ok, true);
    if (serviceSources.ok) {
      assert.deepEqual(await client.listSources("growth"), serviceSources.sources);
    }
    const adminSettings = await desktopAuth.getAdminSettings();
    assert.equal(adminSettings.allowSignup, true);
    assert.equal(adminSettings.users.length, 1);
    const updated = await desktopAuth.updateAdminSettings(false);
    assert.equal(updated.allowSignup, false);
    await assert.rejects(
      () => desktopAuth.register("blocked@example.com", "blocked-password-1"),
      (error: unknown) => error instanceof AuthClientError && error.code === "forbidden",
    );
    await desktopAuth.logout();
    const afterLogout = await desktopAuth.getStatus();
    assert.equal(afterLogout.authenticated, false);
    await assert.rejects(
      () => client.listSources("growth"),
      (error: unknown) => error instanceof StudioClientError && error.code === "unauthorized",
    );
    const loggedIn = await desktopAuth.login("desktop-auth@example.com", "desktop-auth-password-1");
    assert.equal(loggedIn.user.role, "admin");
    assert.equal((await desktopAuth.getStatus()).authenticated, true);
    assert.equal((await client.listSources("growth")).length >= 2, true);
  });

  it("exercises the full offline workflow through preload IPC and matches HTTP reads", {
    timeout: 60000,
  }, async (t) => {
    let clockMs = FIXED_CLOCK;
    const harness = makeHarness(t, { now: () => new Date(clockMs) });
    const registration = harness.authService.register({
      email: "desktop-workflow@example.com",
      password: "desktop-workflow-password-1",
    });
    assert.equal(registration.ok, true);
    if (!registration.ok) return;
    const sessionToken = registration.token;
    const workflowLogin = await harness.bridge.login(
      "desktop-workflow@example.com",
      "desktop-workflow-password-1",
    );
    assert.equal(workflowLogin.user.role, "admin");
    const client = createDesktopStudioClient(harness.bridge);
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (() => {
      throw new Error("network forbidden in desktop transport");
    }) as typeof fetch;

    try {
      const growthSources = await client.listSources("growth");
      assert.equal(growthSources.length, 2);
      assert.deepEqual(await client.listSources("launch"), []);

      const created = await client.saveSource("growth", {
        kind: "manual",
        content: "Manual facts for desktop host.",
        title: "Desktop Manual",
      });
      assert.equal(created.revision, 1);
      assert.equal(created.provenance, "pasted");
      const edited = await client.saveSource(
        "growth",
        { kind: "manual", content: "Updated manual facts.", title: "Desktop Manual" },
        { sourceId: created.id, expectedRevision: 1 },
      );
      assert.equal(edited.id, created.id);
      assert.equal(edited.revision, 2);
      await assert.rejects(
        () =>
          client.saveSource(
            "growth",
            { kind: "manual", content: "Stale edit." },
            { sourceId: created.id, expectedRevision: 1 },
          ),
        (error: unknown) => error instanceof StudioClientError && error.code === "conflict",
      );
      await assert.rejects(
        () =>
          client.saveSource("growth", {
            kind: "webpage",
            url: "https://example.com/url-only",
          }),
        (error: unknown) =>
          error instanceof StudioClientError &&
          error.code === "invalid" &&
          error.issues?.some((issue) => issue.includes("Paste facts")),
      );
      const sampled = await client.saveSource(
        "growth",
        { kind: "webpage", url: "https://example.com/sample", title: "Sample Page" },
        { useSample: true },
      );
      assert.equal(sampled.provenance, "explicit-sample");
      await assert.rejects(
        () =>
          client.saveSource("growth", {
            kind: "webpage",
            url: "https://user:pass@example.com/secret",
            content: "credentials must be rejected",
          }),
        (error: unknown) => error instanceof StudioClientError && error.code === "invalid",
      );

      const brand = await client.getBrandKit("growth");
      assert.equal(brand.revision, 1);
      const savedBrand = await client.saveBrandKit(
        "growth",
        {
          name: "Desktop Brand",
          accent: "#112233",
          ink: "#101010",
          paper: "#FFFFFF",
          tone: BRAND_TONES[0],
          mediaAssets: [],
        },
        { expectedRevision: brand.revision },
      );
      assert.equal(savedBrand.revision, 2);
      assert.equal(savedBrand.name, "Desktop Brand");
      await assert.rejects(
        () =>
          client.saveBrandKit(
            "growth",
            {
              name: "Stale Brand",
              accent: "#EA1C6F",
              ink: "#17131A",
              paper: "#F7F3EC",
              tone: BRAND_TONES[0],
              mediaAssets: [],
            },
            { expectedRevision: 1 },
          ),
        (error: unknown) =>
          error instanceof StudioClientError &&
          error.code === "conflict" &&
          /Brand kit revision is stale/.test(error.message),
      );

      const settings = await client.getSettings("growth");
      assert.equal(settings.externalHosting, false);
      await assert.rejects(
        () =>
          client.saveSettings(
            "growth",
            {
              defaultFormats: settings.defaultFormats,
              scheduleTimezone: "Asia/Seoul",
              scheduleSlotMinutes: 15,
              connections: settings.connections,
              monthlyBudgetKrw: 300000,
              externalHosting: true as false,
            },
            { expectedRevision: settings.revision },
          ),
        (error: unknown) =>
          error instanceof StudioClientError &&
          error.code === "invalid" &&
          error.issues?.some((issue) => issue.includes("externalHosting")),
      );
      const savedSettings = await client.saveSettings(
        "growth",
        {
          defaultFormats: ["16:9", "9:16"],
          scheduleTimezone: "Asia/Seoul",
          scheduleSlotMinutes: 30,
          connections: { youtube: true, instagram: true, tiktok: true },
          monthlyBudgetKrw: 300000,
          externalHosting: false,
        },
        { expectedRevision: settings.revision },
      );
      assert.equal(savedSettings.revision, 2);
      assert.deepEqual(savedSettings.defaultFormats, ["9:16", "16:9"]);
      assert.equal(savedSettings.scheduleSlotMinutes, 30);
      await assert.rejects(
        () =>
          client.saveSettings(
            "growth",
            {
              defaultFormats: ["9:16"],
              scheduleTimezone: "Asia/Seoul",
              scheduleSlotMinutes: 15,
              connections: { youtube: true, instagram: false, tiktok: false },
              monthlyBudgetKrw: 300000,
              externalHosting: false,
            },
            { expectedRevision: 1 },
          ),
        (error: unknown) => error instanceof StudioClientError && error.code === "conflict",
      );

      const launchSettings = await client.getSettings("launch");
      const launchBrand = await client.getBrandKit("launch");
      const resetLaunch = await client.resetWorkspaceConfig("launch", {
        expectedBrandRevision: launchBrand.revision,
        expectedSettingsRevision: launchSettings.revision,
      });
      assert.equal(resetLaunch.brandKit.revision, launchBrand.revision + 1);
      assert.equal(resetLaunch.settings.revision, launchSettings.revision + 1);
      await assert.rejects(
        () =>
          client.resetWorkspaceConfig("launch", {
            expectedBrandRevision: launchBrand.revision,
            expectedSettingsRevision: resetLaunch.settings.revision,
          }),
        (error: unknown) => error instanceof StudioClientError && error.code === "conflict",
      );

      assert.deepEqual(await client.listDrafts("launch"), []);
      const createdDraft = await client.createDraft("growth", {
        sourceId: edited.id,
        name: "Desktop Story",
      });
      const draft = createdDraft.draft;
      assert.equal(draft.revision, 1);
      assert.equal(draft.sourceId, edited.id);
      assert.equal(draft.brandSnapshot.brandRevision, 2);
      assert.equal(createdDraft.composerState.activeDraftId, draft.id);
      const draftInput = {
        name: "Desktop Story Edited",
        tone: draft.tone,
        scenes: draft.scenes.map((scene) => ({ ...scene })),
        channelCopies: draft.channelCopies,
        captionsEnabled: draft.captionsEnabled,
      };
      const savedDraft = await client.saveDraft("growth", draftInput, {
        draftId: draft.id,
        expectedRevision: draft.revision,
      });
      assert.equal(savedDraft.revision, 2);
      assert.equal(savedDraft.name, "Desktop Story Edited");
      await assert.rejects(
        () =>
          client.saveDraft("growth", draftInput, {
            draftId: draft.id,
            expectedRevision: 1,
          }),
        (error: unknown) => error instanceof StudioClientError && error.code === "conflict",
      );
      const secondBrand = await client.saveBrandKit(
        "growth",
        {
          name: "Desktop Brand 2",
          accent: "#112233",
          ink: "#101010",
          paper: "#FFFFFF",
          tone: BRAND_TONES[0],
          mediaAssets: [],
        },
        { expectedRevision: 2 },
      );
      assert.equal(secondBrand.revision, 3);
      const draftsAfterBrand = await client.listDrafts("growth");
      assert.equal(draftsAfterBrand[0]?.brandSnapshotStale, true);
      const reapplied = await client.reapplyDraftBrand("growth", {
        draftId: draft.id,
        expectedRevision: savedDraft.revision,
      });
      assert.equal(reapplied.revision, 3);
      assert.equal(reapplied.brandSnapshotStale, false);
      assert.equal(reapplied.brandSnapshot.brandRevision, 3);
      const composer = await client.getComposerState("growth");
      const savedComposer = await client.saveComposerState(
        "growth",
        {
          activeDraftId: reapplied.id,
          previewFormat: "16:9",
          previewChannel: "youtube",
          selectedSceneRole: "hook",
        },
        { expectedRevision: composer.revision },
      );
      assert.equal(savedComposer.revision, composer.revision + 1);
      assert.equal(savedComposer.previewFormat, "16:9");
      await assert.rejects(
        () =>
          client.saveComposerState(
            "growth",
            {
              activeDraftId: reapplied.id,
              previewFormat: "9:16",
              previewChannel: "youtube",
              selectedSceneRole: "hook",
            },
            { expectedRevision: composer.revision },
          ),
        (error: unknown) => error instanceof StudioClientError && error.code === "conflict",
      );

      const createdJob = await client.createVideoJob("growth", {
        draftId: reapplied.id,
        expectedDraftRevision: reapplied.revision,
        expectedBrandRevision: secondBrand.revision,
        format: "9:16",
        channel: "youtube",
      });
      assert.equal(createdJob.job.status, "ready");
      assert.equal(createdJob.job.revision, 1);
      assert.equal(createdJob.videoState.activeJobId, createdJob.job.id);
      const savedArtifact = await client.saveVideoArtifact(
        "growth",
        {
          kind: "fallback-image",
          filename: "desktop-export.png",
          mimeType: "image/png",
          bytesBase64: PNG,
        },
        { jobId: createdJob.job.id, expectedJobRevision: createdJob.job.revision },
      );
      assert.equal(savedArtifact.job.revision, 2);
      assert.equal(savedArtifact.job.status, "fallback");
      assert.equal(savedArtifact.artifact.byteSize, 8);
      assert.equal(savedArtifact.artifact.filename, "desktop-export.png");
      const videoStudio = await client.getVideoStudio("growth");
      assert.equal(videoStudio.jobs.length, 1);
      assert.equal(videoStudio.artifacts.length, 1);
      assert.equal(videoStudio.videoState.activeJobId, createdJob.job.id);
      const bytes = await client.getVideoArtifactContent("growth", savedArtifact.artifact.id, {
        byteSize: savedArtifact.artifact.byteSize,
        sha256: savedArtifact.artifact.sha256,
      });
      assert.deepEqual([...bytes], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      await assert.rejects(
        () =>
          client.getVideoArtifactContent("growth", savedArtifact.artifact.id, {
            byteSize: savedArtifact.artifact.byteSize,
            sha256: "0".repeat(64),
          }),
        (error: unknown) => error instanceof StudioClientError && error.code === "unavailable",
      );
      const savedVideoState = await client.saveVideoStudioState(
        "growth",
        {
          activeDraftId: reapplied.id,
          activeJobId: savedArtifact.job.id,
          previewFormat: "16:9",
          previewChannel: "instagram",
          selectedSceneRole: "problem",
        },
        { expectedRevision: videoStudio.videoState.revision },
      );
      assert.equal(savedVideoState.revision, videoStudio.videoState.revision + 1);
      assert.equal(savedVideoState.previewChannel, "instagram");
      await assert.rejects(
        () =>
          client.saveVideoStudioState(
            "growth",
            {
              activeDraftId: reapplied.id,
              activeJobId: savedArtifact.job.id,
              previewFormat: "9:16",
              previewChannel: "youtube",
              selectedSceneRole: "hook",
            },
            { expectedRevision: videoStudio.videoState.revision },
          ),
        (error: unknown) => error instanceof StudioClientError && error.code === "conflict",
      );

      const initialCost = await client.getCostStudio("growth");
      assert.equal(initialCost.budget.availableKrw, 300000);
      assert.equal(initialCost.budget.realSpentKrw, 0);
      const estimateResponse = await client.createCostEstimate("growth", {
        jobId: savedArtifact.job.id,
        expectedJobRevision: savedArtifact.job.revision,
        expectedDraftRevision: reapplied.revision,
        expectedBrandRevision: secondBrand.revision,
      });
      assert.equal(estimateResponse.estimate.status, "pending");
      assert.equal(estimateResponse.estimate.totalKrw, 29000);
      await assert.rejects(
        () =>
          client.approveCostEstimate("growth", {
            estimateId: estimateResponse.estimate.id,
            expectedRevision: estimateResponse.estimate.revision,
            executionMode: "real" as never,
            confirmedTotalKrw: 29000,
          }),
        (error: unknown) =>
          error instanceof StudioClientError &&
          error.code === "invalid" &&
          /Only simulated execution mode/.test(error.message),
      );
      const approved = await client.approveCostEstimate("growth", {
        estimateId: estimateResponse.estimate.id,
        expectedRevision: estimateResponse.estimate.revision,
        executionMode: "simulated",
        confirmedTotalKrw: 29000,
      });
      assert.equal(approved.approval.status, "reserved");
      assert.equal(approved.approval.spendKind, "simulated");
      assert.equal(approved.ledgerEntry.entryType, "reserve");
      const consumed = await client.consumeCostApproval("growth", {
        approvalId: approved.approval.id,
        expectedRevision: approved.approval.revision,
        executionMode: "simulated",
      });
      assert.equal(consumed.approval.status, "consumed");
      assert.equal(consumed.ledgerEntry.entryType, "consume");
      assert.equal(consumed.budget.simulatedSpentKrw, 29000);
      assert.equal(consumed.budget.realSpentKrw, 0);
      assert.equal(consumed.budget.availableKrw, 271000);
      const secondEstimate = await client.createCostEstimate("growth", {
        jobId: savedArtifact.job.id,
        expectedJobRevision: savedArtifact.job.revision,
        expectedDraftRevision: reapplied.revision,
        expectedBrandRevision: secondBrand.revision,
      });
      const secondApproval = await client.approveCostEstimate("growth", {
        estimateId: secondEstimate.estimate.id,
        expectedRevision: secondEstimate.estimate.revision,
        executionMode: "simulated",
        confirmedTotalKrw: 29000,
      });
      const released = await client.releaseCostApproval("growth", {
        approvalId: secondApproval.approval.id,
        expectedRevision: secondApproval.approval.revision,
        disposition: "declined",
      });
      assert.equal(released.approval.status, "declined");
      assert.equal(released.ledgerEntry.entryType, "release");
      assert.equal(released.budget.availableKrw, 271000);

      const targetInput = {
        artifactId: savedArtifact.artifact.id,
        format: "9:16" as const,
        channel: "youtube" as const,
        account: "@theorvane",
        title: "Desktop Target",
        caption: "Desktop target caption",
      };
      const slot1 = kstSlotAt(clockMs + 2 * 60 * 60 * 1000);
      const createdTarget = await client.createTarget("growth", {
        jobId: savedArtifact.job.id,
        expectedJobRevision: savedArtifact.job.revision,
        expectedDraftRevision: reapplied.revision,
        expectedBrandRevision: secondBrand.revision,
        input: { ...targetInput, scheduledDate: slot1.date, scheduledTime: slot1.time },
      });
      assert.equal(createdTarget.target.status, "draft");
      assert.equal(createdTarget.target.revision, 1);
      const savedTarget = await client.saveTarget("growth", {
        targetId: createdTarget.target.id,
        expectedRevision: createdTarget.target.revision,
        input: {
          ...targetInput,
          title: "Desktop Target Edited",
          scheduledDate: slot1.date,
          scheduledTime: slot1.time,
        },
      });
      assert.equal(savedTarget.target.revision, 2);
      assert.equal(savedTarget.target.title, "Desktop Target Edited");
      const approvedTarget = await client.approveTarget("growth", {
        targetId: savedTarget.target.id,
        expectedRevision: savedTarget.target.revision,
        confirmedBindingSha256: savedTarget.target.bindingSha256,
      });
      assert.equal(approvedTarget.target.status, "approved");
      assert.equal(approvedTarget.target.revision, 3);
      assert.ok(approvedTarget.approval !== null);
      assert.equal(approvedTarget.approval?.bindingSha256, savedTarget.target.bindingSha256);

      clockMs += 4 * 60 * 60 * 1000;
      const claim = await client.claimPublishTarget("growth", {
        targetId: approvedTarget.target.id,
        expectedRevision: approvedTarget.target.revision,
        confirmedBindingSha256: approvedTarget.target.bindingSha256,
        idempotencyKey: "idem_desktop_claim_1",
        simulatedOutcome: "unknown",
      });
      assert.equal(claim.applied, true);
      assert.equal(claim.attempt.status, "unknown");
      assert.equal(claim.receipt.outcome, "unknown");
      await assert.rejects(
        () =>
          client.retryPublishAttempt("growth", {
            attemptId: claim.attempt.id,
            expectedAttemptRevision: claim.attempt.revision,
            idempotencyKey: "idem_desktop_retry_unknown_1",
            simulatedOutcome: "published",
          }),
        (error: unknown) => error instanceof StudioClientError && error.code === "conflict",
      );
      const replay = await client.claimPublishTarget("growth", {
        targetId: approvedTarget.target.id,
        expectedRevision: approvedTarget.target.revision,
        confirmedBindingSha256: approvedTarget.target.bindingSha256,
        idempotencyKey: "idem_desktop_claim_1",
        simulatedOutcome: "unknown",
      });
      assert.equal(replay.applied, false);
      assert.equal(replay.attempt.id, claim.attempt.id);
      clockMs += 5 * 60 * 1000;
      const reconciled = await client.reconcilePublishAttempt("growth", {
        attemptId: claim.attempt.id,
        expectedAttemptRevision: claim.attempt.revision,
        idempotencyKey: "idem_desktop_reconcile_1",
        resolvedOutcome: "published",
      });
      assert.equal(reconciled.attempt.revision, 2);
      assert.equal(reconciled.receipt.reconciledFromUnknown, true);
      assert.equal(reconciled.receipt.outcome, "published");

      const slot2 = kstSlotAt(clockMs + 2 * 60 * 60 * 1000);
      const target2 = await client.createTarget("growth", {
        jobId: savedArtifact.job.id,
        expectedJobRevision: savedArtifact.job.revision,
        expectedDraftRevision: reapplied.revision,
        expectedBrandRevision: secondBrand.revision,
        input: {
          ...targetInput,
          title: "Retry Target",
          account: "@theorvane",
          scheduledDate: slot2.date,
          scheduledTime: slot2.time,
        },
      });
      const target2Approved = await client.approveTarget("growth", {
        targetId: target2.target.id,
        expectedRevision: target2.target.revision,
        confirmedBindingSha256: target2.target.bindingSha256,
      });
      clockMs += 3 * 60 * 60 * 1000;
      const failedClaim = await client.claimPublishTarget("growth", {
        targetId: target2Approved.target.id,
        expectedRevision: target2Approved.target.revision,
        confirmedBindingSha256: target2Approved.target.bindingSha256,
        idempotencyKey: "idem_desktop_claim_failed_1",
        simulatedOutcome: "failed",
      });
      assert.equal(failedClaim.receipt.outcome, "failed");
      const retried = await client.retryPublishAttempt("growth", {
        attemptId: failedClaim.attempt.id,
        expectedAttemptRevision: failedClaim.attempt.revision,
        idempotencyKey: "idem_desktop_retry_1",
        simulatedOutcome: "published",
      });
      assert.equal(retried.attempt.attemptNumber, 2);
      assert.equal(retried.attempt.parentAttemptId, failedClaim.attempt.id);
      assert.equal(retried.receipt.outcome, "published");

      const slot3 = kstSlotAt(clockMs + 2 * 60 * 60 * 1000);
      const target3 = await client.createTarget("growth", {
        jobId: savedArtifact.job.id,
        expectedJobRevision: savedArtifact.job.revision,
        expectedDraftRevision: reapplied.revision,
        expectedBrandRevision: secondBrand.revision,
        input: {
          ...targetInput,
          title: "Revoke Target",
          account: "@theorvane",
          scheduledDate: slot3.date,
          scheduledTime: slot3.time,
        },
      });
      const target3Approved = await client.approveTarget("growth", {
        targetId: target3.target.id,
        expectedRevision: target3.target.revision,
        confirmedBindingSha256: target3.target.bindingSha256,
      });
      const revoked = await client.revokeTarget("growth", {
        targetId: target3Approved.target.id,
        expectedRevision: target3Approved.target.revision,
      });
      assert.equal(revoked.target.status, "revoked");
      assert.equal(revoked.target.revokedReason, "manual");
      assert.equal(revoked.approval?.revokeReason, "manual");

      const queue = await client.getQueueStudio("growth");
      assert.equal(queue.receipts.length, 3);
      assert.equal(queue.attempts.length, 3);
      const analytics = await client.getAnalyticsStudio("growth");
      assert.equal(analytics.analytics.totalReceipts, 3);
      assert.equal(analytics.analytics.totalRetries, 1);
      assert.equal(analytics.analytics.totalReconciliations, 1);
      assert.equal(analytics.analytics.outcomes.published, 2);
      assert.equal(analytics.analytics.outcomes.failed, 1);
      assert.equal(analytics.analytics.pendingUnknown, 0);

      assert.equal(
        harness.invokedChannels.every((channel) => DESKTOP_IPC_CHANNEL_SET.has(channel)),
        true,
      );
      assert.ok(harness.invokedChannels.includes("studio:listSources"));
      assert.ok(harness.invokedChannels.includes("studio:getAnalyticsStudio"));
    } finally {
      globalThis.fetch = originalFetch;
    }

    // Same SQLite service through loopback HTTP versus desktop IPC validates identically.
    const server = createStudioHttpServer({
      service: harness.service,
      authService: harness.authService,
    });
    const { origin } = await server.listen(0);
    t.after(async () => {
      await server.close();
    });
    const httpFetch: typeof fetch = async (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set("Origin", origin);
      headers.set("Cookie", `adfuse_session=${encodeURIComponent(sessionToken)}`);
      return await fetch(input, { ...init, headers });
    };
    const httpClient = createStudioClient({
      fetch: httpFetch,
      documentBase: `${origin}/`,
    });

    for (const workspaceId of ["growth", "launch"] as const) {
      assert.deepEqual(
        await client.listSources(workspaceId),
        await httpClient.listSources(workspaceId),
      );
      assert.deepEqual(
        await client.getBrandKit(workspaceId),
        await httpClient.getBrandKit(workspaceId),
      );
      assert.deepEqual(
        await client.getSettings(workspaceId),
        await httpClient.getSettings(workspaceId),
      );
      assert.deepEqual(
        await client.listDrafts(workspaceId),
        await httpClient.listDrafts(workspaceId),
      );
      assert.deepEqual(
        await client.getComposerState(workspaceId),
        await httpClient.getComposerState(workspaceId),
      );
      assert.deepEqual(
        await client.getVideoStudio(workspaceId),
        await httpClient.getVideoStudio(workspaceId),
      );
      assert.deepEqual(
        await client.getCostStudio(workspaceId),
        await httpClient.getCostStudio(workspaceId),
      );
      assert.deepEqual(
        await client.getTargetStudio(workspaceId),
        await httpClient.getTargetStudio(workspaceId),
      );
      assert.deepEqual(
        await client.getQueueStudio(workspaceId),
        await httpClient.getQueueStudio(workspaceId),
      );
      assert.deepEqual(
        await client.getAnalyticsStudio(workspaceId),
        await httpClient.getAnalyticsStudio(workspaceId),
      );
    }
    const growthVideo = await client.getVideoStudio("growth");
    const artifact = growthVideo.artifacts[0];
    assert.ok(artifact !== undefined);
    if (artifact !== undefined) {
      const expected = { byteSize: artifact.byteSize, sha256: artifact.sha256 };
      const desktopBytes = await client.getVideoArtifactContent("growth", artifact.id, expected);
      const httpBytes = await httpClient.getVideoArtifactContent("growth", artifact.id, expected);
      assert.deepEqual([...desktopBytes], [...httpBytes]);
    }

    const brand = await client.getBrandKit("growth");
    assert.ok(brand.revision > 1);
    const staleBrandInput = {
      name: "Stale Brand",
      accent: "#EA1C6F",
      ink: "#17131A",
      paper: "#F7F3EC",
      tone: BRAND_TONES[0],
      mediaAssets: [],
    };
    const desktopConflict = await captureClientError(() =>
      client.saveBrandKit("growth", staleBrandInput, { expectedRevision: 1 }),
    );
    const httpConflict = await captureClientError(() =>
      httpClient.saveBrandKit("growth", staleBrandInput, { expectedRevision: 1 }),
    );
    assert.deepEqual(desktopConflict, httpConflict);
    assert.equal(desktopConflict.code, "conflict");
    assert.match(desktopConflict.message, /Brand kit revision is stale/);
    const settings = await client.getSettings("growth");
    const badSettingsInput = {
      defaultFormats: settings.defaultFormats,
      scheduleTimezone: "Asia/Seoul" as const,
      scheduleSlotMinutes: settings.scheduleSlotMinutes,
      connections: settings.connections,
      monthlyBudgetKrw: settings.monthlyBudgetKrw,
      externalHosting: true as false,
    };
    const desktopInvalid = await captureClientError(() =>
      client.saveSettings("growth", badSettingsInput, { expectedRevision: settings.revision }),
    );
    const httpInvalid = await captureClientError(() =>
      httpClient.saveSettings("growth", badSettingsInput, { expectedRevision: settings.revision }),
    );
    assert.deepEqual(desktopInvalid, httpInvalid);
    assert.equal(desktopInvalid.code, "invalid");
    const desktopStaleConflict = await captureClientError(() =>
      client.saveSettings(
        "growth",
        {
          defaultFormats: ["9:16"],
          scheduleTimezone: "Asia/Seoul",
          scheduleSlotMinutes: 15,
          connections: { youtube: true, instagram: false, tiktok: false },
          monthlyBudgetKrw: 300000,
          externalHosting: false,
        },
        { expectedRevision: 1 },
      ),
    );
    const httpStaleConflict = await captureClientError(() =>
      httpClient.saveSettings(
        "growth",
        {
          defaultFormats: ["9:16"],
          scheduleTimezone: "Asia/Seoul",
          scheduleSlotMinutes: 15,
          connections: { youtube: true, instagram: false, tiktok: false },
          monthlyBudgetKrw: 300000,
          externalHosting: false,
        },
        { expectedRevision: 1 },
      ),
    );
    assert.deepEqual(desktopStaleConflict, httpStaleConflict);
    assert.equal(desktopStaleConflict.code, "conflict");
    assert.equal(kstScheduleToUtc("2026-12-31", "12:00")?.scheduledAt, "2026-12-31T03:00:00.000Z");
  });
});
