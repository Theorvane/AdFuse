import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AuthClientError } from "../frontend/src/auth/auth-client.ts";
import {
  adminSettingsLoaded,
  adminSettingsLoadFailed,
  adminSettingsLoading,
  adminSettingsVisibility,
  initialAdminSettingsState,
  saveAdminAllowSignup,
} from "../frontend/src/settings/admin-settings-state.ts";
import type { AuthUser } from "../src/studio.ts";

const adminUser: AuthUser = {
  id: "usr_admin",
  email: "admin@example.com",
  role: "admin",
  createdAt: "2026-12-30T00:00:00.000Z",
};

describe("admin settings view state", () => {
  it("hides the switch and user count until an initial GET succeeds", () => {
    const initial = initialAdminSettingsState();
    assert.deepEqual(adminSettingsVisibility(initial), {
      showSwitch: false,
      showUserList: false,
      showError: false,
    });

    const loading = adminSettingsLoading(initial);
    assert.deepEqual(adminSettingsVisibility(loading), {
      showSwitch: false,
      showUserList: false,
      showError: false,
    });

    const failed = adminSettingsLoadFailed(loading);
    assert.equal(failed.allowSignup, null);
    assert.equal(failed.users, null);
    assert.deepEqual(adminSettingsVisibility(failed), {
      showSwitch: false,
      showUserList: false,
      showError: true,
    });

    const loaded = adminSettingsLoaded({ allowSignup: true, users: [adminUser] });
    assert.deepEqual(adminSettingsVisibility(loaded), {
      showSwitch: true,
      showUserList: true,
      showError: false,
    });
  });

  it("preserves the last confirmed admin settings when a save POST is rejected", async () => {
    const confirmed = adminSettingsLoaded({
      allowSignup: false,
      users: [adminUser],
    });
    const result = await saveAdminAllowSignup(
      {
        updateAdminSettings: () =>
          Promise.reject(new AuthClientError("unavailable", "회원가입 설정 저장 실패")),
      },
      true,
      confirmed,
    );
    assert.equal(result.saving, false);
    assert.equal(result.error, "회원가입 설정 저장 실패");
    assert.equal(result.notice, null);
    assert.equal(result.state.allowSignup, false);
    assert.deepEqual(result.state.users, [adminUser]);
    assert.deepEqual(result.state, confirmed);
  });

  it("returns the updated state and notice when a save POST succeeds", async () => {
    const confirmed = adminSettingsLoaded({
      allowSignup: false,
      users: [adminUser],
    });
    const result = await saveAdminAllowSignup(
      {
        updateAdminSettings: async (allowSignup) => ({
          allowSignup,
          users: [adminUser],
        }),
      },
      true,
      confirmed,
    );
    assert.equal(result.saving, false);
    assert.equal(result.error, null);
    assert.equal(result.state.allowSignup, true);
    assert.match(result.notice ?? "", /회원가입이 허용되었습니다/);
  });
});
