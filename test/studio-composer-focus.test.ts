import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type ComposerFocusTrigger,
  restoreComposerFocusIfUnclaimed,
} from "../frontend/src/composer/composer-focus.ts";

function createTrigger(disabled = false) {
  const focusCalls: Array<{ readonly preventScroll?: boolean } | undefined> = [];
  const scrollCalls: Array<{ readonly block?: string; readonly inline?: string } | undefined> = [];
  const trigger: ComposerFocusTrigger = {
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

describe("composer focus restoration", () => {
  it("allows scrolling and brings unclaimed focus back to the reapply trigger", () => {
    const body = { tag: "BODY" };
    const documentElement = { tag: "HTML" };
    const { trigger, focusCalls, scrollCalls } = createTrigger();

    assert.equal(restoreComposerFocusIfUnclaimed(body, body, documentElement, trigger), true);
    assert.deepEqual(focusCalls, [{ preventScroll: false }]);
    assert.deepEqual(scrollCalls, [{ block: "nearest", inline: "nearest" }]);
  });

  it("preserves the moved-focus guard without focusing or scrolling", () => {
    const body = { tag: "BODY" };
    const documentElement = { tag: "HTML" };
    const elsewhere = { tag: "INPUT" };
    const { trigger, focusCalls, scrollCalls } = createTrigger();

    assert.equal(restoreComposerFocusIfUnclaimed(elsewhere, body, documentElement, trigger), false);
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

  it("leaves focus alone when the trigger is disabled or unavailable", () => {
    const body = { tag: "BODY" };
    const documentElement = { tag: "HTML" };
    const disabledTrigger = createTrigger(true);
    assert.equal(
      restoreComposerFocusIfUnclaimed(body, body, documentElement, disabledTrigger.trigger),
      false,
    );
    assert.deepEqual(disabledTrigger.focusCalls, []);
    assert.deepEqual(disabledTrigger.scrollCalls, []);
    assert.equal(restoreComposerFocusIfUnclaimed(body, body, documentElement, null), false);
  });
});
