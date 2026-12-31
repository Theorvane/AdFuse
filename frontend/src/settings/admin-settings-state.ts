import type { AdminSettingsResponse, AuthUser } from "../../../src/studio.ts";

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

export function adminSettingsLoaded(
  _state: AdminSettingsState,
  response: AdminSettingsResponse,
): AdminSettingsState {
  return { status: "ready", allowSignup: response.allowSignup, users: response.users };
}

export function adminSettingsLoadFailed(state: AdminSettingsState): AdminSettingsState {
  return { ...state, status: "error" };
}

export function adminSettingsSaved(
  _state: AdminSettingsState,
  response: AdminSettingsResponse,
): AdminSettingsState {
  return { status: "ready", allowSignup: response.allowSignup, users: response.users };
}

export function adminSettingsSaveFailed(state: AdminSettingsState): AdminSettingsState {
  return state;
}

export function adminSettingsVisibility(state: AdminSettingsState): AdminSettingsVisibility {
  const ready = state.status === "ready" && state.allowSignup !== null && state.users !== null;
  return {
    showSwitch: ready,
    showUserList: ready,
    showError: state.status === "error",
  };
}
