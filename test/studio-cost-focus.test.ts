import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type CostFocusTarget,
  focusCostTriggerOnClose,
  restoreCostFocusIfUnclaimed,
} from "../frontend/src/cost/cost-flow.ts";

function createTarget(disabled?: boolean) {
  const focusCalls: Array<{ readonly preventScroll?: boolean } | undefined> = [];
  const scrollCalls: Array<{ readonly block?: string; readonly inline?: string } | undefined> = [];
  const target: CostFocusTarget = {
    ...(disabled === undefined ? {} : { disabled }),
    focus(options?: { readonly preventScroll?: boolean }) {
      focusCalls.push(options);
    },
    scrollIntoView(options?: { readonly block?: string; readonly inline?: string }) {
      scrollCalls.push(options);
    },
  };
  return { target, focusCalls, scrollCalls };
}

describe("cost approval focus restoration", () => {
  it("restores unclaimed BODY/documentElement focus with nearest-edge scroll visibility", () => {
    const body = { tag: "BODY" };
    const documentElement = { tag: "HTML" };
    const { target, focusCalls, scrollCalls } = createTarget();

    assert.equal(restoreCostFocusIfUnclaimed(body, body, documentElement, target), true);
    assert.deepEqual(focusCalls, [{ preventScroll: false }]);
    assert.deepEqual(scrollCalls, [{ block: "nearest", inline: "nearest" }]);

    assert.equal(restoreCostFocusIfUnclaimed(documentElement, body, documentElement, target), true);
    assert.equal(focusCalls.length, 2);
    assert.equal(scrollCalls.length, 2);
    assert.equal(restoreCostFocusIfUnclaimed(null, body, documentElement, target), true);
    assert.equal(focusCalls.length, 3);
    assert.equal(scrollCalls.length, 3);
  });

  it("uses the fallback estimate heading when the approval trigger is gone or disabled after confirm", () => {
    const body = { tag: "BODY" };
    const documentElement = { tag: "HTML" };
    const disabledTrigger = createTarget(true);
    const fallback = createTarget();
    assert.equal(
      restoreCostFocusIfUnclaimed(
        body,
        body,
        documentElement,
        disabledTrigger.target,
        fallback.target,
      ),
      true,
    );
    assert.deepEqual(disabledTrigger.focusCalls, []);
    assert.deepEqual(disabledTrigger.scrollCalls, []);
    assert.deepEqual(fallback.focusCalls, [{ preventScroll: false }]);
    assert.deepEqual(fallback.scrollCalls, [{ block: "nearest", inline: "nearest" }]);

    const missingTrigger = createTarget();
    assert.equal(
      restoreCostFocusIfUnclaimed(
        documentElement,
        body,
        documentElement,
        null,
        missingTrigger.target,
      ),
      true,
    );
    assert.deepEqual(missingTrigger.focusCalls, [{ preventScroll: false }]);
    assert.deepEqual(missingTrigger.scrollCalls, [{ block: "nearest", inline: "nearest" }]);

    const primary = createTarget(false);
    const unusedFallback = createTarget();
    assert.equal(
      restoreCostFocusIfUnclaimed(
        body,
        body,
        documentElement,
        primary.target,
        unusedFallback.target,
      ),
      true,
    );
    assert.deepEqual(primary.focusCalls, [{ preventScroll: false }]);
    assert.deepEqual(unusedFallback.focusCalls, []);
  });

  it("guards Tab-away and moved focus so restoration never steals focus from another control", () => {
    const body = { tag: "BODY" };
    const documentElement = { tag: "HTML" };
    const elsewhere = { tag: "INPUT" };
    const dialogControl = { tag: "BUTTON" };
    const trigger = createTarget();
    const fallback = createTarget();

    assert.equal(
      restoreCostFocusIfUnclaimed(
        elsewhere,
        body,
        documentElement,
        trigger.target,
        fallback.target,
      ),
      false,
    );
    assert.equal(
      restoreCostFocusIfUnclaimed(
        dialogControl,
        body,
        documentElement,
        trigger.target,
        fallback.target,
      ),
      false,
    );
    assert.equal(
      restoreCostFocusIfUnclaimed(
        trigger.target,
        body,
        documentElement,
        trigger.target,
        fallback.target,
      ),
      false,
    );
    assert.deepEqual(trigger.focusCalls, []);
    assert.deepEqual(trigger.scrollCalls, []);
    assert.deepEqual(fallback.focusCalls, []);
    assert.deepEqual(fallback.scrollCalls, []);
  });

  it("returns Escape/Cancel focus to the approval trigger or lets the caller use its heading fallback", () => {
    const { target, focusCalls, scrollCalls } = createTarget();
    assert.equal(focusCostTriggerOnClose(target), true);
    assert.deepEqual(focusCalls, [{ preventScroll: false }]);
    assert.deepEqual(scrollCalls, [{ block: "nearest", inline: "nearest" }]);

    const disabled = createTarget(true);
    assert.equal(focusCostTriggerOnClose(disabled.target), false);
    assert.deepEqual(disabled.focusCalls, []);
    assert.deepEqual(disabled.scrollCalls, []);
    assert.equal(focusCostTriggerOnClose(null), false);
  });
});
