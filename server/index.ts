import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createAuthService } from "./auth.ts";
import { openStudioDatabase } from "./database.ts";
import { createStudioHttpServer } from "./http.ts";
import { createStudioService } from "./studio-service.ts";

async function startStudioServer(): Promise<void> {
  const dbPath = process.env.ADFUSE_DB_PATH?.trim() || ".adfuse/studio.sqlite";
  const staticDirSetting = process.env.ADFUSE_STATIC_DIR;
  const staticDir = staticDirSetting === undefined ? "frontend/dist" : staticDirSetting.trim();
  const portRaw = process.env.ADFUSE_PORT?.trim() || "4317";
  const port = Number(portRaw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error("ADFUSE_PORT must be an integer between 0 and 65535.");
  }

  const db = openStudioDatabase(dbPath);
  const service = createStudioService(db);
  const authService = createAuthService(db);
  const httpServer = createStudioHttpServer(
    staticDir === "" ? { service, authService } : { service, authService, staticDir },
  );
  try {
    const { origin } = await httpServer.listen(port);
    console.log(`AdFuse local server listening on ${origin}`);
    const shutdown = () => {
      void httpServer
        .close()
        .catch(() => undefined)
        .finally(() => {
          db.close();
          process.exit(0);
        });
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
  } catch (error) {
    db.close();
    throw error;
  }
}

const entryPath = process.argv[1];
if (entryPath !== undefined && import.meta.url === pathToFileURL(resolve(entryPath)).href) {
  void startStudioServer().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "AdFuse local server failed to start.");
    process.exitCode = 1;
  });
}
