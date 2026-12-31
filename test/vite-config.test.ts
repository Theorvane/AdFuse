import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createViteConfig } from "../frontend/vite.config.ts";

describe("vite config", () => {
  it("uses relative assets and installs no proxy by default", () => {
    const config = createViteConfig({});
    assert.equal(config.base, "./");
    assert.equal("server" in config, false);
    assert.equal("preview" in config, false);
  });

  it("rejects non-loopback proxy targets before installing a proxy", () => {
    const invalidTargets = [
      "https://example.invalid",
      "http://0.0.0.0:4317",
      "http://127.0.0.1.evil.example:4317",
      "http://user:pass@127.0.0.1:4317",
      "http://[::]:4317",
      "http://127.0.0.1:4317/api",
      "http://127.0.0.1:4317?x=1",
      "file:///tmp/studio",
    ];
    for (const target of invalidTargets) {
      assert.throws(() => createViteConfig({ VITE_API_PROXY_TARGET: target }), /loopback/, target);
    }
  });

  it("installs the dev and preview proxy only for configured loopback targets", () => {
    const config = createViteConfig({ VITE_API_PROXY_TARGET: "http://127.0.0.1:4317" });
    assert.deepEqual(config.server, {
      proxy: { "/api": { target: "http://127.0.0.1:4317", changeOrigin: false } },
    });
    assert.deepEqual(config.preview, {
      proxy: { "/api": { target: "http://127.0.0.1:4317", changeOrigin: false } },
    });

    const custom = createViteConfig({
      VITE_API_BASE: "/studio-api/",
      VITE_API_PROXY_TARGET: "http://localhost:4317/",
    });
    assert.deepEqual(custom.server, {
      proxy: { "/studio-api": { target: "http://localhost:4317", changeOrigin: false } },
    });

    const ipv6 = createViteConfig({ VITE_API_PROXY_TARGET: "http://[::1]:4317" });
    assert.deepEqual(ipv6.preview, {
      proxy: { "/api": { target: "http://[::1]:4317", changeOrigin: false } },
    });
  });

  it("requires a relative API base when the dev proxy is configured", () => {
    assert.throws(
      () =>
        createViteConfig({
          VITE_API_BASE: "https://example.invalid/api/",
          VITE_API_PROXY_TARGET: "http://127.0.0.1:4317",
        }),
      /relative path/,
    );
  });
});
