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
  Spinner,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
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
import {
  ArrowDownIcon,
  ArrowUpIcon,
  BrandMonogram,
  CloseIcon,
  PlusIcon,
} from "../components/Icons.tsx";
import type { StudioClient } from "../sources/client.ts";
import {
  createComposerFlow,
  draftFormMatchesDraft,
  focusComposerTriggerOnClose,
  isComposerBusy,
  restoreComposerFocusIfUnclaimed,
  shouldConfirmDraftSwitch,
} from "./composer-flow.ts";

interface ComposerProps {
  readonly client: StudioClient;
  readonly workspaceId: WorkspaceId;
  /** True after "새 캠페인": open the create form, then report it handled. */
  readonly createRequested: boolean;
  readonly onCreateRequestHandled: () => void;
  readonly onDirtyChange: (dirty: boolean) => void;
}

type EditorTab = "scenes" | "copy" | "settings";

/** An action that would throw away unsaved edits, held until confirmed. */
type PendingDiscard =
  { readonly kind: "switch"; readonly draftId: string } | { readonly kind: "create" };

const SCENE_ROLE_LABELS: Record<StoryboardSceneRole, string> = {
  hook: "훅",
  problem: "문제",
  demo: "데모",
  cta: "행동",
};

const FORMAT_LABELS: Record<DeliveryFormat, string> = {
  "9:16": "세로",
  "16:9": "가로",
  "1:1": "정사각",
  "4:5": "피드",
};

const FORMAT_CLASSES: Record<DeliveryFormat, string> = {
  "9:16": "f-9x16",
  "16:9": "f-16x9",
  "1:1": "f-1x1",
  "4:5": "f-4x5",
};

const CHANNEL_LABELS: Record<StoryChannel, string> = {
  youtube: "YouTube",
  instagram: "Instagram",
  tiktok: "TikTok",
};

const SOURCE_KIND_LABELS = {
  webpage: "웹페이지",
  app: "앱",
  manual: "매뉴얼",
} as const;

function focusHeading(heading: HTMLElement | null): void {
  heading?.scrollIntoView({ block: "start" });
  heading?.focus({ preventScroll: true });
}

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
  const title = source.title ?? source.url ?? "제목 없는 소스";
  return `${title} · ${SOURCE_KIND_LABELS[source.kind]}`;
}

export function Composer({
  client,
  workspaceId,
  createRequested,
  onCreateRequestHandled,
  onDirtyChange,
}: ComposerProps) {
  const [flow] = useState(() => createComposerFlow(client, workspaceId));
  const snapshot = useSyncExternalStore(flow.subscribe, flow.getSnapshot);
  const [sourceId, setSourceId] = useState("");
  const [campaignName, setCampaignName] = useState("");
  const metaHeadingRef = useRef<HTMLHeadingElement>(null);
  const pendingMetaFocusRef = useRef(false);
  const previewHeadingRef = useRef<HTMLHeadingElement>(null);
  const reapplyTriggerRef = useRef<HTMLButtonElement>(null);
  const reapplyFocusPendingRef = useRef(false);
  const [pendingDiscard, setPendingDiscard] = useState<PendingDiscard | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editorTab, setEditorTab] = useState<EditorTab>("scenes");
  const checkedDraftRef = useRef<HTMLButtonElement>(null);
  const selection = snapshot.pendingSelection ?? snapshot.composerState;
  const activeDraftId = snapshot.activeDraft?.id ?? null;
  const checkedDraftId = selection?.activeDraftId ?? activeDraftId;
  const busy = isComposerBusy(snapshot);
  const dirty =
    snapshot.activeDraft !== null &&
    snapshot.draftForm !== null &&
    !draftFormMatchesDraft(snapshot.activeDraft, snapshot.draftForm);
  const showCreate = snapshot.sources.length > 0 && (createOpen || snapshot.drafts.length === 0);

  useEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    if (!createRequested) return;
    setCreateOpen(true);
    onCreateRequestHandled();
  }, [createRequested, onCreateRequestHandled]);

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
    if (!pendingMetaFocusRef.current || snapshot.creating) return;
    const heading = metaHeadingRef.current;
    if (heading === null) return;
    pendingMetaFocusRef.current = false;
    focusHeading(heading);
  });

  // A rejected write rolls the checked value back. Only follow that rollback
  // if focus is still on the rejected radio, never after the user has left.
  useEffect(() => {
    if (!snapshot.stateProblem) return;
    const focused = document.activeElement;
    if (!focused?.matches('#view-composer [role="radio"][aria-checked="false"]')) return;
    const checked = focused
      .closest('[role="radiogroup"]')
      ?.querySelector<HTMLButtonElement>('[role="radio"][aria-checked="true"]');
    if (!checked) return;
    checked.focus({ preventScroll: true });
    checked.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [snapshot.stateProblem]);

  // Keep each checked item in the tab order while the single write is in flight.
  function selectionDisabled(checked: boolean): boolean {
    return busy && !(snapshot.pendingSelection !== null && checked);
  }

  const selectedSourceId = snapshot.sources.some((source) => source.id === sourceId)
    ? sourceId
    : (snapshot.sources[0]?.id ?? "");

  function requestDraftSelection(draftId: string): void {
    if (isComposerBusy(flow.getSnapshot()) || draftId === activeDraftId) return;
    if (!snapshot.drafts.some((draft) => draft.id === draftId)) return;
    if (shouldConfirmDraftSwitch(snapshot.activeDraft, snapshot.draftForm, draftId)) {
      setPendingDiscard({ kind: "switch", draftId });
      return;
    }
    void flow.selectDraft(draftId);
  }

  async function createDraft(): Promise<void> {
    if (selectedSourceId.length === 0) return;
    pendingMetaFocusRef.current = true;
    const succeeded = await flow.createDraft(selectedSourceId, campaignName);
    if (!succeeded) {
      pendingMetaFocusRef.current = false;
      return;
    }
    setCampaignName("");
    setCreateOpen(false);
    setEditorTab("scenes");
  }

  function handleCreate(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (dirty) setPendingDiscard({ kind: "create" });
    else void createDraft();
  }

  function confirmDiscard(): void {
    const pending = pendingDiscard;
    setPendingDiscard(null);
    if (pending?.kind === "switch") void flow.selectDraft(pending.draftId);
    if (pending?.kind === "create") void createDraft();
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
    if (succeeded) focusHeading(metaHeadingRef.current);
  }

  async function handleReloadState(): Promise<void> {
    const succeeded = await flow.reloadStateAfterConflict();
    if (succeeded) focusHeading(previewHeadingRef.current);
  }

  function renderActiveDraft(draft: StoryboardDraft, form: StoryboardDraftInput) {
    const previewFormat: DeliveryFormat = selection?.previewFormat ?? "9:16";
    const previewChannel: StoryChannel = selection?.previewChannel ?? "youtube";
    const selectedRole: StoryboardSceneRole = selection?.selectedSceneRole ?? "hook";
    const selectedScene =
      form.scenes.find((scene) => scene.role === selectedRole) ?? form.scenes[0];
    if (selectedScene === undefined) return null;
    const channelCopy = form.channelCopies[previewChannel];
    const totalDuration = storyboardTotalDuration(form.scenes);
    const previewStyle = {
      "--bp-accent": draft.brandSnapshot.accent,
      "--bp-ink": draft.brandSnapshot.ink,
      "--bp-paper": draft.brandSnapshot.paper,
    } as CSSProperties;

    return (
      <div className="composer-layout">
        <form className="composer-editor" noValidate onSubmit={handleSaveDraft}>
          <div className="editor-bar">
            <div className="editor-bar-copy">
              <h2
                className="section-title"
                id="composer-meta-title"
                ref={metaHeadingRef}
                tabIndex={-1}
              >
                {form.name.trim() || "이름 없는 스토리보드"}
              </h2>
              <p className="meta-line">
                <span>{draft.sourceTitle}</span>
                <span>{SOURCE_KIND_LABELS[draft.sourceKind]}</span>
              </p>
            </div>
            <div className="editor-bar-actions">
              {draft.brandSnapshotStale ? <Badge variant="neutral">브랜드 변경됨</Badge> : null}
              {dirty ? <Badge variant="warning">저장되지 않은 변경</Badge> : null}
              <Button
                aria-controls="composer-preview-title"
                className="jump-link"
                onClick={() => focusHeading(previewHeadingRef.current)}
                size="sm"
                type="button"
                variant="ghost"
              >
                미리보기
                <ArrowDownIcon />
              </Button>
              <Button disabled={busy} size="sm" type="submit" variant="primary">
                {snapshot.savingDraft ? "저장 중…" : "저장"}
              </Button>
            </div>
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
            <p className="status-line" role="status">
              {snapshot.draftNotice}
            </p>
          ) : null}

          <Tabs
            className="editor-tabs"
            onValueChange={(value) => {
              if (value === "scenes" || value === "copy" || value === "settings") {
                setEditorTab(value);
              }
            }}
            value={editorTab}
          >
            <TabsList aria-label="스토리보드 편집">
              <TabsTrigger value="scenes">장면</TabsTrigger>
              <TabsTrigger value="copy">채널 카피</TabsTrigger>
              <TabsTrigger value="settings">설정</TabsTrigger>
            </TabsList>

            {/* Panels stay mounted so switching tabs never drops focus targets or field state. */}
            <TabsContent className="editor-panel" forceMount value="scenes">
              <p className="count-note">
                {form.scenes.length}개 장면 · 총 {formatTime(totalDuration)}
              </p>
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
                  const selected = selectedScene.role === scene.role;
                  return (
                    <article
                      className={`scene-item${selected ? " is-selected" : ""}`}
                      data-scene-role={scene.role}
                      key={scene.role}
                    >
                      <div className="scene-head">
                        <RadioGroupItem
                          aria-label={`${roleLabel} 장면 미리보기`}
                          className="scene-radio"
                          disabled={selectionDisabled(selected)}
                          id={`scene-preview-${scene.role}`}
                          value={scene.role}
                        />
                        <Label className="scene-label" htmlFor={`scene-preview-${scene.role}`}>
                          <span className="scene-role">
                            {index + 1}. {roleLabel}
                          </span>
                          {selected ? null : <span className="scene-summary">{scene.title}</span>}
                        </Label>
                        <span className="scene-time">{sceneTimeRange(form.scenes, index)}</span>
                        {selected ? (
                          <div className="scene-actions">
                            <IconButton
                              aria-label={`${roleLabel} 장면 위로 이동`}
                              disabled={busy || index === 0}
                              id={`scene-up-${scene.role}`}
                              onClick={() => flow.moveScene(scene.role, -1)}
                              size="sm"
                              type="button"
                              variant="ghost"
                            >
                              <ArrowUpIcon />
                            </IconButton>
                            <IconButton
                              aria-label={`${roleLabel} 장면 아래로 이동`}
                              disabled={busy || index === form.scenes.length - 1}
                              id={`scene-down-${scene.role}`}
                              onClick={() => flow.moveScene(scene.role, 1)}
                              size="sm"
                              type="button"
                              variant="ghost"
                            >
                              <ArrowDownIcon />
                            </IconButton>
                          </div>
                        ) : null}
                      </div>
                      {selected ? (
                        <div className="scene-fields">
                          <Field
                            className="form-field scene-field"
                            id={`scene-${scene.role}-title`}
                            label="제목"
                          >
                            <Input
                              autoComplete="off"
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
                            label="스크립트"
                          >
                            <Textarea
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
                            label="캡션"
                          >
                            <Textarea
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
                      ) : null}
                    </article>
                  );
                })}
              </RadioGroup>
            </TabsContent>

            <TabsContent className="editor-panel" forceMount value="copy">
              <div className="channel-copy-grid">
                {STORY_CHANNELS.map((channel) => (
                  <article className="copy-card" key={channel}>
                    <h3 className="copy-title">{CHANNEL_LABELS[channel]}</h3>
                    <Field className="form-field" id={`copy-${channel}-title`} label="제목">
                      <Input
                        autoComplete="off"
                        disabled={busy}
                        maxLength={60}
                        onChange={(event) =>
                          flow.updateChannelCopy(channel, { title: event.target.value })
                        }
                        value={form.channelCopies[channel].title}
                      />
                    </Field>
                    <Field className="form-field" id={`copy-${channel}-caption`} label="캡션">
                      <Textarea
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
            </TabsContent>

            <TabsContent className="editor-panel editor-settings" forceMount value="settings">
              <div className="composer-meta-fields">
                <Field className="form-field" id="composer-draft-name" label="캠페인 이름" required>
                  <Input
                    autoComplete="off"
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
                    <SelectTrigger className="ctl-select" id="composer-draft-tone">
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

              <div className="composer-brand-row" style={previewStyle}>
                <BrandMonogram name={draft.brandSnapshot.name} />
                <div className="composer-brand-copy">
                  <strong>{draft.brandSnapshot.name}</strong>
                  <span>
                    {draft.brandSnapshotStale
                      ? "브랜드 키트가 바뀌었습니다. 최신 내용을 적용할 수 있습니다."
                      : "최신 브랜드가 적용되어 있습니다."}
                  </span>
                </div>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      disabled={busy}
                      ref={reapplyTriggerRef}
                      size="sm"
                      type="button"
                      variant="secondary"
                    >
                      {snapshot.reapplyingBrand ? "적용 중…" : "최신 브랜드 적용"}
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
                    <AlertDialogTitle>최신 브랜드를 적용할까요?</AlertDialogTitle>
                    <AlertDialogDescription>
                      브랜드 키트의 이름과 색상을 이 스토리보드에 반영합니다. 장면과 채널 카피는
                      그대로 유지됩니다.
                    </AlertDialogDescription>
                    <div className="dialog-actions">
                      <AlertDialogCancel type="button">취소</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={() => {
                          void handleConfirmReapply();
                        }}
                        type="button"
                      >
                        적용
                      </AlertDialogAction>
                    </div>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
              <details className="fold">
                <summary>소스에서 뽑은 핵심 메시지 {draft.valuePropositions.length}개</summary>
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
              </details>
            </TabsContent>
          </Tabs>
        </form>

        <div className="composer-preview-col">
          <section
            className="composer-section composer-preview-panel"
            aria-labelledby="composer-preview-title"
          >
            <div className="preview-head">
              <h2
                className="section-title"
                id="composer-preview-title"
                ref={previewHeadingRef}
                tabIndex={-1}
              >
                미리보기
              </h2>
              <Button
                aria-controls="composer-meta-title"
                className="jump-link"
                onClick={() => focusHeading(metaHeadingRef.current)}
                size="sm"
                type="button"
                variant="ghost"
              >
                편집
                <ArrowUpIcon />
              </Button>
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
                      disabled={selectionDisabled(previewFormat === format)}
                      id={`composer-format-${format.replace(":", "-")}`}
                      value={format}
                    />
                    <Label
                      className="radio-choice-label"
                      htmlFor={`composer-format-${format.replace(":", "-")}`}
                    >
                      {format} <span className="choice-note">{FORMAT_LABELS[format]}</span>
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
                      disabled={selectionDisabled(previewChannel === channel)}
                      id={`composer-channel-${channel}`}
                      value={channel}
                    />
                    <Label className="radio-choice-label" htmlFor={`composer-channel-${channel}`}>
                      {CHANNEL_LABELS[channel]}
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
                      disabled={busy}
                      onClick={() => {
                        void handleReloadState();
                      }}
                      size="sm"
                      type="button"
                      variant="secondary"
                    >
                      {snapshot.stateReloading ? "불러오는 중…" : "최신 상태 불러오기"}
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

            <div className="composer-preview-canvas">
              <div
                aria-label={`${CHANNEL_LABELS[previewChannel]} ${previewFormat} 미리보기 · ${SCENE_ROLE_LABELS[selectedScene.role]} 장면`}
                className={`composer-preview-frame ${FORMAT_CLASSES[previewFormat]}`}
                role="img"
                style={previewStyle}
              >
                <div className="composer-preview-inner">
                  <div className="composer-preview-brand">
                    <BrandMonogram name={draft.brandSnapshot.name} />
                    <span className="composer-preview-brand-name">{draft.brandSnapshot.name}</span>
                    <span className="composer-preview-role">
                      {SCENE_ROLE_LABELS[selectedScene.role]}
                    </span>
                  </div>
                  <div className="composer-preview-mid">
                    <div className="composer-preview-headline">{channelCopy.title}</div>
                    <p className="composer-preview-script">{selectedScene.script}</p>
                  </div>
                  <div className="composer-preview-bottom">
                    {form.captionsEnabled ? (
                      <div className="composer-preview-caption">{selectedScene.caption}</div>
                    ) : null}
                    <p className="composer-preview-channel-caption">{channelCopy.caption}</p>
                  </div>
                </div>
              </div>
            </div>
            <p className="status-line" role="status">
              {snapshot.stateNotice}
            </p>
          </section>
        </div>
      </div>
    );
  }

  function renderCreateForm() {
    return (
      <form
        className="composer-create"
        id="composer-create-form"
        noValidate
        onSubmit={handleCreate}
      >
        <Field className="form-field" id="composer-create-source" label="소스">
          <Select disabled={busy} onValueChange={setSourceId} value={selectedSourceId}>
            <SelectTrigger className="ctl-select" id="composer-create-source">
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
            disabled={busy}
            maxLength={60}
            onChange={(event) => setCampaignName(event.target.value)}
            placeholder="비우면 소스 제목 사용"
            value={campaignName}
          />
        </Field>
        <Button
          className="composer-create-button"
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
            스토리보드
          </h1>
          <p className="page-lead">장면과 카피를 다듬고 바로 미리보세요.</p>
        </div>
        {snapshot.sources.length > 0 && snapshot.drafts.length > 0 ? (
          <Button
            aria-expanded={showCreate}
            onClick={() => setCreateOpen(!createOpen)}
            size="sm"
            type="button"
            variant="secondary"
          >
            {showCreate ? <CloseIcon /> : <PlusIcon />}
            {showCreate ? "닫기" : "새 스토리보드"}
          </Button>
        ) : null}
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
          {showCreate ? renderCreateForm() : null}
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
              <RadioGroup
                aria-label="저장된 스토리보드"
                className="draft-list"
                onValueChange={requestDraftSelection}
                value={checkedDraftId ?? ""}
              >
                {snapshot.drafts.map((draft) => {
                  const active = checkedDraftId === draft.id;
                  return (
                    <div className={`draft-option${active ? " is-selected" : ""}`} key={draft.id}>
                      <RadioGroupItem
                        className="choice-radio"
                        disabled={selectionDisabled(active)}
                        id={`composer-draft-${draft.id}`}
                        ref={active ? checkedDraftRef : null}
                        value={draft.id}
                      />
                      <Label className="draft-option-label" htmlFor={`composer-draft-${draft.id}`}>
                        {draft.name}
                      </Label>
                    </div>
                  );
                })}
              </RadioGroup>
            </div>
          ) : null}
          <AlertDialog
            onOpenChange={(open) => {
              if (!open) setPendingDiscard(null);
            }}
            open={pendingDiscard !== null}
          >
            <AlertDialogContent
              className="dialog-panel"
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                checkedDraftRef.current?.focus({ preventScroll: true });
              }}
            >
              <AlertDialogTitle>저장되지 않은 변경이 있습니다.</AlertDialogTitle>
              <AlertDialogDescription>
                계속하면 지금 편집 중인 이름·장면·카피 변경이 사라집니다.
              </AlertDialogDescription>
              <div className="dialog-actions">
                <AlertDialogCancel type="button">취소</AlertDialogCancel>
                <AlertDialogAction onClick={confirmDiscard} type="button">
                  {pendingDiscard?.kind === "create" ? "변경 버리고 만들기" : "변경 버리고 전환"}
                </AlertDialogAction>
              </div>
            </AlertDialogContent>
          </AlertDialog>

          {snapshot.activeDraft === null || snapshot.draftForm === null ? (
            snapshot.sources.length === 0 ? (
              <EmptyState
                action={
                  <Button asChild size="sm" variant="primary">
                    <a href="#/sources">소스 추가하기</a>
                  </Button>
                }
                description="제품 소개나 웹페이지 내용을 소스로 추가하면 네 장면 스토리보드를 만들어 드립니다."
                title="먼저 소스를 추가해 주세요"
              />
            ) : snapshot.drafts.length > 0 ? (
              <EmptyState
                description="위 목록에서 편집할 스토리보드를 선택하세요."
                title="선택된 스토리보드가 없습니다"
              />
            ) : null
          ) : (
            renderActiveDraft(snapshot.activeDraft, snapshot.draftForm)
          )}
        </>
      )}
    </section>
  );
}
