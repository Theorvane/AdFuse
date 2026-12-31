import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  createDesktopAssetProtocolHandler,
  DESKTOP_ASSET_ORIGIN,
  resolveLocalAsset,
} from "../desktop/assets.ts";
import {
  assertDesktopSecurityPosture,
  DESKTOP_BRIDGE_METHOD_SET,
  DESKTOP_BRIDGE_METHODS,
  DESKTOP_IPC_CHANNEL_SET,
  DESKTOP_IPC_CHANNELS,
  DESKTOP_OFFLINE_POLICY,
  DESKTOP_OPERATIONS,
  DESKTOP_SECURITY_POSTURE,
  desktopOperationForChannel,
  desktopOperationForMethod,
  isDesktopIpcChannel,
  isPlainRecord,
  MAX_DESKTOP_PAYLOAD_BYTES,
  MAX_DESKTOP_VIDEO_PAYLOAD_BYTES,
  normalizeDesktopOrigin,
  senderOriginFromUrl,
  validateJsonPayload,
} from "../src/desktop-contract.ts";

describe("desktop contract: allowlisted preload operations and security posture", () => {
  it("defines exactly 39 named operations and channels with one-to-one mapping", () => {
    assert.equal(DESKTOP_BRIDGE_METHODS.length, 39);
    assert.equal(DESKTOP_IPC_CHANNELS.length, 39);
    assert.equal(DESKTOP_OPERATIONS.length, 39);
    assert.equal(new Set(DESKTOP_BRIDGE_METHODS).size, 39);
    assert.equal(new Set(DESKTOP_IPC_CHANNELS).size, 39);
    for (const operation of DESKTOP_OPERATIONS) {
      assert.equal(desktopOperationForChannel(operation.channel), operation);
      assert.equal(desktopOperationForMethod(operation.method), operation);
      assert.equal(isDesktopIpcChannel(operation.channel), true);
      assert.equal(DESKTOP_BRIDGE_METHOD_SET.has(operation.method), true);
      assert.equal(DESKTOP_IPC_CHANNEL_SET.has(operation.channel), true);
      assert.equal(operation.channel, `studio:${operation.method}`);
      if (operation.kind === "read") {
        assert.deepEqual(operation.payloadKeys, []);
        assert.equal(operation.maxPayloadBytes, MAX_DESKTOP_PAYLOAD_BYTES);
      } else if (operation.kind === "auth") {
        assert.equal(operation.maxPayloadBytes, MAX_DESKTOP_PAYLOAD_BYTES);
        if (
          operation.method === "register" ||
          operation.method === "login" ||
          operation.method === "updateAdminSettings"
        ) {
          assert.ok(operation.payloadKeys.length > 0);
        } else {
          assert.deepEqual(operation.payloadKeys, []);
        }
      } else {
        assert.ok(operation.payloadKeys.length > 0);
      }
    }
    const videoArtifact = desktopOperationForMethod("saveVideoArtifact");
    assert.equal(videoArtifact?.maxPayloadBytes, MAX_DESKTOP_VIDEO_PAYLOAD_BYTES);
    assert.equal(desktopOperationForChannel("studio:invoke"), null);
    assert.equal(desktopOperationForMethod("invoke"), null);
    assert.equal(isDesktopIpcChannel("eval"), false);
  });

  it("enforces strict desktop web preferences and fixed offline policy", () => {
    assert.deepEqual(DESKTOP_SECURITY_POSTURE, {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
    });
    assert.doesNotThrow(() => assertDesktopSecurityPosture({ ...DESKTOP_SECURITY_POSTURE }));
    const insecureVariants: Record<string, unknown>[] = [
      { ...DESKTOP_SECURITY_POSTURE, contextIsolation: false },
      { ...DESKTOP_SECURITY_POSTURE, sandbox: false },
      { ...DESKTOP_SECURITY_POSTURE, nodeIntegration: true },
      { ...DESKTOP_SECURITY_POSTURE, webSecurity: false },
      { ...DESKTOP_SECURITY_POSTURE, allowRunningInsecureContent: true },
      {},
    ];
    for (const variant of insecureVariants) {
      assert.throws(() => assertDesktopSecurityPosture(variant), /must be/);
    }
    assert.deepEqual(DESKTOP_OFFLINE_POLICY, {
      externalHosting: false,
      paidCalls: false,
      externalNetwork: false,
      uploads: false,
    });
    assert.equal(Object.isFrozen(DESKTOP_SECURITY_POSTURE), true);
    assert.equal(Object.isFrozen(DESKTOP_OFFLINE_POLICY), true);
  });

  it("allowlists only loopback http(s) origins and the local adfuse://app protocol", () => {
    assert.equal(normalizeDesktopOrigin("http://127.0.0.1:4317"), "http://127.0.0.1:4317");
    assert.equal(normalizeDesktopOrigin("http://localhost:5173"), "http://localhost:5173");
    assert.equal(normalizeDesktopOrigin("https://127.0.0.1"), "https://127.0.0.1");
    assert.equal(normalizeDesktopOrigin(DESKTOP_ASSET_ORIGIN), DESKTOP_ASSET_ORIGIN);
    for (const invalid of [
      "https://example.com",
      "http://192.168.0.10:4317",
      "file:///tmp/index.html",
      "adfuse://evil",
      "adfuse://app/assets",
      "adfuse://app?x=1",
      "http://user:pass@127.0.0.1:4317",
      "http://127.0.0.1:4317/studio/",
      "http://127.0.0.1:4317/?x=1",
      "null",
      "",
      " http://127.0.0.1:4317",
    ]) {
      assert.equal(normalizeDesktopOrigin(invalid), null, invalid);
    }
    assert.equal(
      senderOriginFromUrl("http://127.0.0.1:4317/studio/#/sources"),
      "http://127.0.0.1:4317",
    );
    assert.equal(senderOriginFromUrl("adfuse://app/index.html"), "adfuse://app");
    assert.equal(senderOriginFromUrl("file:///tmp/index.html"), null);
    assert.equal(senderOriginFromUrl("https://example.com/"), null);
    assert.equal(senderOriginFromUrl("not a url"), null);
  });

  it("rejects non-JSON, cyclic, and oversized IPC payloads", () => {
    assert.equal(validateJsonPayload({ input: { content: "ok" } }, 1024).ok, true);
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    const invalidValues: unknown[] = [
      () => undefined,
      Symbol("x"),
      10n,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      new Date(),
      new Map(),
      { nested: undefined },
      [undefined],
      cyclic,
    ];
    for (const value of invalidValues) {
      const result = validateJsonPayload(value, 1024);
      assert.equal(result.ok, false);
      if (!result.ok) assert.match(result.message, /JSON-compatible/);
    }
    const tooLarge = validateJsonPayload(
      { content: "x".repeat(MAX_DESKTOP_PAYLOAD_BYTES + 1) },
      MAX_DESKTOP_PAYLOAD_BYTES,
    );
    assert.equal(tooLarge.ok, false);
    if (!tooLarge.ok) assert.equal(tooLarge.message, "Request body is too large.");
    const videoTooLarge = validateJsonPayload(
      { bytesBase64: "a".repeat(MAX_DESKTOP_VIDEO_PAYLOAD_BYTES + 1) },
      MAX_DESKTOP_VIDEO_PAYLOAD_BYTES,
    );
    assert.equal(videoTooLarge.ok, false);
    if (!videoTooLarge.ok) assert.equal(videoTooLarge.message, "Request body is too large.");
    assert.equal(isPlainRecord(Object.create(null)), true);
    assert.equal(isPlainRecord(new Date()), false);
  });
});

describe("desktop local asset protocol containment", () => {
  function createStaticDir(t: { after(fn: () => void): void }): {
    readonly root: string;
    readonly outside: string;
  } {
    const base = mkdtempSync(join(tmpdir(), "adfuse-desktop-assets-"));
    const root = join(base, "dist");
    const outside = join(base, "outside");
    mkdirSync(join(root, "assets"), { recursive: true });
    mkdirSync(outside, { recursive: true });
    writeFileSync(join(root, "index.html"), "<!doctype html><title>AdFuse</title>");
    writeFileSync(join(root, "assets", "app.js"), "console.log('offline');");
    writeFileSync(join(root, "secret.txt"), "not an allowed asset type");
    writeFileSync(join(outside, "leak.js"), "console.log('outside');");
    symlinkSync(join(outside, "leak.js"), join(root, "assets", "link.js"));
    t.after(() => rmSync(base, { recursive: true, force: true, maxRetries: 3 }));
    return { root, outside };
  }

  it("serves allowlisted local assets and blocks traversal, symlink escape, and unsafe schemes", (t) => {
    const { root, outside } = createStaticDir(t);
    const handler = createDesktopAssetProtocolHandler({ staticDir: root });
    const index = handler({ method: "GET", url: "adfuse://app/" });
    assert.equal(index.ok, true);
    if (index.ok) {
      assert.equal(index.contentType, "text/html; charset=utf-8");
      assert.equal(
        Buffer.from(index.bytes).toString("utf8"),
        "<!doctype html><title>AdFuse</title>",
      );
    }
    const script = handler({ method: "HEAD", url: "adfuse://app/assets/app.js" });
    assert.equal(script.ok, true);
    if (script.ok) assert.equal(script.contentType, "text/javascript; charset=utf-8");

    const forbiddenUrls = [
      `file://${join(root, "index.html")}`,
      "http://127.0.0.1:4317/assets/app.js",
      "https://example.com/assets/app.js",
      "adfuse://evil/index.html",
      "adfuse://app@evil/index.html",
      "adfuse://app:4317/index.html",
      "adfuse://app/index.html?x=1",
      "adfuse://app/index.html#hash",
      "adfuse://app/../outside/leak.js",
      "adfuse://app/assets/../../outside/leak.js",
      "adfuse://app/%2e%2e/outside/leak.js",
      "adfuse://app/assets%2f..%2f..%2foutside%2fleak.js",
      "adfuse://app/assets\\..\\..\\outside\\leak.js",
      "adfuse://app/assets/link.js",
      "adfuse://app/secret.txt",
      "adfuse://app/assets",
      "adfuse://app/assets/..%2F..%2Foutside/leak.js",
    ];
    for (const url of forbiddenUrls) {
      const result = handler({ method: "GET", url });
      assert.equal(result.ok, false, url);
      if (!result.ok)
        assert.ok(result.status === 403 || result.status === 404, `${url}: ${result.status}`);
    }
    const missing = handler({ method: "GET", url: "adfuse://app/assets/missing.js" });
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.status, 404);
    const wrongMethod = handler({ method: "POST", url: "adfuse://app/assets/app.js" });
    assert.equal(wrongMethod.ok, false);
    if (!wrongMethod.ok) assert.equal(wrongMethod.status, 405);
    assert.equal(
      (handler({ method: "GET", url: "adfuse://app/assets/link.js" }) as { status?: number })
        .status,
      403,
    );
    assert.equal(resolveLocalAsset(outside, "/leak.js").ok, true);
    const directTraversal = resolveLocalAsset(root, "/../outside/leak.js");
    assert.equal(directTraversal.ok, false);
    assert.throws(() => createDesktopAssetProtocolHandler({ staticDir: join(root, "missing") }));
    assert.equal(readFileSync(join(outside, "leak.js"), "utf8"), "console.log('outside');");
  });
});
