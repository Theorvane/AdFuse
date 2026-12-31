import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { createServer as createViteServer } from "vite";
import { createViteConfig } from "../frontend/vite.config.ts";
import { createAuthService, SESSION_COOKIE_NAME } from "../server/auth.ts";
import { openStudioDatabase } from "../server/database.ts";
import { createStudioHttpServer } from "../server/http.ts";
import { createStudioService } from "../server/studio-service.ts";
import { createAuthenticatedSession } from "./auth-fixture.ts";
import { type BrowserSession, findChromium, launchBrowser, sleep } from "./browser-session.ts";

const PNG = "iVBORw0KGgo=";
const KST_MS = 9 * 60 * 60 * 1000;

function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("missing fixture");
  return value;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function kstSlotAt(ms: number): { readonly date: string; readonly time: string } {
  const kst = new Date(ms + KST_MS);
  const date = `${kst.getUTCFullYear()}-${pad2(kst.getUTCMonth() + 1)}-${pad2(kst.getUTCDate())}`;
  const minute = Math.floor(kst.getUTCMinutes() / 15) * 15;
  const time = `${pad2(kst.getUTCHours())}:${pad2(minute)}`;
  return { date, time };
}

interface QueueFixture {
  readonly targetIds: Record<
    "pending" | "failed" | "unknown" | "published" | "retryable" | "analytics-unknown",
    string
  >;
  readonly titles: Record<
    "pending" | "failed" | "unknown" | "published" | "retryable" | "analytics-unknown",
    string
  >;
}

async function startHarness(t: TestContext): Promise<{
  readonly fixture: QueueFixture;
  readonly webOrigin: string;
  readonly apiOrigin: string;
  readonly sessionToken: string;
}> {
  const dir = mkdtempSync(join(tmpdir(), "adfuse-queue-browser-"));
  const db = openStudioDatabase(join(dir, "studio.sqlite"));
  let clockMs = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const service = createStudioService(db, { now: () => new Date(clockMs) });
  const sources = service.listSources("growth");
  assert.equal(sources.ok, true);
  if (!sources.ok) throw new Error("sources failed");
  const draft = service.saveDraft("growth", { sourceId: must(sources.sources[0]).id });
  assert.equal(draft.ok, true);
  if (!draft.ok) throw new Error("draft failed");
  const job = service.createVideoJob("growth", {
    draftId: draft.draft.id,
    expectedDraftRevision: draft.draft.revision,
    expectedBrandRevision: draft.draft.brandSnapshot.brandRevision,
    format: "9:16",
    channel: "youtube",
  });
  assert.equal(job.ok, true);
  if (!job.ok) throw new Error("job failed");
  const artifact = service.saveVideoArtifact("growth", {
    jobId: job.job.id,
    expectedJobRevision: job.job.revision,
    kind: "fallback-image",
    filename: "queue-browser.png",
    mimeType: "image/png",
    bytesBase64: PNG,
  });
  assert.equal(artifact.ok, true);
  if (!artifact.ok) throw new Error("artifact failed");
  const nowMs = Date.now();
  const definitions = [
    { key: "pending" as const, title: "대기 중 시뮬레이션 타겟 A", offsetMinutes: -45 },
    { key: "failed" as const, title: "재시도 대상 실패 타겟 B", offsetMinutes: -90 },
    { key: "unknown" as const, title: "미확인 조정 타겟 C", offsetMinutes: -135 },
    { key: "published" as const, title: "게시 완료 타겟 D", offsetMinutes: -180 },
    { key: "retryable" as const, title: "애널리틱스 재시도 타겟 E", offsetMinutes: -225 },
    { key: "analytics-unknown" as const, title: "애널리틱스 미확인 타겟 F", offsetMinutes: -270 },
  ];
  const ids = {} as Record<keyof QueueFixture["targetIds"], string>;
  const titles = {} as Record<keyof QueueFixture["titles"], string>;
  for (const definition of definitions) {
    const slot = kstSlotAt(nowMs + definition.offsetMinutes * 60 * 1000);
    const created = service.createTarget("growth", {
      jobId: artifact.job.id,
      expectedJobRevision: artifact.job.revision,
      expectedDraftRevision: draft.draft.revision,
      expectedBrandRevision: draft.draft.brandSnapshot.brandRevision,
      input: {
        artifactId: artifact.artifact.id,
        format: "9:16",
        channel: "youtube",
        account: "@theorvane",
        title: definition.title,
        caption: `${definition.title} 캡션`,
        scheduledDate: slot.date,
        scheduledTime: slot.time,
      },
    });
    assert.equal(created.ok, true, created.ok ? "" : created.message);
    if (!created.ok) throw new Error("target failed");
    const approved = service.approveTarget("growth", {
      targetId: created.target.id,
      expectedRevision: created.target.revision,
      confirmedBindingSha256: created.target.bindingSha256,
    });
    assert.equal(approved.ok, true, approved.ok ? "" : approved.message);
    if (!approved.ok) throw new Error("approve failed");
    ids[definition.key] = approved.target.id;
    titles[definition.key] = approved.target.title;
  }
  clockMs = nowMs;
  const claimSeeded = (
    key: keyof QueueFixture["targetIds"],
    keyId: string,
    outcome: "failed" | "unknown" | undefined,
  ) => {
    const target = service.getTargetStudio("growth");
    assert.equal(target.ok, true);
    if (!target.ok) throw new Error("target read failed");
    const found = target.targets.find((item) => item.id === ids[key]);
    assert.ok(found !== undefined);
    if (found === undefined) throw new Error("target missing");
    const result = service.claimPublishTarget("growth", {
      targetId: found.id,
      expectedRevision: found.revision,
      confirmedBindingSha256: found.bindingSha256,
      idempotencyKey: keyId,
      ...(outcome === undefined ? {} : { simulatedOutcome: outcome }),
    });
    assert.equal(result.ok, true, result.ok ? "" : result.message);
  };
  claimSeeded("failed", "idem_seed_failed_b", "failed");
  claimSeeded("unknown", "idem_seed_unknown_c", "unknown");
  claimSeeded("published", "idem_seed_published_d", undefined);
  claimSeeded("retryable", "idem_seed_failed_e", "failed");
  claimSeeded("analytics-unknown", "idem_seed_unknown_f", "unknown");
  const authService = createAuthService(db);
  const { token } = createAuthenticatedSession(authService, {
    email: "queue-browser@example.com",
    password: "queue-browser-password-1",
  });
  const apiServer = createStudioHttpServer({ service, authService });
  const { origin: apiOrigin } = await apiServer.listen(0);
  const viteConfig = createViteConfig({
    VITE_API_PROXY_TARGET: apiOrigin,
    VITE_API_BASE: "./api/",
  });
  const serverOptions = viteConfig.server ?? {};
  const vite = await createViteServer({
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
  t.after(async () => {
    await vite.close();
    await apiServer.close();
    db.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });
  return {
    fixture: {
      targetIds: ids,
      titles,
    },
    webOrigin,
    apiOrigin,
    sessionToken: token,
  };
}

async function openBrowser(t: TestContext, dir: string): Promise<BrowserSession> {
  const chromePath = findChromium();
  if (chromePath === null) throw new Error("Chromium binary unavailable");
  const browser = await launchBrowser(chromePath, join(dir, "profile"));
  t.after(async () => {
    await browser.close();
  });
  return browser;
}

async function runBrowserChecks(t: TestContext, captureDir: string | null): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "adfuse-queue-profile-"));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  const harness = await startHarness(t);
  const { fixture, webOrigin, apiOrigin, sessionToken } = harness;
  const browser = await openBrowser(t, dir);
  const { send, evaluate, viewport, navigate, events } = browser;
  await send("Network.enable");
  await send("Network.setCookie", {
    name: SESSION_COOKIE_NAME,
    value: sessionToken,
    url: webOrigin,
    httpOnly: true,
    sameSite: "Lax",
  });
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Network.enable");
  await viewport(1440, 900);

  async function waitFor(expression: string, label: string): Promise<void> {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const ok = await evaluate(expression).catch(() => false);
      if (ok === true) return;
      await sleep(75);
    }
    throw new Error(`Timed out waiting for ${label}`);
  }
  const q = (value: string) => JSON.stringify(value);
  async function press(name: "Enter" | " " | "Escape"): Promise<void> {
    const map: Record<
      string,
      { readonly key: string; readonly code: string; readonly vk: number; readonly text?: string }
    > = {
      Enter: { key: "Enter", code: "Enter", vk: 13, text: "\r" },
      " ": { key: " ", code: "Space", vk: 32, text: " " },
      Escape: { key: "Escape", code: "Escape", vk: 27 },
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
      window.queueWrites = [];
      window.fetch = async (url, init) => {
        if (init?.method === "POST") window.queueWrites.push(String(url));
        const response = await originalFetch(url, init);
        const target = String(url);
        if (target.endsWith("/queue/retries") || target.endsWith("/queue/reconciliations") || target.endsWith("/queue/claims")) {
          if (window.holdNextQueueAction) {
            window.holdNextQueueAction = false;
            window.heldQueueStatus = response.status;
            await new Promise((resolve) => { window.releaseQueueAction = resolve; });
          }
        }
        return response;
      };
    `,
  });

  await go("#/calendar");
  await waitFor(
    `document.getElementById("queue-title") !== null && document.querySelectorAll(".queue-attempt-card").length >= 4`,
    "calendar queue ready",
  );
  // Ordered KST event log is newest first by occurredAt dateTime.
  const orderedEvents = await evaluate(`(() => {
    const times = Array.from(document.querySelectorAll(".queue-event-list time")).map((t) => Date.parse(t.getAttribute("dateTime") || ""));
    return times.length > 0 && times.every((value, index) => index === 0 || times[index - 1] >= value);
  })()`);
  assert.equal(orderedEvents, true);
  assert.equal(
    await evaluate(
      `Array.from(document.querySelectorAll(".queue-event-list .event-item")).length >= 4`,
    ),
    true,
  );

  // Claim pending due target A via keyboard Enter on trigger, check AlertDialog dl,
  // Escape returns focus and nearest scroll visibility, then confirm.
  const claimId = `queue-claim-${fixture.targetIds.pending}`;
  await waitFor(`document.getElementById(${q(claimId)}) !== null`, "due claim button");
  await evaluate(
    `(() => { const b = document.getElementById(${q(claimId)}); b.focus(); b.scrollIntoView({ block: "center" }); window.claimTrigger = b; })()`,
  );
  await press("Enter");
  await waitFor(`document.querySelector('[role="alertdialog"]') !== null`, "claim alertdialog");
  assert.equal(
    await evaluate(`document.getElementById("queue-claim-summary")?.tagName === "DL"`),
    true,
  );
  assert.equal(
    await evaluate(
      `document.querySelector('[role="alertdialog"]').textContent.includes("simulated only")`,
    ),
    true,
  );
  await press("Escape");
  await waitFor(`document.querySelector('[role="alertdialog"]') === null`, "claim dialog closed");
  await waitFor("document.activeElement === window.claimTrigger", "claim trigger focus return");
  assert.equal(
    await evaluate(`(() => {
      const rect = document.activeElement.getBoundingClientRect();
      const header = document.querySelector(".topbar").getBoundingClientRect();
      return rect.top >= header.bottom && rect.bottom <= innerHeight && rect.left >= 0 && rect.right <= innerWidth;
    })()`),
    true,
  );
  await evaluate(`document.getElementById(${q(claimId)}).click()`);
  await waitFor(`document.querySelector('[role="alertdialog"]') !== null`, "claim reopen");
  await evaluate(`document.getElementById("queue-claim-confirm-action").click()`);
  await waitFor(
    `Array.from(document.querySelectorAll(".queue-attempt-card")).some((c) => c.textContent?.includes(${q(fixture.titles.pending)}))`,
    "pending target claimed in queue",
  );
  await waitFor(
    "document.getElementById('queue-title') === document.activeElement",
    "claim focus heading",
  );

  // Receipt detail Dialog via Enter preserves focused trigger and Escape returns.
  const receiptTriggerSetup = `(() => {
    const card = Array.from(document.querySelectorAll(".queue-attempt-card")).find((c) => c.textContent?.includes(${q(fixture.titles.failed)}));
    const button = Array.from(card.querySelectorAll("button")).find((b) => b.textContent?.includes("영수증 상세"));
    button.focus();
    window.receiptTrigger = button;
    return !!button;
  })()`;
  assert.equal(await evaluate(receiptTriggerSetup), true);
  await press("Enter");
  await waitFor(
    `document.getElementById("queue-receipt-detail") !== null`,
    "receipt detail dialog",
  );
  assert.equal(await evaluate(`document.querySelector('[role="dialog"] dl') !== null`), true);
  await press("Escape");
  await waitFor(`document.querySelector('[role="dialog"]') === null`, "receipt detail closed");
  await waitFor("document.activeElement === window.receiptTrigger", "receipt trigger focus return");

  // Retry failed target B via AlertDialog, hold POST, test Tab-away guard on confirm.
  assert.equal(
    await evaluate(`(() => {
      const card = Array.from(document.querySelectorAll(".queue-attempt-card")).find((c) => c.textContent?.includes(${q(fixture.titles.failed)}));
      const button = Array.from(card.querySelectorAll("button")).find((b) => b.textContent?.includes("실패 재시도"));
      if (!button) return false;
      button.focus();
      button.scrollIntoView({ block: "center" });
      window.retryTrigger = button;
      return true;
    })()`),
    true,
  );
  await press("Enter");
  await waitFor(`document.querySelector('[role="alertdialog"]') !== null`, "retry alertdialog");
  assert.equal(
    await evaluate(`document.getElementById("queue-retry-summary")?.tagName === "DL"`),
    true,
  );
  await press("Escape");
  await waitFor(`document.querySelector('[role="alertdialog"]') === null`, "retry dialog closed");
  await waitFor("document.activeElement === window.retryTrigger", "retry trigger focus return");
  await evaluate(`(() => { window.holdNextQueueAction = true; window.retryTrigger.click(); })()`);
  await waitFor(`document.querySelector('[role="alertdialog"]') !== null`, "retry reopen");
  await evaluate(`document.getElementById("queue-retry-confirm-action").click()`);
  await waitFor(`typeof window.releaseQueueAction === "function"`, "held retry response");
  assert.equal(await evaluate("window.heldQueueStatus"), 201);
  await evaluate(`document.querySelector(".topbar-actions button").focus()`);
  await evaluate("window.releaseQueueAction(); delete window.releaseQueueAction");
  await waitFor(
    `Array.from(document.querySelectorAll(".queue-attempt-card")).some((c) => c.textContent?.includes(${q(fixture.titles.failed)}) && c.textContent?.includes("게시됨"))`,
    "retry completed in queue",
  );
  assert.equal(
    await evaluate("document.activeElement?.closest('.topbar-actions') !== null"),
    true,
    "Tab-away focus must not be stolen after retry confirm settles",
  );

  // Reconcile unknown target C Dialog via keyboard Space; Escape focus return then submit.
  assert.equal(
    await evaluate(`(() => {
      const card = Array.from(document.querySelectorAll(".queue-attempt-card")).find((c) => c.textContent?.includes(${q(fixture.titles.unknown)}));
      const button = Array.from(card.querySelectorAll("button")).find((b) => b.textContent?.includes("미확인 조정"));
      if (!button) return false;
      button.focus();
      window.reconcileTrigger = button;
      return true;
    })()`),
    true,
  );
  await press(" ");
  await waitFor(`document.getElementById("queue-reconcile-summary") !== null`, "reconcile dialog");
  await press("Escape");
  await waitFor(`document.getElementById("queue-reconcile-summary") === null`, "reconcile closed");
  await waitFor("document.activeElement === window.reconcileTrigger", "reconcile focus return");
  await evaluate(`window.reconcileTrigger.click()`);
  await waitFor(`document.getElementById("queue-reconcile-submit") !== null`, "reconcile reopen");
  await evaluate(`document.getElementById("queue-reconcile-submit").click()`);
  await waitFor(
    `Array.from(document.querySelectorAll(".queue-attempt-card")).some((c) => c.textContent?.includes(${q(fixture.titles.unknown)}) && c.textContent?.includes("게시됨"))`,
    "reconcile completed in queue",
  );
  await waitFor("document.activeElement?.id === 'queue-title'", "reconcile focus heading");

  // Mobile viewport Escape focus return scroll visibility for queue dialog.
  await viewport(390, 844);
  await evaluate(`(() => {
    const card = Array.from(document.querySelectorAll(".queue-attempt-card")).find((c) => c.textContent?.includes(${q(fixture.titles.published)}));
    const button = Array.from(card.querySelectorAll("button")).find((b) => b.textContent?.includes("영수증 상세"));
    button.focus();
    button.scrollIntoView({ block: "nearest" });
    window.mobileReceiptTrigger = button;
  })()`);
  await press("Enter");
  await waitFor(
    `document.getElementById("queue-receipt-detail") !== null`,
    "mobile receipt dialog",
  );
  await press("Escape");
  await waitFor(
    `document.getElementById("queue-receipt-detail") === null`,
    "mobile receipt closed",
  );
  await waitFor(
    "document.activeElement === window.mobileReceiptTrigger",
    "mobile receipt focus return",
  );
  assert.equal(
    await evaluate(`(() => {
      const rect = document.activeElement.getBoundingClientRect();
      const header = document.querySelector(".topbar").getBoundingClientRect();
      return rect.top >= header.bottom && rect.bottom <= innerHeight && rect.left >= 0 && rect.right <= innerWidth;
    })()`),
    true,
  );
  await viewport(1440, 900);

  // Capture Queue/Receipts screenshots for all viewport and theme combinations if requested.
  if (captureDir !== null) {
    const { mkdirSync, writeFileSync } = await import("node:fs");
    mkdirSync(captureDir, { recursive: true });
    for (const [label, width, height] of [
      ["desktop", 1440, 900],
      ["tablet", 1024, 768],
      ["mobile", 390, 844],
    ] as const) {
      for (const mode of ["dark", "light"] as const) {
        await viewport(width, height);
        await evaluate(`(() => {
          localStorage.setItem("adfuse.theme-mode", ${q(mode)});
        })()`);
        await go("#/calendar");
        await waitFor(`document.getElementById("queue-title") !== null`, "queue screenshot ready");
        await evaluate(`document.getElementById("queue-title").scrollIntoView({ block: "start" })`);
        await sleep(180);
        const overflow = await evaluate(
          "document.documentElement.scrollWidth > innerWidth + 1 || document.body.scrollWidth > innerWidth + 1",
        );
        assert.equal(overflow, false, `${label} ${mode} queue horizontal overflow`);
        const shot = await send("Page.captureScreenshot", { format: "png" });
        const data = shot.data as string | undefined;
        if (typeof data !== "string") throw new Error("missing screenshot data");
        writeFileSync(join(captureDir, `queue-${label}-${mode}.png`), Buffer.from(data, "base64"));
      }
    }
    await viewport(1440, 900);
  }

  // Analytics page keyboard, filters, sorting, Accordion/Dialog/AlertDialog and EmptyState.
  await go("#/analytics");
  await waitFor(
    `document.getElementById("analytics-title") !== null && document.querySelector(".analytics-table") !== null`,
    "analytics loaded",
  );
  assert.equal(
    await evaluate(`document.querySelectorAll(".analytics-table tbody tr").length >= 1`),
    true,
  );
  const summary = await evaluate(`document.getElementById("analytics-summary")?.textContent || ""`);
  assert.match(String(summary), /로컬 영수증 7건/);
  assert.equal(
    await evaluate(
      `document.getElementById("analytics-chart-title")?.textContent?.includes("영수증 생성일") === true && document.getElementById("analytics-summary")?.textContent?.includes("영수증일") === true`,
    ),
    true,
  );
  assert.match(String(summary), /재시도 1건/);
  assert.match(String(summary), /미확인 조정 1건/);
  assert.match(String(summary), /조정 대기 unknown 1건/);

  // Sortable Table Button in th toggles aria-sort and preserves keyboard focus.
  assert.equal(
    await evaluate(`(() => {
      const button = Array.from(document.querySelectorAll(".analytics-table th button")).find((b) => b.textContent?.includes("전체"));
      if (!button) return false;
      button.focus();
      window.sortButton = button;
      window.sortHeader = button.closest("th");
      return window.sortHeader?.getAttribute("aria-sort") === "none";
    })()`),
    true,
  );
  await press("Enter");
  await waitFor(`window.sortHeader?.getAttribute("aria-sort") === "descending"`, "sort desc");
  assert.equal(await evaluate("document.activeElement === window.sortButton"), true);
  await press(" ");
  await waitFor(`window.sortHeader?.getAttribute("aria-sort") === "ascending"`, "sort asc");
  assert.equal(await evaluate("document.activeElement === window.sortButton"), true);

  // Series ToggleGroup filter updates text summary; Channel filter can empty the view.
  assert.equal(
    await evaluate(`(() => {
      const group = document.querySelector('[aria-label="시리즈 지표 필터"]');
      const item = Array.from(group.querySelectorAll("button")).find((b) => b.textContent?.includes("실패"));
      if (!item) return false;
      item.click();
      return true;
    })()`),
    true,
  );
  await waitFor(
    `document.getElementById("analytics-summary")?.textContent?.includes("로컬 영수증 5건") === true`,
    "series filter summary",
  );
  assert.equal(
    await evaluate(`(() => {
      const group = document.querySelector('[aria-label="시리즈 지표 필터"]');
      const item = Array.from(group.querySelectorAll("button")).find((b) => b.textContent?.includes("실패"));
      return item?.getAttribute("aria-pressed") === "false";
    })()`),
    true,
  );
  assert.equal(
    await evaluate(`(() => {
      const group = document.querySelector('[aria-label="애널리틱스 채널 필터"]');
      const item = Array.from(group.querySelectorAll("button")).find((b) => b.textContent?.includes("YouTube"));
      if (!item) return false;
      item.click();
      return true;
    })()`),
    true,
  );
  await waitFor(
    `document.getElementById("analytics-summary")?.textContent?.includes("로컬 영수증 0건") === true`,
    "channel filter empty summary",
  );
  assert.equal(
    await evaluate(
      `Array.from(document.querySelectorAll(".analytics-receipts-panel")).some((el) => el.textContent?.includes("표시할 로컬 영수증이 없습니다"))`,
    ),
    true,
  );
  await evaluate(`(() => {
    const group = document.querySelector('[aria-label="애널리틱스 채널 필터"]');
    const item = Array.from(group.querySelectorAll("button")).find((b) => b.textContent?.includes("YouTube"));
    item.click();
  })()`);
  await waitFor(
    `document.getElementById("analytics-summary")?.textContent?.includes("로컬 영수증 5건") === true`,
    "channel filter restored",
  );
  await evaluate(`(() => {
    const group = document.querySelector('[aria-label="시리즈 지표 필터"]');
    const item = Array.from(group.querySelectorAll("button")).find((b) => b.textContent?.includes("실패"));
    item.click();
  })()`);
  await waitFor(
    `document.getElementById("analytics-summary")?.textContent?.includes("로컬 영수증 7건") === true`,
    "failed series restored",
  );

  // Accordion expands receipt details; receipt Dialog opens and Escape returns focus.
  assert.equal(
    await evaluate(`(() => {
      const trigger = Array.from(document.querySelectorAll(".analytics-accordion-trigger")).find((b) => b.textContent?.includes(${q(fixture.titles.published)}));
      if (!trigger) return false;
      trigger.focus();
      window.accordionTrigger = trigger;
      trigger.click();
      return true;
    })()`),
    true,
  );
  await waitFor(
    `document.querySelector(".analytics-accordion-content") !== null`,
    "accordion content open",
  );
  assert.equal(
    await evaluate(`document.querySelector(".analytics-accordion-content dl") !== null`),
    true,
  );
  assert.equal(
    await evaluate(`(() => {
      const button = Array.from(document.querySelectorAll(".analytics-accordion-content button")).find((b) => b.offsetParent !== null && b.textContent?.includes("영수증 상세 Dialog"));
      if (!button) return false;
      button.focus();
      window.analyticsReceiptTrigger = button;
      button.click();
      return true;
    })()`),
    true,
  );
  await waitFor(
    `document.getElementById("analytics-receipt-detail") !== null`,
    "analytics receipt detail",
  );
  await press("Escape");
  await waitFor(
    `document.getElementById("analytics-receipt-detail") === null`,
    "analytics detail closed",
  );
  await waitFor(
    "document.activeElement === window.analyticsReceiptTrigger",
    "analytics receipt focus return",
  );

  // Retry AlertDialog for E: open via Enter, Escape returns focus.
  assert.equal(
    await evaluate(`(() => {
      const triggers = Array.from(document.querySelectorAll(".analytics-accordion-trigger"));
      for (const trigger of triggers) {
        if (!trigger.textContent?.includes(${q(fixture.titles.retryable)})) continue;
        trigger.click();
      }
      return true;
    })()`),
    true,
  );
  await waitFor(
    `Array.from(document.querySelectorAll(".analytics-accordion-content button")).some((b) => b.offsetParent !== null && b.textContent?.includes("실패 재시도"))`,
    "analytics retry button",
  );
  assert.equal(
    await evaluate(`(() => {
      const button = Array.from(document.querySelectorAll(".analytics-accordion-content button")).find((b) => b.offsetParent !== null && b.textContent?.includes("실패 재시도"));
      if (!button) return false;
      button.focus();
      window.analyticsRetryTrigger = button;
      return true;
    })()`),
    true,
  );
  await press("Enter");
  await waitFor(
    `document.querySelector('[role="alertdialog"]') !== null`,
    "analytics retry dialog",
  );
  assert.equal(
    await evaluate(`document.getElementById("analytics-retry-summary")?.tagName === "DL"`),
    true,
  );
  await press("Escape");
  await waitFor(
    `document.querySelector('[role="alertdialog"]') === null`,
    "analytics retry closed",
  );
  await waitFor(
    "document.activeElement === window.analyticsRetryTrigger",
    "analytics retry focus return",
  );

  // Reconcile unknown C in Analytics: Dialog Escape focus return, then submit confirm.
  assert.equal(
    await evaluate(`(() => {
      const triggers = Array.from(document.querySelectorAll(".analytics-accordion-trigger"));
      for (const trigger of triggers) {
        if (!trigger.textContent?.includes(${q(fixture.titles["analytics-unknown"])})) continue;
        if (trigger.getAttribute("data-state") === "closed") trigger.click();
      }
      return true;
    })()`),
    true,
  );
  await waitFor(
    `Array.from(document.querySelectorAll(".analytics-accordion-content button")).some((b) => b.offsetParent !== null && b.textContent?.includes("미확인 조정"))`,
    "analytics reconcile button",
  );
  assert.equal(
    await evaluate(`(() => {
      const button = Array.from(document.querySelectorAll(".analytics-accordion-content button")).find((b) => b.offsetParent !== null && b.textContent?.includes("미확인 조정"));
      if (!button) return false;
      button.focus();
      window.analyticsReconcileTrigger = button;
      return true;
    })()`),
    true,
  );
  await press(" ");
  await waitFor(
    `document.getElementById("analytics-reconcile-summary") !== null`,
    "analytics reconcile dialog",
  );
  await press("Escape");
  await waitFor(
    `document.getElementById("analytics-reconcile-summary") === null`,
    "analytics reconcile closed",
  );
  await waitFor(
    "document.activeElement === window.analyticsReconcileTrigger",
    "analytics reconcile focus return",
  );
  await evaluate(`window.analyticsReconcileTrigger.click()`);
  await waitFor(
    `document.getElementById("analytics-reconcile-submit") !== null`,
    "analytics reconcile reopen",
  );
  await evaluate(`document.getElementById("analytics-reconcile-submit").click()`);
  await waitFor(
    `document.getElementById("analytics-summary")?.textContent?.includes("미확인 0건") === true`,
    "analytics reconcile completed",
  );
  await waitFor(
    "document.activeElement?.id === 'analytics-title'",
    "analytics confirm focus heading",
  );

  // Capture Analytics screenshots for all viewport and theme combinations if requested.
  if (captureDir !== null) {
    const { mkdirSync, writeFileSync } = await import("node:fs");
    mkdirSync(captureDir, { recursive: true });
    for (const [label, width, height] of [
      ["desktop", 1440, 900],
      ["tablet", 1024, 768],
      ["mobile", 390, 844],
    ] as const) {
      for (const mode of ["dark", "light"] as const) {
        await viewport(width, height);
        await evaluate(`(() => {
          localStorage.setItem("adfuse.theme-mode", ${q(mode)});
        })()`);
        await go("#/analytics");
        await waitFor(
          `document.getElementById("analytics-title") !== null`,
          "analytics screenshot ready",
        );
        await evaluate(`window.scrollTo({ top: 0, behavior: "instant" })`);
        await sleep(180);
        const overflow = await evaluate(
          "document.documentElement.scrollWidth > innerWidth + 1 || document.body.scrollWidth > innerWidth + 1",
        );
        assert.equal(overflow, false, `${label} ${mode} analytics horizontal overflow`);
        const shot = await send("Page.captureScreenshot", { format: "png" });
        const data = shot.data as string | undefined;
        if (typeof data !== "string") throw new Error("missing screenshot data");
        writeFileSync(
          join(captureDir, `analytics-${label}-${mode}.png`),
          Buffer.from(data, "base64"),
        );
        const shotFull = await send("Page.captureScreenshot", {
          format: "png",
          captureBeyondViewport: true,
        });
        assert.ok(typeof shotFull.data === "string");
      }
    }
    await viewport(1440, 900);
  }

  // Switch to Launch workspace and confirm EmptyState analytics for isolated empty workspace.
  await go("#/analytics");
  await waitFor(`document.getElementById("analytics-title") !== null`, "analytics before launch");
  await evaluate(
    `(() => { const trigger = document.querySelector('[aria-label^="워크스페이스 전환"]'); trigger.focus(); })()`,
  );
  await press("Enter");
  await waitFor(
    `Array.from(document.querySelectorAll('[role="menuitemradio"]')).some((item) => item.textContent?.includes("Theorvane Launch"))`,
    "workspace menu open",
  );
  await evaluate(`(() => {
    const item = Array.from(document.querySelectorAll('[role="menuitemradio"]')).find((entry) => entry.textContent?.includes("Theorvane Launch"));
    item.click();
  })()`);
  await waitFor(
    `Array.from(document.querySelectorAll(".view")).some((view) => view.textContent?.includes("아직 로컬 시뮬레이션 영수증이 없습니다"))`,
    "launch analytics EmptyState",
  );

  const externalRequests = events
    .filter((event) => event.method === "Network.requestWillBeSent")
    .map(
      (event) =>
        (event.params as { readonly request?: { readonly url?: string } } | undefined)?.request
          ?.url,
    )
    .filter((url): url is string => typeof url === "string")
    .filter((url) => url.startsWith("http://") || url.startsWith("https://"))
    .filter((url) => !url.startsWith(webOrigin) && !url.startsWith(apiOrigin));
  assert.deepEqual(externalRequests, []);
  const consoleErrors = events.filter(
    (event) =>
      event.method === "Runtime.exceptionThrown" ||
      (event.method === "Runtime.consoleAPICalled" && event.params?.type === "error"),
  );
  assert.deepEqual(consoleErrors, []);
}

describe("publish queue and analytics Chromium keyboard regressions", () => {
  it("supports queue/calendar and analytics DS v2.5 keyboard, focus, filter, sorting and empty states", {
    timeout: 120000,
  }, async (t: TestContext) => {
    if (findChromium() === null) {
      t.skip("Chromium binary is unavailable in this environment");
      return;
    }
    await runBrowserChecks(t, process.env.PHASE8_SCREENSHOT_DIR?.trim() || null);
  });
});
