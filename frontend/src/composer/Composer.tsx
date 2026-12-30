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
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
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
import type { StudioClient } from "../sources/client.ts";
import { createComposerFlow } from "./composer-flow.ts";

interface ComposerProps {
  readonly client: StudioClient;
  readonly workspaceId: WorkspaceId;
  readonly workspaceName: string;
}

const SCENE_ROLE_LABELS: Record<StoryboardSceneRole, { readonly ko: string; readonly en: string }> =
  {
    hook: { ko: "훅", en: "HOOK" },
    problem: { ko: "문제", en: "PROBLEM" },
    demo: { ko: "데모", en: "DEMO" },
    cta: { ko: "행동", en: "CTA" },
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

function draftFormMatchesDraft(draft: StoryboardDraft, form: StoryboardDraftInput): boolean {
  const normalized: StoryboardDraftInput = {
    name: form.name.trim(),
    tone: form.tone,
    scenes: form.scenes.map((scene) => ({
      role: scene.role,
      title: scene.title.trim(),
      script: scene.script.trim(),
      caption: scene.caption.trim(),
      durationSeconds: scene.durationSeconds,
    })),
    channelCopies: {
      youtube: {
        title: form.channelCopies.youtube.title.trim(),
        caption: form.channelCopies.youtube.caption.trim(),
      },
      instagram: {
        title: form.channelCopies.instagram.title.trim(),
        caption: form.channelCopies.instagram.caption.trim(),
      },
      tiktok: {
        title: form.channelCopies.tiktok.title.trim(),
        caption: form.channelCopies.tiktok.caption.trim(),
      },
    },
    captionsEnabled: form.captionsEnabled,
  };
  const saved: StoryboardDraftInput = {
    name: draft.name,
    tone: draft.tone,
    scenes: draft.scenes,
    channelCopies: draft.channelCopies,
    captionsEnabled: draft.captionsEnabled,
  };
  return JSON.stringify(normalized) === JSON.stringify(saved);
}

export function Composer({ client, workspaceId, workspaceName }: ComposerProps) {
  const [flow] = useState(() => createComposerFlow(client, workspaceId));
  const snapshot = useSyncExternalStore(flow.subscribe, flow.getSnapshot);
  const [sourceId, setSourceId] = useState("");
  const [campaignName, setCampaignName] = useState("");
  const metaHeadingRef = useRef<HTMLHeadingElement>(null);
  const previewHeadingRef = useRef<HTMLHeadingElement>(null);
  const reapplyTriggerRef = useRef<HTMLButtonElement>(null);
  const reapplyFocusPendingRef = useRef(false);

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
    const trigger = reapplyTriggerRef.current;
    if (trigger === null || trigger.disabled) return;
    const active = document.activeElement;
    if (active === null || active === document.body || active === document.documentElement) {
      trigger.focus({ preventScroll: false });
      trigger.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  });

  const busy =
    snapshot.loading ||
    snapshot.creating ||
    snapshot.savingDraft ||
    snapshot.reapplyingBrand ||
    snapshot.savingState ||
    snapshot.draftReloading ||
    snapshot.stateReloading ||
    snapshot.loadProblem !== null;
  const selectedSourceId = snapshot.sources.some((source) => source.id === sourceId)
    ? sourceId
    : (snapshot.sources[0]?.id ?? "");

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
          <section className="panel composer-meta-panel" aria-labelledby="composer-meta-title">
            <div className="panel-head">
              <div>
                <span className="panel-kicker">02 · STORYBOARD DRAFT</span>
                <h2
                  className="panel-title"
                  id="composer-meta-title"
                  ref={metaHeadingRef}
                  tabIndex={-1}
                >
                  스토리보드 설정
                </h2>
              </div>
              <div className="config-head-badges">
                {brandDirty ? <Badge variant="warning">저장되지 않은 변경</Badge> : null}
                <Badge variant="neutral">r{draft.revision}</Badge>
              </div>
            </div>

            <div className="composer-source-snapshot">
              <span className="panel-kicker">SOURCE SNAPSHOT</span>
              <strong>{draft.sourceTitle}</strong>
              <span>
                {SOURCE_KIND_LABELS[draft.sourceKind]} · 소스 ID {draft.sourceId}
              </span>
            </div>

            <div className="composer-meta-fields">
              <Field id="composer-draft-name" label="캠페인 이름" required>
                <Input
                  autoComplete="off"
                  disabled={busy}
                  maxLength={60}
                  onChange={(event) => flow.updateDraftName(event.target.value)}
                  value={form.name}
                />
              </Field>
              <Field id="composer-draft-tone" label="브랜드 톤">
                <Select
                  disabled={busy}
                  onValueChange={(value) => {
                    if (isBrandTone(value)) flow.updateDraftTone(value);
                  }}
                  value={form.tone}
                >
                  <SelectTrigger id="composer-draft-tone">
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

            <div className="composer-snapshot-row">
              <span aria-hidden="true" className="composer-snapshot-mark" style={previewStyle}>
                <span className="csm-accent" />
                <span className="csm-ink" />
              </span>
              <div className="composer-snapshot-copy">
                <strong>{draft.brandSnapshot.name}</strong>
                <span>
                  브랜드 스냅샷 r{draft.brandSnapshot.brandRevision} · {draft.brandSnapshot.preset}
                </span>
              </div>
              <span aria-hidden="true" className="composer-swatch-row">
                {[
                  ["액센트", draft.brandSnapshot.accent],
                  ["잉크", draft.brandSnapshot.ink],
                  ["페이퍼", draft.brandSnapshot.paper],
                ].map(([label, color]) => (
                  <span
                    className="composer-swatch"
                    key={label}
                    style={{ background: color }}
                    title={`${label} ${color}`}
                  />
                ))}
              </span>
            </div>

            {draft.brandSnapshotStale ? (
              <Alert
                className="source-alert"
                role="status"
                title="브랜드 키트가 변경되었습니다."
                variant="warning"
              >
                <p>
                  현재 스냅샷은 브랜드 r{draft.brandSnapshot.brandRevision} 기준입니다. 장면과
                  카피를 유지한 채 최신 브랜드로 반영하려면 명시적으로 재적용해 주세요.
                </p>
              </Alert>
            ) : (
              <Alert className="source-alert" role="status" variant="neutral">
                브랜드 스냅샷 r{draft.brandSnapshot.brandRevision} · 최신 브랜드와 일치
              </Alert>
            )}

            <div className="composer-captions-row">
              <Checkbox
                checked={form.captionsEnabled}
                disabled={busy}
                id="composer-captions-enabled"
                onCheckedChange={(checked) => flow.updateCaptionsEnabled(checked === true)}
              />
              <Label htmlFor="composer-captions-enabled">미리보기에서 장면 캡션 표시</Label>
            </div>

            {snapshot.draftProblem !== null ? (
              <Alert
                className="source-alert"
                role="alert"
                title={snapshot.draftProblem.title}
                variant={snapshot.draftProblem.code === "conflict" ? "warning" : "danger"}
              >
                <p>{snapshot.draftProblem.detail}</p>
                {snapshot.draftProblem.issues.length > 0 ? (
                  <ul className="source-issues">
                    {snapshot.draftProblem.issues.map((issue) => (
                      <li key={issue}>{issue}</li>
                    ))}
                  </ul>
                ) : null}
                {snapshot.draftProblem.code === "conflict" ? (
                  <div className="source-alert-actions">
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
                className="source-alert"
                role="alert"
                title={snapshot.draftReloadProblem.title}
                variant="danger"
              >
                <p>{snapshot.draftReloadProblem.detail}</p>
              </Alert>
            ) : null}

            {snapshot.draftNotice !== null ? (
              <Alert className="source-alert" role="status" variant="success">
                {snapshot.draftNotice}
              </Alert>
            ) : null}

            <div className="composer-draft-actions">
              <Button disabled={busy} size="sm" type="submit" variant="primary">
                {snapshot.savingDraft ? "저장 중…" : "스토리보드 저장"}
              </Button>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    disabled={busy}
                    ref={reapplyTriggerRef}
                    size="sm"
                    type="button"
                    variant="secondary"
                  >
                    {snapshot.reapplyingBrand ? "재적용 중…" : "브랜드 스냅샷 재적용"}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent className="job-dialog">
                  <AlertDialogTitle>브랜드 스냅샷을 최신 브랜드로 재적용할까요?</AlertDialogTitle>
                  <AlertDialogDescription>
                    현재 초안의 브랜드 스냅샷은 r{draft.brandSnapshot.brandRevision}입니다. 최신
                    워크스페이스 브랜드 키트로 스냅샷을 갱신하며 장면과 채널 카피는 유지됩니다.
                  </AlertDialogDescription>
                  <div className="dialog-actions">
                    <AlertDialogCancel type="button">취소</AlertDialogCancel>
                    <AlertDialogAction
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
            <p className="source-form-note">
              저장할 때마다 초안 revision이 증가합니다. 다른 세션에서 같은 워크스페이스의 초안을
              먼저 수정한 경우 최신 스토리보드를 불러온 뒤 다시 저장해야 합니다.
            </p>
          </section>

          <section className="panel composer-values-panel" aria-labelledby="composer-values-title">
            <div className="panel-head">
              <div>
                <span className="panel-kicker">VALUE PROPOSITIONS</span>
                <h2 className="panel-title" id="composer-values-title">
                  추출된 가치 제안
                </h2>
              </div>
              <Badge variant="neutral">소스에서 추출 · {draft.valuePropositions.length}개</Badge>
            </div>
            <ol className="composer-value-list">
              {draft.valuePropositions.map((prop, index) => (
                <li className="composer-value-item" key={`${prop.title}-${prop.body}`}>
                  <span className="composer-value-no">{String(index + 1).padStart(2, "0")}</span>
                  <div>
                    <strong>{prop.title}</strong>
                    <p>{prop.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          <section className="panel composer-scenes-panel" aria-labelledby="composer-scenes-title">
            <div className="panel-head">
              <div>
                <span className="panel-kicker">SCENE BOARD · 4 SCENES</span>
                <h2 className="panel-title" id="composer-scenes-title">
                  장면 스토리보드
                </h2>
              </div>
              <Badge variant="neutral">
                총 {formatTime(totalDuration)} · {form.scenes.length}장면
              </Badge>
            </div>
            <div className="composer-scene-list">
              {form.scenes.map((scene, index) => {
                const roleLabels = SCENE_ROLE_LABELS[scene.role];
                return (
                  <article
                    className={`composer-scene-card${selectedScene.role === scene.role ? " is-selected" : ""}`}
                    data-scene-role={scene.role}
                    key={scene.role}
                  >
                    <div className="composer-scene-head">
                      <div className="composer-scene-title-group">
                        <span className="composer-scene-code">
                          SCENE {String(index + 1).padStart(2, "0")}
                        </span>
                        <span className="composer-scene-role">
                          {roleLabels.ko} · {roleLabels.en}
                        </span>
                        <span className="composer-scene-time">
                          {sceneTimeRange(form.scenes, index)}
                        </span>
                      </div>
                      <div className="composer-scene-actions">
                        <Button
                          aria-pressed={selectedScene.role === scene.role}
                          disabled={busy}
                          id={`scene-preview-${scene.role}`}
                          onClick={() => {
                            void flow.selectSceneRole(scene.role);
                          }}
                          size="sm"
                          type="button"
                          variant="secondary"
                        >
                          {selectedScene.role === scene.role ? "미리보기 중" : "미리보기"}
                        </Button>
                        <Button
                          aria-label={`${roleLabels.ko} 장면 위로 이동`}
                          disabled={busy || index === 0}
                          id={`scene-up-${scene.role}`}
                          onClick={() => flow.moveScene(scene.role, -1)}
                          size="sm"
                          type="button"
                          variant="secondary"
                        >
                          ↑
                        </Button>
                        <Button
                          aria-label={`${roleLabels.ko} 장면 아래로 이동`}
                          disabled={busy || index === form.scenes.length - 1}
                          id={`scene-down-${scene.role}`}
                          onClick={() => flow.moveScene(scene.role, 1)}
                          size="sm"
                          type="button"
                          variant="secondary"
                        >
                          ↓
                        </Button>
                      </div>
                    </div>
                    <div className="composer-scene-fields">
                      <Field id={`scene-${scene.role}-title`} label="장면 제목">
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
                      <Field id={`scene-${scene.role}-duration`} label="길이(초)">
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
                      <Field id={`scene-${scene.role}-script`} label="장면 스크립트">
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
                      <Field id={`scene-${scene.role}-caption`} label="장면 캡션">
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
                  </article>
                );
              })}
            </div>
          </section>

          <section
            className="panel composer-channel-copy-panel"
            aria-labelledby="composer-channel-copy-title"
          >
            <div className="panel-head">
              <div>
                <span className="panel-kicker">CHANNEL COPY</span>
                <h2 className="panel-title" id="composer-channel-copy-title">
                  채널별 카피
                </h2>
              </div>
              <Badge variant="neutral">3개 채널</Badge>
            </div>
            <div className="composer-channel-copy-grid">
              {STORY_CHANNELS.map((channel) => (
                <article className="composer-copy-card" key={channel}>
                  <h3 className="composer-copy-title">{CHANNEL_LABELS[channel].label}</h3>
                  <Field id={`copy-${channel}-title`} label="채널 제목">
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
                  <Field id={`copy-${channel}-caption`} label="채널 캡션">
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
          </section>
        </form>

        <div className="composer-preview-col">
          <section
            className="panel composer-preview-panel"
            aria-labelledby="composer-preview-title"
          >
            <div className="panel-head">
              <div>
                <span className="panel-kicker">LIVE CHANNEL PREVIEW</span>
                <h2
                  className="panel-title"
                  id="composer-preview-title"
                  ref={previewHeadingRef}
                  tabIndex={-1}
                >
                  실시간 미리보기
                </h2>
              </div>
              <Badge variant="neutral">{FORMAT_LABELS[previewFormat]}</Badge>
            </div>

            <fieldset aria-label="미리보기 비율" className="composer-format-tabs">
              {DELIVERY_FORMATS.map((format) => (
                <Button
                  aria-pressed={previewFormat === format}
                  disabled={busy}
                  id={`composer-format-${format.replace(":", "-")}`}
                  key={format}
                  onClick={() => {
                    void flow.selectPreviewFormat(format);
                  }}
                  size="sm"
                  type="button"
                  variant="secondary"
                >
                  {FORMAT_LABELS[format]}
                </Button>
              ))}
            </fieldset>

            <fieldset aria-label="채널 미리보기 선택" className="composer-channel-tabs">
              {STORY_CHANNELS.map((channel) => (
                <Button
                  aria-pressed={previewChannel === channel}
                  disabled={busy}
                  id={`composer-channel-${channel}`}
                  key={channel}
                  onClick={() => {
                    void flow.selectPreviewChannel(channel);
                  }}
                  size="sm"
                  type="button"
                  variant="secondary"
                >
                  {CHANNEL_LABELS[channel].label}
                </Button>
              ))}
            </fieldset>

            {snapshot.stateProblem !== null ? (
              <Alert
                className="source-alert"
                role="alert"
                title={snapshot.stateProblem.title}
                variant={snapshot.stateProblem.code === "conflict" ? "warning" : "danger"}
              >
                <p>{snapshot.stateProblem.detail}</p>
                {snapshot.stateProblem.issues.length > 0 ? (
                  <ul className="source-issues">
                    {snapshot.stateProblem.issues.map((issue) => (
                      <li key={issue}>{issue}</li>
                    ))}
                  </ul>
                ) : null}
                {snapshot.stateProblem.code === "conflict" ? (
                  <div className="source-alert-actions">
                    <Button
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
                className="source-alert"
                role="alert"
                title={snapshot.stateReloadProblem.title}
                variant="danger"
              >
                <p>{snapshot.stateReloadProblem.detail}</p>
              </Alert>
            ) : null}

            {snapshot.stateNotice !== null ? (
              <Alert className="source-alert" role="status" variant="success">
                {snapshot.stateNotice}
              </Alert>
            ) : null}

            <div className="composer-preview-canvas">
              <div
                aria-label={`${CHANNEL_LABELS[previewChannel].label} ${previewFormat} 미리보기 · ${SCENE_ROLE_LABELS[selectedScene.role].ko} 장면`}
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
                        {SCENE_ROLE_LABELS[selectedScene.role].ko} ·{" "}
                        {SCENE_ROLE_LABELS[selectedScene.role].en}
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
              오프라인 텍스트 미리보기입니다. 음성, 영상 렌더링, 결제, 외부 전송은 발생하지
              않습니다.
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
          className="source-alert"
          role="status"
          title="저장된 소스가 없습니다."
          variant="info"
        >
          <p>
            이 워크스페이스에는 아직 소스가 없습니다. 소스 라이브러리에서 먼저 소스를 추가해 주세요.
          </p>
          <div className="source-alert-actions">
            <Button asChild size="sm" variant="secondary">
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
        <Field id="composer-create-source" label="소스 선택">
          <Select disabled={busy} onValueChange={setSourceId} value={selectedSourceId}>
            <SelectTrigger id="composer-create-source">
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
        <Field id="composer-create-name" label="캠페인 이름 (선택)">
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
          <div className="eyebrow">
            <span className="eyebrow-num">02</span>
            <span>Composer / Promo Studio</span>
          </div>
          <h1 className="page-title" id="composer-title" tabIndex={-1}>
            컴포저
          </h1>
          <p className="page-lead">
            소스에서 가치 제안과 네 장면 스토리보드를 만들고, 후킹·문제·데모·행동 스크립트와
            길이·캡션·채널별 카피·미리보기를 편집합니다. 모든 생성과 미리보기는 오프라인입니다.
          </p>
        </div>
        <div className="page-head-aside">
          <Badge className="badge-demo" variant="neutral">
            {workspaceName} ·{" "}
            {snapshot.activeDraft === null ? "LOCAL" : `r${snapshot.activeDraft.revision}`}
          </Badge>
        </div>
      </header>

      {snapshot.loading ? (
        <div aria-busy="true" aria-live="polite" className="panel config-state" role="status">
          <Spinner label="스토리보드와 컴포저 상태를 불러오는 중" />
          <p>스토리보드와 컴포저 상태를 불러오는 중…</p>
        </div>
      ) : snapshot.loadProblem !== null ? (
        <div className="panel config-state">
          <Alert role="alert" title={snapshot.loadProblem.title} variant="danger">
            <p>{snapshot.loadProblem.detail}</p>
            <div className="source-alert-actions">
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
        </div>
      ) : (
        <>
          <section className="panel composer-toolbar" aria-labelledby="composer-toolbar-title">
            <div className="panel-head">
              <div>
                <span className="panel-kicker">01 · SOURCE TO STORYBOARD</span>
                <h2 className="panel-title" id="composer-toolbar-title">
                  새 스토리보드
                </h2>
              </div>
              <Badge variant="neutral">{snapshot.drafts.length}개 초안</Badge>
            </div>
            {renderCreateForm()}
            {snapshot.draftProblem !== null && snapshot.activeDraft === null ? (
              <Alert
                className="source-alert"
                role="alert"
                title={snapshot.draftProblem.title}
                variant="danger"
              >
                <p>{snapshot.draftProblem.detail}</p>
                {snapshot.draftProblem.issues.length > 0 ? (
                  <ul className="source-issues">
                    {snapshot.draftProblem.issues.map((issue) => (
                      <li key={issue}>{issue}</li>
                    ))}
                  </ul>
                ) : null}
              </Alert>
            ) : null}
            {snapshot.drafts.length > 0 ? (
              <div className="composer-draft-picker">
                <span className="composer-draft-picker-label">저장된 초안</span>
                <fieldset aria-label="저장된 스토리보드 초안" className="composer-draft-list">
                  {snapshot.drafts.map((draft) => {
                    const active = snapshot.activeDraft?.id === draft.id;
                    return (
                      <Button
                        aria-pressed={active}
                        disabled={busy}
                        key={draft.id}
                        onClick={() => {
                          void flow.selectDraft(draft.id);
                        }}
                        size="sm"
                        type="button"
                        variant="secondary"
                      >
                        <span className="composer-draft-option-name">{draft.name}</span>
                        <span className="composer-draft-option-meta">
                          r{draft.revision} · {draft.scenes.length}장면
                        </span>
                      </Button>
                    );
                  })}
                </fieldset>
              </div>
            ) : null}
          </section>

          {snapshot.activeDraft === null || snapshot.draftForm === null ? (
            <div className="panel composer-empty-panel">
              <EmptyState
                description={
                  snapshot.sources.length === 0
                    ? "이 워크스페이스에 소스를 추가하면 컴포저에서 네 장면 스토리보드를 만들 수 있습니다."
                    : "위에서 소스를 선택해 새 스토리보드를 만들거나 저장된 초안을 선택하세요."
                }
                icon={
                  <span aria-hidden="true" className="offline-mark">
                    02
                  </span>
                }
                title="선택된 스토리보드가 없습니다"
              />
            </div>
          ) : (
            renderActiveDraft(snapshot.activeDraft, snapshot.draftForm)
          )}
        </>
      )}
    </section>
  );
}
