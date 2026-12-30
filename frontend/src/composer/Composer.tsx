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
  EmptyState,
  Field,
  IconButton,
  Input,
  Label,
  RadioGroup,
  RadioGroupItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Separator,
  Spinner,
  Textarea,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@theorvane/design-system";
import {
  type CSSProperties,
  type FormEvent,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  BRAND_TONES,
  DELIVERY_FORMATS,
  type DeliveryFormat,
  isBrandTone,
  type Source,
  STORY_CHANNELS,
  type StoryboardDraft,
  type StoryboardDraftInput,
  type StoryboardScene,
  type StoryboardSceneRole,
  type StoryChannel,
  storyboardTotalDuration,
  type WorkspaceId,
} from "../../../src/studio.ts";
import type { StudioClient } from "../sources/client.ts";
import {
  createComposerFlow,
  draftFormMatchesDraft,
  focusComposerTriggerOnClose,
  restoreComposerFocusIfUnclaimed,
  shouldConfirmDraftSwitch,
} from "./composer-flow.ts";

interface ComposerProps {
  readonly client: StudioClient;
  readonly workspaceId: WorkspaceId;
  readonly workspaceName: string;
}

const SCENE_ROLE_LABELS: Record<StoryboardSceneRole, string> = {
  hook: "훅",
  problem: "문제",
  demo: "데모",
  cta: "행동",
};

const FORMAT_LABELS: Record<DeliveryFormat, string> = {
  "9:16": "9:16 · 세로",
  "16:9": "16:9 · 가로",
  "1:1": "1:1 · 정사각",
  "4:5": "4:5 · 피드",
};

const FORMAT_CLASSES: Record<DeliveryFormat, string> = {
  "9:16": "f-9x16",
  "16:9": "f-16x9",
  "1:1": "f-1x1",
  "4:5": "f-4x5",
};

const CHANNEL_LABELS: Record<StoryChannel, { readonly label: string; readonly code: string }> = {
  youtube: { label: "YouTube", code: "YOUTUBE" },
  instagram: { label: "Instagram", code: "INSTAGRAM" },
  tiktok: { label: "TikTok", code: "TIKTOK" },
};

const SOURCE_KIND_LABELS = {
  webpage: "웹페이지",
  app: "앱",
  manual: "매뉴얼",
} as const;

function formatTime(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds) : 0;
  const minutes = Math.floor(safe / 60);
  const remainder = safe % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

function sceneTimeRange(scenes: readonly StoryboardScene[], index: number): string {
  let start = 0;
  for (let position = 0; position < index; position += 1) {
    start += scenes[position]?.durationSeconds ?? 0;
  }
  const duration = scenes[index]?.durationSeconds ?? 0;
  return `${formatTime(start)}–${formatTime(start + duration)}`;
}

function sourceOptionLabel(source: Source): string {
  const title = source.title ?? source.url ?? `${source.kind} source`;
  return `${title} · ${SOURCE_KIND_LABELS[source.kind]}`;
}

export function Composer({ client, workspaceId }: ComposerProps) {
  const [flow] = useState(() => createComposerFlow(client, workspaceId));
  const snapshot = useSyncExternalStore(flow.subscribe, flow.getSnapshot);
  const [sourceId, setSourceId] = useState("");
  const [campaignName, setCampaignName] = useState("");
  const metaHeadingRef = useRef<HTMLHeadingElement>(null);
  const previewHeadingRef = useRef<HTMLHeadingElement>(null);
  const reapplyTriggerRef = useRef<HTMLButtonElement>(null);
  const reapplyFocusPendingRef = useRef(false);
  const [pendingDraftId, setPendingDraftId] = useState<string | null>(null);
  const draftRadioRefs = useRef(new Map<string, HTMLButtonElement>());
  const draftSwitchTargetRef = useRef<string | null>(null);
  const activeDraftId = snapshot.activeDraft?.id ?? null;

  useEffect(() => {
    flow.activate();
    void flow.load();
    return () => {
      flow.dispose();
    };
  }, [flow]);

  useEffect(() => {
    if (!reapplyFocusPendingRef.current || snapshot.reapplyingBrand) return;
    reapplyFocusPendingRef.current = false;
    restoreComposerFocusIfUnclaimed(
      document.activeElement,
      document.body,
      document.documentElement,
      reapplyTriggerRef.current,
    );
  });

  useEffect(() => {
    const target = draftSwitchTargetRef.current;
    if (target === null || activeDraftId !== target) return;
    draftSwitchTargetRef.current = null;
    const item = draftRadioRefs.current.get(target);
    if (item !== undefined && !item.disabled) item.focus({ preventScroll: true });
  }, [activeDraftId]);

  const busy =
    snapshot.loading ||
    snapshot.creating ||
    snapshot.savingDraft ||
    snapshot.reapplyingBrand ||
    snapshot.savingState ||
    snapshot.draftReloading ||
    snapshot.stateReloading ||
    snapshot.loadProblem !== null;
  const selectionBusy =
    snapshot.loading ||
    snapshot.creating ||
    snapshot.savingDraft ||
    snapshot.reapplyingBrand ||
    snapshot.draftReloading ||
    snapshot.stateReloading ||
    snapshot.loadProblem !== null;
  const selectedSourceId = snapshot.sources.some((source) => source.id === sourceId)
    ? sourceId
    : (snapshot.sources[0]?.id ?? "");

  function focusDraftRadio(draftId: string | null): void {
    if (draftId === null) return;
    const item = draftRadioRefs.current.get(draftId);
    if (item !== undefined && !item.disabled) item.focus({ preventScroll: true });
  }

  function commitDraftSwitch(draftId: string): void {
    draftSwitchTargetRef.current = draftId;
    void flow.selectDraft(draftId).then((succeeded) => {
      if (succeeded || draftSwitchTargetRef.current !== draftId) return;
      draftSwitchTargetRef.current = null;
      focusDraftRadio(snapshot.activeDraft?.id ?? null);
    });
  }

  function requestDraftSelection(draftId: string): void {
    if (draftId === activeDraftId) return;
    if (!snapshot.drafts.some((draft) => draft.id === draftId)) return;
    if (shouldConfirmDraftSwitch(snapshot.activeDraft, snapshot.draftForm, draftId)) {
      setPendingDraftId(draftId);
      return;
    }
    commitDraftSwitch(draftId);
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (selectedSourceId.length === 0) return;
    const succeeded = await flow.createDraft(selectedSourceId, campaignName);
    if (succeeded) setCampaignName("");
  }

  async function handleSaveDraft(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    await flow.saveDraft();
  }

  async function handleConfirmReapply(): Promise<void> {
    reapplyFocusPendingRef.current = true;
    await flow.reapplyBrand();
  }

  async function handleReloadDraft(): Promise<void> {
    const succeeded = await flow.reloadDraftAfterConflict();
    if (succeeded) {
      metaHeadingRef.current?.scrollIntoView({ block: "start" });
      metaHeadingRef.current?.focus({ preventScroll: true });
    }
  }

  async function handleReloadState(): Promise<void> {
    const succeeded = await flow.reloadStateAfterConflict();
    if (succeeded) {
      previewHeadingRef.current?.scrollIntoView({ block: "start" });
      previewHeadingRef.current?.focus({ preventScroll: true });
    }
  }

  function jumpToSection(id: string): void {
    const heading = document.getElementById(id);
    if (heading === null) return;
    heading.scrollIntoView({ block: "start" });
    heading.focus({ preventScroll: true });
  }

  function renderActiveDraft(draft: StoryboardDraft, form: StoryboardDraftInput) {
    const composerState = snapshot.composerState;
    const previewFormat: DeliveryFormat = composerState?.previewFormat ?? "9:16";
    const previewChannel: StoryChannel = composerState?.previewChannel ?? "youtube";
    const selectedRole: StoryboardSceneRole = composerState?.selectedSceneRole ?? "hook";
    const selectedScene =
      form.scenes.find((scene) => scene.role === selectedRole) ?? form.scenes[0];
    if (selectedScene === undefined) return null;
    const selectedIndex = Math.max(
      form.scenes.findIndex((scene) => scene.role === selectedScene.role),
      0,
    );
    const channelCopy = form.channelCopies[previewChannel];
    const totalDuration = storyboardTotalDuration(form.scenes);
    const brandDirty = !draftFormMatchesDraft(draft, form);
    const previewStyle = {
      "--bp-accent": draft.brandSnapshot.accent,
      "--bp-ink": draft.brandSnapshot.ink,
      "--bp-paper": draft.brandSnapshot.paper,
    } as CSSProperties;

    return (
      <div className="composer-layout">
        <form className="composer-editor" noValidate onSubmit={handleSaveDraft}>
          <section className="composer-section" aria-labelledby="composer-meta-title">
            <div className="composer-section-head">
              <h2
                className="form-heading"
                id="composer-meta-title"
                ref={metaHeadingRef}
                tabIndex={-1}
              >
                스토리보드 설정
              </h2>
              <div className="composer-head-actions">
                {brandDirty ? <Badge variant="warning">저장되지 않은 변경</Badge> : null}
              </div>
            </div>

            <div className="composer-source-row">
              <strong className="source-title">{draft.sourceTitle}</strong>
              <span className="source-kind">{SOURCE_KIND_LABELS[draft.sourceKind]}</span>
            </div>

            <div className="composer-meta-fields">
              <Field className="form-field" id="composer-draft-name" label="캠페인 이름" required>
                <Input
                  autoComplete="off"
                  className="ctl-input"
                  disabled={busy}
                  maxLength={60}
                  onChange={(event) => flow.updateDraftName(event.target.value)}
                  value={form.name}
                />
              </Field>
              <Field className="form-field" id="composer-draft-tone" label="브랜드 톤">
                <Select
                  disabled={busy}
                  onValueChange={(value) => {
                    if (isBrandTone(value)) flow.updateDraftTone(value);
                  }}
                  value={form.tone}
                >
                  <SelectTrigger className="ctl-input" id="composer-draft-tone">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {BRAND_TONES.map((tone) => (
                      <SelectItem key={tone} value={tone}>
                        {tone}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>

            <div className="composer-brand-row">
              <span aria-hidden="true" className="composer-brand-mark" style={previewStyle}>
                <span className="csm-accent" />
                <span className="csm-ink" />
              </span>
              <div className="composer-brand-copy">
                <strong>{draft.brandSnapshot.name}</strong>
                <span>
                  브랜드 스냅샷 r{draft.brandSnapshot.brandRevision} · {draft.brandSnapshot.preset}
                </span>
              </div>
              <span className="swatch-row">
                {(
                  [
                    ["액센트", draft.brandSnapshot.accent],
                    ["잉크", draft.brandSnapshot.ink],
                    ["페이퍼", draft.brandSnapshot.paper],
                  ] as const
                ).map(([label, color]) => (
                  <Tooltip key={label}>
                    <TooltipTrigger asChild>
                      <Button
                        aria-label={`${label} ${color}`}
                        className="swatch-button"
                        size="sm"
                        type="button"
                        variant="ghost"
                      >
                        <span aria-hidden="true" className="swatch" style={{ background: color }} />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>{`${label} ${color}`}</TooltipContent>
                  </Tooltip>
                ))}
              </span>
            </div>

            {draft.brandSnapshotStale ? (
              <Alert
                className="alert-compact"
                role="status"
                title="브랜드 키트가 변경되었습니다."
                variant="warning"
              >
                <p>
                  현재 스냅샷은 브랜드 r{draft.brandSnapshot.brandRevision} 기준입니다. 장면과
                  카피를 유지한 채 최신 브랜드로 반영하려면 명시적으로 재적용해 주세요.
                </p>
              </Alert>
            ) : null}

            <div className="captions-row">
              <Checkbox
                checked={form.captionsEnabled}
                disabled={busy}
                id="composer-captions-enabled"
                onCheckedChange={(checked) => flow.updateCaptionsEnabled(checked === true)}
              />
              <Label className="captions-label" htmlFor="composer-captions-enabled">
                미리보기에서 장면 캡션 표시
              </Label>
            </div>

            {snapshot.draftProblem !== null ? (
              <Alert
                className="alert-compact"
                role="alert"
                title={snapshot.draftProblem.title}
                variant={snapshot.draftProblem.code === "conflict" ? "warning" : "danger"}
              >
                <p>{snapshot.draftProblem.detail}</p>
                {snapshot.draftProblem.issues.length > 0 ? (
                  <ul className="alert-issues">
                    {snapshot.draftProblem.issues.map((issue) => (
                      <li key={issue}>{issue}</li>
                    ))}
                  </ul>
                ) : null}
                {snapshot.draftProblem.code === "conflict" ? (
                  <div className="alert-actions">
                    <Button
                      className="ctl"
                      disabled={busy}
                      onClick={() => {
                        void handleReloadDraft();
                      }}
                      size="sm"
                      type="button"
                      variant="secondary"
                    >
                      {snapshot.draftReloading ? "불러오는 중…" : "최신 스토리보드 불러오기"}
                    </Button>
                  </div>
                ) : null}
              </Alert>
            ) : null}

            {snapshot.draftReloadProblem !== null ? (
              <Alert
                className="alert-compact"
                role="alert"
                title={snapshot.draftReloadProblem.title}
                variant="danger"
              >
                <p>{snapshot.draftReloadProblem.detail}</p>
              </Alert>
            ) : null}

            {snapshot.draftNotice !== null ? (
              <Alert className="alert-compact" role="status" variant="success">
                {snapshot.draftNotice}
              </Alert>
            ) : null}

            <div className="composer-actions">
              <Button className="ctl" disabled={busy} size="sm" type="submit" variant="primary">
                {snapshot.savingDraft ? "저장 중…" : "스토리보드 저장"}
              </Button>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    className="ctl"
                    disabled={busy}
                    ref={reapplyTriggerRef}
                    size="sm"
                    type="button"
                    variant="secondary"
                  >
                    {snapshot.reapplyingBrand ? "재적용 중…" : "브랜드 스냅샷 재적용"}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent
                  className="dialog-panel"
                  onCloseAutoFocus={(event) => {
                    event.preventDefault();
                    if (reapplyFocusPendingRef.current) return;
                    focusComposerTriggerOnClose(reapplyTriggerRef.current);
                  }}
                >
                  <AlertDialogTitle>브랜드 스냅샷을 최신 브랜드로 재적용할까요?</AlertDialogTitle>
                  <AlertDialogDescription>
                    현재 초안의 브랜드 스냅샷은 r{draft.brandSnapshot.brandRevision}입니다. 최신
                    워크스페이스 브랜드 키트로 스냅샷을 갱신하며 장면과 채널 카피는 유지됩니다.
                  </AlertDialogDescription>
                  <div className="dialog-actions">
                    <AlertDialogCancel className="ctl" type="button">
                      취소
                    </AlertDialogCancel>
                    <AlertDialogAction
                      className="ctl"
                      onClick={() => {
                        void handleConfirmReapply();
                      }}
                      type="button"
                    >
                      재적용 확인
                    </AlertDialogAction>
                  </div>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </section>

          <Separator className="section-sep" />

          <section className="composer-section" aria-labelledby="composer-values-title">
            <div className="composer-section-head">
              <h2 className="form-heading" id="composer-values-title">
                추출된 가치 제안
              </h2>
            </div>
            <ol className="value-list">
              {draft.valuePropositions.map((prop, index) => (
                <li className="value-item" key={`${prop.title}-${prop.body}`}>
                  <span className="value-no">{String(index + 1).padStart(2, "0")}</span>
                  <div>
                    <strong>{prop.title}</strong>
                    <p>{prop.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          <Separator className="section-sep" />

          <section className="composer-section" aria-labelledby="composer-scenes-title">
            <div className="composer-section-head">
              <h2 className="form-heading" id="composer-scenes-title" tabIndex={-1}>
                장면 스토리보드
              </h2>
              <div className="composer-head-actions">
                <span className="count-note">
                  총 {formatTime(totalDuration)} · {form.scenes.length}장면
                </span>
                <Button
                  aria-controls="composer-preview-title"
                  className="ctl jump-link"
                  onClick={() => jumpToSection("composer-preview-title")}
                  size="sm"
                  type="button"
                  variant="ghost"
                >
                  미리보기로 <span aria-hidden="true">↓</span>
                </Button>
              </div>
            </div>
            <RadioGroup
              aria-label="미리보기 장면 선택"
              className="scene-list"
              onValueChange={(value) => {
                if (form.scenes.some((scene) => scene.role === value)) {
                  void flow.selectSceneRole(value as StoryboardSceneRole);
                }
              }}
              value={selectedScene.role}
            >
              {form.scenes.map((scene, index) => {
                const roleLabel = SCENE_ROLE_LABELS[scene.role];
                return (
                  <article
                    className={`scene-item${selectedScene.role === scene.role ? " is-selected" : ""}`}
                    data-scene-role={scene.role}
                    key={scene.role}
                  >
                    <div className="scene-head">
                      <div className="scene-title-group">
                        <span className="scene-position">장면 {index + 1}</span>
                        <span className="scene-role">{roleLabel}</span>
                        <span className="scene-time">{sceneTimeRange(form.scenes, index)}</span>
                      </div>
                      <div className="scene-actions">
                        <span className="scene-radio-choice">
                          <RadioGroupItem
                            aria-label={`${roleLabel} 장면 미리보기`}
                            className="scene-radio"
                            disabled={selectionBusy}
                            id={`scene-preview-${scene.role}`}
                            value={scene.role}
                          />
                          <Label
                            className="scene-radio-label"
                            htmlFor={`scene-preview-${scene.role}`}
                          >
                            미리보기
                          </Label>
                        </span>
                        <IconButton
                          aria-label={`${roleLabel} 장면 위로 이동`}
                          className="ctl-icon"
                          disabled={busy || index === 0}
                          id={`scene-up-${scene.role}`}
                          onClick={() => flow.moveScene(scene.role, -1)}
                          size="sm"
                          type="button"
                          variant="outline"
                        >
                          ↑
                        </IconButton>
                        <IconButton
                          aria-label={`${roleLabel} 장면 아래로 이동`}
                          className="ctl-icon"
                          disabled={busy || index === form.scenes.length - 1}
                          id={`scene-down-${scene.role}`}
                          onClick={() => flow.moveScene(scene.role, 1)}
                          size="sm"
                          type="button"
                          variant="outline"
                        >
                          ↓
                        </IconButton>
                      </div>
                    </div>
                    <div className="scene-fields">
                      <Field
                        className="form-field scene-field"
                        id={`scene-${scene.role}-title`}
                        label="장면 제목"
                      >
                        <Input
                          autoComplete="off"
                          className="ctl-input"
                          disabled={busy}
                          maxLength={60}
                          onChange={(event) =>
                            flow.updateScene(scene.role, { title: event.target.value })
                          }
                          value={scene.title}
                        />
                      </Field>
                      <Field
                        className="form-field scene-field"
                        id={`scene-${scene.role}-duration`}
                        label="길이(초)"
                      >
                        <Input
                          className="ctl-input"
                          disabled={busy}
                          inputMode="numeric"
                          max={30}
                          min={1}
                          onChange={(event) =>
                            flow.updateScene(scene.role, {
                              durationSeconds: Number(event.target.value),
                            })
                          }
                          step={1}
                          type="number"
                          value={
                            Number.isFinite(scene.durationSeconds) ? scene.durationSeconds : ""
                          }
                        />
                      </Field>
                      <Field
                        className="form-field scene-field scene-field-wide"
                        id={`scene-${scene.role}-script`}
                        label="장면 스크립트"
                      >
                        <Textarea
                          className="ctl-textarea"
                          disabled={busy}
                          maxLength={240}
                          onChange={(event) =>
                            flow.updateScene(scene.role, { script: event.target.value })
                          }
                          rows={3}
                          value={scene.script}
                        />
                      </Field>
                      <Field
                        className="form-field scene-field scene-field-wide"
                        id={`scene-${scene.role}-caption`}
                        label="장면 캡션"
                      >
                        <Textarea
                          className="ctl-textarea"
                          disabled={busy}
                          maxLength={120}
                          onChange={(event) =>
                            flow.updateScene(scene.role, { caption: event.target.value })
                          }
                          rows={2}
                          value={scene.caption}
                        />
                      </Field>
                    </div>
                  </article>
                );
              })}
            </RadioGroup>
          </section>

          <Separator className="section-sep" />

          <section className="composer-section" aria-labelledby="composer-channel-copy-title">
            <div className="composer-section-head">
              <h2 className="form-heading" id="composer-channel-copy-title">
                채널별 카피
              </h2>
            </div>
            <div className="channel-copy-grid">
              {STORY_CHANNELS.map((channel) => (
                <article className="copy-card" key={channel}>
                  <h3 className="copy-title">{CHANNEL_LABELS[channel].label}</h3>
                  <Field className="form-field" id={`copy-${channel}-title`} label="채널 제목">
                    <Input
                      autoComplete="off"
                      className="ctl-input"
                      disabled={busy}
                      maxLength={60}
                      onChange={(event) =>
                        flow.updateChannelCopy(channel, { title: event.target.value })
                      }
                      value={form.channelCopies[channel].title}
                    />
                  </Field>
                  <Field className="form-field" id={`copy-${channel}-caption`} label="채널 캡션">
                    <Textarea
                      className="ctl-textarea"
                      disabled={busy}
                      maxLength={300}
                      onChange={(event) =>
                        flow.updateChannelCopy(channel, { caption: event.target.value })
                      }
                      rows={3}
                      value={form.channelCopies[channel].caption}
                    />
                  </Field>
                </article>
              ))}
            </div>
          </section>
        </form>

        <div className="composer-preview-col">
          <section
            className="composer-section composer-preview-panel"
            aria-labelledby="composer-preview-title"
          >
            <div className="composer-section-head">
              <h2
                className="form-heading"
                id="composer-preview-title"
                ref={previewHeadingRef}
                tabIndex={-1}
              >
                실시간 미리보기
              </h2>
              <div className="composer-head-actions">
                <Button
                  aria-controls="composer-scenes-title"
                  className="ctl jump-link"
                  onClick={() => jumpToSection("composer-scenes-title")}
                  size="sm"
                  type="button"
                  variant="ghost"
                >
                  <span aria-hidden="true">↑</span> 장면으로
                </Button>
              </div>
            </div>

            <fieldset aria-label="미리보기 비율" className="preview-fieldset">
              <RadioGroup
                className="choice-row"
                onValueChange={(value) => {
                  if (DELIVERY_FORMATS.includes(value as DeliveryFormat)) {
                    void flow.selectPreviewFormat(value as DeliveryFormat);
                  }
                }}
                value={previewFormat}
              >
                {DELIVERY_FORMATS.map((format) => (
                  <div
                    className={`radio-choice${previewFormat === format ? " is-selected" : ""}`}
                    key={format}
                  >
                    <RadioGroupItem
                      className="choice-radio"
                      disabled={selectionBusy}
                      id={`composer-format-${format.replace(":", "-")}`}
                      value={format}
                    />
                    <Label
                      className="radio-choice-label"
                      htmlFor={`composer-format-${format.replace(":", "-")}`}
                    >
                      {FORMAT_LABELS[format]}
                    </Label>
                  </div>
                ))}
              </RadioGroup>
            </fieldset>

            <fieldset aria-label="채널 미리보기 선택" className="preview-fieldset">
              <RadioGroup
                className="choice-row"
                onValueChange={(value) => {
                  if (STORY_CHANNELS.includes(value as StoryChannel)) {
                    void flow.selectPreviewChannel(value as StoryChannel);
                  }
                }}
                value={previewChannel}
              >
                {STORY_CHANNELS.map((channel) => (
                  <div
                    className={`radio-choice${previewChannel === channel ? " is-selected" : ""}`}
                    key={channel}
                  >
                    <RadioGroupItem
                      className="choice-radio"
                      disabled={selectionBusy}
                      id={`composer-channel-${channel}`}
                      value={channel}
                    />
                    <Label className="radio-choice-label" htmlFor={`composer-channel-${channel}`}>
                      {CHANNEL_LABELS[channel].label}
                    </Label>
                  </div>
                ))}
              </RadioGroup>
            </fieldset>

            {snapshot.stateProblem !== null ? (
              <Alert
                className="alert-compact"
                role="alert"
                title={snapshot.stateProblem.title}
                variant={snapshot.stateProblem.code === "conflict" ? "warning" : "danger"}
              >
                <p>{snapshot.stateProblem.detail}</p>
                {snapshot.stateProblem.issues.length > 0 ? (
                  <ul className="alert-issues">
                    {snapshot.stateProblem.issues.map((issue) => (
                      <li key={issue}>{issue}</li>
                    ))}
                  </ul>
                ) : null}
                {snapshot.stateProblem.code === "conflict" ? (
                  <div className="alert-actions">
                    <Button
                      className="ctl"
                      disabled={busy}
                      onClick={() => {
                        void handleReloadState();
                      }}
                      size="sm"
                      type="button"
                      variant="secondary"
                    >
                      {snapshot.stateReloading ? "불러오는 중…" : "최신 컴포저 상태 불러오기"}
                    </Button>
                  </div>
                ) : null}
              </Alert>
            ) : null}

            {snapshot.stateReloadProblem !== null ? (
              <Alert
                className="alert-compact"
                role="alert"
                title={snapshot.stateReloadProblem.title}
                variant="danger"
              >
                <p>{snapshot.stateReloadProblem.detail}</p>
              </Alert>
            ) : null}

            {snapshot.stateNotice !== null ? (
              <Alert className="alert-compact" role="status" variant="success">
                {snapshot.stateNotice}
              </Alert>
            ) : null}

            <div className="composer-preview-canvas">
              <div
                aria-label={`${CHANNEL_LABELS[previewChannel].label} ${previewFormat} 미리보기 · ${SCENE_ROLE_LABELS[selectedScene.role]} 장면`}
                className={`composer-preview-frame ${FORMAT_CLASSES[previewFormat]}`}
                role="img"
                style={previewStyle}
              >
                <div className="composer-preview-inner">
                  <div className="composer-preview-top">
                    <span className="composer-preview-brand">
                      <svg aria-hidden="true" viewBox="0 0 32 32">
                        <rect className="cp-bp-ink" height="12" width="12" x="2" y="2" />
                        <rect className="cp-bp-accent" height="12" width="12" x="18" y="2" />
                        <rect className="cp-bp-accent" height="12" width="12" x="2" y="18" />
                        <rect className="cp-bp-ink" height="12" width="12" x="18" y="18" />
                      </svg>
                      <span>{draft.brandSnapshot.name}</span>
                    </span>
                    <span className="composer-preview-time">
                      {sceneTimeRange(form.scenes, selectedIndex)}
                    </span>
                  </div>
                  <div className="composer-preview-mid">
                    <div className="composer-preview-kicker">
                      <span className="composer-preview-chip">
                        {String(selectedIndex + 1).padStart(2, "0")}
                      </span>
                      <span className="composer-preview-role">
                        {SCENE_ROLE_LABELS[selectedScene.role]}
                      </span>
                      <span className="composer-preview-platform">
                        {CHANNEL_LABELS[previewChannel].code} · {previewFormat}
                      </span>
                    </div>
                    <div className="composer-preview-headline">{channelCopy.title}</div>
                    <p className="composer-preview-script">{selectedScene.script}</p>
                  </div>
                  <div className="composer-preview-bottom">
                    {form.captionsEnabled ? (
                      <div className="composer-preview-caption">{selectedScene.caption}</div>
                    ) : null}
                    <p className="composer-preview-channel-caption">{channelCopy.caption}</p>
                    <div className="composer-preview-meta">
                      <span className="composer-preview-scene-title">{selectedScene.title}</span>
                      <span
                        className={`composer-preview-cc${form.captionsEnabled ? "" : " is-off"}`}
                      >
                        CC {form.captionsEnabled ? "ON" : "OFF"}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <p className="preview-note">
              오프라인 텍스트 미리보기 · 음성·렌더링·결제·외부 전송 없음
            </p>
          </section>
        </div>
      </div>
    );
  }

  function renderCreateForm() {
    if (snapshot.sources.length === 0) {
      return (
        <Alert
          className="alert-compact"
          role="status"
          title="저장된 소스가 없습니다."
          variant="info"
        >
          <p>
            이 워크스페이스에는 아직 소스가 없습니다. 소스 라이브러리에서 먼저 소스를 추가해 주세요.
          </p>
          <div className="alert-actions">
            <Button asChild className="ctl" size="sm" variant="secondary">
              <a href="#/sources">소스 라이브러리로 이동</a>
            </Button>
          </div>
        </Alert>
      );
    }
    return (
      <form
        className="composer-create"
        id="composer-create-form"
        noValidate
        onSubmit={handleCreate}
      >
        <Field className="form-field" id="composer-create-source" label="소스 선택">
          <Select disabled={busy} onValueChange={setSourceId} value={selectedSourceId}>
            <SelectTrigger className="ctl-input" id="composer-create-source">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {snapshot.sources.map((source) => (
                <SelectItem key={source.id} value={source.id}>
                  {sourceOptionLabel(source)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field className="form-field" id="composer-create-name" label="캠페인 이름 (선택)">
          <Input
            autoComplete="off"
            className="ctl-input"
            disabled={busy}
            maxLength={60}
            onChange={(event) => setCampaignName(event.target.value)}
            placeholder="비우면 소스 제목 사용"
            value={campaignName}
          />
        </Field>
        <Button
          className="ctl composer-create-button"
          disabled={busy || selectedSourceId.length === 0}
          size="sm"
          type="submit"
          variant="primary"
        >
          {snapshot.creating ? "만드는 중…" : "스토리보드 만들기"}
        </Button>
      </form>
    );
  }

  return (
    <section className="view" id="view-composer" aria-labelledby="composer-title">
      <header className="page-head">
        <div className="page-head-copy">
          <h1 className="page-title" id="composer-title" tabIndex={-1}>
            컴포저
          </h1>
          <p className="page-lead">
            소스에서 가치 제안과 네 장면 스토리보드를 만들고, 장면 스크립트·길이·캡션·채널별 카피와
            미리보기를 편집합니다.
          </p>
        </div>
      </header>

      {snapshot.loading ? (
        <div aria-busy="true" aria-live="polite" className="state-box" role="status">
          <Spinner label="스토리보드와 컴포저 상태를 불러오는 중" />
          <p>스토리보드와 컴포저 상태를 불러오는 중…</p>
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
        <>
          <section
            className="composer-section composer-toolbar"
            aria-labelledby="composer-toolbar-title"
          >
            <div className="composer-section-head">
              <h2 className="form-heading" id="composer-toolbar-title">
                새 스토리보드
              </h2>
            </div>
            {renderCreateForm()}
            {snapshot.draftProblem !== null && snapshot.activeDraft === null ? (
              <Alert
                className="alert-compact"
                role="alert"
                title={snapshot.draftProblem.title}
                variant="danger"
              >
                <p>{snapshot.draftProblem.detail}</p>
                {snapshot.draftProblem.issues.length > 0 ? (
                  <ul className="alert-issues">
                    {snapshot.draftProblem.issues.map((issue) => (
                      <li key={issue}>{issue}</li>
                    ))}
                  </ul>
                ) : null}
              </Alert>
            ) : null}
            {snapshot.drafts.length > 0 ? (
              <div className="draft-picker">
                <span className="draft-picker-label" id="composer-draft-picker-label">
                  저장된 초안
                </span>
                <RadioGroup
                  aria-labelledby="composer-draft-picker-label"
                  className="draft-list"
                  onValueChange={requestDraftSelection}
                  value={activeDraftId ?? ""}
                >
                  {snapshot.drafts.map((draft) => {
                    const active = activeDraftId === draft.id;
                    return (
                      <div className={`draft-option${active ? " is-selected" : ""}`} key={draft.id}>
                        <RadioGroupItem
                          className="choice-radio"
                          disabled={selectionBusy}
                          id={`composer-draft-${draft.id}`}
                          ref={(node) => {
                            if (node !== null) draftRadioRefs.current.set(draft.id, node);
                            else draftRadioRefs.current.delete(draft.id);
                          }}
                          value={draft.id}
                        />
                        <Label
                          className="draft-option-label"
                          htmlFor={`composer-draft-${draft.id}`}
                        >
                          <span className="draft-option-name">{draft.name}</span>
                          <span className="draft-option-meta">
                            r{draft.revision} · {draft.scenes.length}장면
                          </span>
                        </Label>
                      </div>
                    );
                  })}
                </RadioGroup>
              </div>
            ) : null}
            <AlertDialog
              onOpenChange={(open) => {
                if (!open) setPendingDraftId(null);
              }}
              open={pendingDraftId !== null}
            >
              <AlertDialogContent
                className="dialog-panel"
                onCloseAutoFocus={(event) => {
                  event.preventDefault();
                  if (draftSwitchTargetRef.current !== null) return;
                  focusDraftRadio(activeDraftId);
                }}
              >
                <AlertDialogTitle>저장되지 않은 변경이 있습니다.</AlertDialogTitle>
                <AlertDialogDescription>
                  다른 초안으로 전환하면 현재 편집 중인 캠페인 이름·장면·카피 변경이 사라집니다.
                  전환할까요?
                </AlertDialogDescription>
                <div className="dialog-actions">
                  <AlertDialogCancel className="ctl" type="button">
                    취소
                  </AlertDialogCancel>
                  <AlertDialogAction
                    className="ctl"
                    onClick={() => {
                      const target = pendingDraftId;
                      setPendingDraftId(null);
                      if (target !== null) commitDraftSwitch(target);
                    }}
                    type="button"
                  >
                    변경 버리고 전환
                  </AlertDialogAction>
                </div>
              </AlertDialogContent>
            </AlertDialog>
          </section>

          <Separator className="section-sep" />

          {snapshot.activeDraft === null || snapshot.draftForm === null ? (
            <EmptyState
              description={
                snapshot.sources.length === 0
                  ? "이 워크스페이스에 소스를 추가하면 컴포저에서 네 장면 스토리보드를 만들 수 있습니다."
                  : "위에서 소스를 선택해 새 스토리보드를 만들거나 저장된 초안을 선택하세요."
              }
              title="선택된 스토리보드가 없습니다"
            />
          ) : (
            renderActiveDraft(snapshot.activeDraft, snapshot.draftForm)
          )}
        </>
      )}
    </section>
  );
}
