import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyLogoutOutcome, performLogout } from "../frontend/src/auth/auth-actions.ts";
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
});
