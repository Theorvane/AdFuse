import type { AuthStatusResponse } from "../../../src/studio.ts";
import { type AuthClient, AuthClientError } from "./auth-client.ts";

let unauthorizedListener: (() => void) | null = null;

export function subscribeUnauthorized(listener: () => void): () => void {
  unauthorizedListener = listener;
  return () => {
    if (unauthorizedListener === listener) unauthorizedListener = null;
  };
}

export function notifyUnauthorized(): void {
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

export interface AuthActionBusyRef {
  current: boolean;
}

export interface AuthEpochRef {
  current: number;
}

export function beginAuthAction(busyRef: AuthActionBusyRef, epochRef: AuthEpochRef): number | null {
  if (busyRef.current) return null;
  busyRef.current = true;
  return epochRef.current;
}

export function endAuthAction(busyRef: AuthActionBusyRef): void {
  busyRef.current = false;
}

export function invalidateAuthEpoch(epochRef: AuthEpochRef): number {
  epochRef.current += 1;
  return epochRef.current;
}

export function isAuthEpochCurrent(epochRef: { readonly current: number }, epoch: number): boolean {
  return epochRef.current === epoch;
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
): Promise<LogoutOutcome> {
  try {
    await authClient.logout();
  } catch (error) {
    return { kind: "logout-failed", error: authErrorMessage(error, "로그아웃하지 못했습니다.") };
  }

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
