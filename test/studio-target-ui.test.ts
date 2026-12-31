import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

function source(path: string): string {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
}

const CALENDAR = "frontend/src/calendar/Calendar.tsx";
const TARGET_FLOW = "frontend/src/targets/target-flow.ts";
const TARGET_WRITES = "frontend/src/targets/target-writes.ts";
const SHELL_CSS = "frontend/src/shell.css";

describe("target review DS v2.5.0 UI contract", () => {
  it("uses DS Field, date input, KST slot Select, Dialog/AlertDialog with dl and Badge without raw controls", () => {
    const calendar = source(CALENDAR);
    assert.equal((calendar.match(/<button\b/g) ?? []).length, 0, "no raw button");
    assert.equal((calendar.match(/<input\b/g) ?? []).length, 0, "no raw input");
    assert.equal((calendar.match(/<select\b/g) ?? []).length, 0, "no raw select");
    assert.match(calendar, /<Field\b/);
    assert.match(calendar, /type="date"/);
    assert.match(calendar, /<Select\b/);
    assert.match(calendar, /SelectValue/);
    assert.match(calendar, /KST \(Asia\/Seoul\)/);
    assert.match(calendar, /Asia\/Seoul \(KST · UTC\+9\)/);
    assert.match(calendar, /aria-invalid=/);
    assert.match(calendar, /role="alert"/);
    assert.match(calendar, /<Dialog\b/);
    assert.match(calendar, /<AlertDialog\b/);
    assert.match(calendar, /<dl\b/);
    assert.match(calendar, /className="detail-list target-detail-list"/);
    assert.match(calendar, /<Badge variant=/);
    assert.match(calendar, /<ToggleGroup\b/);
    assert.match(calendar, /type="multiple"/);
    assert.match(calendar, /<ToggleGroupItem\b/);
    assert.match(calendar, /aria-pressed=\{active\}/);
    assert.match(calendar, /<Tabs\b/);
    assert.match(calendar, /<EmptyState\b/);
    assert.match(calendar, /onTogglePlatform\(platform\.id\)/);
    assert.match(calendar, /className="filter-chip ctl"/);
  });

  it("restores Escape/Cancel/confirm focus with nearest scroll visibility and keeps Tab-away guard", () => {
    const calendar = source(CALENDAR);
    const flow = source(TARGET_FLOW);
    assert.match(flow, /export function focusTargetOnClose/);
    assert.match(flow, /scrollIntoView\(\{ block: "nearest", inline: "nearest" \}\)/);
    assert.match(flow, /export function restoreTargetFocusIfUnclaimed/);
    assert.match(flow, /activeElement === body \|\| activeElement === documentElement/);
    assert.match(calendar, /onCloseAutoFocus/);
    assert.match(calendar, /focusTargetOnClose\(reviewTriggerRef\.current\)/);
    assert.match(calendar, /focusTargetOnClose\(editTriggerRef\.current\)/);
    assert.match(calendar, /focusTargetOnClose\(confirmTriggerRef\.current\)/);
    assert.match(calendar, /restoreTargetFocusIfUnclaimed/);
    assert.match(calendar, /confirmFocusPendingRef/);
  });

  it("coordinates target writes with owner tokens and flow snapshots across navigation", () => {
    const writes = source(TARGET_WRITES);
    const flow = source(TARGET_FLOW);
    assert.match(writes, /publisher|owner: symbol/);
    assert.match(writes, /excludeOwner\?: symbol/);
    assert.match(flow, /const owner = Symbol\("target-studio-flow"\)/);
    assert.match(flow, /pendingTargetWriteDrain\(client, workspaceId, owner\)/);
    assert.match(flow, /targetWriteSnapshotForOwner/);
    assert.match(flow, /trackTargetWrite/);
    assert.match(flow, /before\.version !== after\.version \|\| after\.pending\.size > 0/);
    assert.match(flow, /reloadAfterConflict/);
  });

  it("keeps shell.css free of DS selectors, !important and target layout overflow traps", () => {
    const css = source(SHELL_CSS);
    assert.equal(/\.tv-[a-z]/i.test(css), false);
    assert.equal(css.includes("!important"), false);
    assert.match(css, /\.target-form-grid \{\s*display: grid;/);
    assert.match(css, /\.target-card-head \{\s*display: grid;/);
    assert.match(css, /@media \(max-width: 680px\)[\s\S]*?\.target-card-head/);
    assert.match(css, /\.target-detail-list \{[^}]*overflow-y: auto/);
    assert.match(css, /\.field-error \{/);
  });
});
