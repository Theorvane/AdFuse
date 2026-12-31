import { type AuthService, SESSION_COOKIE_NAME } from "../server/auth.ts";

export interface TestAuthSession {
  readonly token: string;
  readonly cookie: string;
}

function sessionFromToken(token: string): TestAuthSession {
  if (token.length === 0) {
    throw new Error("Authenticated test session has an empty token.");
  }
  return {
    token,
    cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
  };
}

export function createAuthenticatedSession(
  authService: AuthService,
  credentials: { readonly email: string; readonly password: string },
): TestAuthSession {
  const registered = authService.register(credentials);
  if (registered.ok) {
    return sessionFromToken(registered.token);
  }
  if (registered.code !== "conflict") {
    throw new Error(
      `Unable to register test user ${credentials.email}: ${registered.code} - ${registered.message}`,
    );
  }

  const loggedIn = authService.login(credentials);
  if (!loggedIn.ok) {
    throw new Error(
      `Unable to log in existing test user ${credentials.email}: ${loggedIn.code} - ${loggedIn.message}`,
    );
  }
  return sessionFromToken(loggedIn.token);
}
