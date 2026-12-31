import { spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { createServer as createNetServer } from "node:net";
import { basename, join } from "node:path";

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function findOnPath(name: string): string | null {
  const result = spawnSync("which", [name], { encoding: "utf8" });
  if (result.status !== 0) return null;
  const path = result.stdout.trim();
  return path.length > 0 && existsSync(path) ? path : null;
}

function findHeadlessShellInCache(): string | null {
  const home = process.env.HOME;
  if (home === undefined) return null;
  const cacheDirs = [
    join(home, "Library", "Caches", "ms-playwright"),
    join(home, ".cache", "ms-playwright"),
  ];
  for (const cacheDir of cacheDirs) {
    if (!existsSync(cacheDir)) continue;
    const entries = readdirSync(cacheDir)
      .filter((entry) => entry.startsWith("chromium_headless_shell-"))
      .sort()
      .reverse();
    for (const entry of entries) {
      for (const subdir of [
        "chrome-headless-shell-mac-arm64",
        "chrome-headless-shell-mac-x64",
        "chrome-headless-shell-linux64",
      ]) {
        const candidate = join(cacheDir, entry, subdir, "chrome-headless-shell");
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  return null;
}

export function findChromium(): string | null {
  const fromEnv = process.env.CHROME_PATH ?? process.env.CHROMIUM_PATH;
  if (fromEnv !== undefined && existsSync(fromEnv)) return fromEnv;
  const cached = findHeadlessShellInCache();
  if (cached !== null) return cached;
  for (const name of [
    "google-chrome",
    "google-chrome-stable",
    "chromium",
    "chromium-browser",
    "chrome",
  ]) {
    const found = findOnPath(name);
    if (found !== null) return found;
  }
  for (const candidate of [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/snap/bin/chromium",
  ]) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

export async function freePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const probe = createNetServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      if (address === null || typeof address === "string") {
        probe.close();
        reject(new Error("Could not allocate a loopback port"));
        return;
      }
      const port = address.port;
      probe.close(() => resolve(port));
    });
  });
}

export interface CdpEvent {
  readonly method?: string | undefined;
  readonly params?: { readonly type?: string | undefined } | undefined;
}

interface CdpResponse {
  readonly id?: number;
  readonly method?: string | undefined;
  readonly params?: { readonly type?: string | undefined } | undefined;
  readonly result?: Record<string, unknown>;
  readonly error?: { readonly message?: string | undefined };
}

export interface BrowserSession {
  send(method: string, params?: Record<string, unknown>): Promise<Record<string, unknown>>;
  evaluate(expression: string): Promise<unknown>;
  key(key: string): Promise<void>;
  viewport(width: number, height: number): Promise<void>;
  navigate(url: string): Promise<void>;
  onEvent(listener: (event: CdpEvent) => void): () => void;
  close(): Promise<void>;
  readonly events: readonly CdpEvent[];
}

export async function launchBrowser(
  chromePath: string,
  profileDir: string,
): Promise<BrowserSession> {
  const port = await freePort();
  const args = [
    "--disable-gpu",
    "--hide-scrollbars",
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--disable-background-networking",
    "--disable-extensions",
    "--no-first-run",
    "--no-default-browser-check",
    "--mute-audio",
    "--no-proxy-server",
    "--proxy-bypass-list=*",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profileDir}`,
  ];
  if (!basename(chromePath).toLowerCase().includes("headless-shell")) {
    args.push("--headless=new");
  }
  args.push("about:blank");
  const proc = spawn(chromePath, args, { stdio: "ignore" });
  const closed = new Promise<void>((resolve) => proc.once("close", () => resolve()));
  let target: { readonly webSocketDebuggerUrl?: string } | null = null;
  for (let attempt = 0; attempt < 200 && proc.exitCode === null; attempt += 1) {
    await sleep(100);
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      const list = (await response.json()) as Array<{
        readonly type?: string;
        readonly webSocketDebuggerUrl?: string;
      }>;
      const page = list.find((item) => item.type === "page");
      if (page?.webSocketDebuggerUrl !== undefined) {
        target = { webSocketDebuggerUrl: page.webSocketDebuggerUrl };
        break;
      }
    } catch {
      // Browser is still starting.
    }
  }
  if (target?.webSocketDebuggerUrl === undefined) {
    proc.kill("SIGKILL");
    await closed;
    throw new Error("Chromium DevTools target did not start");
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise<void>((resolve, reject) => {
    ws.addEventListener("open", () => resolve());
    ws.addEventListener("error", () => reject(new Error("Chromium WebSocket failed to open")));
  });
  let nextId = 1;
  const pending = new Map<
    number,
    { resolve: (value: Record<string, unknown>) => void; reject: (error: Error) => void }
  >();
  const events: CdpEvent[] = [];
  const listeners = new Set<(event: CdpEvent) => void>();
  ws.addEventListener("message", (event) => {
    const raw =
      typeof event.data === "string"
        ? event.data
        : Buffer.from(event.data as ArrayBuffer).toString("utf8");
    const message = JSON.parse(raw) as CdpResponse;
    if (message.id !== undefined) {
      const entry = pending.get(message.id);
      if (entry === undefined) return;
      pending.delete(message.id);
      if (message.error !== undefined) {
        entry.reject(new Error(message.error.message ?? "CDP command failed"));
      } else {
        entry.resolve(message.result ?? {});
      }
      return;
    }
    const cdpEvent: CdpEvent = { method: message.method, params: message.params };
    events.push(cdpEvent);
    for (const listener of listeners) {
      try {
        listener(cdpEvent);
      } catch {
        // Listener failures must not break the CDP message loop.
      }
    }
  });
  function send(
    method: string,
    params: Record<string, unknown> = {},
  ): Promise<Record<string, unknown>> {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression: string): Promise<unknown> {
    const result = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    const exception = result.exceptionDetails as
      | { readonly text?: string; readonly exception?: { readonly description?: string } }
      | undefined;
    if (exception !== undefined) {
      throw new Error(
        `Runtime.evaluate failed: ${exception.text ?? expression} ${exception.exception?.description ?? ""}`,
      );
    }
    return (result.result as { readonly value?: unknown } | undefined)?.value;
  }
  async function key(name: string): Promise<void> {
    const codes: Record<string, number> = { ArrowRight: 39, ArrowLeft: 37, Escape: 27, Tab: 9 };
    const code = codes[name] ?? 0;
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: name,
      code: name,
      windowsVirtualKeyCode: code,
      nativeVirtualKeyCode: code,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: name,
      code: name,
      windowsVirtualKeyCode: code,
      nativeVirtualKeyCode: code,
    });
    await sleep(40);
  }
  async function viewport(width: number, height: number): Promise<void> {
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
      screenWidth: width,
      screenHeight: height,
    });
  }
  async function navigate(url: string): Promise<void> {
    await send("Page.navigate", { url });
    await sleep(120);
  }
  function onEvent(listener: (event: CdpEvent) => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }
  async function close(): Promise<void> {
    try {
      await Promise.race([send("Browser.close"), sleep(400)]);
    } catch {
      // Browser is already closing.
    }
    try {
      ws.close();
    } catch {
      // Socket is already closed.
    }
    // Browser.close acknowledges the request before Chrome finishes writing
    // its profile. Wait for exit before the test removes the temporary directory.
    const forceClose = setTimeout(() => proc.kill("SIGKILL"), 2000);
    await closed;
    clearTimeout(forceClose);
  }
  return { send, evaluate, key, viewport, navigate, onEvent, close, events };
}
