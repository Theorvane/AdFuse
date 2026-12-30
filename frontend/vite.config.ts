import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const assetBase = process.env.VITE_ASSET_BASE?.trim() || "./";
const apiBase = process.env.VITE_API_BASE?.trim() || "./api/";
const apiProxyTarget = process.env.VITE_API_PROXY_TARGET?.trim() || "";

/**
 * Convert the relative API base used by the renderer (default `./api/`) into a
 * Vite dev/preview proxy prefix. Absolute URLs are ignored so only a relative
 * prefix can be proxied, and the proxy is only attached when an actual local
 * service target is configured.
 */
function relativeApiPrefix(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed.startsWith("./") && !trimmed.startsWith("/")) return null;
  const pathname = trimmed.startsWith("./") ? `/${trimmed.slice(2)}` : trimmed;
  const normalized = pathname.replace(/\/+$/, "");
  return normalized.length > 0 ? normalized : null;
}

const apiPrefix = relativeApiPrefix(apiBase);
const proxy =
  apiProxyTarget !== "" && apiPrefix !== null
    ? { [apiPrefix]: { target: apiProxyTarget, changeOrigin: false } }
    : null;

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: assetBase,
  plugins: [react()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
  ...(proxy === null ? {} : { server: { proxy }, preview: { proxy } }),
});
