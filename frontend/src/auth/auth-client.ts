import {
  type AdminSettingsResponse,
  type AuthSessionResponse,
  type AuthStatusResponse,
  type AuthUser,
  isUserRole,
  type StudioErrorCode,
} from "../../../src/studio.ts";

export class AuthClientError extends Error {
  readonly code: StudioErrorCode;
  readonly issues?: readonly string[];

  constructor(code: StudioErrorCode, message: string, issues?: readonly string[]) {
    super(message);
    this.name = "AuthClientError";
    this.code = code;
    if (issues !== undefined) this.issues = issues;
  }
}

export interface AuthClient {
  getStatus(): Promise<AuthStatusResponse>;
  register(email: string, password: string): Promise<AuthSessionResponse>;
  login(email: string, password: string): Promise<AuthSessionResponse>;
  logout(): Promise<void>;
  getAdminSettings(): Promise<AdminSettingsResponse>;
  updateAdminSettings(allowSignup: boolean): Promise<AdminSettingsResponse>;
}

export interface AuthClientOptions {
  readonly fetch: typeof fetch;
  readonly apiBase?: string | undefined;
  readonly documentBase: string;
}

function normalizeApiBase(configuredBase: string | undefined, documentBase: string): URL {
  const baseText = (configuredBase ?? "./api/").trim();
  const resolved = new URL(baseText, documentBase);
  if (!resolved.pathname.endsWith("/")) {
    resolved.pathname = `${resolved.pathname}/`;
  }
  return resolved;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseUser(value: unknown): AuthUser {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.email !== "string" ||
    !isUserRole(value.role) ||
    typeof value.createdAt !== "string"
  ) {
    throw new AuthClientError("unavailable", "서버 계정 응답 형식이 올바르지 않습니다.");
  }
  return {
    id: value.id,
    email: value.email,
    role: value.role,
    createdAt: value.createdAt,
  };
}

function parseAdminSettings(value: unknown): AdminSettingsResponse {
  if (!isRecord(value) || typeof value.allowSignup !== "boolean" || !Array.isArray(value.users)) {
    throw new AuthClientError("unavailable", "관리자 설정 응답 형식이 올바르지 않습니다.");
  }
  return {
    allowSignup: value.allowSignup,
    users: value.users.map(parseUser),
  };
}

async function parseError(response: Response): Promise<AuthClientError> {
  try {
    const body = (await response.json()) as unknown;
    if (isRecord(body) && isRecord(body.error)) {
      const code =
        body.error.code === "invalid" ||
        body.error.code === "conflict" ||
        body.error.code === "unauthorized" ||
        body.error.code === "forbidden" ||
        body.error.code === "unavailable"
          ? body.error.code
          : "unavailable";
      const message =
        typeof body.error.message === "string" ? body.error.message : "요청을 처리하지 못했습니다.";
      const issues = Array.isArray(body.error.issues)
        ? body.error.issues.filter((item): item is string => typeof item === "string")
        : undefined;
      return new AuthClientError(code, message, issues);
    }
  } catch {
    // Fall through to generic status error.
  }
  return new AuthClientError("unavailable", `요청에 실패했습니다 (${response.status}).`);
}

export function createAuthClient(options: AuthClientOptions): AuthClient {
  const baseUrl = normalizeApiBase(options.apiBase, options.documentBase);

  function endpoint(path: string): string {
    return new URL(path.replace(/^\/+/, ""), baseUrl).toString();
  }

  async function requestJson(path: string, init: RequestInit = {}): Promise<unknown> {
    let response: Response;
    try {
      response = await options.fetch(endpoint(path), {
        credentials: "same-origin",
        ...init,
      });
    } catch {
      throw new AuthClientError("unavailable", "로컬 Studio 서버에 연결할 수 없습니다.");
    }
    if (!response.ok) {
      throw await parseError(response);
    }
    try {
      return (await response.json()) as unknown;
    } catch {
      throw new AuthClientError("unavailable", "서버 응답을 읽을 수 없습니다.");
    }
  }

  return {
    async getStatus() {
      const body = await requestJson("auth/status");
      if (
        !isRecord(body) ||
        typeof body.authenticated !== "boolean" ||
        typeof body.allowSignup !== "boolean" ||
        typeof body.hasUsers !== "boolean"
      ) {
        throw new AuthClientError("unavailable", "인증 상태 응답 형식이 올바르지 않습니다.");
      }
      return {
        authenticated: body.authenticated,
        user: body.user === null ? null : parseUser(body.user),
        allowSignup: body.allowSignup,
        hasUsers: body.hasUsers,
      };
    },

    async register(email, password) {
      const body = await requestJson("auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      if (
        !isRecord(body) ||
        typeof body.allowSignup !== "boolean" ||
        typeof body.hasUsers !== "boolean"
      ) {
        throw new AuthClientError("unavailable", "회원가입 응답 형식이 올바르지 않습니다.");
      }
      return {
        user: parseUser(body.user),
        allowSignup: body.allowSignup,
        hasUsers: body.hasUsers,
      };
    },

    async login(email, password) {
      const body = await requestJson("auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      if (
        !isRecord(body) ||
        typeof body.allowSignup !== "boolean" ||
        typeof body.hasUsers !== "boolean"
      ) {
        throw new AuthClientError("unavailable", "로그인 응답 형식이 올바르지 않습니다.");
      }
      return {
        user: parseUser(body.user),
        allowSignup: body.allowSignup,
        hasUsers: body.hasUsers,
      };
    },

    async logout() {
      await requestJson("auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
    },

    async getAdminSettings() {
      const body = await requestJson("admin/settings");
      return parseAdminSettings(body);
    },

    async updateAdminSettings(allowSignup) {
      const body = await requestJson("admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ allowSignup }),
      });
      return parseAdminSettings(body);
    },
  };
}
