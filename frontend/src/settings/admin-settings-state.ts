import type { AdminSettingsResponse, AuthUser } from "../../../src/studio.ts";
import { type AuthClient, AuthClientError } from "../auth/auth-client.ts";

export type AdminSettingsStatus = "loading" | "ready" | "error";

export interface AdminSettingsState {
  readonly status: AdminSettingsStatus;
  readonly allowSignup: boolean | null;
  readonly users: readonly AuthUser[] | null;
}

export interface AdminSettingsVisibility {
  readonly showSwitch: boolean;
  readonly showUserList: boolean;
  readonly showError: boolean;
}

export function initialAdminSettingsState(): AdminSettingsState {
  return { status: "loading", allowSignup: null, users: null };
}

export function adminSettingsLoading(state: AdminSettingsState): AdminSettingsState {
  return { ...state, status: "loading" };
}

export function adminSettingsLoaded(response: AdminSettingsResponse): AdminSettingsState {
  return { status: "ready", allowSignup: response.allowSignup, users: response.users };
}

export function adminSettingsLoadFailed(state: AdminSettingsState): AdminSettingsState {
  return { ...state, status: "error" };
}

export function adminSettingsSaved(response: AdminSettingsResponse): AdminSettingsState {
  return { status: "ready", allowSignup: response.allowSignup, users: response.users };
}

export function adminSettingsVisibility(state: AdminSettingsState): AdminSettingsVisibility {
  const ready = state.status === "ready" && state.allowSignup !== null && state.users !== null;
  return {
    showSwitch: ready,
    showUserList: ready,
    showError: state.status === "error",
  };
}

export interface AdminSettingsSaveResult {
  readonly state: AdminSettingsState;
  readonly notice: string | null;
  readonly error: string | null;
  readonly saving: false;
}

export async function saveAdminAllowSignup(
  authClient: Pick<AuthClient, "updateAdminSettings">,
  allowSignup: boolean,
  currentState: AdminSettingsState,
): Promise<AdminSettingsSaveResult> {
  try {
    const updated = await authClient.updateAdminSettings(allowSignup);
    return {
      state: adminSettingsSaved(updated),
      notice: updated.allowSignup
        ? "회원가입이 허용되었습니다."
        : "회원가입이 차단되었습니다. 기존 계정만 로그인할 수 있습니다.",
      error: null,
      saving: false,
    };
  } catch (error) {
    return {
      state: currentState,
      notice: null,
      error:
        error instanceof AuthClientError ? error.message : "회원가입 설정을 저장하지 못했습니다.",
      saving: false,
    };
  }
}
