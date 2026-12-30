import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const assetBase = process.env.VITE_ASSET_BASE?.trim() || "./";

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: assetBase,
  plugins: [react()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
});
