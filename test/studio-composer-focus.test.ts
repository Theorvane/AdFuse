import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type ComposerFocusTarget,
  focusComposerTriggerOnClose,
  restoreComposerFocusIfUnclaimed,
} from "../frontend/src/composer/composer-flow.ts";

function createTrigger(disabled = false) {
  const focusCalls: Array<{ readonly preventScroll?: boolean } | undefined> = [];
  const scrollCalls: Array<{ readonly block?: string; readonly inline?: string } | undefined> = [];
  const trigger: ComposerFocusTarget = {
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

describe("composer reapply focus restoration", () => {
  it("allows scrolling and restores unclaimed BODY/documentElement focus to the reapply trigger", () => {
    const body = { tag: "BODY" };
    const documentElement = { tag: "HTML" };
    const { trigger, focusCalls, scrollCalls } = createTrigger();

    assert.equal(restoreComposerFocusIfUnclaimed(body, body, documentElement, trigger), true);
    assert.deepEqual(focusCalls, [{ preventScroll: false }]);
    assert.deepEqual(scrollCalls, [{ block: "nearest", inline: "nearest" }]);

    assert.equal(
      restoreComposerFocusIfUnclaimed(documentElement, body, documentElement, trigger),
      true,
    );
    assert.equal(focusCalls.length, 2);
    assert.equal(scrollCalls.length, 2);
  });

  it("requests nearest-edge scroll visibility when the trigger was pushed below the viewport", () => {
    const body = { tag: "BODY" };
    const documentElement = { tag: "HTML" };
    const { trigger, focusCalls, scrollCalls } = createTrigger();

    assert.equal(restoreComposerFocusIfUnclaimed(body, body, documentElement, trigger), true);
    assert.deepEqual(focusCalls, [{ preventScroll: false }]);
    assert.deepEqual(scrollCalls, [{ block: "nearest", inline: "nearest" }]);
  });

  it("preserves the moved-focus guard and does not steal focus from another control or dialog content", () => {
    const body = { tag: "BODY" };
    const documentElement = { tag: "HTML" };
    const elsewhere = { tag: "INPUT" };
    const dialogControl = { tag: "BUTTON" };
    const { trigger, focusCalls, scrollCalls } = createTrigger();

    assert.equal(restoreComposerFocusIfUnclaimed(elsewhere, body, documentElement, trigger), false);
    assert.equal(
      restoreComposerFocusIfUnclaimed(dialogControl, body, documentElement, trigger),
      false,
    );
    assert.deepEqual(focusCalls, []);
    assert.deepEqual(scrollCalls, []);

    const alreadyFocused = createTrigger();
    assert.equal(
      restoreComposerFocusIfUnclaimed(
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

  it("returns focus to the enabled trigger when the reapply dialog closes via Escape/Cancel", () => {
    const { trigger, focusCalls, scrollCalls } = createTrigger();
    assert.equal(focusComposerTriggerOnClose(trigger), true);
    assert.deepEqual(focusCalls, [{ preventScroll: false }]);
    assert.deepEqual(scrollCalls, [{ block: "nearest", inline: "nearest" }]);

    const disabled = createTrigger(true);
    assert.equal(focusComposerTriggerOnClose(disabled.trigger), false);
    assert.deepEqual(disabled.focusCalls, []);
    assert.deepEqual(disabled.scrollCalls, []);
    assert.equal(focusComposerTriggerOnClose(null), false);
  });

  it("leaves disabled or unavailable triggers alone during unclaimed focus restoration", () => {
    const body = { tag: "BODY" };
    const documentElement = { tag: "HTML" };
    const disabled = createTrigger(true);
    assert.equal(
      restoreComposerFocusIfUnclaimed(body, body, documentElement, disabled.trigger),
      false,
    );
    assert.deepEqual(disabled.focusCalls, []);
    assert.deepEqual(disabled.scrollCalls, []);
    assert.equal(restoreComposerFocusIfUnclaimed(body, body, documentElement, null), false);
  });
});
