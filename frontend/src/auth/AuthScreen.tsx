import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Field,
  IconButton,
  Input,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@theorvane/design-system";
import type { ThemeMode } from "@theorvane/design-system/themes";
import { type FormEvent, useState } from "react";
import type { AuthSessionResponse } from "../../../src/studio.ts";
import { BrandLogo, MoonIcon, SunIcon } from "../components/Icons.tsx";
import { type AuthClient, AuthClientError } from "./auth-client.ts";

interface AuthScreenProps {
  readonly authClient: AuthClient;
  readonly allowSignup: boolean;
  readonly hasUsers: boolean;
  readonly themeMode: ThemeMode;
  readonly onToggleTheme: () => void;
  readonly onAuthenticated: (session: AuthSessionResponse) => void;
}

type AuthTab = "login" | "register";

export function AuthScreen({
  authClient,
  allowSignup,
  hasUsers,
  themeMode,
  onToggleTheme,
  onAuthenticated,
}: AuthScreenProps) {
  const canSignup = !hasUsers || allowSignup;
  const [tab, setTab] = useState<AuthTab>(() => (!hasUsers ? "register" : "login"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorIssues, setErrorIssues] = useState<readonly string[]>([]);

  const activeTab: AuthTab = canSignup ? tab : "login";
  const themeAction = themeMode === "dark" ? "라이트 모드로 전환" : "다크 모드로 전환";

  async function handleLogin(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setSubmitting(true);
    setErrorMessage(null);
    setErrorIssues([]);
    try {
      const session = await authClient.login(email, password);
      onAuthenticated(session);
    } catch (error) {
      if (error instanceof AuthClientError) {
        setErrorMessage(error.message);
        setErrorIssues(error.issues ?? []);
      } else {
        setErrorMessage("로그인 요청을 처리하지 못했습니다.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRegister(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setErrorMessage(null);
    setErrorIssues([]);
    if (password !== passwordConfirm) {
      setErrorMessage("비밀번호 확인이 일치하지 않습니다.");
      return;
    }
    setSubmitting(true);
    try {
      const session = await authClient.register(email, password);
      onAuthenticated(session);
    } catch (error) {
      if (error instanceof AuthClientError) {
        setErrorMessage(error.message);
        setErrorIssues(error.issues ?? []);
      } else {
        setErrorMessage("회원가입 요청을 처리하지 못했습니다.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  function handleTabChange(next: string): void {
    if (next !== "login" && next !== "register") return;
    if (next === "register" && !canSignup) return;
    setTab(next);
    setErrorMessage(null);
    setErrorIssues([]);
  }

  return (
    <div className="auth-shell">
      <div className="auth-theme-toggle">
        <IconButton aria-label={themeAction} onClick={onToggleTheme} size="sm" variant="outline">
          {themeMode === "dark" ? <SunIcon /> : <MoonIcon />}
        </IconButton>
      </div>

      <Card className="auth-card">
        <CardHeader>
          <div className="auth-brand">
            <BrandLogo size={36} />
          </div>
          <CardTitle>{!hasUsers ? "관리자 계정 만들기" : "다시 만나 반가워요"}</CardTitle>
          <CardDescription>
            {!hasUsers ? "첫 번째 계정이 관리자가 됩니다." : "이메일과 비밀번호로 로그인하세요."}
          </CardDescription>
        </CardHeader>

        <CardContent>
          {!canSignup ? (
            <Alert
              className="auth-alert"
              role="status"
              title="새 회원가입을 받지 않습니다"
              variant="warning"
            >
              기존 계정으로 로그인하거나 관리자에게 문의해 주세요.
            </Alert>
          ) : null}

          <Tabs onValueChange={handleTabChange} value={activeTab}>
            <TabsList aria-label="계정 메뉴" className="auth-tabs">
              <TabsTrigger value="login">로그인</TabsTrigger>
              {canSignup ? <TabsTrigger value="register">회원가입</TabsTrigger> : null}
            </TabsList>

            <TabsContent value="login">
              <form className="auth-form" noValidate onSubmit={handleLogin}>
                <Field id="auth-login-email" label="이메일" required>
                  <Input
                    autoComplete="email"
                    disabled={submitting}
                    inputMode="email"
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="name@example.com"
                    type="email"
                    value={email}
                  />
                </Field>

                <Field id="auth-login-password" label="비밀번호" required>
                  <Input
                    autoComplete="current-password"
                    disabled={submitting}
                    onChange={(event) => setPassword(event.target.value)}
                    type="password"
                    value={password}
                  />
                </Field>

                {errorMessage !== null ? (
                  <Alert role="alert" title={errorMessage} variant="danger">
                    {errorIssues.length > 0 ? (
                      <ul className="alert-issues">
                        {errorIssues.map((issue) => (
                          <li key={issue}>{issue}</li>
                        ))}
                      </ul>
                    ) : null}
                  </Alert>
                ) : null}

                <Button
                  className="auth-submit"
                  disabled={submitting}
                  loading={submitting}
                  type="submit"
                  variant="primary"
                >
                  로그인
                </Button>
              </form>
            </TabsContent>

            {canSignup ? (
              <TabsContent value="register">
                <form className="auth-form" noValidate onSubmit={handleRegister}>
                  <Field id="auth-register-email" label="이메일" required>
                    <Input
                      autoComplete="email"
                      disabled={submitting}
                      inputMode="email"
                      onChange={(event) => setEmail(event.target.value)}
                      placeholder="name@example.com"
                      type="email"
                      value={email}
                    />
                  </Field>

                  <Field
                    description="8~128자로 입력해 주세요."
                    id="auth-register-password"
                    label="비밀번호"
                    required
                  >
                    <Input
                      autoComplete="new-password"
                      disabled={submitting}
                      onChange={(event) => setPassword(event.target.value)}
                      type="password"
                      value={password}
                    />
                  </Field>

                  <Field id="auth-register-confirm" label="비밀번호 확인" required>
                    <Input
                      autoComplete="new-password"
                      disabled={submitting}
                      onChange={(event) => setPasswordConfirm(event.target.value)}
                      type="password"
                      value={passwordConfirm}
                    />
                  </Field>

                  {errorMessage !== null ? (
                    <Alert role="alert" title={errorMessage} variant="danger">
                      {errorIssues.length > 0 ? (
                        <ul className="alert-issues">
                          {errorIssues.map((issue) => (
                            <li key={issue}>{issue}</li>
                          ))}
                        </ul>
                      ) : null}
                    </Alert>
                  ) : null}

                  <Button
                    className="auth-submit"
                    disabled={submitting}
                    loading={submitting}
                    type="submit"
                    variant="primary"
                  >
                    {!hasUsers ? "관리자 계정 생성" : "회원가입"}
                  </Button>
                </form>
              </TabsContent>
            ) : null}
          </Tabs>
        </CardContent>
      </Card>
    </div>
  );
}
