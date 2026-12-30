import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type ResetFocusTrigger,
  restoreResetFocusIfUnclaimed,
} from "../frontend/src/settings/reset-focus.ts";

function createTrigger(disabled = false) {
  const focusCalls: Array<{ readonly preventScroll?: boolean } | undefined> = [];
  const scrollCalls: Array<{ readonly block?: string; readonly inline?: string } | undefined> = [];
  const trigger: ResetFocusTrigger = {
    disabled,
    focus(options?: { readonly preventScroll?: boolean }) {
      focusCalls.push(options);
    },
    scrollIntoView(options?: { readonly block?: string; readonly inline?: string }) {
      scrollCalls.push(options);
    },
  };
  return { trigger, focusCalls, scrollCalls };
}

describe("reset focus restoration", () => {
  it("allows scrolling and brings unclaimed focus back to the reset trigger when activeElement is BODY", () => {
    const body = { tag: "BODY" };
    const documentElement = { tag: "HTML" };
    const { trigger, focusCalls, scrollCalls } = createTrigger();

    assert.equal(restoreResetFocusIfUnclaimed(body, body, documentElement, trigger), true);
    assert.deepEqual(focusCalls, [{ preventScroll: false }]);
    assert.deepEqual(scrollCalls, [{ block: "nearest", inline: "nearest" }]);
  });

  it("allows scrolling and brings unclaimed focus back when activeElement is the document element", () => {
    const body = { tag: "BODY" };
    const documentElement = { tag: "HTML" };
    const { trigger, focusCalls, scrollCalls } = createTrigger();

    assert.equal(
      restoreResetFocusIfUnclaimed(documentElement, body, documentElement, trigger),
      true,
    );
    assert.deepEqual(focusCalls, [{ preventScroll: false }]);
    assert.deepEqual(scrollCalls, [{ block: "nearest", inline: "nearest" }]);
  });

  it("preserves the moved-focus guard without focusing or scrolling", () => {
    const body = { tag: "BODY" };
    const documentElement = { tag: "HTML" };
    const elsewhere = { tag: "A" };
    const { trigger, focusCalls, scrollCalls } = createTrigger();

    assert.equal(restoreResetFocusIfUnclaimed(elsewhere, body, documentElement, trigger), false);
    assert.deepEqual(focusCalls, []);
    assert.deepEqual(scrollCalls, []);

    const alreadyFocused = createTrigger();
    assert.equal(
      restoreResetFocusIfUnclaimed(
        alreadyFocused.trigger,
        body,
        documentElement,
        alreadyFocused.trigger,
      ),
      false,
    );
    assert.deepEqual(alreadyFocused.focusCalls, []);
    assert.deepEqual(alreadyFocused.scrollCalls, []);
  });

  it("leaves focus alone when the trigger is disabled or unavailable", () => {
    const body = { tag: "BODY" };
    const documentElement = { tag: "HTML" };
    const disabledTrigger = createTrigger(true);

    assert.equal(
      restoreResetFocusIfUnclaimed(body, body, documentElement, disabledTrigger.trigger),
      false,
    );
    assert.deepEqual(disabledTrigger.focusCalls, []);
    assert.deepEqual(disabledTrigger.scrollCalls, []);

    assert.equal(restoreResetFocusIfUnclaimed(body, body, documentElement, null), false);
  });
});
