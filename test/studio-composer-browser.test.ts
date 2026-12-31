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
    const exception = result.exceptionDetails as { readonly text?: string } | undefined;
    if (exception !== undefined) {
      throw new Error(`Runtime.evaluate failed: ${exception.text ?? expression}`);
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

interface SourceSummary {
  readonly id: string;
  readonly kind: string;
}

interface DraftSummary {
  readonly id: string;
  readonly name: string;
}

interface ComposerStateSummary {
  readonly activeDraftId: string | null;
  readonly revision: number;
}

interface AxNode {
  readonly role?: { readonly value?: unknown };
  readonly name?: { readonly value?: unknown };
}

describe("composer Chromium keyboard regressions", () => {
  it("preserves dirty drafts, focus, accessible names and ledger spacing", {
    timeout: 120000,
  }, async (t: TestContext) => {
    const chromePath = findChromium();
    if (chromePath === null) {
      t.skip("Chromium binary is unavailable in this environment");
      return;
    }
    const dir = mkdtempSync(join(tmpdir(), "adfuse-browser-"));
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
    const service = createStudioService(db);
    const authService = createAuthService(db);
    const reg = authService.register({ email: "e2e@example.com", password: "e2e-password-1" });
    assert.equal(reg.ok, true);
    if (!reg.ok) return;
    const sessionCookie = `${SESSION_COOKIE_NAME}=${encodeURIComponent(reg.token)}`;
    apiServer = createStudioHttpServer({ service, authService });
    const { origin } = await apiServer.listen(0);

    async function api<T>(path: string, init?: RequestInit): Promise<T> {
      const headers = new Headers(init?.headers);
      headers.set("Cookie", sessionCookie);
      if (init?.method !== undefined && init.method !== "GET") {
        headers.set("Origin", origin);
      }
      if (init?.body !== undefined) headers.set("Content-Type", "application/json");
      const response = await fetch(`${origin}${path}`, { ...init, headers });
      if (!response.ok) {
        throw new Error(`${init?.method ?? "GET"} ${path} returned ${response.status}`);
      }
      return (await response.json()) as T;
    }

    const sourcesBody = await api<{ readonly sources: readonly SourceSummary[] }>(
      "/api/workspaces/growth/sources",
    );
    const manual = sourcesBody.sources.find((item) => item.kind === "manual");
    const webpage = sourcesBody.sources.find((item) => item.kind === "webpage");
    assert.ok(manual !== undefined && webpage !== undefined);
    if (manual === undefined || webpage === undefined) return;
    for (const source of [manual, webpage]) {
      await api("/api/workspaces/growth/drafts", {
        method: "POST",
        body: JSON.stringify({ sourceId: source.id }),
      });
    }
    const draftsBody = await api<{ readonly drafts: readonly DraftSummary[] }>(
      "/api/workspaces/growth/drafts",
    );
    assert.equal(draftsBody.drafts.length, 2);
    const initialComposer = await api<{ readonly composerState: ComposerStateSummary }>(
      "/api/workspaces/growth/composer",
    );
    const activeDraft = draftsBody.drafts.find(
      (draft) => draft.id === initialComposer.composerState.activeDraftId,
    );
    const otherDraft = draftsBody.drafts.find(
      (draft) => draft.id !== initialComposer.composerState.activeDraftId,
    );
    assert.ok(activeDraft !== undefined && otherDraft !== undefined);
    if (activeDraft === undefined || otherDraft === undefined) return;

    const viteConfig = createViteConfig({ VITE_API_PROXY_TARGET: origin, VITE_API_BASE: "./api/" });
    const serverOptions = viteConfig.server ?? {};
    vite = await createViteServer({
      ...viteConfig,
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
    const { send, evaluate, key, viewport, navigate, events } = browser;
    await send("Page.enable");
    await send("Runtime.enable");
    await send("Accessibility.enable");
    await send("Network.enable");
    await send("Network.setCookie", {
      name: SESSION_COOKIE_NAME,
      value: reg.token,
      url: webOrigin,
      httpOnly: true,
      sameSite: "Lax",
    });
    await viewport(1440, 900);

    async function waitFor(expression: string, label: string): Promise<void> {
      for (let attempt = 0; attempt < 120; attempt += 1) {
        const ok = await evaluate(expression).catch(() => false);
        if (ok === true) return;
        await sleep(75);
      }
      throw new Error(`Timed out waiting for ${label}`);
    }

    const q = (value: string) => JSON.stringify(value);
    async function setInput(id: string, value: string): Promise<void> {
      await evaluate(
        `(() => {
            const input = document.getElementById(${q(id)});
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
            setter.call(input, ${q(value)});
            input.dispatchEvent(new Event("input", { bubbles: true }));
          })()`,
      );
      await waitFor(`document.getElementById(${q(id)})?.value === ${q(value)}`, `${id} value`);
    }
    async function checkedId(prefix: string): Promise<string | null> {
      const value = await evaluate(
        `Array.from(document.querySelectorAll('[id^=${q(prefix)}]')).find((el) => el.getAttribute('aria-checked') === 'true')?.id ?? null`,
      );
      return typeof value === "string" ? value : null;
    }
    async function activeElementId(): Promise<string | null> {
      const value = await evaluate(`document.activeElement?.id || null`);
      return typeof value === "string" ? value : null;
    }
    async function clickDialogButton(label: string): Promise<void> {
      const clicked = await evaluate(
        `(() => {
            const button = Array.from(document.querySelectorAll('[role="alertdialog"] button')).find((el) => el.textContent?.includes(${q(label)}));
            if (!button) return false;
            button.click();
            return true;
          })()`,
      );
      assert.equal(clicked, true, `${label} dialog button exists`);
    }
    async function clickButtonLabel(label: string): Promise<void> {
      const clicked = await evaluate(
        `(() => {
            const button = Array.from(document.querySelectorAll('button')).find((el) => el.textContent?.trim() === ${q(label)});
            if (!button) return false;
            button.click();
            return true;
          })()`,
      );
      assert.equal(clicked, true, `${label} button exists`);
    }
    async function clickTab(label: string): Promise<void> {
      const clicked = await evaluate(
        `(() => {
            const trigger = Array.from(document.querySelectorAll('[role="tab"]')).find((el) => el.textContent?.trim() === ${q(label)});
            if (!trigger) return false;
            trigger.click();
            return true;
          })()`,
      );
      assert.equal(clicked, true, `${label} tab exists`);
      await sleep(60);
    }
    async function mouseClickExpression(expression: string, label: string): Promise<void> {
      const point = await evaluate(
        `(() => {
            const el = ${expression};
            if (!el) return null;
            const rect = el.getBoundingClientRect();
            return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
          })()`,
      );
      assert.ok(point !== null && typeof point === "object", `${label} exists`);
      const { x, y } = point as { readonly x: number; readonly y: number };
      await send("Input.dispatchMouseEvent", {
        type: "mousePressed",
        x,
        y,
        button: "left",
        clickCount: 1,
      });
      await send("Input.dispatchMouseEvent", {
        type: "mouseReleased",
        x,
        y,
        button: "left",
        clickCount: 1,
      });
      await sleep(80);
    }
    async function visibleEditorPanels(): Promise<unknown> {
      return await evaluate(
        `(() => {
            const panels = Array.from(document.querySelectorAll('.editor-panel'));
            const visible = panels.filter((panel) => {
              const style = getComputedStyle(panel);
              return !panel.hidden && style.display !== 'none';
            });
            return { total: panels.length, visible: visible.length };
          })()`,
      );
    }
    async function focusRadio(id: string): Promise<void> {
      const focused = await evaluate(
        `(() => { const el = document.getElementById(${q(id)}); if (!el) return false; el.focus(); return document.activeElement === el; })()`,
      );
      assert.equal(focused, true, `${id} can receive focus`);
    }
    let navigation = 0;
    async function go(hash: string): Promise<void> {
      await navigate(`${webOrigin}/?e2e=${++navigation}${hash}`);
      await waitFor(`document.readyState === "complete"`, "document ready");
    }

    // Hold actual POST responses until the test has exercised the in-flight UI.
    await send("Page.addScriptToEvaluateOnNewDocument", {
      source: `
        const originalFetch = window.fetch.bind(window);
        window.writes = [];
        window.draftSaveAttempts = 0;
        window.forceUnauthorizedNextDraftSave = false;
        window.logoutAttempts = 0;
        window.holdLogoutPost = false;
        window.heldLogoutFails = false;
        window.releaseLogoutPost = null;
        window.holdStatusGet = false;
        window.releaseStatusGet = null;
        window.holdAdminSave = false;
        window.releaseAdminSave = null;
        window.fetch = async (url, init) => {
          const target = String(url);
          if (init?.method !== "POST") {
            if (window.holdStatusGet && target.endsWith("/auth/status")) {
              window.holdStatusGet = false;
              return new Promise(resolve => {
                window.releaseStatusGet = () => {
                  originalFetch(url, init).then(resolve, () =>
                    resolve(new Response(null, { status: 500 })),
                  );
                };
              });
            }
            return originalFetch(url, init);
          }
          window.writes.push(target);
          const isDraftSave = target.endsWith("/workspaces/growth/drafts");
          if (isDraftSave) window.draftSaveAttempts += 1;
          if (window.forceUnauthorizedNextDraftSave && isDraftSave) {
            window.forceUnauthorizedNextDraftSave = false;
            return new Response(
              JSON.stringify({ error: { code: "unauthorized", message: "로그인이 필요합니다." } }),
              { status: 401, headers: { "Content-Type": "application/json" } },
            );
          }
          if (target.endsWith("/admin/settings") && window.holdAdminSave) {
            window.holdAdminSave = false;
            return new Promise(resolve => {
              window.releaseAdminSave = () => {
                resolve(
                  new Response(
                    JSON.stringify({
                      error: { code: "unavailable", message: "관리자 설정 저장 실패" },
                    }),
                    { status: 503, headers: { "Content-Type": "application/json" } },
                  ),
                );
              };
            });
          }
          if (target.endsWith("/auth/logout")) {
            window.logoutAttempts += 1;
            if (window.holdLogoutPost) {
              window.holdLogoutPost = false;
              return new Promise(resolve => {
                window.releaseLogoutPost = () => {
                  if (window.heldLogoutFails) {
                    window.heldLogoutFails = false;
                    resolve(
                      new Response(
                        JSON.stringify({
                          error: { code: "unavailable", message: "로그아웃 실패" },
                        }),
                        { status: 503, headers: { "Content-Type": "application/json" } },
                      ),
                    );
                    return;
                  }
                  originalFetch(url, init).then(resolve, () =>
                    resolve(new Response(null, { status: 500 })),
                  );
                };
              });
            }
          }
          const response = await originalFetch(url, init);
          if (target.endsWith("/composer")) {
            window.selectionStatus = response.status;
            await new Promise(resolve => { window.releaseSelection = resolve; });
          }
          return response;
        };
      `,
    });
    let writes = 0;
    async function waitForSelection(status = 200): Promise<void> {
      await waitFor('typeof window.releaseSelection === "function"', "held selection response");
      assert.equal(await evaluate("window.writes.length"), ++writes);
      assert.equal(await evaluate("window.selectionStatus"), status);
    }
    async function settleSelection(): Promise<void> {
      await evaluate("window.releaseSelection(); delete window.releaseSelection");
      await waitFor(
        'document.getElementById("composer-draft-name")?.disabled === false',
        "selection settled",
      );
      assert.equal(await evaluate("window.writes.length"), writes);
    }

    await go("#/composer");
    await waitFor(
      `document.getElementById(${q(`composer-draft-${activeDraft.id}`)}) !== null && document.getElementById(${q(`composer-draft-${otherDraft.id}`)}) !== null && !!document.getElementById("composer-draft-name")`,
      "composer drafts",
    );
    assert.equal(await checkedId("composer-draft-"), `composer-draft-${activeDraft.id}`);

    // Arrow-key switching on a dirty draft must warn and Cancel/Escape must keep draft, revision and focus.
    await setInput("composer-draft-name", "Unsaved Regression Draft");
    await waitFor(
      `document.body.textContent?.includes("저장되지 않은 변경") === true`,
      "dirty indicator",
    );
    await setInput("scene-hook-title", "Unsaved scene");
    await setInput("copy-youtube-title", "Unsaved channel copy");
    const stateBeforeConfirm = await api<{ readonly composerState: ComposerStateSummary }>(
      "/api/workspaces/growth/composer",
    );
    const activeRadioId = `composer-draft-${activeDraft.id}`;
    for (const cancelWith of ["Escape", "취소"] as const) {
      await focusRadio(activeRadioId);
      await key("ArrowRight");
      await waitFor(
        `document.querySelector('[role="alertdialog"]') !== null`,
        "dirty draft dialog",
      );
      assert.equal(await checkedId("composer-draft-"), activeRadioId);
      assert.equal(
        await evaluate(`document.getElementById("composer-draft-name")?.value`),
        "Unsaved Regression Draft",
      );
      if (cancelWith === "Escape") await key("Escape");
      else await clickDialogButton(cancelWith);
      await waitFor(`document.querySelector('[role="alertdialog"]') === null`, "dialog closed");
      await waitFor(`document.activeElement?.id === ${q(activeRadioId)}`, "cancel focus");
      assert.equal(await checkedId("composer-draft-"), activeRadioId);
      assert.equal(await activeElementId(), activeRadioId);
      assert.equal(
        await evaluate(`document.getElementById("composer-draft-name")?.value`),
        "Unsaved Regression Draft",
      );
      assert.equal(
        await evaluate('document.getElementById("scene-hook-title").value'),
        "Unsaved scene",
      );
      assert.equal(
        await evaluate('document.getElementById("copy-youtube-title").value'),
        "Unsaved channel copy",
      );
      assert.equal(await evaluate("window.writes.length"), 0);
      const afterCancel = await api<{ readonly composerState: ComposerStateSummary }>(
        "/api/workspaces/growth/composer",
      );
      assert.equal(
        afterCancel.composerState.activeDraftId,
        stateBeforeConfirm.composerState.activeDraftId,
      );
      assert.equal(afterCancel.composerState.revision, stateBeforeConfirm.composerState.revision);
    }

    // A pending preview change must not offer a confirmation that the write lock will reject.
    const otherRadioId = `composer-draft-${otherDraft.id}`;
    await focusRadio("composer-format-9-16");
    await key("ArrowRight");
    await waitForSelection();
    await focusRadio(activeRadioId);
    await key("ArrowRight");
    await evaluate(`document.getElementById(${q(otherRadioId)}).click()`);
    assert.equal(await evaluate('document.querySelector("[role=alertdialog]") === null'), true);
    assert.equal(await activeElementId(), activeRadioId);
    await settleSelection();

    // Confirmation moves focus when the dialog closes, before the switch settles.
    await focusRadio(activeRadioId);
    await key("ArrowRight");
    await waitFor(
      `document.querySelector('[role="alertdialog"]') !== null`,
      "dirty draft dialog confirm",
    );
    await clickDialogButton("변경 버리고 전환");
    await waitForSelection();
    await waitFor('document.querySelector("[role=alertdialog]") === null', "confirmation closed");
    await waitFor(`document.activeElement?.id === ${q(otherRadioId)}`, "pending switch focus");
    assert.equal(await checkedId("composer-draft-"), otherRadioId);
    await settleSelection();
    await waitFor(
      `Array.from(document.querySelectorAll('[id^="composer-draft-"]')).find((el) => el.getAttribute('aria-checked') === 'true')?.id === ${q(otherRadioId)} && document.activeElement?.id === ${q(otherRadioId)}`,
      "confirmed draft focus",
    );
    assert.equal(
      await evaluate(`document.getElementById("composer-draft-name")?.value`),
      otherDraft.name,
    );

    const switched = await api<{ readonly composerState: ComposerStateSummary }>(
      "/api/workspaces/growth/composer",
    );
    assert.equal(switched.composerState.activeDraftId, otherDraft.id);
    assert.equal(switched.composerState.revision, stateBeforeConfirm.composerState.revision + 2);
    assert.deepEqual(await api("/api/workspaces/growth/drafts"), draftsBody);

    const groups = [
      { prefix: "composer-draft-", label: "draft", ids: [activeRadioId, otherRadioId] },
      {
        prefix: "composer-format-",
        label: "format",
        ids: [
          "composer-format-9-16",
          "composer-format-16-9",
          "composer-format-1-1",
          "composer-format-4-5",
        ],
      },
      {
        prefix: "composer-channel-",
        label: "channel",
        ids: ["composer-channel-youtube", "composer-channel-instagram", "composer-channel-tiktok"],
      },
      { prefix: "scene-preview-", label: "scene", ids: [] as string[] },
    ];
    for (const group of groups) {
      let ids = group.ids;
      if (ids.length === 0) {
        const fromDom = await evaluate(
          `Array.from(document.querySelectorAll(".scene-radio")).map((el) => el.id)`,
        );
        assert.ok(Array.isArray(fromDom));
        ids = (fromDom as unknown[]).filter((item): item is string => typeof item === "string");
      }
      assert.ok(ids.length >= 2);
      for (let step = 0; step < 2; step += 1) {
        const before = await checkedId(group.prefix);
        assert.ok(before !== null, `${group.label} has checked radio`);
        if (before === null) return;
        const index = ids.indexOf(before);
        assert.ok(index >= 0, `${group.label} checked id is in DOM order`);
        const expected = ids[(index + 1) % ids.length];
        assert.ok(expected !== undefined);
        if (expected === undefined) return;
        if (step === 0) await focusRadio(before);
        await key("ArrowRight");
        await waitForSelection();
        await key("ArrowRight");
        assert.equal(await activeElementId(), expected, `${group.label} pending focus`);
        assert.equal(await checkedId(group.prefix), expected, `${group.label} pending selection`);
        await settleSelection();
        await waitFor(
          `Array.from(document.querySelectorAll('[id^=${q(group.prefix)}]')).find((el) => el.getAttribute('aria-checked') === 'true')?.id === ${q(expected)} && document.activeElement?.id === ${q(expected)}`,
          `${group.label} arrow ${step + 1}`,
        );
        assert.equal(await activeElementId(), expected, `${group.label} focus retained`);
      }
    }

    async function tabOutOfGroup(selector: string): Promise<void> {
      await key("Tab");
      assert.equal(
        await evaluate(
          `document.activeElement !== document.body && !document.activeElement.closest(${q(selector)})`,
        ),
        true,
      );
      await evaluate("window.tabTarget = document.activeElement; void 0");
    }
    await focusRadio(otherRadioId);
    await key("ArrowRight");
    await waitForSelection();
    await tabOutOfGroup(".draft-list");
    await settleSelection();
    assert.equal(await checkedId("composer-draft-"), activeRadioId);
    assert.equal(await evaluate("document.activeElement === window.tabTarget"), true);

    // Start the conflict cases with the first scene selected.
    await evaluate('document.getElementById("scene-preview-hook").click()');
    await waitForSelection();
    await settleSelection();

    // A competing client advances the revision. The rejected choice should roll
    // back with its focus, unless Tab has already moved focus out of the group.
    await api("/api/workspaces/growth/composer", {
      method: "POST",
      body: JSON.stringify({
        expectedRevision: stateBeforeConfirm.composerState.revision + writes,
        input: {
          activeDraftId: activeDraft.id,
          previewFormat: "9:16",
          previewChannel: "youtube",
          selectedSceneRole: "hook",
        },
      }),
    });
    for (const tabAway of [false, true]) {
      await focusRadio(activeRadioId);
      await key("ArrowRight");
      await waitForSelection(409);
      assert.equal(await checkedId("composer-draft-"), otherRadioId);
      if (tabAway) await tabOutOfGroup(".draft-list");
      await settleSelection();
      assert.equal(await checkedId("composer-draft-"), activeRadioId);
      if (tabAway)
        assert.equal(await evaluate("document.activeElement === window.tabTarget"), true);
      else await waitFor(`document.activeElement?.id === ${q(activeRadioId)}`, "rollback focus");
    }

    // Wrapping from the first scene to the last scrolls the first out of view.
    // On conflict, restore it below the sticky header only while it owns focus.
    for (const [width, height] of [
      [390, 360],
      [768, 360],
      [1024, 360],
      [1440, 360],
    ] as const) {
      await viewport(width, height);
      for (const tabAway of [false, true]) {
        await focusRadio("scene-preview-hook");
        await key("ArrowLeft");
        await waitForSelection(409);
        assert.equal(await activeElementId(), "scene-preview-cta");
        assert.equal(await checkedId("scene-preview-"), "scene-preview-cta");
        assert.equal(
          await evaluate(
            'document.getElementById("scene-preview-hook").getBoundingClientRect().bottom < 0',
          ),
          true,
          `wrap scrolls the first scene out of view at ${width}px`,
        );
        if (tabAway) await tabOutOfGroup(".scene-list");
        const scrollBefore = await evaluate("scrollY");
        await settleSelection();
        assert.equal(await checkedId("scene-preview-"), "scene-preview-hook");
        if (tabAway) {
          assert.equal(await evaluate("document.activeElement === window.tabTarget"), true);
          assert.equal(await evaluate("scrollY"), scrollBefore, `Tab keeps scroll at ${width}px`);
          continue;
        }
        await waitFor('document.activeElement.id === "scene-preview-hook"', "scene rollback focus");
        assert.equal(
          await evaluate(`(() => {
            const rect = document.activeElement.getBoundingClientRect();
            const header = document.querySelector(".topbar").getBoundingClientRect();
            return rect.top >= header.bottom && rect.bottom <= innerHeight &&
              rect.left >= 0 && rect.right <= innerWidth;
          })()`),
          true,
          `restored scene is visible below the sticky header at ${width}px`,
        );
      }
    }

    // Scene preview radios expose four distinct accessible names in Chromium's accessibility tree.
    const axTree = await send("Accessibility.getFullAXTree");
    const axNodes = (axTree.nodes ?? []) as readonly AxNode[];
    const sceneRadioNames = axNodes
      .filter((node) => node.role?.value === "radio")
      .map((node) => node.name?.value)
      .filter((name): name is string => typeof name === "string" && name.includes("장면 미리보기"));
    assert.equal(sceneRadioNames.length, 4);
    assert.equal(new Set(sceneRadioNames).size, 4);
    for (const role of ["훅", "문제", "데모", "행동"]) {
      assert.ok(sceneRadioNames.includes(`${role} 장면 미리보기`), `${role} radio name`);
    }

    // Switching editor tabs keeps force-mounted values and shows only the active panel.
    await setInput("composer-draft-name", "Tab Unsaved Draft");
    await setInput("scene-hook-title", "Tab Unsaved Scene");
    await setInput("copy-youtube-title", "Tab Unsaved Copy");
    await waitFor(
      `document.body.textContent?.includes("저장되지 않은 변경") === true`,
      "dirty after tab edits",
    );
    assert.deepEqual(await visibleEditorPanels(), { total: 3, visible: 1 });
    for (const tab of ["채널 카피", "설정", "장면"] as const) {
      await clickTab(tab);
      assert.deepEqual(
        await visibleEditorPanels(),
        { total: 3, visible: 1 },
        `${tab} tab shows one editor panel`,
      );
      assert.equal(
        await evaluate(`document.getElementById("composer-draft-name")?.value`),
        "Tab Unsaved Draft",
      );
      assert.equal(
        await evaluate(`document.getElementById("scene-hook-title")?.value`),
        "Tab Unsaved Scene",
      );
      assert.equal(
        await evaluate(`document.getElementById("copy-youtube-title")?.value`),
        "Tab Unsaved Copy",
      );
    }

    // Creating a storyboard while dirty asks first and cancel keeps edits and drafts intact.
    const draftsBeforeCreate = await api("/api/workspaces/growth/drafts");
    await clickButtonLabel("새 스토리보드");
    await waitFor(`document.getElementById("composer-create-form") !== null`, "create form");
    await evaluate(
      `document.getElementById("composer-create-form").querySelector('button[type="submit"]').click()`,
    );
    await waitFor(`document.querySelector('[role="alertdialog"]') !== null`, "dirty create dialog");
    assert.equal(
      await evaluate(
        `document.querySelector('[role="alertdialog"]')?.textContent?.includes("변경 버리고 만들기")`,
      ),
      true,
      "dirty create dialog offers discard-and-create",
    );
    await clickDialogButton("취소");
    await waitFor(
      `document.querySelector('[role="alertdialog"]') === null`,
      "create dialog closed",
    );
    assert.equal(
      await evaluate(`document.getElementById("composer-draft-name")?.value`),
      "Tab Unsaved Draft",
    );
    assert.deepEqual(await api("/api/workspaces/growth/drafts"), draftsBeforeCreate);

    // Cancelling a dirty workspace switch falls back to main content because the
    // remembered workspace menu item is unmounted when the dropdown closes.
    await viewport(1440, 900);
    await mouseClickExpression(
      `document.querySelector('button[aria-label^="워크스페이스 전환"]')`,
      "workspace menu trigger",
    );
    await waitFor(`document.querySelector('[role="menuitem"]') !== null`, "workspace menu items");
    await mouseClickExpression(
      `Array.from(document.querySelectorAll('[role="menuitem"], [role="menuitemradio"]')).find((el) => el.textContent?.includes("Theorvane Launch"))`,
      "Theorvane Launch workspace option",
    );
    await waitFor(
      `document.querySelector('[role="alertdialog"]') !== null`,
      "dirty workspace leave dialog",
    );
    assert.equal(
      await evaluate(
        `document.querySelector('[role="alertdialog"]')?.textContent?.includes("저장하지 않고 나갈까요?")`,
      ),
      true,
      "dirty workspace leave dialog is the leave guard",
    );
    assert.equal(
      await evaluate(`document.getElementById("composer-draft-name")?.value`),
      "Tab Unsaved Draft",
    );
    await key("Escape");
    await waitFor(
      `document.querySelector('[role="alertdialog"]') === null`,
      "workspace leave dialog canceled",
    );
    await waitFor(
      `document.activeElement?.id === "main-content"`,
      "workspace leave cancel focus falls back to main",
    );
    assert.equal(await activeElementId(), "main-content");
    assert.match(
      (await evaluate(`document.querySelector(".topbar-workspace")?.textContent ?? ""`)) as string,
      /Theorvane Growth/,
    );
    assert.equal(
      await evaluate(`document.getElementById("composer-draft-name")?.value`),
      "Tab Unsaved Draft",
    );

    // Mid-session 401 keeps the dirty workspace mounted, asks for re-auth, and never retries the write.
    await evaluate(
      `window.forceUnauthorizedNextDraftSave = true; window.draftSaveAttempts = 0; void 0`,
    );
    await evaluate(`document.querySelector(".composer-editor button[type='submit']").click()`);
    await waitFor(`document.querySelector('[role="dialog"]') !== null`, "reauth dialog");
    assert.equal(
      await evaluate(`document.getElementById("reauth-email")?.value`),
      "e2e@example.com",
      "reauth email is prefilled",
    );
    assert.equal(
      await evaluate(`document.getElementById("reauth-password") !== null`),
      true,
      "reauth password field exists",
    );
    assert.equal(await evaluate("window.draftSaveAttempts"), 1);
    const draftPostsBeforeReauth = await evaluate(
      `window.writes.filter((url) => String(url).endsWith("/workspaces/growth/drafts")).length`,
    );
    assert.equal(draftPostsBeforeReauth, 1, "exactly one draft POST before reauth");
    assert.equal(await evaluate(`document.getElementById("view-composer") !== null`), true);
    assert.equal(
      await evaluate(`document.getElementById("composer-draft-name")?.value`),
      "Tab Unsaved Draft",
    );
    assert.equal(
      await evaluate(`document.getElementById("scene-hook-title")?.value`),
      "Tab Unsaved Scene",
    );
    assert.equal(
      await evaluate(`document.getElementById("copy-youtube-title")?.value`),
      "Tab Unsaved Copy",
    );
    await sleep(250);
    assert.equal(
      await evaluate("window.draftSaveAttempts"),
      1,
      "failed Composer write is not retried automatically",
    );
    await key("Escape");
    await sleep(80);
    assert.equal(
      await evaluate(`document.querySelector('[role="dialog"]') !== null`),
      true,
      "reauth dialog stays open on Escape",
    );
    await setInput("reauth-password", "e2e-password-1");
    await evaluate(`document.querySelector('[role="dialog"] form button[type="submit"]').click()`);
    await waitFor(`document.querySelector('[role="dialog"]') === null`, "reauth dialog closed");
    await waitFor(
      `document.getElementById("composer-draft-name")?.value === "Tab Unsaved Draft"`,
      "dirty value kept after reauth",
    );
    const draftPostsAfterReauth = await evaluate(
      `window.writes.filter((url) => String(url).endsWith("/workspaces/growth/drafts")).length`,
    );
    assert.equal(
      (draftPostsAfterReauth as number) - (draftPostsBeforeReauth as number),
      0,
      "draft POST count does not grow across reauthentication",
    );
    assert.equal(draftPostsAfterReauth, 1, "total draft POSTs stays 1, never 2");
    assert.equal(
      await evaluate("window.draftSaveAttempts"),
      1,
      "failed Composer write is not retried after reauth",
    );
    assert.equal(await evaluate(`document.getElementById("view-composer") !== null`), true);
    assert.equal(
      await evaluate(`document.getElementById("scene-hook-title")?.value`),
      "Tab Unsaved Scene",
    );
    assert.equal(
      await evaluate(`document.getElementById("copy-youtube-title")?.value`),
      "Tab Unsaved Copy",
    );

    // A delayed rejected logout blocks the workspace with inert, then restores dirty Composer state.
    await evaluate(
      `window.holdLogoutPost = true; window.heldLogoutFails = true; window.logoutAttempts = 0; void 0`,
    );
    await evaluate(`document.querySelector('button[aria-label="로그아웃"]').click()`);
    await waitFor(
      `document.querySelector('[role="alertdialog"]') !== null`,
      "dirty logout leave dialog",
    );
    await clickDialogButton("저장하지 않고 나가기");
    await waitFor(
      `document.querySelector('[role="alertdialog"]') === null`,
      "logout leave dialog closed",
    );
    await waitFor(`typeof window.releaseLogoutPost === "function"`, "delayed logout POST held");
    await waitFor(
      `document.querySelector("main")?.inert === true && document.querySelector("main")?.getAttribute("aria-busy") === "true"`,
      "workspace inert while logout POST pending",
    );
    // History navigation (hashchange) during pending logout must restore hash and queue no dialog.
    await evaluate(`window.location.hash = "#/sources"; void 0`);
    await waitFor(`location.hash === "#/composer"`, "hash restored during rejected logout POST");
    assert.equal(await evaluate(`document.getElementById("view-composer") !== null`), true);
    assert.equal(await evaluate(`document.querySelector('[role="alertdialog"]') === null`), true);
    assert.equal(
      await evaluate(`document.getElementById("composer-draft-name")?.value`),
      "Tab Unsaved Draft",
    );
    assert.equal(await evaluate(`document.getElementById("view-composer") !== null`), true);
    await evaluate("window.releaseLogoutPost(); window.releaseLogoutPost = null;");
    await waitFor(`document.querySelector(".logout-error") !== null`, "failed logout error");
    await waitFor(
      `document.querySelector("main")?.inert === false && document.querySelector("main")?.getAttribute("aria-busy") === null`,
      "workspace restored after failed logout",
    );
    assert.match(
      (await evaluate(`document.querySelector(".logout-error")?.textContent ?? ""`)) as string,
      /로그아웃 실패/,
    );
    assert.equal(await evaluate(`document.getElementById("view-composer") !== null`), true);
    assert.equal(
      await evaluate(`document.getElementById("composer-draft-name")?.value`),
      "Tab Unsaved Draft",
    );
    assert.equal(await evaluate("window.draftSaveAttempts"), 1);
    assert.equal(await evaluate("window.logoutAttempts"), 1);
    await setInput("composer-draft-name", "Logout Failed Dirty");
    await waitFor(
      `document.body.textContent?.includes("저장되지 않은 변경") === true`,
      "dirty after failed logout edit",
    );
    await viewport(1440, 900);
    await mouseClickExpression(
      `document.querySelector('button[aria-label^="워크스페이스 전환"]')`,
      "workspace menu trigger after failed logout",
    );
    await waitFor(
      `document.querySelector('[role="menuitem"]') !== null`,
      "workspace menu items after failed logout",
    );
    await mouseClickExpression(
      `Array.from(document.querySelectorAll('[role="menuitem"], [role="menuitemradio"]')).find((el) => el.textContent?.includes("Theorvane Launch"))`,
      "workspace option after failed logout",
    );
    await waitFor(
      `document.querySelector('[role="alertdialog"]') !== null`,
      "leave guard after failed logout",
    );
    assert.equal(
      await evaluate(
        `document.querySelector('[role="alertdialog"]')?.textContent?.includes("저장하지 않고 나갈까요?")`,
      ),
      true,
    );
    assert.equal(
      await evaluate(`document.getElementById("composer-draft-name")?.value`),
      "Logout Failed Dirty",
    );
    await key("Escape");
    await waitFor(
      `document.querySelector('[role="alertdialog"]') === null`,
      "leave guard after failed logout canceled",
    );
    await waitFor(
      `document.activeElement?.id === "main-content"`,
      "focus fallback after failed logout leave cancel",
    );
    assert.match(
      (await evaluate(`document.querySelector(".topbar-workspace")?.textContent ?? ""`)) as string,
      /Theorvane Growth/,
    );
    await setInput("composer-draft-name", "Tab Unsaved Draft");

    // Leaving for Sources with a dirty draft warns; cancel keeps route/value, confirm lands on Sources.
    const clickSourcesStep = async (): Promise<void> => {
      const clicked = await evaluate(
        `(() => { const link = document.querySelector('.step-link[href="#/sources"]'); if (!link) return false; link.click(); return true; })()`,
      );
      assert.equal(clicked, true, "sources step link exists");
    };
    await clickSourcesStep();
    await waitFor(`document.querySelector('[role="alertdialog"]') !== null`, "leave dialog");
    assert.equal(await evaluate("location.hash"), "#/composer");
    assert.equal(
      await evaluate(
        `document.getElementById("view-composer") !== null && document.getElementById("view-sources") === null`,
      ),
      true,
      "dirty leave keeps the composer route",
    );
    assert.equal(
      await evaluate(`document.getElementById("composer-draft-name")?.value`),
      "Tab Unsaved Draft",
    );
    await clickDialogButton("계속 편집");
    await waitFor(
      `document.querySelector('[role="alertdialog"]') === null`,
      "leave dialog canceled",
    );
    assert.equal(await evaluate("location.hash"), "#/composer");
    assert.equal(await evaluate(`document.getElementById("view-composer") !== null`), true);
    assert.equal(
      await evaluate(`document.getElementById("composer-draft-name")?.value`),
      "Tab Unsaved Draft",
    );
    await clickSourcesStep();
    await waitFor(`document.querySelector('[role="alertdialog"]') !== null`, "leave dialog again");
    await clickDialogButton("저장하지 않고 나가기");
    await waitFor(
      `location.hash === "#/sources" && document.getElementById("view-sources") !== null`,
      "sources route",
    );
    await waitFor(`document.querySelector(".source-card") !== null`, "sources loaded");

    // Ledger timestamps stay separated from event bodies at mobile, tablet and desktop widths.
    await viewport(390, 844);
    await go("#/calendar");
    await waitFor(`document.querySelector("details.fold") !== null`, "calendar activity fold");
    await evaluate(`(() => {
        const details = Array.from(document.querySelectorAll("details.fold")).find((item) =>
          item.querySelector("summary")?.textContent?.includes("활동 기록"),
        );
        if (!details) return false;
        if (!details.open) details.querySelector("summary")?.click();
        return details.open;
      })()`);
    await waitFor(
      `Array.from(document.querySelectorAll("details.fold")).some((item) => item.open && item.querySelector("summary")?.textContent?.includes("활동 기록"))`,
      "activity fold open",
    );
    await waitFor(`document.querySelectorAll(".event-item").length > 0`, "calendar ledger events");
    await sleep(150);
    for (const [width, height] of [
      [390, 844],
      [1024, 768],
      [1440, 900],
    ] as const) {
      await viewport(width, height);
      await sleep(120);
      const gaps = await evaluate(
        `Array.from(document.querySelectorAll(".event-item")).map((item) => {
            const time = item.querySelector(".event-time")?.getBoundingClientRect();
            const body = item.querySelector(".event-body")?.getBoundingClientRect();
            if (!time || !body) return null;
            return { gap: body.left - time.right, overflow: document.documentElement.scrollWidth - innerWidth };
          })`,
      );
      assert.ok(Array.isArray(gaps) && gaps.length > 0);
      for (const gap of gaps as Array<{ readonly gap: number; readonly overflow: number } | null>) {
        assert.ok(gap !== null);
        if (gap === null) continue;
        assert.ok(gap.gap >= 8, `ledger time separation at ${width}: ${gap.gap}`);
        assert.ok(gap.overflow <= 0, `no horizontal overflow at ${width}`);
      }
    }

    // Deferred rejected admin signup toggle disables the switch while pending, then recovers.
    await viewport(1440, 900);
    await go("#/settings");
    await waitFor(`document.getElementById("view-settings") !== null`, "settings view");
    await evaluate(`(() => {
        const tab = Array.from(document.querySelectorAll('[role="tab"]')).find((el) =>
          el.textContent?.includes("계정"),
        );
        tab?.click();
      })()`);
    await waitFor(`document.getElementById("allowSignupToggle") !== null`, "admin signup switch");
    assert.equal(
      await evaluate(`document.getElementById("allowSignupToggle")?.getAttribute("aria-checked")`),
      "true",
    );
    const initialUserCountText = (await evaluate(
      `document.querySelector(".admin-users h3")?.textContent ?? ""`,
    )) as string;
    assert.match(initialUserCountText, /\(1\)/);
    await evaluate(`window.holdAdminSave = true; window.releaseAdminSave = null; void 0`);
    await evaluate(`document.getElementById("allowSignupToggle").click()`);
    await waitFor(`typeof window.releaseAdminSave === "function"`, "admin save POST held");
    assert.equal(
      await evaluate(`document.getElementById("allowSignupToggle")?.disabled === true`),
      true,
      "admin toggle is disabled while save is pending",
    );
    await evaluate(`window.releaseAdminSave(); window.releaseAdminSave = null;`);
    await waitFor(
      `document.getElementById("allowSignupToggle")?.disabled === false`,
      "admin toggle re-enabled after rejected save",
    );
    assert.equal(
      await evaluate(`document.getElementById("allowSignupToggle")?.getAttribute("aria-checked")`),
      "true",
      "admin toggle preserves last confirmed value",
    );
    assert.equal(
      await evaluate(`document.body.textContent?.includes("관리자 설정 저장 실패") === true`),
      true,
    );
    assert.equal(
      await evaluate(`document.querySelector(".admin-users h3")?.textContent ?? ""`),
      initialUserCountText,
    );

    // A delayed successful logout POST ignores hashchange and clears pending leave state.
    await viewport(1440, 900);
    await go("#/calendar");
    await waitFor(`document.getElementById("view-calendar") !== null`, "calendar before logout");
    await evaluate(
      `window.holdLogoutPost = true; window.heldLogoutFails = false; window.holdStatusGet = true; window.releaseStatusGet = null; void 0`,
    );
    await evaluate(`document.querySelector('button[aria-label="로그아웃"]').click()`);
    await waitFor(`typeof window.releaseLogoutPost === "function"`, "successful logout POST held");
    await evaluate(`window.location.hash = "#/sources"; void 0`);
    await waitFor(`location.hash === "#/calendar"`, "hash restored during successful logout POST");
    assert.equal(await evaluate(`document.querySelector('[role="alertdialog"]') === null`), true);
    await evaluate("window.releaseLogoutPost(); window.releaseLogoutPost = null;");
    await waitFor(
      `typeof window.releaseStatusGet === "function"`,
      "status GET held after logout POST",
    );
    assert.equal(await evaluate(`document.querySelector(".studio-app") === null`), true);
    assert.equal(await evaluate(`document.querySelector(".auth-card") === null`), true);
    assert.equal(
      await evaluate(
        `document.querySelector(".auth-shell [aria-busy='true']") !== null && document.body.textContent?.includes("계정 상태를 확인하는 중") === true`,
      ),
      true,
      "signed-out loading is shown while status GET is pending",
    );
    await evaluate("window.releaseStatusGet(); window.releaseStatusGet = null;");
    await waitFor(
      `document.querySelector(".auth-shell .auth-card") !== null`,
      "auth screen after logout",
    );
    assert.equal(
      await evaluate(`document.querySelector('[role="alertdialog"]') === null`),
      true,
      "no stale leave dialog remains after logout",
    );
    assert.equal(
      await evaluate(`document.body.textContent?.includes("계정 상태를 확인하는 중") === false`),
      true,
    );

    const consoleErrors = events.filter(
      (event) =>
        event.method === "Runtime.exceptionThrown" ||
        (event.method === "Runtime.consoleAPICalled" && event.params?.type === "error"),
    );
    assert.deepEqual(consoleErrors, []);
  });
});
