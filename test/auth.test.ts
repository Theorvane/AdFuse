import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { describe, it } from "node:test";
import { createAuthService } from "../server/auth.ts";
import { openStudioDatabase } from "../server/database.ts";
import { createStudioHttpServer } from "../server/http.ts";
import { createStudioService } from "../server/studio-service.ts";
import type {
  AdminSettingsResponse,
  AuthSessionResponse,
  AuthStatusResponse,
  StudioErrorResponse,
} from "../src/studio.ts";

function createTempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "adfuse-auth-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function cookiePair(response: Response): string {
  const setCookie = response.headers.get("set-cookie");
  assert.ok(setCookie !== null, "response sets a session cookie");
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Lax/i);
  return setCookie.split(";")[0] ?? "";
}

async function startAuthServer(t: TestContext) {
  const dir = createTempDir(t);
  const db = openStudioDatabase(join(dir, "studio.sqlite"));
  const service = createStudioService(db);
  const authService = createAuthService(db);
  const server = createStudioHttpServer({ service, authService });
  const { origin } = await server.listen(0);
  t.after(async () => {
    await server.close();
    db.close();
  });
  return { origin, db };
}

describe("self-hosted account authentication and admin signup guard", () => {
  it("gates workspace APIs behind auth, makes the first user admin, and hides password hashes", async (t) => {
    const { origin, db } = await startAuthServer(t);

    // Unauthenticated workspace read fails with 401
    const unauth = await fetch(`${origin}/api/workspaces/growth/sources`);
    assert.equal(unauth.status, 401);
    const unauthErr = (await unauth.json()) as StudioErrorResponse;
    assert.equal(unauthErr.error.code, "unauthorized");

    // Status initially reports no users and signup enabled
    const status0 = (await (await fetch(`${origin}/api/auth/status`)).json()) as AuthStatusResponse;
    assert.deepEqual(status0, {
      authenticated: false,
      user: null,
      allowSignup: true,
      hasUsers: false,
    });

    // First registration creates admin user
    const regAdmin = await fetch(`${origin}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify({ email: "Admin@Example.com", password: "correct-password-1" }),
    });
    assert.equal(regAdmin.status, 201);
    const adminCookie = cookiePair(regAdmin);
    const adminBody = (await regAdmin.json()) as AuthSessionResponse & {
      readonly user: Record<string, unknown>;
    };
    assert.equal(adminBody.user.email, "admin@example.com");
    assert.equal(adminBody.user.role, "admin");
    assert.equal("password_hash" in adminBody.user, false);
    assert.equal("passwordHash" in adminBody.user, false);

    // Stored password is salted scrypt hash, never plaintext
    const stored = db
      .prepare("SELECT password_hash FROM users WHERE email = ?")
      .get("admin@example.com") as { readonly password_hash: string };
    assert.match(stored.password_hash, /^scrypt:[0-9a-f]{32}:[0-9a-f]{128}$/);
    assert.equal(stored.password_hash.includes("correct-password-1"), false);

    // Authenticated workspace read now succeeds
    const authedSources = await fetch(`${origin}/api/workspaces/growth/sources`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(authedSources.status, 200);

    // Duplicate registration fails with 409
    const dup = await fetch(`${origin}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify({ email: "admin@example.com", password: "another-password-1" }),
    });
    assert.equal(dup.status, 409);

    // Second user gets 'user' role
    const regUser = await fetch(`${origin}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify({ email: "member@example.com", password: "member-password-1" }),
    });
    assert.equal(regUser.status, 201);
    const userCookie = cookiePair(regUser);
    const userBody = (await regUser.json()) as AuthSessionResponse;
    assert.equal(userBody.user.role, "user");

    // Non-admin cannot access or modify admin settings
    const nonAdminGet = await fetch(`${origin}/api/admin/settings`, {
      headers: { Cookie: userCookie },
    });
    assert.equal(nonAdminGet.status, 403);
    const nonAdminPost = await fetch(`${origin}/api/admin/settings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin, Cookie: userCookie },
      body: JSON.stringify({ allowSignup: false }),
    });
    assert.equal(nonAdminPost.status, 403);

    // Admin blocks new signups
    const disable = await fetch(`${origin}/api/admin/settings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin, Cookie: adminCookie },
      body: JSON.stringify({ allowSignup: false }),
    });
    assert.equal(disable.status, 200);
    const disabledBody = (await disable.json()) as AdminSettingsResponse;
    assert.equal(disabledBody.allowSignup, false);
    assert.equal(disabledBody.users.length, 2);

    // New registration is now blocked with 403
    const blocked = await fetch(`${origin}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify({ email: "blocked@example.com", password: "blocked-password-1" }),
    });
    assert.equal(blocked.status, 403);
    const blockedErr = (await blocked.json()) as StudioErrorResponse;
    assert.equal(blockedErr.error.code, "forbidden");

    // Existing users can still log in; wrong password returns 401
    const wrongLogin = await fetch(`${origin}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify({ email: "member@example.com", password: "wrong-password" }),
    });
    assert.equal(wrongLogin.status, 401);

    const okLogin = await fetch(`${origin}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify({ email: "member@example.com", password: "member-password-1" }),
    });
    assert.equal(okLogin.status, 200);
    const reloginCookie = cookiePair(okLogin);

    // Admin re-enables signup -> registration succeeds again
    const reenable = await fetch(`${origin}/api/admin/settings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin, Cookie: adminCookie },
      body: JSON.stringify({ allowSignup: true }),
    });
    assert.equal(reenable.status, 200);
    const thirdUser = await fetch(`${origin}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify({ email: "third@example.com", password: "third-password-1" }),
    });
    assert.equal(thirdUser.status, 201);

    // Logout invalidates the session token server-side
    const logout = await fetch(`${origin}/api/auth/logout`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin, Cookie: reloginCookie },
      body: JSON.stringify({}),
    });
    assert.equal(logout.status, 200);
    const afterLogout = await fetch(`${origin}/api/workspaces/growth/sources`, {
      headers: { Cookie: reloginCookie },
    });
    assert.equal(afterLogout.status, 401);
  });

  it("rejects short passwords and invalid emails on registration", async (t) => {
    const { origin } = await startAuthServer(t);
    const bad = await fetch(`${origin}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify({ email: "not-an-email", password: "short" }),
    });
    assert.equal(bad.status, 400);
    const body = (await bad.json()) as StudioErrorResponse;
    assert.equal(body.error.code, "invalid");
    assert.ok((body.error.issues?.length ?? 0) >= 2);
  });
});
