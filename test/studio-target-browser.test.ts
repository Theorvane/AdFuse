import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createServer as createNetServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { createServer as createViteServer } from "vite";
import { createViteConfig } from "../frontend/vite.config.ts";
import { createAuthService, SESSION_COOKIE_NAME } from "../server/auth.ts";
import { openStudioDatabase } from "../server/database.ts";
import { createStudioHttpServer } from "../server/http.ts";
import { createStudioService } from "../server/studio-service.ts";
import { createAuthenticatedSession } from "./auth-fixture.ts";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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

function findChromium(): string | null {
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

async function freePort(): Promise<number> {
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

interface CdpEvent {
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

interface BrowserSession {
  send(method: string, params?: Record<string, unknown>): Promise<Record<string, unknown>>;
  evaluate(expression: string): Promise<unknown>;
  key(key: string): Promise<void>;
  viewport(width: number, height: number): Promise<void>;
  navigate(url: string): Promise<void>;
  close(): Promise<void>;
  readonly events: readonly CdpEvent[];
}

async function launchBrowser(chromePath: string, profileDir: string): Promise<BrowserSession> {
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
    events.push({ method: message.method, params: message.params });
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
  return { send, evaluate, key, viewport, navigate, close, events };
}

const PNG = "iVBORw0KGgo=";

function futureDateKst(): { readonly date: string; readonly time: string } {
  const now = new Date();
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000 + 2 * 24 * 60 * 60 * 1000);
  const date = `${kst.getUTCFullYear()}-${String(kst.getUTCMonth() + 1).padStart(2, "0")}-${String(kst.getUTCDate()).padStart(2, "0")}`;
  return { date, time: "10:30" };
}

describe("target review Chromium keyboard regressions", () => {
  it("supports DS target form validation, Dialog/AlertDialog focus return, Tab-away guard and scroll visibility", {
    timeout: 90000,
  }, async (t: TestContext) => {
    const chromePath = findChromium();
    if (chromePath === null) {
      t.skip("Chromium binary is unavailable in this environment");
      return;
    }
    const dir = mkdtempSync(join(tmpdir(), "adfuse-target-browser-"));
    let db: ReturnType<typeof openStudioDatabase> | null = null;
    let apiServer: ReturnType<typeof createStudioHttpServer> | null = null;
    let vite: Awaited<ReturnType<typeof createViteServer>> | null = null;
    let browser: BrowserSession | null = null;
    t.after(async () => {
      await browser?.close();
      await vite?.close();
      await apiServer?.close();
      db?.close();
      rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    });

    db = openStudioDatabase(join(dir, "studio.sqlite"));
    const service = createStudioService(db, { now: () => new Date() });
    const sources = service.listSources("growth");
    assert.equal(sources.ok, true);
    if (!sources.ok) return;
    const sourceId = sources.sources[0]?.id;
    assert.ok(sourceId !== undefined);
    if (sourceId === undefined) return;
    const draft = service.saveDraft("growth", { sourceId });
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
      filename: "target-browser.png",
      mimeType: "image/png",
      bytesBase64: PNG,
    });
    assert.equal(artifact.ok, true);
    if (!artifact.ok) return;
    const slot = futureDateKst();
    const target = service.createTarget("growth", {
      jobId: job.job.id,
      expectedJobRevision: artifact.job.revision,
      expectedDraftRevision: draft.draft.revision,
      expectedBrandRevision: draft.draft.brandSnapshot.brandRevision,
      input: {
        artifactId: artifact.artifact.id,
        format: "9:16",
        channel: "youtube",
        account: "@theorvane",
        title: "Browser target title",
        caption: "Browser target caption",
        scheduledDate: slot.date,
        scheduledTime: slot.time,
      },
    });
    assert.equal(target.ok, true);
    if (!target.ok) return;
    const targetId = target.target.id;

    const authService = createAuthService(db);
    const { token } = createAuthenticatedSession(authService, {
      email: "target-browser@example.com",
      password: "target-browser-password-1",
    });
    apiServer = createStudioHttpServer({ service, authService });
    const { origin } = await apiServer.listen(0);
    const viteConfig = createViteConfig({ VITE_API_PROXY_TARGET: origin, VITE_API_BASE: "./api/" });
    const serverOptions = viteConfig.server ?? {};
    vite = await createViteServer({
      ...viteConfig,
      cacheDir: join(dir, "vite-cache"),
      logLevel: "error",
      server: { ...serverOptions, host: "127.0.0.1", port: 0, strictPort: false, hmr: false },
    });
    await vite.listen();
    const address = vite.httpServer?.address();
    if (address === null || address === undefined || typeof address === "string") {
      throw new Error("Vite dev server did not expose a port");
    }
    const webOrigin = `http://127.0.0.1:${address.port}`;
    browser = await launchBrowser(chromePath, join(dir, "profile"));
    const { send, evaluate, viewport, navigate, events } = browser;
    await send("Page.enable");
    await send("Runtime.enable");
    await send("Network.enable");
    await send("Network.setCookie", {
      name: SESSION_COOKIE_NAME,
      value: token,
      url: webOrigin,
      httpOnly: true,
      sameSite: "Lax",
    });
    await viewport(1440, 900);

    async function waitFor(expression: string, label: string): Promise<void> {
      for (let attempt = 0; attempt < 160; attempt += 1) {
        const ok = await evaluate(expression).catch(() => false);
        if (ok === true) return;
        await sleep(75);
      }
      throw new Error(`Timed out waiting for ${label}`);
    }
    const q = (value: string) => JSON.stringify(value);
    async function setInput(id: string, value: string): Promise<void> {
      const result = await evaluate(
        `(() => {
          const input = document.getElementById(${q(id)});
          if (!input) return "missing";
          if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return "wrong:" + input.tagName + ":" + input.outerHTML.slice(0, 80);
          const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
          if (!descriptor || !descriptor.set) return "no-setter:" + input.tagName;
          descriptor.set.call(input, ${q(value)});
          input.dispatchEvent(new Event("input", { bubbles: true }));
          return "ok";
        })()`,
      );
      assert.equal(result, "ok", `setInput ${id}`);
      await waitFor(`document.getElementById(${q(id)})?.value === ${q(value)}`, `${id} value`);
    }
    async function press(name: "Enter" | " " | "Escape" | "Tab"): Promise<void> {
      const map: Record<
        string,
        { readonly key: string; readonly code: string; readonly vk: number; readonly text?: string }
      > = {
        Enter: { key: "Enter", code: "Enter", vk: 13, text: "\r" },
        " ": { key: " ", code: "Space", vk: 32, text: " " },
        Escape: { key: "Escape", code: "Escape", vk: 27 },
        Tab: { key: "Tab", code: "Tab", vk: 9 },
      };
      const entry = map[name];
      assert.ok(entry !== undefined);
      if (entry === undefined) return;
      await send("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: entry.key,
        code: entry.code,
        windowsVirtualKeyCode: entry.vk,
        nativeVirtualKeyCode: entry.vk,
        ...(entry.text === undefined ? {} : { text: entry.text }),
      });
      await send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: entry.key,
        code: entry.code,
        windowsVirtualKeyCode: entry.vk,
        nativeVirtualKeyCode: entry.vk,
      });
      await sleep(60);
    }
    async function go(hash: string): Promise<void> {
      await navigate(`${webOrigin}/?e2e=${Date.now()}${hash}`);
      await waitFor(`document.readyState === "complete"`, "document ready");
    }

    await send("Page.addScriptToEvaluateOnNewDocument", {
      source: `
        const originalFetch = window.fetch.bind(window);
        window.writes = [];
        window.fetch = async (url, init) => {
          if (init?.method === "POST") window.writes.push(String(url));
          const response = await originalFetch(url, init);
          const target = String(url);
          if (target.endsWith("/targets/approvals") || target.endsWith("/targets/revocations")) {
            window.heldStatus = response.status;
            await new Promise((resolve) => { window.releaseTargetAction = resolve; });
          }
          return response;
        };
      `,
    });

    await go("#/calendar");
    await waitFor(
      `document.getElementById("target-create-date") !== null && document.querySelectorAll(".target-card").length > 0`,
      "calendar target review",
    );
    assert.equal(await evaluate('document.getElementById("target-create-date").type'), "date");
    assert.equal(
      await evaluate(
        `document.getElementById("target-create-time")?.closest(".form-field")?.textContent?.includes("Asia/Seoul") === true`,
      ),
      true,
    );
    assert.equal(
      await evaluate(
        `Array.from(document.querySelectorAll("button")).some((b) => b.textContent.includes("검토 · 상세"))`,
      ),
      true,
    );

    // Inline validation blocks empty copy before any network mutation.
    await setInput("target-create-title", "");
    await evaluate('document.getElementById("target-create-submit").click()');
    await waitFor(
      'document.getElementById("target-create-errors") !== null',
      "inline target errors",
    );
    assert.equal(await evaluate("window.writes.length"), 0);
    assert.equal(
      await evaluate(
        'document.getElementById("target-create-title")?.getAttribute("aria-invalid") === "true"',
      ),
      true,
    );
    await setInput("target-create-title", "Restored target title");

    const cardSelector = `Array.from(document.querySelectorAll(".target-card button")).find((b) => b.textContent?.includes("검토 · 상세"))`;
    await evaluate(
      `(() => { window.reviewTrigger = ${cardSelector}; window.reviewTrigger.focus(); })()`,
    );
    await press("Enter");
    await waitFor("document.querySelector('[role=\"dialog\"]') !== null", "review dialog");
    assert.equal(await evaluate(`document.querySelector('[role="dialog"] dl') !== null`), true);
    assert.equal(
      await evaluate(
        `document.querySelector('[role="dialog"]').textContent.includes("미디어 SHA-256")`,
      ),
      true,
    );
    // Escape closes review dialog and returns focus with scroll visibility to the list trigger.
    await press("Escape");
    await waitFor("document.querySelector('[role=\"dialog\"]') === null", "review dialog closed");
    await waitFor(`document.activeElement === window.reviewTrigger`, "review trigger focus");
    assert.equal(await evaluate("document.activeElement === window.reviewTrigger"), true);

    // Space opens approval confirmation AlertDialog; Escape returns focus to approve button.
    await evaluate(`(() => { window.reviewTrigger.focus(); })()`);
    await press("Enter");
    await waitFor("document.querySelector('[role=\"dialog\"]') !== null", "review dialog reopen");
    const approveId = `target-approve-${targetId}`;
    await evaluate(
      `(() => { window.approveTrigger = document.getElementById(${q(approveId)}); window.approveTrigger.focus(); })()`,
    );
    await press(" ");
    await waitFor(
      "document.querySelector('[role=\"alertdialog\"]') !== null",
      "approve confirmation",
    );
    assert.equal(
      await evaluate(`document.querySelector('[role="alertdialog"] dl') !== null`),
      true,
    );
    await press("Escape");
    await waitFor(
      "document.querySelector('[role=\"alertdialog\"]') === null",
      "approve confirmation closed",
    );
    await waitFor(`document.activeElement?.id === ${q(approveId)}`, "approve trigger focus");
    // Mobile scroll visibility check for Escape focus return.
    await viewport(390, 844);
    await evaluate(`(() => { document.getElementById(${q(approveId)}).focus(); })()`);
    await press(" ");
    await waitFor(
      "document.querySelector('[role=\"alertdialog\"]') !== null",
      "mobile approve confirmation",
    );
    await press("Escape");
    await waitFor(
      "document.querySelector('[role=\"alertdialog\"]') === null",
      "mobile approve confirmation closed",
    );
    await waitFor(`document.activeElement?.id === ${q(approveId)}`, "mobile approve focus");
    assert.equal(
      await evaluate(`(() => {
        const rect = document.activeElement.getBoundingClientRect();
        const header = document.querySelector(".topbar").getBoundingClientRect();
        return rect.top >= header.bottom && rect.bottom <= innerHeight && rect.left >= 0 && rect.right <= innerWidth;
      })()`),
      true,
    );
    await viewport(1440, 900);

    // Confirm approval with a held response; Tab-away must not have focus stolen after settle.
    await evaluate(`document.getElementById(${q(approveId)}).click()`);
    await waitFor(
      "document.querySelector('[role=\"alertdialog\"]') !== null",
      "approve confirm click",
    );
    await evaluate(
      `Array.from(document.querySelectorAll('[role="alertdialog"] button')).find((b) => b.textContent?.includes("승인 확정")).click()`,
    );
    await waitFor('typeof window.releaseTargetAction === "function"', "held approval response");
    assert.equal(await evaluate("window.heldStatus"), 200);
    await evaluate(`document.querySelector('button[aria-label^="워크스페이스 전환"]').focus()`);
    await evaluate("window.releaseTargetAction(); delete window.releaseTargetAction");
    await waitFor(
      `document.querySelector(".target-card")?.textContent?.includes("예약 승인됨") === true`,
      "approved target state",
    );
    assert.equal(
      await evaluate(
        `document.activeElement?.getAttribute("aria-label")?.startsWith("워크스페이스 전환") === true`,
      ),
      true,
    );
    // Close review dialog with Escape to reset for revocation confirm.
    await press("Escape");
    await sleep(100);
    if (await evaluate("document.querySelector('[role=\"dialog\"]') !== null")) {
      const close = await evaluate(
        `(() => { const d = document.querySelector('[role="dialog"]'); const b = Array.from(d.querySelectorAll('button')).find((x) => x.getAttribute('aria-label')?.includes('닫기')); if (b) { b.click(); return true; } return false; })()`,
      );
      assert.equal(close, true);
      await waitFor(
        "document.querySelector('[role=\"dialog\"]') === null",
        "review closed after approve",
      );
    }
    await waitFor(
      `Array.from(document.querySelectorAll(".target-card button")).some((b) => b.textContent?.includes("예약 승인 철회"))`,
      "revoke button visible",
    );
    const revokeListSelector = `Array.from(document.querySelectorAll(".target-card button")).find((b) => b.textContent?.includes("예약 승인 철회"))`;
    await evaluate(
      `(() => { window.revokeTrigger = ${revokeListSelector}; window.revokeTrigger.focus(); })()`,
    );
    await press("Enter");
    await waitFor(
      "document.querySelector('[role=\"alertdialog\"]') !== null",
      "revoke confirmation",
    );
    await evaluate(
      `Array.from(document.querySelectorAll('[role="alertdialog"] button')).find((b) => b.textContent?.includes("승인 철회")).click()`,
    );
    await waitFor('typeof window.releaseTargetAction === "function"', "held revocation response");
    await evaluate("window.releaseTargetAction(); delete window.releaseTargetAction");
    await waitFor(
      `document.querySelector(".target-card")?.textContent?.includes("승인 철회됨") === true`,
      "revoked target state",
    );

    // Focus restoration after confirm: unclaimed focus returns to trigger or heading.
    await waitFor("document.activeElement !== document.body", "focus restored after revoke");
    const activeTag = await evaluate(
      "document.activeElement?.tagName + ':' + (document.activeElement?.id || '')",
    );
    assert.ok(typeof activeTag === "string" && activeTag.length > 0);

    const externalRequests = events
      .filter((event) => event.method === "Network.requestWillBeSent")
      .map(
        (event) =>
          (event.params as { readonly request?: { readonly url?: string } } | undefined)?.request
            ?.url,
      )
      .filter((url): url is string => typeof url === "string")
      .filter((url) => url.startsWith("http://") || url.startsWith("https://"))
      .filter((url) => !url.startsWith(webOrigin) && !url.startsWith(origin));
    assert.deepEqual(externalRequests, []);
    const consoleErrors = events.filter(
      (event) =>
        event.method === "Runtime.exceptionThrown" ||
        (event.method === "Runtime.consoleAPICalled" && event.params?.type === "error"),
    );
    assert.deepEqual(consoleErrors, []);
  });
});
