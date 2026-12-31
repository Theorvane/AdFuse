import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyLogoutOutcome,
  beginAuthAction,
  endAuthAction,
  invalidateAuthEpoch,
  isAuthEpochCurrent,
  performLogout,
} from "../frontend/src/auth/auth-actions.ts";
import { AuthClientError } from "../frontend/src/auth/auth-client.ts";
import type { AuthStatusResponse } from "../src/studio.ts";

const status: AuthStatusResponse = {
  authenticated: false,
  user: null,
  allowSignup: false,
  hasUsers: true,
};

describe("logout auth actions", () => {
  it("keeps the user signed in with a retryable error when the logout POST is rejected", async () => {
    let statusCalls = 0;
    const outcome = await performLogout({
      logout: () => Promise.reject(new AuthClientError("unavailable", "로그아웃 요청 실패")),
      getStatus: async () => {
        statusCalls += 1;
        return status;
      },
    });
    assert.deepEqual(outcome, { kind: "logout-failed", error: "로그아웃 요청 실패" });
    assert.equal(statusCalls, 0, "status refresh must not run after a failed logout POST");
    assert.deepEqual(applyLogoutOutcome(outcome), {
      signedIn: true,
      logoutError: "로그아웃 요청 실패",
      authError: null,
    });
  });

  it("keeps the user signed out with a status-retry error when logout succeeds and status refresh fails", async () => {
    let logoutCalls = 0;
    const outcome = await performLogout({
      logout: async () => {
        logoutCalls += 1;
      },
      getStatus: () =>
        Promise.reject(new AuthClientError("unavailable", "계정 상태를 불러오지 못했습니다.")),
    });
    assert.equal(logoutCalls, 1);
    assert.deepEqual(outcome, {
      kind: "signed-out",
      status: null,
      error: "계정 상태를 불러오지 못했습니다.",
    });
    assert.deepEqual(applyLogoutOutcome(outcome), {
      signedIn: false,
      logoutError: null,
      authError: "계정 상태를 불러오지 못했습니다.",
    });
  });

  it("signs out cleanly when logout and status refresh both succeed", async () => {
    const outcome = await performLogout({
      logout: async () => undefined,
      getStatus: async () => status,
    });
    assert.deepEqual(outcome, { kind: "signed-out", status, error: null });
    assert.deepEqual(applyLogoutOutcome(outcome), {
      signedIn: false,
      logoutError: null,
      authError: null,
    });
  });

  it("blocks logout while a login action is in flight and ignores late login completion", () => {
    const busyRef = { current: false };
    const epochRef = { current: 0 };

    const loginEpoch = beginAuthAction(busyRef, epochRef);
    assert.equal(loginEpoch, 0);
    assert.equal(busyRef.current, true);

    // Logout cannot start while reauthentication owns the synchronous busy guard.
    assert.equal(beginAuthAction(busyRef, epochRef), null);
    assert.equal(busyRef.current, true);

    // A late login completion after logout/user change invalidates the epoch cannot restore the session.
    invalidateAuthEpoch(epochRef);
    let restored = false;
    if (loginEpoch !== null && isAuthEpochCurrent(epochRef, loginEpoch)) restored = true;
    assert.equal(restored, false);
    assert.equal(isAuthEpochCurrent(epochRef, loginEpoch), false);

    endAuthAction(busyRef);
    assert.equal(busyRef.current, false);

    // Once login settles, logout can start and advances the epoch on start and success.
    const logoutEpoch = beginAuthAction(busyRef, epochRef);
    assert.notEqual(logoutEpoch, null);
    const startedEpoch = invalidateAuthEpoch(epochRef);
    assert.equal(startedEpoch, 2);
    assert.equal(isAuthEpochCurrent(epochRef, startedEpoch), true);
    assert.equal(isAuthEpochCurrent(epochRef, loginEpoch), false);
    const successEpoch = invalidateAuthEpoch(epochRef);
    assert.equal(successEpoch, 3);
    assert.equal(isAuthEpochCurrent(epochRef, startedEpoch), false);
    assert.equal(isAuthEpochCurrent(epochRef, successEpoch), true);
    endAuthAction(busyRef);
    assert.equal(busyRef.current, false);
  });

  it("blocks login while logout is in flight and rejects a concurrent logout retry", () => {
    const busyRef = { current: false };
    const epochRef = { current: 0 };
    const logoutEpoch = beginAuthAction(busyRef, epochRef);
    assert.equal(logoutEpoch, 0);

    // Reauthentication and repeated logout attempts are rejected while logout is pending.
    assert.equal(beginAuthAction(busyRef, epochRef), null);
    assert.equal(beginAuthAction(busyRef, epochRef), null);
    assert.equal(busyRef.current, true);

    endAuthAction(busyRef);
    assert.equal(busyRef.current, false);
    assert.equal(beginAuthAction(busyRef, epochRef), 0);
  });
});
