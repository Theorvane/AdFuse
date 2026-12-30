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
} from "@theorvane/design-system";
import { type FormEvent, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  type ConnectionServiceId,
  DELIVERY_FORMATS,
  type DeliveryFormat,
  isScheduleSlotMinutes,
  type ScheduleSlotMinutes,
  type WorkspaceId,
} from "../../../src/studio.ts";
import type { StudioClient } from "../sources/client.ts";
import { restoreResetFocusIfUnclaimed } from "./reset-focus.ts";
import { createWorkspaceConfigFlow } from "./workspace-config-flow.ts";

interface SettingsProps {
  readonly client: StudioClient;
  readonly workspaceId: WorkspaceId;
  readonly workspaceName: string;
}

const CONNECTION_ROWS: readonly {
  readonly id: ConnectionServiceId;
  readonly name: string;
  readonly mark: string;
  readonly desc: string;
}[] = [
  { id: "youtube", name: "YouTube", mark: "YT", desc: "Shorts · Long 연결 상태" },
  { id: "instagram", name: "Instagram", mark: "IG", desc: "Reels 연결 상태" },
  { id: "tiktok", name: "TikTok", mark: "TT", desc: "inbox 초안 연결 상태" },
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

export function Settings({ client, workspaceId, workspaceName }: SettingsProps) {
  const [flow] = useState(() => createWorkspaceConfigFlow(client, workspaceId));
  const snapshot = useSyncExternalStore(flow.subscribe, flow.getSnapshot);
  const settingsHeadingRef = useRef<HTMLHeadingElement>(null);
  const resetTriggerRef = useRef<HTMLButtonElement>(null);
  const resetFocusPendingRef = useRef(false);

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

  function focusSettings(): void {
    settingsHeadingRef.current?.scrollIntoView({ block: "start" });
    settingsHeadingRef.current?.focus({ preventScroll: true });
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
          <p className="page-lead">
            채널 연결 상태, 외부 호스팅, 워크스페이스 기본 형식·예약 슬롯·KRW 예산과 로컬 범위
            초기화를 관리합니다.
          </p>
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
              className="ctl"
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
        <form className="settings-form" noValidate onSubmit={handleSubmitSettings}>
          <Alert className="alert-compact settings-notice" role="note" variant="info">
            연결과 예산은 로컬 시뮬레이션이며 실제 로그인·청구·외부 전송은 없습니다.
          </Alert>
          <div className="settings-grid">
            <div className="settings-main">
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
                      <div className="conn-row" key={service.id}>
                        <div className="conn-main">
                          <span aria-hidden="true" className="conn-mark">
                            {service.mark}
                          </span>
                          <div className="conn-copy">
                            <div className="conn-name">
                              <span>{service.name}</span>
                              <Badge variant={connected ? "success" : "neutral"}>
                                {connected ? "연결됨" : "미연결"}
                              </Badge>
                            </div>
                            <p className="conn-desc">{service.desc}</p>
                          </div>
                        </div>
                        <Button
                          aria-label={`${service.name} ${connected ? "연결 해제" : "연결"} (시뮬레이션)`}
                          aria-pressed={connected}
                          className="ctl conn-toggle"
                          disabled={busy}
                          onClick={() => toggleConnection(service.id)}
                          size="sm"
                          type="button"
                          variant="secondary"
                        >
                          {connected ? "연결 해제" : "연결하기"}
                        </Button>
                      </div>
                    );
                  })}
                </div>
              </section>

              <Separator className="section-sep" />

              <section className="flat-block" aria-labelledby="workspace-defaults-title">
                <div className="form-head">
                  <h2
                    className="section-heading"
                    id="workspace-defaults-title"
                    ref={settingsHeadingRef}
                    tabIndex={-1}
                  >
                    워크스페이스 기본값
                  </h2>
                  <div className="form-head-badges">
                    {settingsDirty ? <Badge variant="warning">저장되지 않은 변경</Badge> : null}
                  </div>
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
                      <SelectTrigger className="ctl-input" id="settings-slot">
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
                      하나 이상 선택해야 저장할 수 있습니다. 선택 순서는 9:16 · 16:9 · 1:1 · 4:5
                      순으로 정규화됩니다.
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
                      className="ctl-input"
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
                    변경 사항 저장
                  </h2>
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
                          className="ctl"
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
                  <Button className="ctl" disabled={busy} size="sm" type="submit" variant="primary">
                    {snapshot.settingsSubmitting ? "저장 중…" : "워크스페이스 설정 저장"}
                  </Button>
                </div>
              </section>
            </div>

            <div className="settings-col">
              <section className="flat-block" aria-labelledby="hosting-title">
                <div className="flat-block-head">
                  <h2 className="section-heading" id="hosting-title">
                    외부 호스팅
                  </h2>
                  <Badge variant="neutral">OFF · 고정</Badge>
                </div>
                <div className="switch-row">
                  <div className="switch-copy">
                    <Label className="switch-title" htmlFor="hostingToggle">
                      외부 호스팅 사용
                    </Label>
                    <p className="field-hint" id="hostingHelp">
                      외부 호스팅은 보안상 OFF로 고정되며 서버가 true 저장을 거부합니다. 실제 외부
                      호스팅·게시·전송은 일어나지 않습니다.
                    </p>
                  </div>
                  <Checkbox
                    aria-describedby="hostingHelp"
                    checked={false}
                    disabled
                    id="hostingToggle"
                  />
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
                  현재 워크스페이스의 브랜드 키트와 설정만 결정적 기본값으로 되돌립니다. 소스
                  라이브러리와 다른 워크스페이스의 데이터는 유지되며 확인 후에만 실행됩니다.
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
                          className="ctl"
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
                      className="ctl"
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
                      {workspaceName}의 브랜드 키트와 설정만 기본값으로 되돌립니다. 소스
                      라이브러리와 다른 워크스페이스 데이터는 변경되지 않습니다.
                    </AlertDialogDescription>
                    <div className="dialog-actions">
                      <AlertDialogCancel className="ctl" type="button">
                        취소
                      </AlertDialogCancel>
                      <AlertDialogAction
                        className="ctl"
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
            </div>
          </div>
        </form>
      )}
    </section>
  );
}
