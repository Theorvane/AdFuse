import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  adminSettingsLoaded,
  adminSettingsLoadFailed,
  adminSettingsLoading,
  adminSettingsSaved,
  adminSettingsSaveFailed,
  adminSettingsVisibility,
  initialAdminSettingsState,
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

    const loaded = adminSettingsLoaded(failed, { allowSignup: true, users: [adminUser] });
    assert.deepEqual(adminSettingsVisibility(loaded), {
      showSwitch: true,
      showUserList: true,
      showError: false,
    });
  });

  it("preserves the last confirmed admin settings when a save POST fails", () => {
    const confirmed = adminSettingsLoaded(initialAdminSettingsState(), {
      allowSignup: false,
      users: [adminUser],
    });
    const afterFailedSave = adminSettingsSaveFailed(confirmed);
    assert.deepEqual(afterFailedSave, confirmed);
    assert.deepEqual(adminSettingsVisibility(afterFailedSave), {
      showSwitch: true,
      showUserList: true,
      showError: false,
    });
    assert.equal(afterFailedSave.allowSignup, false);
    assert.deepEqual(afterFailedSave.users, [adminUser]);

    const afterSuccessfulSave = adminSettingsSaved(afterFailedSave, {
      allowSignup: true,
      users: [adminUser],
    });
    assert.equal(afterSuccessfulSave.allowSignup, true);
  });
});
