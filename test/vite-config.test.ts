import assert from "node:assert/strict";
import { describe, it } from "node:test";

describe("vite config", () => {
  it("does not install an API proxy in Phase 1 even when a proxy target env is set", async () => {
    const previousAssetBase = process.env.VITE_ASSET_BASE;
    const previousProxyTarget = process.env.VITE_API_PROXY_TARGET;
    process.env.VITE_API_PROXY_TARGET = "https://example.invalid";
    delete process.env.VITE_ASSET_BASE;
    try {
      const config = (await import("../frontend/vite.config.ts")).default;
      assert.equal(config.base, "./");
      assert.equal(config.server, undefined);
      assert.equal(config.preview, undefined);
      assert.equal(JSON.stringify(config).includes("example.invalid"), false);
    } finally {
      if (previousAssetBase === undefined) delete process.env.VITE_ASSET_BASE;
      else process.env.VITE_ASSET_BASE = previousAssetBase;
      if (previousProxyTarget === undefined) delete process.env.VITE_API_PROXY_TARGET;
      else process.env.VITE_API_PROXY_TARGET = previousProxyTarget;
    }
  });
});
