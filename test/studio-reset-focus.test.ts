import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createResetFocusRestorer } from "../frontend/src/settings/reset-focus.ts";

function createTrigger(disabled = false) {
  const focusCalls: Array<{ readonly preventScroll?: boolean } | undefined> = [];
  const trigger = {
    disabled,
    focus(options?: { readonly preventScroll?: boolean }) {
      focusCalls.push(options);
    },
  };
  return { trigger, focusCalls };
}

describe("reset focus restoration", () => {
  it("waits for a delayed reset success, then returns focus to the re-enabled trigger", () => {
    const body = { tag: "BODY" };
    const documentElement = { tag: "HTML" };
    const documentLike = { activeElement: body, body, documentElement };
    const { trigger, focusCalls } = createTrigger();
    const restorer = createResetFocusRestorer();

    restorer.request();
    assert.equal(restorer.settleIfReady(documentLike, trigger, true), false);
    assert.deepEqual(focusCalls, []);

    assert.equal(restorer.settleIfReady(documentLike, trigger, false), true);
    assert.deepEqual(focusCalls, [{ preventScroll: true }]);
    assert.equal(restorer.settleIfReady(documentLike, trigger, false), false);
  });

  it("returns focus after a delayed reset conflict when the dialog has closed and focus is unclaimed", () => {
    const body = { tag: "BODY" };
    const documentElement = { tag: "HTML" };
    const documentLike = { activeElement: documentElement, body, documentElement };
    const { trigger, focusCalls } = createTrigger();
    const restorer = createResetFocusRestorer();

    restorer.request();
    assert.equal(restorer.settleIfReady(documentLike, trigger, true), false);
    assert.equal(restorer.settleIfReady(documentLike, trigger, false), true);
    assert.deepEqual(focusCalls, [{ preventScroll: true }]);
  });

  it("does not steal focus when the user moved focus elsewhere after the dialog closed", () => {
    const body = { tag: "BODY" };
    const documentElement = { tag: "HTML" };
    const documentLike = { activeElement: { tag: "A" }, body, documentElement };
    const { trigger, focusCalls } = createTrigger();
    const restorer = createResetFocusRestorer();

    restorer.request();
    assert.equal(restorer.settleIfReady(documentLike, trigger, true), false);
    assert.equal(restorer.settleIfReady(documentLike, trigger, false), false);
    assert.deepEqual(focusCalls, []);
  });

  it("leaves focus alone when the trigger is disabled or unavailable", () => {
    const body = { tag: "BODY" };
    const documentElement = { tag: "HTML" };
    const documentLike = { activeElement: body, body, documentElement };
    const disabledTrigger = createTrigger(true);
    const restorer = createResetFocusRestorer();

    restorer.request();
    assert.equal(restorer.settleIfReady(documentLike, disabledTrigger.trigger, false), false);
    assert.deepEqual(disabledTrigger.focusCalls, []);

    restorer.request();
    assert.equal(restorer.settleIfReady(documentLike, null, false), false);
  });
});
