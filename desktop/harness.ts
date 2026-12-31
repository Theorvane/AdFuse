import { type AuthService, createAuthService } from "../server/auth.ts";
import { openStudioDatabase } from "../server/database.ts";
import { createStudioService, type StudioService } from "../server/studio-service.ts";
import { DESKTOP_ASSET_ORIGIN } from "./assets.ts";
import { createDesktopHost, type DesktopHost, type DesktopSender } from "./host.ts";
import {
  createStudioPreloadBridge,
  type DesktopIpcRendererLike,
  type StudioPreloadBridge,
} from "./preload.ts";

export interface DesktopHarnessOptions {
  readonly dbPath: string;
  readonly now?: () => Date;
  readonly allowedOrigins?: readonly string[];
  readonly allowedWorkspaces?: readonly string[];
  readonly sender?: DesktopSender;
}

export interface DesktopHarness {
  readonly service: StudioService;
  readonly authService: AuthService;
  readonly host: DesktopHost;
  readonly bridge: StudioPreloadBridge;
  readonly invokedChannels: readonly string[];
  setSender(sender: DesktopSender): void;
  close(): void;
}

export function createDesktopHarness(options: DesktopHarnessOptions): DesktopHarness {
  const db = openStudioDatabase(options.dbPath);
  const service = createStudioService(db, options.now === undefined ? {} : { now: options.now });
  const authService = createAuthService(db);
  const allowedOrigins = options.allowedOrigins ?? [DESKTOP_ASSET_ORIGIN];
  const host = createDesktopHost({
    service,
    authService,
    allowedOrigins,
    ...(options.allowedWorkspaces === undefined
      ? {}
      : { allowedWorkspaces: options.allowedWorkspaces }),
  });
  let sender: DesktopSender = options.sender ?? {
    frameUrl: `${DESKTOP_ASSET_ORIGIN}/index.html`,
    isMainFrame: true,
  };
  const invokedChannels: string[] = [];

  const ipcRenderer: DesktopIpcRendererLike = {
    async invoke(channel: string, ...args: unknown[]): Promise<unknown> {
      invokedChannels.push(channel);
      const request = structuredClone(args[0]);
      const response = host.handleInvoke(channel, request, sender);
      return structuredClone(response);
    },
  };

  const bridge = createStudioPreloadBridge({ ipcRenderer });
  let closed = false;

  return {
    service,
    authService,
    host,
    bridge,
    invokedChannels,
    setSender(next: DesktopSender): void {
      sender = next;
    },
    close(): void {
      if (closed) return;
      closed = true;
      db.close();
    },
  };
}
