import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { isLoopbackHostname } from "../src/studio.ts";

const DEFAULT_API_BASE = "./api/";

function relativeApiPrefix(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed.startsWith("./") && !trimmed.startsWith("/")) return null;
  const pathname = trimmed.startsWith("./") ? `/${trimmed.slice(2)}` : trimmed;
  const normalized = pathname.replace(/\/+$/, "");
  return normalized.length > 0 ? normalized : null;
}

function loopbackProxyTarget(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new Error("VITE_API_PROXY_TARGET must be a loopback http(s) URL.");
  }
  let target: URL;
  try {
    target = new URL(trimmed);
  } catch {
    throw new Error("VITE_API_PROXY_TARGET must be a loopback http(s) URL.");
  }
  if (target.protocol !== "http:" && target.protocol !== "https:") {
    throw new Error("VITE_API_PROXY_TARGET must be a loopback http(s) URL.");
  }
  if (target.username.length > 0 || target.password.length > 0) {
    throw new Error("VITE_API_PROXY_TARGET must be a loopback URL without credentials.");
  }
  if (target.pathname !== "/" || target.search.length > 0 || target.hash.length > 0) {
    throw new Error(
      "VITE_API_PROXY_TARGET must be a loopback origin without a path, query, or hash.",
    );
  }
  if (!isLoopbackHostname(target.hostname)) {
    throw new Error("VITE_API_PROXY_TARGET must be a loopback http(s) URL.");
  }
  return target.origin;
}

export function createViteConfig(env: NodeJS.ProcessEnv) {
  const assetBase = env.VITE_ASSET_BASE?.trim() || "./";
  const apiBase = env.VITE_API_BASE?.trim() || DEFAULT_API_BASE;
  const proxyTarget = env.VITE_API_PROXY_TARGET?.trim() || "";

  let proxy: Record<string, { target: string; changeOrigin: false }> | null = null;
  if (proxyTarget.length > 0) {
    const prefix = relativeApiPrefix(apiBase);
    if (prefix === null) {
      throw new Error("VITE_API_BASE must be a relative path when VITE_API_PROXY_TARGET is set.");
    }
    proxy = { [prefix]: { target: loopbackProxyTarget(proxyTarget), changeOrigin: false } };
  }

  return {
    root: fileURLToPath(new URL(".", import.meta.url)),
    base: assetBase,
    plugins: [react()],
    build: {
      outDir: "dist",
      emptyOutDir: true,
    },
    ...(proxy === null ? {} : { server: { proxy }, preview: { proxy } }),
  };
}

export default defineConfig(createViteConfig(process.env));
