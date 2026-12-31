import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyLogoutOutcome,
  authAccessProblem,
  beginAuthAction,
  bumpAuthEpoch,
  endAuthAction,
  getAuthEpoch,
  notifyUnauthorized,
  performLogout,
  subscribeUnauthorized,
} from "../frontend/src/auth/auth-actions.ts";
import { AuthClientError } from "../frontend/src/auth/auth-client.ts";
import type { AuthStatusResponse } from "../src/studio.ts";

const status: AuthStatusResponse = {
  authenticated: false,
  user: null,
  allowSignup: false,
  hasUsers: true,
};

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}

function defer<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe("logout auth actions", () => {
  it("keeps the user signed in with a retryable error when the logout POST is rejected", async () => {
    let statusCalls = 0;
    let loggedOutCalls = 0;
    const outcome = await performLogout(
      {
        logout: () => Promise.reject(new AuthClientError("unavailable", "로그아웃 요청 실패")),
        getStatus: async () => {
          statusCalls += 1;
          return status;
        },
      },
      () => {
        loggedOutCalls += 1;
      },
    );
    assert.deepEqual(outcome, { kind: "logout-failed", error: "로그아웃 요청 실패" });
    assert.equal(statusCalls, 0, "status refresh must not run after a failed logout POST");
    assert.equal(loggedOutCalls, 0, "onLoggedOut must not run after a failed logout POST");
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

  it("calls onLoggedOut after the logout POST succeeds and before the delayed status GET settles", async () => {
    const logoutDeferred = defer<void>();
    const statusDeferred = defer<AuthStatusResponse>();
    const events: string[] = [];
    const pending = performLogout(
      {
        logout: () => {
          events.push("logout-start");
          return logoutDeferred.promise;
        },
        getStatus: () => {
          events.push("status-start");
          return statusDeferred.promise;
        },
      },
      () => {
        events.push("logged-out");
      },
    );
    assert.deepEqual(events, ["logout-start"]);
    logoutDeferred.resolve(undefined);
    await flush();
    assert.deepEqual(events, ["logout-start", "logged-out", "status-start"]);
    let settled = false;
    void pending.then(() => {
      settled = true;
    });
    await flush();
    assert.equal(settled, false, "logout outcome waits for the status GET");
    statusDeferred.resolve(status);
    assert.deepEqual(await pending, { kind: "signed-out", status, error: null });
  });

  it("guards mutual exclusion and ignores a stale login epoch after logout or user changes", () => {
    const busyRef = { current: false };
    const loginEpoch = getAuthEpoch();
    assert.equal(beginAuthAction(busyRef), true);
    assert.equal(busyRef.current, true);

    // Logout cannot start while reauthentication owns the synchronous busy guard.
    assert.equal(beginAuthAction(busyRef), false);
    assert.equal(busyRef.current, true);

    // Logout/user-change bumps the epoch so a late login completion cannot restore the session.
    const bumped = bumpAuthEpoch();
    assert.equal(bumped, loginEpoch + 1);
    let restored = false;
    if (loginEpoch === getAuthEpoch()) restored = true;
    assert.equal(restored, false);

    endAuthAction(busyRef);
    assert.equal(busyRef.current, false);
    assert.equal(beginAuthAction(busyRef), true);
    endAuthAction(busyRef);
  });

  it("filters unauthorized notifications using the request epoch", () => {
    let calls = 0;
    const unsubscribe = subscribeUnauthorized(() => {
      calls += 1;
    });
    const requestEpoch = getAuthEpoch();
    const nextEpoch = bumpAuthEpoch();
    notifyUnauthorized(requestEpoch);
    assert.equal(calls, 0, "stale request epoch must not notify");
    notifyUnauthorized(nextEpoch);
    assert.equal(calls, 1, "current request epoch notifies");
    notifyUnauthorized();
    assert.equal(calls, 2, "unscoped notifications still notify");
    unsubscribe();
    notifyUnauthorized();
    assert.equal(calls, 2);
  });

  it("shares unauthorized and forbidden access problem messages", () => {
    assert.deepEqual(authAccessProblem("unauthorized"), {
      code: "unauthorized",
      title: "세션이 만료되었습니다.",
      detail: "다시 로그인한 뒤 작업을 직접 다시 실행해 주세요.",
    });
    assert.deepEqual(authAccessProblem("forbidden"), {
      code: "forbidden",
      title: "접근 권한이 없습니다.",
      detail: "이 작업을 수행할 권한이 없습니다.",
    });
    assert.equal(authAccessProblem("invalid"), null);
    assert.equal(authAccessProblem("conflict"), null);
    assert.equal(authAccessProblem("unavailable"), null);
  });
});
