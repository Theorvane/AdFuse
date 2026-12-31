import type { AuthStatusResponse, StudioErrorCode } from "../../../src/studio.ts";
import { type AuthClient, AuthClientError } from "./auth-client.ts";

let unauthorizedListener: (() => void) | null = null;
let authEpoch = 0;

export function getAuthEpoch(): number {
  return authEpoch;
}

export function bumpAuthEpoch(): number {
  authEpoch += 1;
  return authEpoch;
}

export function subscribeUnauthorized(listener: () => void): () => void {
  unauthorizedListener = listener;
  return () => {
    if (unauthorizedListener === listener) unauthorizedListener = null;
  };
}

export function notifyUnauthorized(requestEpoch?: number): void {
  if (requestEpoch !== undefined && requestEpoch !== authEpoch) return;
  unauthorizedListener?.();
}

export type LogoutOutcome =
  | { readonly kind: "logout-failed"; readonly error: string }
  | {
      readonly kind: "signed-out";
      readonly status: AuthStatusResponse | null;
      readonly error: string | null;
    };

export function authErrorMessage(error: unknown, fallback: string): string {
  return error instanceof AuthClientError ? error.message : fallback;
}

export function authAccessProblem(code: StudioErrorCode): {
  readonly code: "unauthorized" | "forbidden";
  readonly title: string;
  readonly detail: string;
} | null {
  if (code === "unauthorized") {
    return {
      code: "unauthorized",
      title: "세션이 만료되었습니다.",
      detail: "다시 로그인한 뒤 작업을 직접 다시 실행해 주세요.",
    };
  }
  if (code === "forbidden") {
    return {
      code: "forbidden",
      title: "접근 권한이 없습니다.",
      detail: "이 작업을 수행할 권한이 없습니다.",
    };
  }
  return null;
}

export interface AuthActionBusyRef {
  current: boolean;
}

export function beginAuthAction(busyRef: AuthActionBusyRef): boolean {
  if (busyRef.current) return false;
  busyRef.current = true;
  return true;
}

export function endAuthAction(busyRef: AuthActionBusyRef): void {
  busyRef.current = false;
}

export interface LogoutTransition {
  readonly signedIn: boolean;
  readonly logoutError: string | null;
  readonly authError: string | null;
}

export function applyLogoutOutcome(outcome: LogoutOutcome): LogoutTransition {
  if (outcome.kind === "logout-failed") {
    return { signedIn: true, logoutError: outcome.error, authError: null };
  }
  return { signedIn: false, logoutError: null, authError: outcome.error };
}

export async function performLogout(
  authClient: Pick<AuthClient, "logout" | "getStatus">,
  onLoggedOut?: () => void,
): Promise<LogoutOutcome> {
  try {
    await authClient.logout();
  } catch (error) {
    return { kind: "logout-failed", error: authErrorMessage(error, "로그아웃하지 못했습니다.") };
  }

  onLoggedOut?.();

  try {
    const status = await authClient.getStatus();
    return { kind: "signed-out", status, error: null };
  } catch (error) {
    return {
      kind: "signed-out",
      status: null,
      error: authErrorMessage(error, "계정 상태를 불러오지 못했습니다."),
    };
  }
}
