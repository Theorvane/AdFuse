import {
  Alert,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
  Badge,
  Button,
  Checkbox,
  Field,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Separator,
  Spinner,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Toggle,
} from "@theorvane/design-system";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  type AuthUser,
  type ConnectionServiceId,
  DELIVERY_FORMATS,
  type DeliveryFormat,
  isScheduleSlotMinutes,
  type ScheduleSlotMinutes,
  type WorkspaceId,
} from "../../../src/studio.ts";
import { type AuthClient, AuthClientError } from "../auth/auth-client.ts";
import type { StudioClient } from "../sources/client.ts";
import {
  type AdminSettingsState,
  adminSettingsLoaded,
  adminSettingsLoadFailed,
  adminSettingsLoading,
  adminSettingsSaved,
  adminSettingsSaveFailed,
  adminSettingsVisibility,
  initialAdminSettingsState,
} from "./admin-settings-state.ts";
import { restoreResetFocusIfUnclaimed } from "./reset-focus.ts";
import { createWorkspaceConfigFlow } from "./workspace-config-flow.ts";

interface SettingsProps {
  readonly client: StudioClient;
  readonly authClient: AuthClient;
  readonly currentUser: AuthUser;
  readonly onSignupSettingChange: (allowSignup: boolean) => void;
  readonly workspaceId: WorkspaceId;
  readonly workspaceName: string;
}

const CONNECTION_ROWS: readonly {
  readonly id: ConnectionServiceId;
  readonly name: string;
  readonly desc: string;
}[] = [
  { id: "youtube", name: "YouTube", desc: "Shorts · Long 영상" },
  { id: "instagram", name: "Instagram", desc: "Reels" },
  { id: "tiktok", name: "TikTok", desc: "inbox 초안" },
];

const FORMAT_LABELS: Record<DeliveryFormat, string> = {
  "9:16": "9:16 · 세로",
  "16:9": "16:9 · 가로",
  "1:1": "1:1 · 정사각",
  "4:5": "4:5 · 피드",
};

const SLOT_LABELS: Record<ScheduleSlotMinutes, string> = {
  15: "15분 단위 · 00·15·30·45분",
  30: "30분 단위 · 00·30분",
  60: "60분 단위 · 정각",
};

type SettingsTab = "workspace" | "account";

export function Settings({
  client,
  authClient,
  currentUser,
  onSignupSettingChange,
  workspaceId,
  workspaceName,
}: SettingsProps) {
  const [flow] = useState(() => createWorkspaceConfigFlow(client, workspaceId));
  const snapshot = useSyncExternalStore(flow.subscribe, flow.getSnapshot);
  const settingsHeadingRef = useRef<HTMLHeadingElement>(null);
  const resetTriggerRef = useRef<HTMLButtonElement>(null);
  const resetFocusPendingRef = useRef(false);
  const pendingHeadingFocusRef = useRef(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("workspace");
  const isAdmin = currentUser.role === "admin";
  const [adminState, setAdminState] = useState<AdminSettingsState>(() =>
    initialAdminSettingsState(),
  );
  const [adminSaving, setAdminSaving] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [adminNotice, setAdminNotice] = useState<string | null>(null);
  const adminRequestIdRef = useRef(0);
  const adminVisibility = adminSettingsVisibility(adminState);

  const loadAdminSettings = useCallback(async (): Promise<void> => {
    if (!isAdmin) return;
    const requestId = adminRequestIdRef.current + 1;
    adminRequestIdRef.current = requestId;
    setAdminState((previous) => adminSettingsLoading(previous));
    setAdminError(null);
    try {
      const res = await authClient.getAdminSettings();
      if (adminRequestIdRef.current !== requestId) return;
      setAdminState((previous) => adminSettingsLoaded(previous, res));
      onSignupSettingChange(res.allowSignup);
    } catch (error) {
      if (adminRequestIdRef.current !== requestId) return;
      setAdminState((previous) => adminSettingsLoadFailed(previous));
      setAdminError(
        error instanceof AuthClientError ? error.message : "관리자 설정을 불러오지 못했습니다.",
      );
    }
  }, [authClient, isAdmin, onSignupSettingChange]);

  useEffect(() => {
    if (!isAdmin) return;
    void loadAdminSettings();
    return () => {
      adminRequestIdRef.current += 1;
    };
  }, [isAdmin, loadAdminSettings]);

  async function handleToggleSignup(nextAllowed: boolean): Promise<void> {
    setAdminSaving(true);
    setAdminError(null);
    setAdminNotice(null);
    try {
      const updated = await authClient.updateAdminSettings(nextAllowed);
      setAdminState((previous) => adminSettingsSaved(previous, updated));
      onSignupSettingChange(updated.allowSignup);
      setAdminNotice(
        updated.allowSignup
          ? "회원가입이 허용되었습니다."
          : "회원가입이 차단되었습니다. 기존 계정만 로그인할 수 있습니다.",
      );
    } catch (error) {
      setAdminState((previous) => adminSettingsSaveFailed(previous));
      setAdminError(
        error instanceof AuthClientError ? error.message : "회원가입 설정을 저장하지 못했습니다.",
      );
    } finally {
      setAdminSaving(false);
    }
  }

  useEffect(() => {
    flow.activate();
    void flow.load();
    return () => {
      flow.dispose();
    };
  }, [flow]);

  useEffect(() => {
    if (!resetFocusPendingRef.current || snapshot.resetting) return;
    resetFocusPendingRef.current = false;
    restoreResetFocusIfUnclaimed(
      document.activeElement,
      document.body,
      document.documentElement,
      resetTriggerRef.current,
    );
  });

  useEffect(() => {
    if (!pendingHeadingFocusRef.current || settingsTab !== "workspace") return;
    const heading = settingsHeadingRef.current;
    if (heading === null) return;
    pendingHeadingFocusRef.current = false;
    heading.scrollIntoView({ block: "start" });
    heading.focus({ preventScroll: true });
  }, [settingsTab]);

  const busy =
    snapshot.loading ||
    snapshot.brandSubmitting ||
    snapshot.settingsSubmitting ||
    snapshot.resetting ||
    snapshot.brandReloading ||
    snapshot.settingsReloading ||
    snapshot.resetReloading ||
    snapshot.loadProblem !== null;
  const draft = snapshot.settingsDraft;
  const settingsDirty =
    snapshot.settings !== null &&
    (JSON.stringify(draft.defaultFormats) !== JSON.stringify(snapshot.settings.defaultFormats) ||
      draft.scheduleSlotMinutes !== snapshot.settings.scheduleSlotMinutes ||
      draft.connections.youtube !== snapshot.settings.connections.youtube ||
      draft.connections.instagram !== snapshot.settings.connections.instagram ||
      draft.connections.tiktok !== snapshot.settings.connections.tiktok ||
      draft.monthlyBudgetKrw.trim() !== String(snapshot.settings.monthlyBudgetKrw));

  function focusWorkspaceHeading(): void {
    const heading = settingsHeadingRef.current;
    if (heading !== null) {
      heading.scrollIntoView({ block: "start" });
      heading.focus({ preventScroll: true });
    }
  }

  function focusSettings(): void {
    if (settingsTab === "workspace" && settingsHeadingRef.current !== null) {
      focusWorkspaceHeading();
      return;
    }
    pendingHeadingFocusRef.current = true;
    setSettingsTab("workspace");
  }

  function toggleConnection(id: ConnectionServiceId): void {
    const connections = snapshot.settingsDraft.connections;
    flow.updateSettingsDraft({
      connections: { ...connections, [id]: !connections[id] },
    });
  }

  function toggleFormat(format: DeliveryFormat): void {
    const current = snapshot.settingsDraft.defaultFormats;
    const next = current.includes(format)
      ? current.filter((item) => item !== format)
      : DELIVERY_FORMATS.filter((item) => item === format || current.includes(item));
    flow.updateSettingsDraft({ defaultFormats: next });
  }

  async function handleSubmitSettings(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    await flow.saveSettings();
  }

  async function handleReloadSettings(): Promise<void> {
    const succeeded = await flow.reloadSettingsAfterConflict();
    if (succeeded) focusSettings();
  }

  async function handleReloadReset(): Promise<void> {
    const succeeded = await flow.reloadAfterResetConflict();
    if (succeeded) focusSettings();
  }

  async function handleConfirmReset(): Promise<void> {
    pendingHeadingFocusRef.current = false;
    setSettingsTab("workspace");
    resetFocusPendingRef.current = true;
    await flow.resetWorkspaceConfig();
  }

  return (
    <section className="view" id="view-settings" aria-labelledby="settings-title">
      <header className="page-head">
        <div className="page-head-copy">
          <h1 className="page-title" id="settings-title" tabIndex={-1}>
            설정
          </h1>
        </div>
      </header>

      {snapshot.loading ? (
        <div aria-busy="true" aria-live="polite" className="state-box" role="status">
          <Spinner label="워크스페이스 설정을 불러오는 중" />
          <p>워크스페이스 설정을 불러오는 중…</p>
        </div>
      ) : snapshot.loadProblem !== null ? (
        <Alert
          className="alert-compact"
          role="alert"
          title={snapshot.loadProblem.title}
          variant="danger"
        >
          <p>{snapshot.loadProblem.detail}</p>
          <div className="alert-actions">
            <Button
              onClick={() => {
                void flow.load();
              }}
              size="sm"
              type="button"
              variant="secondary"
            >
              다시 시도
            </Button>
          </div>
        </Alert>
      ) : (
        <Tabs
          className="settings-tabs"
          onValueChange={(value) => {
            if (value === "workspace" || value === "account") setSettingsTab(value);
          }}
          value={settingsTab}
        >
          <TabsList aria-label="설정 구분">
            <TabsTrigger value="workspace">워크스페이스</TabsTrigger>
            <TabsTrigger value="account">계정</TabsTrigger>
          </TabsList>

          <TabsContent className="settings-panel" forceMount value="workspace">
            <form className="settings-form" noValidate onSubmit={handleSubmitSettings}>
              <section className="flat-block" aria-labelledby="connections-title">
                <div className="flat-block-head">
                  <h2 className="section-heading" id="connections-title">
                    채널 연결
                  </h2>
                </div>
                <div className="connections-list">
                  {CONNECTION_ROWS.map((service) => {
                    const connected = draft.connections[service.id];
                    return (
                      <div className="switch-row conn-row" key={service.id}>
                        <div className="switch-copy">
                          <span className="switch-title">{service.name}</span>
                          <p className="field-hint">{service.desc}</p>
                        </div>
                        <Toggle
                          aria-label={`${service.name} ${connected ? "연결 해제" : "연결"} (시뮬레이션)`}
                          className="ctl conn-toggle"
                          disabled={busy}
                          onPressedChange={() => toggleConnection(service.id)}
                          pressed={connected}
                          type="button"
                        >
                          {connected ? "연결 해제" : "연결하기"}
                        </Toggle>
                      </div>
                    );
                  })}
                </div>
                <p className="field-hint connections-note">
                  연결은 시뮬레이션이며 실제 로그인이나 게시는 일어나지 않습니다.
                </p>
              </section>

              <Separator className="section-sep" />

              <section className="flat-block" aria-labelledby="workspace-defaults-title">
                <div className="flat-block-head">
                  <h2
                    className="section-heading"
                    id="workspace-defaults-title"
                    ref={settingsHeadingRef}
                    tabIndex={-1}
                  >
                    워크스페이스 기본값
                  </h2>
                </div>
                <div className="settings-fields">
                  <Field
                    className="form-field"
                    description="KST(UTC+9) 기준 예약 슬롯 간격입니다."
                    id="settings-slot"
                    label="KST 예약 슬롯"
                  >
                    <Select
                      disabled={busy}
                      onValueChange={(value) => {
                        const minutes = Number(value);
                        if (isScheduleSlotMinutes(minutes)) {
                          flow.updateSettingsDraft({ scheduleSlotMinutes: minutes });
                        }
                      }}
                      value={String(draft.scheduleSlotMinutes)}
                    >
                      <SelectTrigger className="ctl-select" id="settings-slot">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {([15, 30, 60] as const).map((minutes) => (
                          <SelectItem key={minutes} value={String(minutes)}>
                            {SLOT_LABELS[minutes]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>

                  <fieldset aria-describedby="settings-formats-hint" className="format-fieldset">
                    <legend className="field-legend">기본 출력 형식</legend>
                    <div className="format-grid">
                      {DELIVERY_FORMATS.map((format) => (
                        <div className="format-check" key={format}>
                          <Checkbox
                            checked={draft.defaultFormats.includes(format)}
                            disabled={busy}
                            id={`settings-format-${format.replace(":", "-")}`}
                            onCheckedChange={() => toggleFormat(format)}
                          />
                          <Label
                            className="format-label"
                            htmlFor={`settings-format-${format.replace(":", "-")}`}
                          >
                            {FORMAT_LABELS[format]}
                          </Label>
                        </div>
                      ))}
                    </div>
                    <p className="field-hint" id="settings-formats-hint">
                      하나 이상 선택해야 저장할 수 있습니다.
                    </p>
                  </fieldset>

                  <Field
                    className="form-field"
                    description="0 이상 1,000,000,000 이하의 정수 KRW입니다."
                    id="settings-budget"
                    label="월 생성 예산 (KRW)"
                  >
                    <Input
                      autoComplete="off"
                      disabled={busy}
                      inputMode="numeric"
                      max={1000000000}
                      min={0}
                      onChange={(event) =>
                        flow.updateSettingsDraft({ monthlyBudgetKrw: event.target.value })
                      }
                      step={1}
                      type="number"
                      value={draft.monthlyBudgetKrw}
                    />
                  </Field>
                </div>
              </section>

              <Separator className="section-sep" />

              <section className="flat-block" aria-labelledby="settings-save-title">
                <div className="flat-block-head">
                  <h2 className="section-heading" id="settings-save-title">
                    저장
                  </h2>
                  <div className="form-head-badges">
                    {settingsDirty ? <Badge variant="warning">저장되지 않은 변경</Badge> : null}
                  </div>
                </div>

                {snapshot.settingsProblem !== null ? (
                  <Alert
                    className="alert-compact"
                    role="alert"
                    title={snapshot.settingsProblem.title}
                    variant={snapshot.settingsProblem.code === "conflict" ? "warning" : "danger"}
                  >
                    <p>{snapshot.settingsProblem.detail}</p>
                    {snapshot.settingsProblem.issues.length > 0 ? (
                      <ul className="alert-issues">
                        {snapshot.settingsProblem.issues.map((issue) => (
                          <li key={issue}>{issue}</li>
                        ))}
                      </ul>
                    ) : null}
                    {snapshot.settingsProblem.code === "conflict" ? (
                      <div className="alert-actions">
                        <Button
                          disabled={busy}
                          onClick={() => {
                            void handleReloadSettings();
                          }}
                          size="sm"
                          type="button"
                          variant="secondary"
                        >
                          {snapshot.settingsReloading ? "불러오는 중…" : "최신 설정 불러오기"}
                        </Button>
                      </div>
                    ) : null}
                  </Alert>
                ) : null}

                {snapshot.settingsReloadProblem !== null ? (
                  <Alert
                    className="alert-compact"
                    role="alert"
                    title={snapshot.settingsReloadProblem.title}
                    variant="danger"
                  >
                    <p>{snapshot.settingsReloadProblem.detail}</p>
                  </Alert>
                ) : null}

                {snapshot.settingsNotice !== null ? (
                  <Alert className="alert-compact" role="status" variant="success">
                    {snapshot.settingsNotice}
                  </Alert>
                ) : null}

                <div className="form-actions">
                  <Button disabled={busy} size="sm" type="submit" variant="primary">
                    {snapshot.settingsSubmitting ? "저장 중…" : "저장"}
                  </Button>
                </div>
              </section>

              <Separator className="section-sep" />

              <section className="flat-block reset-block" aria-labelledby="reset-title">
                <div className="flat-block-head">
                  <h2 className="section-heading" id="reset-title">
                    워크스페이스 초기화
                  </h2>
                </div>
                <p className="body-copy">
                  이 워크스페이스의 브랜드와 설정만 기본값으로 되돌립니다. 소스와 다른 워크스페이스
                  데이터는 유지됩니다.
                </p>

                {snapshot.resetProblem !== null ? (
                  <Alert
                    className="alert-compact"
                    role="alert"
                    title={snapshot.resetProblem.title}
                    variant={snapshot.resetProblem.code === "conflict" ? "warning" : "danger"}
                  >
                    <p>{snapshot.resetProblem.detail}</p>
                    {snapshot.resetProblem.issues.length > 0 ? (
                      <ul className="alert-issues">
                        {snapshot.resetProblem.issues.map((issue) => (
                          <li key={issue}>{issue}</li>
                        ))}
                      </ul>
                    ) : null}
                    {snapshot.resetProblem.code === "conflict" ? (
                      <div className="alert-actions">
                        <Button
                          disabled={busy}
                          onClick={() => {
                            void handleReloadReset();
                          }}
                          size="sm"
                          type="button"
                          variant="secondary"
                        >
                          {snapshot.resetReloading ? "불러오는 중…" : "최신 내용 불러오기"}
                        </Button>
                      </div>
                    ) : null}
                  </Alert>
                ) : null}

                {snapshot.resetReloadProblem !== null ? (
                  <Alert
                    className="alert-compact"
                    role="alert"
                    title={snapshot.resetReloadProblem.title}
                    variant="danger"
                  >
                    <p>{snapshot.resetReloadProblem.detail}</p>
                  </Alert>
                ) : null}

                <Separator className="section-sep-tight" />

                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      disabled={busy}
                      ref={resetTriggerRef}
                      size="sm"
                      type="button"
                      variant="danger"
                    >
                      {snapshot.resetting ? "초기화 중…" : "브랜드·설정 초기화"}
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent className="dialog-panel">
                    <AlertDialogTitle>워크스페이스 브랜드·설정을 초기화할까요?</AlertDialogTitle>
                    <AlertDialogDescription>
                      {workspaceName}의 브랜드와 설정만 기본값으로 되돌립니다. 소스와 다른
                      워크스페이스 데이터는 변경되지 않습니다.
                    </AlertDialogDescription>
                    <div className="dialog-actions">
                      <AlertDialogCancel type="button">취소</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={() => {
                          void handleConfirmReset();
                        }}
                        type="button"
                      >
                        초기화 확인
                      </AlertDialogAction>
                    </div>
                  </AlertDialogContent>
                </AlertDialog>
              </section>
            </form>
          </TabsContent>

          <TabsContent className="settings-panel" forceMount value="account">
            <div className="settings-account">
              <section className="flat-block" aria-labelledby="account-title">
                <div className="flat-block-head">
                  <h2 className="section-heading" id="account-title">
                    계정
                  </h2>
                </div>
                <dl className="detail-list">
                  <div className="detail-row">
                    <dt>이메일</dt>
                    <dd>{currentUser.email}</dd>
                  </div>
                  <div className="detail-row">
                    <dt>역할</dt>
                    <dd>{isAdmin ? "관리자" : "사용자"}</dd>
                  </div>
                </dl>
              </section>

              {isAdmin ? (
                <>
                  <Separator className="section-sep" />
                  <section className="flat-block" aria-labelledby="admin-auth-title">
                    <div className="flat-block-head">
                      <h2 className="section-heading" id="admin-auth-title">
                        관리자
                      </h2>
                    </div>
                    {adminVisibility.showError ? (
                      <Alert
                        className="alert-compact"
                        role="alert"
                        title="관리자 설정을 불러오지 못했습니다"
                        variant="danger"
                      >
                        <p>{adminError ?? "관리자 설정을 불러오지 못했습니다."}</p>
                        <div className="alert-actions">
                          <Button
                            onClick={() => {
                              void loadAdminSettings();
                            }}
                            size="sm"
                            type="button"
                            variant="secondary"
                          >
                            다시 시도
                          </Button>
                        </div>
                      </Alert>
                    ) : null}
                    {adminState.status === "loading" ? (
                      <div aria-busy="true" className="state-box" role="status">
                        <Spinner label="관리자 설정을 불러오는 중" />
                      </div>
                    ) : null}
                    {adminVisibility.showSwitch &&
                    adminState.allowSignup !== null &&
                    adminState.users !== null ? (
                      <div className="admin-panel">
                        <div className="switch-row">
                          <div className="switch-copy">
                            <Label className="switch-title" htmlFor="allowSignupToggle">
                              신규 회원가입 허용
                            </Label>
                            <p className="field-hint" id="allowSignupHelp">
                              끄면 기존 계정만 로그인할 수 있습니다.
                            </p>
                          </div>
                          <Switch
                            aria-describedby="allowSignupHelp"
                            checked={adminState.allowSignup}
                            disabled={adminSaving}
                            id="allowSignupToggle"
                            onCheckedChange={(checked) => {
                              void handleToggleSignup(checked);
                            }}
                          />
                        </div>

                        {adminError !== null ? (
                          <Alert className="alert-compact" role="alert" variant="danger">
                            {adminError}
                          </Alert>
                        ) : null}

                        {adminNotice !== null ? (
                          <Alert className="alert-compact" role="status" variant="success">
                            {adminNotice}
                          </Alert>
                        ) : null}

                        <Separator className="section-sep-tight" />

                        {adminVisibility.showUserList ? (
                          <div className="admin-users">
                            <h3 className="copy-title">등록된 계정 ({adminState.users.length})</h3>
                            <ul className="admin-user-list">
                              {adminState.users.map((user) => (
                                <li className="admin-user-row" key={user.id}>
                                  <span className="admin-user-email">{user.email}</span>
                                  <Badge variant={user.role === "admin" ? "brand" : "neutral"}>
                                    {user.role === "admin" ? "관리자" : "사용자"}
                                  </Badge>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </section>
                </>
              ) : null}
            </div>
          </TabsContent>
        </Tabs>
      )}
    </section>
  );
}
