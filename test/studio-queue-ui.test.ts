import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

function source(path: string): string {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
}

const CALENDAR = "frontend/src/calendar/Calendar.tsx";
const ANALYTICS = "frontend/src/analytics/Analytics.tsx";
const QUEUE_FLOW = "frontend/src/queue/queue-flow.ts";
const QUEUE_WRITES = "frontend/src/queue/queue-writes.ts";
const APP = "frontend/src/App.tsx";
const SHELL_CSS = "frontend/src/shell.css";

describe("publish queue and analytics DS v2.5.0 UI contract", () => {
  it("wires Calendar/Queue to SQLite-backed attempts, receipts, retries, reconciliation and ordered KST events", () => {
    const calendar = source(CALENDAR);
    const analytics = source(ANALYTICS);
    assert.equal(calendar.includes("createWorkspaceFixtures"), false);
    assert.equal(calendar.includes("StudioJob"), false);
    assert.equal(calendar.includes("fixtures.ts"), false);
    assert.match(calendar, /createQueueStudioFlow/);
    assert.match(calendar, /queueSnapshot\.attempts/);
    assert.match(calendar, /queueSnapshot\.receipts/);
    assert.match(calendar, /queueSnapshot\.events/);
    assert.match(calendar, /시뮬레이션 게시 큐 · 영수증/);
    assert.match(calendar, /queueFlow\.claimTarget/);
    assert.match(calendar, /queueFlow\.retryAttempt/);
    assert.match(calendar, /queueFlow\.reconcileAttempt/);
    assert.match(calendar, /queue-event-list/);
    assert.match(calendar, /formatKstShort\(Date\.parse\(event\.occurredAt\)\)/);
    assert.match(calendar, /queueSnapshot\.events\.map/);
    assert.match(calendar, /<EmptyState/);
    assert.match(calendar, /<AlertDialog/);
    assert.match(calendar, /<Dialog/);
    assert.match(calendar, /<dl className="detail-list queue-detail-list"/);
    assert.match(calendar, /<Badge variant=/);
    assert.match(calendar, /PUBLISH_MAX_ATTEMPTS/);
    assert.match(calendar, /unknown/);
    assert.match(analytics, /createQueueStudioFlow/);
    assert.match(analytics, /getQueueStudio|queue snapshot|snapshot\.attempts/);
  });

  it("uses Analytics EmptyState, ToggleGroup series/channel filters, text summary, sortable Table with Button in th and aria-sort, Accordion/Dialog/AlertDialog + dl", () => {
    const analytics = source(ANALYTICS);
    assert.equal((analytics.match(/<button\b/g) ?? []).length, 0, "no raw button");
    assert.equal((analytics.match(/<input\b/g) ?? []).length, 0, "no raw input");
    assert.equal((analytics.match(/<select\b/g) ?? []).length, 0, "no raw select");
    assert.match(analytics, /<EmptyState/);
    assert.match(analytics, /<ToggleGroup\b/);
    assert.match(analytics, /type="multiple"/);
    assert.match(analytics, /<ToggleGroupItem\b/);
    assert.match(analytics, /aria-pressed=\{active\}/);
    assert.match(analytics, /애널리틱스 채널 필터/);
    assert.match(analytics, /시리즈 지표 필터/);
    assert.match(analytics, /id="analytics-summary"/);
    assert.match(analytics, /<table className="analytics-table">/);
    assert.match(analytics, /<caption>/);
    assert.match(analytics, /aria-sort=\{ariaSortFor\(key\)\}/);
    assert.match(analytics, /<th aria-sort=/);
    assert.match(analytics, /<Button\b/);
    assert.match(analytics, /className="ctl analytics-sort-button"/);
    assert.match(analytics, /scope="col"/);
    assert.match(analytics, /scope="row"/);
    assert.match(analytics, /<Accordion\b/);
    assert.match(analytics, /<AccordionItem\b/);
    assert.match(analytics, /<AccordionTrigger\b/);
    assert.match(analytics, /<AccordionContent\b/);
    assert.match(analytics, /<Dialog/);
    assert.match(analytics, /<AlertDialog/);
    assert.match(analytics, /<dl className="detail-list analytics-detail-list"/);
    assert.match(analytics, /<Badge variant=/);
    assert.match(analytics, /aria-label="로컬 영수증 상세 닫기"/);
    assert.match(analytics, /KST 영수증 생성일별 시리즈/);
    assert.match(analytics, /영수증일/);
    assert.match(analytics, /이벤트 발생 시각/);
  });

  it("restores Escape/Cancel/confirm focus with nearest scroll visibility and Tab-away guard on both queue views", () => {
    const calendar = source(CALENDAR);
    const analytics = source(ANALYTICS);
    for (const text of [calendar, analytics]) {
      assert.match(text, /scrollIntoView\(\{ block: "nearest", inline: "nearest" \}\)/);
      assert.match(text, /activeElement === body \|\| activeElement === documentElement/);
      assert.match(text, /onCloseAutoFocus/);
      assert.match(text, /restoreQueueFocusIfUnclaimed|restoreAnalyticsFocusIfUnclaimed/);
      assert.match(text, /focusPendingRef\.current/i);
    }
    assert.match(calendar, /if \(queueFocusPendingRef\.current\) return;/);
    assert.match(analytics, /if \(focusPendingRef\.current\) return;/);
    assert.match(analytics, /setRetryAttemptId\(null\)/);
    assert.match(analytics, /setReconcileAttemptId\(null\)/);
    assert.match(analytics, /setDetailReceiptId\(null\)/);
  });

  it("coordinates queue writes with owner tokens and all loaded flows across navigation and interleaving", () => {
    const writes = source(QUEUE_WRITES);
    const flow = source(QUEUE_FLOW);
    assert.match(writes, /owner: symbol/);
    assert.match(writes, /excludeOwner\?: symbol/);
    assert.match(flow, /const owner = Symbol\("queue-studio-flow"\)/);
    assert.match(flow, /pendingQueueWriteDrain\(client, workspaceId, owner\)/);
    assert.match(flow, /queueWriteSnapshotForOwner/);
    assert.match(flow, /trackQueueWrite/);
    assert.match(flow, /before\.version !== after\.version \|\| after\.pending\.size > 0/);
    assert.match(flow, /reloadAfterConflict/);
    assert.match(flow, /sourceWriteSnapshot/);
    assert.match(flow, /configWriteSnapshot/);
    assert.match(flow, /composerWriteSnapshot/);
    assert.match(flow, /videoWriteSnapshot/);
    assert.match(flow, /costWriteSnapshot/);
    assert.match(flow, /targetWriteSnapshot/);
    assert.match(source("frontend/src/targets/target-flow.ts"), /queueWriteSnapshot/);
    assert.match(source("frontend/src/video/video-flow.ts"), /queueWriteSnapshot/);
    assert.match(source("frontend/src/cost/cost-flow.ts"), /queueWriteSnapshot/);
    assert.match(source("frontend/src/composer/composer-flow.ts"), /queueWriteSnapshot/);
    assert.match(source("frontend/src/settings/workspace-config-flow.ts"), /queueWriteSnapshot/);
    assert.match(source("frontend/src/sources/sources-flow.ts"), /queueWriteSnapshot/);
  });

  it("replaces the Analytics placeholder route and keeps shell.css free of DS selectors, !important and overflow traps", () => {
    const app = source(APP);
    const css = source(SHELL_CSS);
    assert.equal(app.includes("OfflineRoute"), false);
    assert.match(app, /<Analytics\b/);
    assert.equal(/\.tv-[a-z]/i.test(css), false);
    assert.equal(css.includes("!important"), false);
    assert.match(css, /\.queue-controls \{\s*display: grid;/);
    assert.match(css, /\.queue-attempt-head \{\s*display: grid;/);
    assert.match(css, /\.analytics-filters \{\s*display: grid;/);
    assert.match(css, /\.analytics-table-scroll \{[^}]*overflow-x: auto/);
    assert.match(css, /@media \(max-width: 680px\)[\s\S]*?\.queue-attempt-head/);
    assert.match(css, /@media \(max-width: 680px\)[\s\S]*?\.analytics-receipt-trigger-content/);
  });
});
