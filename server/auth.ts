import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  type AdminSettingsResponse,
  type AuthSessionResponse,
  type AuthStatusResponse,
  type AuthUser,
  isUserRole,
  isValidEmail,
  normalizeEmail,
  type StudioErrorCode,
  type UserRole,
} from "../src/studio.ts";

export const SESSION_COOKIE_NAME = "adfuse_session";
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;

export interface AuthFailure {
  readonly ok: false;
  readonly code: StudioErrorCode;
  readonly message: string;
  readonly issues?: readonly string[];
}

export type AuthSessionResult =
  | {
      readonly ok: true;
      readonly token: string;
      readonly response: AuthSessionResponse;
    }
  | AuthFailure;

export type AdminSettingsResult =
  { readonly ok: true; readonly response: AdminSettingsResponse } | AuthFailure;

export interface AuthService {
  getStatus(token: string | null): AuthStatusResponse;
  authenticate(token: string | null): AuthUser | null;
  register(payload: unknown): AuthSessionResult;
  login(payload: unknown): AuthSessionResult;
  logout(token: string | null): void;
  getAdminSettings(actor: AuthUser | null): AdminSettingsResult;
  updateAdminSettings(actor: AuthUser | null, payload: unknown): AdminSettingsResult;
}

interface UserRow {
  readonly id: string;
  readonly email: string;
  readonly password_hash: string;
  readonly role: string;
  readonly created_at: string;
}

interface SessionUserRow {
  readonly id: string;
  readonly email: string;
  readonly role: string;
  readonly created_at: string;
  readonly expires_at: string;
}

function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const expected = Buffer.from(expectedHex, "hex");
    if (expected.length !== 64) return false;
    const actual = scryptSync(password, salt, 64);
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function rowToAuthUser(row: {
  readonly id: string;
  readonly email: string;
  readonly role: string;
  readonly created_at: string;
}): AuthUser {
  if (!isUserRole(row.role)) {
    throw new Error(`Stored user ${row.id} has an unknown role`);
  }
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    createdAt: row.created_at,
  };
}

function failure(code: StudioErrorCode, message: string, issues?: readonly string[]): AuthFailure {
  return issues === undefined ? { ok: false, code, message } : { ok: false, code, message, issues };
}

function parseCredentials(
  payload: unknown,
  requirePasswordPolicy: boolean,
):
  | { readonly ok: true; readonly email: string; readonly password: string }
  | { readonly ok: false; readonly issues: readonly string[] } {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return { ok: false, issues: ["Request body must be a JSON object."] };
  }
  const record = payload as Record<string, unknown>;
  const issues: string[] = [];

  const rawEmail = typeof record.email === "string" ? normalizeEmail(record.email) : "";
  if (!isValidEmail(rawEmail)) {
    issues.push("유효한 이메일 주소를 입력해 주세요.");
  }

  const rawPassword = typeof record.password === "string" ? record.password : "";
  if (rawPassword.length === 0) {
    issues.push("비밀번호를 입력해 주세요.");
  } else if (requirePasswordPolicy && rawPassword.length < MIN_PASSWORD_LENGTH) {
    issues.push(`비밀번호는 ${MIN_PASSWORD_LENGTH}자 이상이어야 합니다.`);
  } else if (rawPassword.length > MAX_PASSWORD_LENGTH) {
    issues.push(`비밀번호는 ${MAX_PASSWORD_LENGTH}자 이하이어야 합니다.`);
  }

  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, email: rawEmail, password: rawPassword };
}

export function createAuthService(db: DatabaseSync): AuthService {
  function countUsers(): number {
    const row = db.prepare("SELECT COUNT(*) AS count FROM users").get() as unknown as {
      readonly count: number;
    };
    return Number(row.count);
  }

  function isSignupAllowed(): boolean {
    const row = db.prepare("SELECT allow_signup FROM auth_settings WHERE id = 1").get() as
      | { readonly allow_signup: number }
      | undefined;
    return row === undefined ? true : row.allow_signup === 1;
  }

  function listUsers(): AuthUser[] {
    const rows = db
      .prepare("SELECT id, email, role, created_at FROM users ORDER BY created_at ASC, id ASC")
      .all() as unknown as Omit<UserRow, "password_hash">[];
    return rows.map(rowToAuthUser);
  }

  function createSession(userId: string): string {
    const token = randomBytes(32).toString("base64url");
    const now = Date.now();
    db.prepare(
      "INSERT INTO auth_sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
    ).run(
      hashToken(token),
      userId,
      new Date(now).toISOString(),
      new Date(now + SESSION_TTL_MS).toISOString(),
    );
    return token;
  }

  function purgeExpiredSessions(): void {
    db.prepare("DELETE FROM auth_sessions WHERE expires_at <= ?").run(new Date().toISOString());
  }

  function authenticate(token: string | null): AuthUser | null {
    if (token === null || token.trim().length === 0) return null;
    const tokenHash = hashToken(token);
    const row = db
      .prepare(
        `SELECT u.id, u.email, u.role, u.created_at, s.expires_at
         FROM auth_sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?`,
      )
      .get(tokenHash) as unknown as SessionUserRow | undefined;
    if (row === undefined) return null;
    if (Date.parse(row.expires_at) <= Date.now()) {
      db.prepare("DELETE FROM auth_sessions WHERE token_hash = ?").run(tokenHash);
      return null;
    }
    return rowToAuthUser(row);
  }

  return {
    getStatus(token) {
      const user = authenticate(token);
      const hasUsers = countUsers() > 0;
      const allowSignup = isSignupAllowed();
      return {
        authenticated: user !== null,
        user,
        allowSignup,
        hasUsers,
      };
    },

    authenticate,

    register(payload) {
      const parsed = parseCredentials(payload, true);
      if (!parsed.ok) {
        return failure("invalid", "회원가입 입력을 확인해 주세요.", parsed.issues);
      }

      const passwordHash = hashPassword(parsed.password);
      const nowIso = new Date().toISOString();
      const userId = `usr_${randomUUID()}`;

      db.exec("BEGIN IMMEDIATE");
      try {
        const userCount = countUsers();
        const signupAllowed = isSignupAllowed();
        if (userCount > 0 && !signupAllowed) {
          db.exec("ROLLBACK");
          return failure("forbidden", "관리자가 현재 회원가입을 비활성화했습니다.");
        }

        const existing = db
          .prepare("SELECT id FROM users WHERE email = ?")
          .get(parsed.email) as unknown as { readonly id: string } | undefined;
        if (existing !== undefined) {
          db.exec("ROLLBACK");
          return failure("conflict", "이미 가입된 이메일 주소입니다.");
        }

        const role: UserRole = userCount === 0 ? "admin" : "user";
        db.prepare(
          "INSERT INTO users (id, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)",
        ).run(userId, parsed.email, passwordHash, role, nowIso);

        purgeExpiredSessions();
        const token = createSession(userId);
        db.exec("COMMIT");

        const user: AuthUser = {
          id: userId,
          email: parsed.email,
          role,
          createdAt: nowIso,
        };
        return {
          ok: true,
          token,
          response: {
            user,
            allowSignup: signupAllowed,
            hasUsers: true,
          },
        };
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },

    login(payload) {
      const parsed = parseCredentials(payload, false);
      if (!parsed.ok) {
        return failure("invalid", "로그인 입력을 확인해 주세요.", parsed.issues);
      }

      const row = db
        .prepare("SELECT id, email, password_hash, role, created_at FROM users WHERE email = ?")
        .get(parsed.email) as unknown as UserRow | undefined;

      if (row === undefined || !verifyPassword(parsed.password, row.password_hash)) {
        return failure("unauthorized", "이메일 또는 비밀번호가 올바르지 않습니다.");
      }

      purgeExpiredSessions();
      const token = createSession(row.id);
      return {
        ok: true,
        token,
        response: {
          user: rowToAuthUser(row),
          allowSignup: isSignupAllowed(),
          hasUsers: true,
        },
      };
    },

    logout(token) {
      if (token === null || token.trim().length === 0) return;
      db.prepare("DELETE FROM auth_sessions WHERE token_hash = ?").run(hashToken(token));
    },

    getAdminSettings(actor) {
      if (actor === null) {
        return failure("unauthorized", "로그인이 필요합니다.");
      }
      if (actor.role !== "admin") {
        return failure("forbidden", "관리자 권한이 필요합니다.");
      }
      return {
        ok: true,
        response: {
          allowSignup: isSignupAllowed(),
          users: listUsers(),
        },
      };
    },

    updateAdminSettings(actor, payload) {
      if (actor === null) {
        return failure("unauthorized", "로그인이 필요합니다.");
      }
      if (actor.role !== "admin") {
        return failure("forbidden", "관리자 권한이 필요합니다.");
      }
      if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
        return failure("invalid", "요청 형식이 올바르지 않습니다.");
      }
      const record = payload as Record<string, unknown>;
      if (typeof record.allowSignup !== "boolean") {
        return failure("invalid", "allowSignup 값은 boolean이어야 합니다.");
      }

      const nowIso = new Date().toISOString();
      db.prepare(
        `INSERT INTO auth_settings (id, allow_signup, updated_at)
         VALUES (1, ?, ?)
         ON CONFLICT(id) DO UPDATE SET allow_signup = excluded.allow_signup, updated_at = excluded.updated_at`,
      ).run(record.allowSignup ? 1 : 0, nowIso);

      return {
        ok: true,
        response: {
          allowSignup: isSignupAllowed(),
          users: listUsers(),
        },
      };
    },
  };
}
