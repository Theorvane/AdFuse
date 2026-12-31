import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { createServer as createViteServer } from "vite";
import { createDesktopHarness } from "../desktop/harness.ts";
import { DesktopIpcError, isDesktopIpcError } from "../desktop/preload.ts";
import { createViteConfig } from "../frontend/vite.config.ts";
import { DESKTOP_BRIDGE_METHOD_SET, DESKTOP_BRIDGE_METHODS } from "../src/desktop-contract.ts";
import { findChromium, launchBrowser, sleep } from "./browser-session.ts";

function pageBridgeScript(): string {
  return `
    (() => {
      const methods = ${JSON.stringify(DESKTOP_BRIDGE_METHODS)};
      const pending = new Map();
      let nextId = 1;
      window.__adfuseIpcPending = pending;
      window.__adfuseIpcResolve = (id, payloadText) => {
        const entry = pending.get(id);
        if (!entry) return;
        pending.delete(id);
        try {
          const payload = JSON.parse(payloadText);
          if (payload.ok) {
            let value = payload.value;
            if (payload.kind === "bytes") value = new Uint8Array(payload.data);
            entry.resolve(value);
          } else {
            const error = new Error(payload.error?.message || "IPC request failed");
            error.name = "DesktopIpcError";
            error.code = payload.error?.code || "unavailable";
            if (payload.error?.issues) error.issues = payload.error.issues;
            entry.reject(error);
          }
        } catch (parseError) {
          entry.reject(parseError);
        }
      };
      const api = {};
      for (const method of methods) {
        api[method] = (...args) => new Promise((resolve, reject) => {
          const id = String(nextId++);
          pending.set(id, { resolve, reject });
          window.adfuseIpcBinding(JSON.stringify({ id, method, args }));
        });
      }
      window.adfuseStudio = Object.freeze(api);
      window.__hostStatusChanges = [];
      const record = () => {
        const root = document.querySelector(".host-status");
        const live = document.querySelector(".host-status-live");
        if (!root) return;
        const last = window.__hostStatusChanges[window.__hostStatusChanges.length - 1];
        const entry = {
          mode: root.dataset.hostMode,
          live: live ? live.textContent : null,
        };
        if (!last || last.mode !== entry.mode || last.live !== entry.live) {
          window.__hostStatusChanges.push(entry);
        }
      };
      const startObserver = () => {
        record();
        new MutationObserver(record).observe(document, {
          subtree: true,
          childList: true,
          attributes: true,
          characterData: true,
        });
      };
      startObserver();
    })();
  `;
}

async function runDesktopBrowserChecks(t: TestContext): Promise<void> {
  const baseDir = mkdtempSync(join(tmpdir(), "adfuse-desktop-browser-"));
  t.after(() => rmSync(baseDir, { recursive: true, force: true, maxRetries: 3 }));
  const viteConfig = createViteConfig({ VITE_API_BASE: "./api/" });
  const serverOptions = viteConfig.server ?? {};
  const vite = await createViteServer({
    ...viteConfig,
    cacheDir: join(baseDir, "vite-cache"),
    logLevel: "error",
    server: { ...serverOptions, host: "127.0.0.1", port: 0, strictPort: false, hmr: false },
  });
  await vite.listen();
  const address = vite.httpServer?.address();
  if (address === null || address === undefined || typeof address === "string") {
    throw new Error("Vite dev server did not expose a port");
  }
  const webOrigin = `http://127.0.0.1:${address.port}`;
  const harness = createDesktopHarness({
    dbPath: join(baseDir, "studio.sqlite"),
    allowedOrigins: [webOrigin],
    sender: { frameUrl: `${webOrigin}/index.html`, isMainFrame: true },
  });
  t.after(() => {
    harness.close();
    void vite.close();
  });
  const account = harness.authService.register({
    email: "desktop-e2e@example.com",
    password: "desktop-e2e-password-1",
  });
  assert.equal(account.ok, true);
  const signedIn = await harness.bridge.login("desktop-e2e@example.com", "desktop-e2e-password-1");
  assert.equal(signedIn.user.role, "admin");
  const seeded = harness.service.saveSource("growth", {
    input: {
      kind: "manual",
      content: "Desktop Chromium harness facts loaded over preload IPC.",
      title: "Desktop Harness Source",
    },
  });
  assert.equal(seeded.ok, true);

  const chromePath = findChromium();
  if (chromePath === null) throw new Error("Chromium binary unavailable");
  const browser = await launchBrowser(chromePath, join(baseDir, "profile"));
  t.after(async () => {
    await browser.close();
  });
  const { send, evaluate, viewport, navigate, events, onEvent } = browser;
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Network.enable");
  await send("Runtime.addBinding", { name: "adfuseIpcBinding" });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: pageBridgeScript() });
  await viewport(1440, 900);

  let responseChain = Promise.resolve();
  onEvent((event) => {
    if (event.method !== "Runtime.bindingCalled") return;
    const params = event.params as unknown as { name?: string; payload?: string } | undefined;
    if (params?.name !== "adfuseIpcBinding" || typeof params.payload !== "string") return;
    const payloadText = params.payload;
    responseChain = responseChain
      .then(async () => {
        const message = JSON.parse(payloadText) as {
          readonly id: string;
          readonly method: string;
          readonly args: readonly unknown[];
        };
        let responseText: string;
        try {
          if (!DESKTOP_BRIDGE_METHOD_SET.has(message.method)) {
            throw new DesktopIpcError("invalid", "IPC channel is not allowlisted.");
          }
          const method = (
            harness.bridge as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>
          )[message.method];
          if (method === undefined)
            throw new DesktopIpcError("invalid", "IPC channel is not allowlisted.");
          const value = await method(...message.args);
          if (value instanceof Uint8Array) {
            responseText = JSON.stringify({ ok: true, kind: "bytes", data: Array.from(value) });
          } else {
            responseText = JSON.stringify({ ok: true, value });
          }
        } catch (error) {
          if (isDesktopIpcError(error)) {
            responseText = JSON.stringify({
              ok: false,
              error: {
                code: error.code,
                message: error.message,
                ...(error.issues === undefined ? {} : { issues: error.issues }),
              },
            });
          } else {
            responseText = JSON.stringify({
              ok: false,
              error: { code: "unavailable", message: "Unable to reach the local desktop host." },
            });
          }
        }
        await evaluate(
          `window.__adfuseIpcResolve(${JSON.stringify(message.id)}, ${JSON.stringify(responseText)})`,
        ).catch(() => undefined);
      })
      .catch(() => undefined);
  });

  async function waitFor(expression: string, label: string): Promise<void> {
    for (let attempt = 0; attempt < 250; attempt += 1) {
      const ok = await evaluate(expression).catch(() => false);
      if (ok === true) return;
      await sleep(75);
    }
    throw new Error(`Timed out waiting for ${label}`);
  }
  async function go(hash: string): Promise<void> {
    await navigate(`${webOrigin}/?e2e=${Date.now()}${hash}`);
    await waitFor('document.readyState === "complete"', "document ready");
  }

  await go("#/sources");
  await waitFor(
    'document.querySelector(".host-status")?.dataset.hostMode === "desktop"',
    "desktop host status",
  );
  await waitFor(
    'document.querySelectorAll(".source-card").length >= 2 && document.body.textContent.includes("Desktop Harness Source")',
    "sources loaded through desktop IPC",
  );

  assert.equal(
    await evaluate(`(() => {
      const keys = Object.keys(window.adfuseStudio).sort();
      return JSON.stringify(keys) === JSON.stringify(${JSON.stringify([...DESKTOP_BRIDGE_METHODS].sort())})
        && !("invoke" in window.adfuseStudio)
        && !("ipcRenderer" in window.adfuseStudio)
        && Object.isFrozen(window.adfuseStudio);
    })()`),
    true,
  );
  assert.equal(
    await evaluate(`(() => {
      const badge = document.querySelector(".host-status-badge");
      const live = document.querySelector(".host-status-live");
      return badge !== null && live !== null
        && badge.textContent.includes("데스크톱 · 로컬 IPC")
        && live.getAttribute("role") === "status"
        && live.getAttribute("aria-live") === "polite"
        && live.getAttribute("aria-atomic") === "true"
        && live.textContent.includes("preload IPC")
        && badge.getBoundingClientRect().width > 0;
    })()`),
    true,
  );
  const statusChanges = await evaluate("window.__hostStatusChanges");
  assert.ok(Array.isArray(statusChanges));
  if (Array.isArray(statusChanges)) {
    assert.ok(
      statusChanges.some(
        (entry) =>
          typeof entry === "object" &&
          entry !== null &&
          (entry as { readonly mode?: string }).mode === "desktop",
      ),
    );
    assert.ok(
      statusChanges.some(
        (entry) =>
          typeof entry === "object" &&
          entry !== null &&
          typeof (entry as { readonly live?: unknown }).live === "string" &&
          (entry as { readonly live: string }).live.includes("preload IPC"),
      ),
    );
  }
  const triggerCenter = await evaluate(`(() => {
    const trigger = document.querySelector(".host-status-trigger");
    if (!trigger) return null;
    trigger.scrollIntoView({ block: "nearest", inline: "nearest" });
    const rect = trigger.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })()`);
  assert.ok(triggerCenter !== null && typeof triggerCenter === "object");
  if (triggerCenter !== null && typeof triggerCenter === "object") {
    const point = triggerCenter as { readonly x: number; readonly y: number };
    await send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: point.x,
      y: point.y,
    });
    await waitFor(
      'document.querySelector(\'[role="tooltip"]\')?.textContent?.includes("preload IPC") === true',
      "host status tooltip",
    );
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 0, y: 0 });
  }
  assert.ok(harness.invokedChannels.includes("studio:listSources"));
  assert.ok(harness.invokedChannels.includes("studio:getStatus"));
  assert.equal(
    harness.invokedChannels.every((channel) => channel.startsWith("studio:")),
    true,
  );

  const captureDir = process.env.PHASE9_SCREENSHOT_DIR?.trim() || null;
  if (captureDir !== null) {
    mkdirSync(captureDir, { recursive: true });
  }
  for (const [label, width, height] of [
    ["desktop", 1440, 900],
    ["tablet", 1024, 768],
    ["mobile", 390, 844],
  ] as const) {
    for (const mode of ["dark", "light"] as const) {
      await viewport(width, height);
      await go("#/sources");
      await evaluate(`(() => {
        localStorage.setItem("adfuse.theme-mode", ${JSON.stringify(mode)});
      })()`);
      await go("#/sources");
      await waitFor(
        'document.querySelector(".host-status")?.dataset.hostMode === "desktop"',
        "host status ready",
      );
      await waitFor(
        'document.querySelectorAll(".source-card").length >= 2 && document.body.textContent.includes("Desktop Harness Source")',
        "sources ready for screenshots",
      );
      await evaluate('window.scrollTo({ top: 0, behavior: "instant" })');
      await sleep(180);
      const geometry = await evaluate(`(() => {
        const root = document.documentElement;
        const body = document.body;
        const topbar = document.querySelector(".topbar");
        const actions = document.querySelector(".topbar-actions");
        const left = document.querySelector(".topbar-left");
        const trigger = document.querySelector(".host-status-trigger");
        const badge = document.querySelector(".host-status-badge");
        const view = document.querySelector(".view");
        if (!topbar || !actions || !left || !trigger || !badge || !view) return null;
        const rect = (el) => {
          const r = el.getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
        };
        return {
          docOverflow: root.scrollWidth > innerWidth + 1 || body.scrollWidth > innerWidth + 1,
          topbarOverflow: topbar.scrollWidth > topbar.clientWidth + 1,
          topbarRect: rect(topbar),
          actionsRect: rect(actions),
          leftRect: rect(left),
          triggerRect: rect(trigger),
          badgeRect: rect(badge),
          viewRect: rect(view),
          innerWidth,
          innerHeight,
          themeMode: root.dataset.themeMode,
        };
      })()`);
      assert.ok(geometry !== null && typeof geometry === "object");
      if (geometry === null || typeof geometry !== "object") return;
      const g = geometry as {
        readonly docOverflow: boolean;
        readonly topbarOverflow: boolean;
        readonly actionsRect: {
          readonly left: number;
          readonly right: number;
          readonly top: number;
          readonly bottom: number;
        };
        readonly topbarRect: {
          readonly left: number;
          readonly right: number;
          readonly top: number;
          readonly bottom: number;
        };
        readonly leftRect: {
          readonly left: number;
          readonly right: number;
          readonly top: number;
          readonly bottom: number;
        };
        readonly triggerRect: {
          readonly left: number;
          readonly right: number;
          readonly top: number;
          readonly bottom: number;
          readonly width: number;
          readonly height: number;
        };
        readonly badgeRect: {
          readonly left: number;
          readonly right: number;
          readonly top: number;
          readonly bottom: number;
          readonly width: number;
          readonly height: number;
        };
        readonly viewRect: { readonly left: number; readonly right: number };
        readonly innerWidth: number;
        readonly innerHeight: number;
        readonly themeMode: string;
      };
      assert.equal(g.docOverflow, false, `${label} ${mode} horizontal document overflow`);
      assert.equal(g.topbarOverflow, false, `${label} ${mode} topbar overflow`);
      assert.equal(g.themeMode, mode, `${label} ${mode} theme applied`);
      assert.ok(
        g.triggerRect.width > 0 && g.triggerRect.height > 0,
        `${label} ${mode} status visible`,
      );
      assert.ok(
        g.triggerRect.left >= 0 &&
          g.triggerRect.right <= g.innerWidth + 1 &&
          g.triggerRect.top >= 0 &&
          g.triggerRect.bottom <= g.topbarRect.bottom + 1,
        `${label} ${mode} status clipped`,
      );
      assert.ok(
        g.actionsRect.right <= g.innerWidth + 1 && g.actionsRect.left >= 0,
        `${label} ${mode} topbar actions clipped`,
      );
      assert.ok(
        g.leftRect.right <= g.actionsRect.left + 1,
        `${label} ${mode} topbar crumb overlaps actions`,
      );
      assert.ok(
        g.viewRect.left >= -1 && g.viewRect.right <= g.innerWidth + 1,
        `${label} ${mode} view clipped`,
      );
      assert.ok(g.badgeRect.width > 0, `${label} ${mode} badge visible`);
      if (captureDir !== null) {
        const shot = await send("Page.captureScreenshot", { format: "png" });
        const data = shot.data as string | undefined;
        if (typeof data !== "string") throw new Error("missing screenshot data");
        writeFileSync(join(captureDir, `phase9-${label}-${mode}.png`), Buffer.from(data, "base64"));
      }
    }
  }
  await viewport(1440, 900);

  const externalRequests = events
    .filter((event) => event.method === "Network.requestWillBeSent")
    .map((event) => {
      const params = (
        event as unknown as {
          readonly params?: { readonly request?: { readonly url?: string } };
        }
      ).params;
      return params?.request?.url;
    })
    .filter((url): url is string => typeof url === "string")
    .filter((url) => url.startsWith("http://") || url.startsWith("https://"))
    .filter((url) => !url.startsWith(webOrigin));
  assert.deepEqual(externalRequests, []);
  const apiRequests = events
    .filter((event) => event.method === "Network.requestWillBeSent")
    .map((event) => {
      const params = (
        event as unknown as {
          readonly params?: { readonly request?: { readonly url?: string } };
        }
      ).params;
      return params?.request?.url;
    })
    .filter((url): url is string => typeof url === "string")
    .filter((url) => url.includes("/api/"));
  assert.deepEqual(
    apiRequests,
    [],
    "desktop host renderer must not fall back to HTTP API requests",
  );
  const consoleErrors = events.filter(
    (event) =>
      event.method === "Runtime.exceptionThrown" ||
      (event.method === "Runtime.consoleAPICalled" &&
        (event.params as unknown as { readonly type?: string } | undefined)?.type === "error"),
  );
  assert.deepEqual(consoleErrors, []);
}

describe("desktop host Chromium harness regressions", () => {
  it("renders the DS v2.5 host status over preload IPC with no overflow, clipping, errors, or network requests", {
    timeout: 120000,
  }, async (t: TestContext) => {
    if (findChromium() === null) {
      t.skip("Chromium binary is unavailable in this environment");
      return;
    }
    await runDesktopBrowserChecks(t);
  });
});
