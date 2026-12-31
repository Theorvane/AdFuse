import {
  Alert,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
  Button,
  EmptyState,
  IconButton,
  Label,
  RadioGroup,
  RadioGroupItem,
  Separator,
  Slider,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@theorvane/design-system";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type {
  DeliveryFormat,
  StoryboardSceneRole,
  StoryChannel,
  VideoArtifact,
  VideoRenderJob,
  WorkspaceId,
} from "../../../src/studio.ts";
import { ArrowDownIcon, ArrowUpIcon } from "../components/Icons.tsx";
import type { StudioClient } from "../sources/client.ts";
import {
  createVideoStudioFlow,
  focusVideoTriggerOnClose,
  restoreVideoFocusIfUnclaimed,
} from "./video-flow.ts";
import {
  blobToBase64,
  canvasToPngBlob,
  detectMediaRecorderSupport,
  drawTimelineFrame,
  recordTimelineVideo,
  renderFallbackContactSheet,
  type VideoRenderSnapshot,
} from "./video-render.ts";
import {
  formatVideoTime,
  sceneAtTime,
  sceneStartForRole,
  videoFormatDimensions,
} from "./video-timeline.ts";

interface VideoStudioProps {
  readonly client: StudioClient;
  readonly workspaceId: WorkspaceId;
  readonly workspaceName: string;
}

const FORMAT_LABELS: Record<DeliveryFormat, string> = {
  "9:16": "9:16 · 세로",
  "16:9": "16:9 · 가로",
  "1:1": "1:1 · 정사각",
  "4:5": "4:5 · 피드",
};

const FORMAT_CLASSES: Record<DeliveryFormat, string> = {
  "9:16": "vf-9x16",
  "16:9": "vf-16x9",
  "1:1": "vf-1x1",
  "4:5": "vf-4x5",
};

const CHANNEL_LABELS: Record<StoryChannel, string> = {
  youtube: "YouTube",
  instagram: "Instagram",
  tiktok: "TikTok",
};

const SCENE_ROLE_LABELS: Record<StoryboardSceneRole, string> = {
  hook: "훅",
  problem: "문제",
  demo: "데모",
  cta: "행동",
};

const JOB_STATUS_LABELS: Record<VideoRenderJob["status"], string> = {
  ready: "준비됨",
  preview: "프리뷰 저장됨",
  exported: "영상 내보내기 완료",
  fallback: "대체 PNG 저장됨",
};

const ARTIFACT_KIND_LABELS: Record<VideoArtifact["kind"], string> = {
  "preview-frame": "프리뷰 프레임",
  "video-export": "영상 내보내기",
  "fallback-image": "대체 PNG",
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatArtifactTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function VideoStudio({ client, workspaceId }: VideoStudioProps) {
  const [flow] = useState(() => createVideoStudioFlow(client, workspaceId));
  const snapshot = useSyncExternalStore(flow.subscribe, flow.getSnapshot);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageHeadingRef = useRef<HTMLHeadingElement>(null);
  const jobTriggerRef = useRef<HTMLButtonElement>(null);
  const jobFocusPendingRef = useRef(false);
  const [playhead, setPlayhead] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [capturingFrame, setCapturingFrame] = useState(false);
  const [exportStage, setExportStage] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewArtifact, setPreviewArtifact] = useState<{
    readonly artifact: VideoArtifact;
    readonly url: string;
  } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  useEffect(() => {
    flow.activate();
    void flow.load();
    return () => {
      flow.dispose();
    };
  }, [flow]);

  useEffect(() => {
    if (!jobFocusPendingRef.current || snapshot.creatingJob) return;
    jobFocusPendingRef.current = false;
    restoreVideoFocusIfUnclaimed(
      document.activeElement,
      document.body,
      document.documentElement,
      jobTriggerRef.current,
    );
  });

  useEffect(() => {
    if (previewArtifact === null) return;
    return () => URL.revokeObjectURL(previewArtifact.url);
  }, [previewArtifact]);

  const busy =
    snapshot.loading ||
    snapshot.pendingSelection !== null ||
    snapshot.creatingJob ||
    snapshot.savingArtifact ||
    capturingFrame ||
    snapshot.reloading ||
    snapshot.loadProblem !== null;
  const currentInput =
    snapshot.videoState === null
      ? null
      : {
          activeDraftId: snapshot.activeDraft?.id ?? snapshot.videoState.activeDraftId,
          activeJobId: snapshot.activeJob?.id ?? snapshot.videoState.activeJobId,
          previewFormat: snapshot.videoState.previewFormat,
          previewChannel: snapshot.videoState.previewChannel,
          selectedSceneRole: snapshot.videoState.selectedSceneRole,
        };
  const selection = snapshot.pendingSelection ?? currentInput;
  const checkedDraftId = selection?.activeDraftId ?? snapshot.activeDraft?.id ?? null;
  const checkedJobId = selection?.activeJobId ?? snapshot.activeJob?.id ?? null;
  const checkedFormat: DeliveryFormat = selection?.previewFormat ?? "9:16";
  const checkedChannel: StoryChannel = selection?.previewChannel ?? "youtube";
  const checkedRole: StoryboardSceneRole = selection?.selectedSceneRole ?? "hook";
  const displayDraft =
    checkedDraftId === null
      ? snapshot.activeDraft
      : (snapshot.drafts.find((draft) => draft.id === checkedDraftId) ?? null);
  const displayJob =
    checkedJobId === null || displayDraft === null
      ? null
      : (snapshot.jobs.find((job) => job.id === checkedJobId && job.draftId === displayDraft.id) ??
        null);
  const displayFormat: DeliveryFormat = displayJob === null ? checkedFormat : displayJob.format;
  const displayChannel: StoryChannel = displayJob === null ? checkedChannel : displayJob.channel;
  const renderSnapshot: VideoRenderSnapshot | null =
    displayJob === null ? displayDraft : displayJob.snapshot;
  const displayScenes = renderSnapshot?.scenes ?? [];
  const totalDuration = displayScenes.reduce((sum, scene) => sum + scene.durationSeconds, 0);
  const safePlayhead = Math.min(Math.max(playhead, 0), totalDuration);
  const currentPosition = sceneAtTime(displayScenes, safePlayhead);
  const currentScene = currentPosition?.scene ?? null;
  const displayDraftJobs =
    displayDraft === null ? [] : snapshot.jobs.filter((job) => job.draftId === displayDraft.id);
  const recorderSupport = detectMediaRecorderSupport();
  const exportDisabled = busy || displayJob === null || exporting || snapshot.savingArtifact;
  const sceneStarts: number[] = [];
  let cumulativeStart = 0;
  for (const scene of displayScenes) {
    sceneStarts.push(cumulativeStart);
    cumulativeStart += scene.durationSeconds;
  }

  const timelineIdentity = `${displayJob?.id ?? ""}:${displayJob?.draftRevision ?? 0}:${displayDraft?.id ?? ""}:${displayDraft?.revision ?? 0}`;
  const selectedSceneStart = sceneStartForRole(displayScenes, checkedRole);

  useEffect(() => {
    if (timelineIdentity.length === 0) return;
    setPlayhead(selectedSceneStart ?? 0);
    setPlaying(false);
    setExportError(null);
  }, [timelineIdentity, selectedSceneStart]);

  // A rejected selection rolls the checked radio back. Only follow that rollback
  // while focus is still on the rejected radio; once the user tabs away, leave
  // focus and scroll alone.
  useEffect(() => {
    if (!snapshot.stateProblem) return;
    const focused = document.activeElement;
    if (!focused?.matches('#view-video [role="radio"][aria-checked="false"]')) return;
    const checked = focused
      .closest('[role="radiogroup"]')
      ?.querySelector<HTMLButtonElement>('[role="radio"][aria-checked="true"]');
    if (!checked) return;
    checked.focus({ preventScroll: true });
    checked.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [snapshot.stateProblem]);

  function selectionDisabled(checked: boolean): boolean {
    return busy && !(snapshot.pendingSelection !== null && checked);
  }

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null || renderSnapshot === null) return;
    const dimensions = videoFormatDimensions(displayFormat);
    if (canvas.width !== dimensions.width) canvas.width = dimensions.width;
    if (canvas.height !== dimensions.height) canvas.height = dimensions.height;
    const ctx = canvas.getContext("2d");
    if (ctx === null) return;
    drawTimelineFrame(
      ctx,
      dimensions.width,
      dimensions.height,
      renderSnapshot,
      safePlayhead,
      displayFormat,
      displayChannel,
    );
  }, [renderSnapshot, displayFormat, displayChannel, safePlayhead]);

  useEffect(() => {
    if (!playing || totalDuration <= 0) return;
    let animationFrame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const delta = Math.min((now - last) / 1000, 0.25);
      last = now;
      setPlayhead((previous) => Math.min(previous + delta, totalDuration));
      animationFrame = requestAnimationFrame(tick);
    };
    animationFrame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animationFrame);
  }, [playing, totalDuration]);

  useEffect(() => {
    if (playing && playhead >= totalDuration && totalDuration > 0) setPlaying(false);
  }, [playing, playhead, totalDuration]);

  function jumpToSection(id: string): void {
    const heading = document.getElementById(id);
    if (heading === null) return;
    heading.scrollIntoView({ block: "start" });
    heading.focus({ preventScroll: true });
  }

  async function handleCreateJob(): Promise<void> {
    jobFocusPendingRef.current = true;
    const succeeded = await flow.createJob();
    if (succeeded) {
      setPlayhead(0);
      setPlaying(false);
      setExportError(null);
    }
  }

  async function handleReloadConflict(): Promise<void> {
    const succeeded = await flow.reloadAfterConflict();
    if (succeeded) {
      stageHeadingRef.current?.scrollIntoView({ block: "start" });
      stageHeadingRef.current?.focus({ preventScroll: true });
    }
  }

  async function handleSelectScene(role: StoryboardSceneRole): Promise<void> {
    setPlaying(false);
    const start = sceneStartForRole(displayScenes, role);
    if (start !== null) setPlayhead(start);
    await flow.selectSceneRole(role);
  }

  async function handleSavePreviewFrame(): Promise<void> {
    const originatingJob = snapshot.activeJob;
    const canvas = canvasRef.current;
    if (originatingJob === null || canvas === null || exporting || capturingFrame) return;
    if (!flow.beginExport()) {
      if (!flow.getSnapshot().exporting) {
        setExportError(
          "다른 작업이 진행 중이라 프레임을 저장할 수 없습니다. 완료된 뒤 다시 시도해 주세요.",
        );
      }
      return;
    }
    setPlaying(false);
    setExportError(null);
    setCapturingFrame(true);
    try {
      const blob = await canvasToPngBlob(canvas);
      const base64 = await blobToBase64(blob);
      const offsetMs = Math.round(safePlayhead * 1000);
      const filename = `preview-${originatingJob.id.slice(4, 12)}-${offsetMs}.png`;
      const saved = await flow.saveArtifact(originatingJob, {
        kind: "preview-frame",
        filename,
        mimeType: "image/png",
        bytesBase64: base64,
      });
      if (!saved && flow.getSnapshot().artifactProblem === null) {
        setExportError("완료된 프레임을 저장하지 못했습니다. 다시 시도해 주세요.");
      }
    } catch (error) {
      setExportError(
        error instanceof Error ? error.message : "프리뷰 프레임을 저장하지 못했습니다.",
      );
    } finally {
      setCapturingFrame(false);
      flow.endExport();
    }
  }

  async function handleExportFallback(): Promise<void> {
    const originatingJob = snapshot.activeJob;
    if (originatingJob === null || exporting) return;
    if (!flow.beginExport()) {
      if (!flow.getSnapshot().exporting) {
        setExportError(
          "다른 작업이 진행 중이라 대체 PNG를 내보낼 수 없습니다. 완료된 뒤 다시 시도해 주세요.",
        );
      }
      return;
    }
    setPlaying(false);
    setExportError(null);
    setExporting(true);
    setExportStage("대체 PNG 생성 중…");
    try {
      const blob = await renderFallbackContactSheet(
        originatingJob.snapshot,
        originatingJob.format,
        originatingJob.channel,
      );
      const base64 = await blobToBase64(blob);
      const filename = `fallback-${originatingJob.id.slice(4, 12)}.png`;
      const saved = await flow.saveArtifact(originatingJob, {
        kind: "fallback-image",
        filename,
        mimeType: "image/png",
        bytesBase64: base64,
      });
      if (!saved && flow.getSnapshot().artifactProblem === null) {
        setExportError("완료된 대체 PNG를 저장하지 못했습니다. 다시 내보내 주세요.");
      }
    } catch (error) {
      setExportError(error instanceof Error ? error.message : "대체 PNG를 저장하지 못했습니다.");
    } finally {
      setExporting(false);
      setExportStage(null);
      flow.endExport();
    }
  }

  async function handleExportVideo(): Promise<void> {
    const originatingJob = snapshot.activeJob;
    if (originatingJob === null || exporting) return;
    setExportError(null);
    if (!recorderSupport.supported) {
      await handleExportFallback();
      return;
    }
    if (!flow.beginExport()) {
      if (!flow.getSnapshot().exporting) {
        setExportError(
          "다른 작업이 진행 중이라 영상을 내보낼 수 없습니다. 완료된 뒤 다시 시도해 주세요.",
        );
      }
      return;
    }
    setPlaying(false);
    setExporting(true);
    setExportStage("로컬 캔버스 녹화 중…");
    try {
      const recorded = await recordTimelineVideo(
        originatingJob.snapshot,
        originatingJob.format,
        originatingJob.channel,
      );
      setExportStage("아티팩트 저장 중…");
      const base64 = await blobToBase64(recorded.blob);
      const filename = `export-${originatingJob.id.slice(4, 12)}.${recorded.extension}`;
      const saved = await flow.saveArtifact(originatingJob, {
        kind: "video-export",
        filename,
        mimeType: recorded.mimeType,
        bytesBase64: base64,
      });
      if (!saved && flow.getSnapshot().artifactProblem === null) {
        setExportError("완료된 영상을 저장하지 못했습니다. 다시 내보내 주세요.");
      }
    } catch (error) {
      setExportError(error instanceof Error ? error.message : "로컬 영상 내보내기에 실패했습니다.");
    } finally {
      setExporting(false);
      setExportStage(null);
      flow.endExport();
    }
  }

  async function handleLoadArtifact(artifact: VideoArtifact): Promise<void> {
    setPreviewError(null);
    setPreviewLoading(true);
    try {
      const bytes = await client.getVideoArtifactContent(workspaceId, artifact.id, {
        byteSize: artifact.byteSize,
        sha256: artifact.sha256,
      });
      const blob = new Blob([Uint8Array.from(bytes)], { type: artifact.mimeType });
      setPreviewArtifact({ artifact, url: URL.createObjectURL(blob) });
    } catch (error) {
      setPreviewError(
        error instanceof Error ? error.message : "저장된 아티팩트를 불러오지 못했습니다.",
      );
    } finally {
      setPreviewLoading(false);
    }
  }

  function problemAlert(
    problem: NonNullable<typeof snapshot.stateProblem>,
    key: string,
    reloadLabel: string,
  ) {
    return (
      <Alert
        className="alert-compact"
        key={key}
        role="alert"
        title={problem.title}
        variant={problem.code === "conflict" ? "warning" : "danger"}
      >
        <p>{problem.detail}</p>
        {problem.issues.length > 0 ? (
          <ul className="alert-issues">
            {problem.issues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        ) : null}
        {problem.code === "conflict" ? (
          <div className="alert-actions">
            <Button
              className="ctl"
              disabled={busy}
              onClick={() => {
                void handleReloadConflict();
              }}
              size="sm"
              type="button"
              variant="secondary"
            >
              {snapshot.reloading ? "불러오는 중…" : reloadLabel}
            </Button>
          </div>
        ) : null}
      </Alert>
    );
  }

  function renderToolbar() {
    return (
      <section className="video-section" aria-labelledby="video-toolbar-title">
        <div className="video-section-head">
          <h2 className="form-heading" id="video-toolbar-title">
            스토리보드와 렌더 작업
          </h2>
        </div>
        <div className="draft-picker video-picker-first">
          <span className="draft-picker-label" id="video-draft-picker-label">
            저장된 스토리보드 초안
          </span>
          <RadioGroup
            aria-labelledby="video-draft-picker-label"
            className="draft-list"
            onValueChange={(value) => {
              if (snapshot.drafts.some((draft) => draft.id === value)) {
                void flow.selectDraft(value);
              }
            }}
            value={checkedDraftId ?? ""}
          >
            {snapshot.drafts.map((draft) => {
              const active = checkedDraftId === draft.id;
              return (
                <div className={`draft-option${active ? " is-selected" : ""}`} key={draft.id}>
                  <RadioGroupItem
                    className="choice-radio"
                    disabled={selectionDisabled(active)}
                    id={`video-draft-${draft.id}`}
                    value={draft.id}
                  />
                  <Label className="draft-option-label" htmlFor={`video-draft-${draft.id}`}>
                    <span className="draft-option-name">{draft.name}</span>
                    <span className="draft-option-meta">
                      초안 r{draft.revision} · {draft.scenes.length}장면
                    </span>
                  </Label>
                </div>
              );
            })}
          </RadioGroup>
        </div>
        {displayDraft !== null ? (
          <div className="draft-picker">
            <span className="draft-picker-label" id="video-job-picker-label">
              저장된 렌더 작업
            </span>
            {displayDraftJobs.length === 0 ? (
              <p className="field-hint">
                저장된 렌더 작업이 없습니다. 아래 렌더 설정에서 현재 초안의 작업을 만들어 주세요.
              </p>
            ) : (
              <RadioGroup
                aria-labelledby="video-job-picker-label"
                className="draft-list video-job-list"
                onValueChange={(value) => {
                  if (
                    snapshot.jobs.some((job) => job.id === value && job.draftId === displayDraft.id)
                  ) {
                    void flow.selectJob(value);
                  }
                }}
                value={checkedJobId ?? ""}
              >
                {displayDraftJobs.map((job) => {
                  const active = checkedJobId === job.id;
                  return (
                    <div className={`draft-option${active ? " is-selected" : ""}`} key={job.id}>
                      <RadioGroupItem
                        className="choice-radio"
                        disabled={selectionDisabled(active)}
                        id={`video-job-${job.id}`}
                        value={job.id}
                      />
                      <Label className="draft-option-label" htmlFor={`video-job-${job.id}`}>
                        <span className="draft-option-name">
                          초안 r{job.draftRevision} · 브랜드 r{job.brandRevision}
                        </span>
                        <span className="draft-option-meta">
                          {FORMAT_LABELS[job.format]} · {CHANNEL_LABELS[job.channel]} ·{" "}
                          {JOB_STATUS_LABELS[job.status]}
                        </span>
                      </Label>
                    </div>
                  );
                })}
              </RadioGroup>
            )}
          </div>
        ) : null}
      </section>
    );
  }

  function renderSettingsSection() {
    if (displayDraft === null) return null;
    const brandStale =
      displayJob !== null ? displayJob.brandSnapshotStale : displayDraft.brandSnapshotStale;
    const snapshotBrandRevision =
      displayJob !== null
        ? displayJob.snapshot.brandSnapshot.brandRevision
        : displayDraft.brandSnapshot.brandRevision;
    const snapshotBrandName =
      displayJob !== null
        ? displayJob.snapshot.brandSnapshot.name
        : displayDraft.brandSnapshot.name;
    const draftChanged =
      displayJob !== null &&
      displayJob.draftId === displayDraft.id &&
      displayJob.draftRevision !== displayDraft.revision;
    return (
      <section className="video-section" aria-labelledby="video-settings-title">
        <div className="video-section-head">
          <h2
            className="form-heading"
            id="video-settings-title"
            ref={stageHeadingRef}
            tabIndex={-1}
          >
            렌더 설정
          </h2>
          <div className="video-head-actions">
            <Button
              aria-controls="video-preview-title"
              className="ctl jump-link"
              onClick={() => jumpToSection("video-preview-title")}
              size="sm"
              type="button"
              variant="ghost"
            >
              미리보기로 <ArrowDownIcon />
            </Button>
          </div>
        </div>

        <div className="video-binding-row">
          <strong>
            {displayJob !== null ? "고정 스냅샷" : "실시간 초안"} · {displayDraft.name}
          </strong>
          <span>
            {displayJob !== null
              ? `초안 r${displayJob.draftRevision} · 브랜드 스냅샷 r${displayJob.brandRevision} (${displayJob.snapshot.brandSnapshot.name}) · ${JOB_STATUS_LABELS[displayJob.status]}`
              : `초안 r${displayDraft.revision} · 브랜드 스냅샷 r${snapshotBrandRevision} (${snapshotBrandName}) · 아직 고정되지 않은 미리보기`}
          </span>
        </div>

        {brandStale ? (
          <Alert
            className="alert-compact"
            role="status"
            title="브랜드 키트가 변경되었습니다."
            variant="warning"
          >
            <p>
              현재 스냅샷은 브랜드 r{snapshotBrandRevision} 기준입니다. 컴포저에서 브랜드 스냅샷을
              재적용한 뒤 새 렌더 작업을 만들어 주세요.
            </p>
          </Alert>
        ) : null}

        {draftChanged ? (
          <Alert
            className="alert-compact"
            role="status"
            title="초안이 작업 스냅샷 이후에 변경되었습니다."
            variant="warning"
          >
            <p>
              현재 초안은 r{displayDraft.revision}이지만 선택한 작업은 초안 r
              {displayJob?.draftRevision} 스냅샷을 사용합니다. 최신 초안을 반영하려면 새 렌더 작업을
              만들어 주세요.
            </p>
          </Alert>
        ) : null}

        <fieldset className="preview-fieldset">
          <legend className="field-legend">비율</legend>
          <RadioGroup
            aria-label="렌더 비율"
            className="choice-row"
            onValueChange={(value) => {
              if (value === "9:16" || value === "16:9" || value === "1:1" || value === "4:5") {
                void flow.selectPreviewFormat(value);
              }
            }}
            value={checkedFormat}
          >
            {(["9:16", "16:9", "1:1", "4:5"] as const).map((format) => (
              <div
                className={`radio-choice${checkedFormat === format ? " is-selected" : ""}`}
                key={format}
              >
                <RadioGroupItem
                  className="choice-radio"
                  disabled={selectionDisabled(checkedFormat === format)}
                  id={`video-format-${format.replace(":", "-")}`}
                  value={format}
                />
                <Label
                  className="radio-choice-label"
                  htmlFor={`video-format-${format.replace(":", "-")}`}
                >
                  {FORMAT_LABELS[format]}
                </Label>
              </div>
            ))}
          </RadioGroup>
        </fieldset>

        <fieldset className="preview-fieldset">
          <legend className="field-legend">채널</legend>
          <RadioGroup
            aria-label="렌더 채널"
            className="choice-row"
            onValueChange={(value) => {
              if (value === "youtube" || value === "instagram" || value === "tiktok") {
                void flow.selectPreviewChannel(value);
              }
            }}
            value={checkedChannel}
          >
            {(["youtube", "instagram", "tiktok"] as const).map((channel) => (
              <div
                className={`radio-choice${checkedChannel === channel ? " is-selected" : ""}`}
                key={channel}
              >
                <RadioGroupItem
                  className="choice-radio"
                  disabled={selectionDisabled(checkedChannel === channel)}
                  id={`video-channel-${channel}`}
                  value={channel}
                />
                <Label className="radio-choice-label" htmlFor={`video-channel-${channel}`}>
                  {CHANNEL_LABELS[channel]}
                </Label>
              </div>
            ))}
          </RadioGroup>
        </fieldset>
        <p className="field-hint">
          비율이나 채널을 바꾸면 고정된 작업 선택이 해제되고 새 렌더 작업을 준비하는 초안 미리보기로
          돌아갑니다.
        </p>

        {snapshot.stateProblem !== null
          ? problemAlert(snapshot.stateProblem, "state", "최신 상태 불러오기")
          : null}
        {snapshot.stateNotice !== null ? (
          <Alert className="alert-compact" role="status" variant="success">
            {snapshot.stateNotice}
          </Alert>
        ) : null}
        {snapshot.jobProblem !== null
          ? problemAlert(snapshot.jobProblem, "job", "최신 상태 불러오기")
          : null}
        {snapshot.jobNotice !== null ? (
          <Alert className="alert-compact" role="status" variant="success">
            {snapshot.jobNotice}
          </Alert>
        ) : null}
        {snapshot.reloadProblem !== null ? (
          <Alert
            className="alert-compact"
            role="alert"
            title={snapshot.reloadProblem.title}
            variant="danger"
          >
            <p>{snapshot.reloadProblem.detail}</p>
          </Alert>
        ) : null}

        <div className="form-actions">
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                className="ctl"
                disabled={
                  busy ||
                  snapshot.activeDraft === null ||
                  exporting ||
                  snapshot.exporting ||
                  snapshot.savingArtifact ||
                  capturingFrame
                }
                ref={jobTriggerRef}
                size="sm"
                type="button"
                variant="primary"
              >
                {snapshot.creatingJob ? "만드는 중…" : "렌더 작업 만들기"}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent
              className="dialog-panel"
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                if (jobFocusPendingRef.current) return;
                focusVideoTriggerOnClose(jobTriggerRef.current);
              }}
            >
              <AlertDialogTitle>렌더 작업을 만들까요?</AlertDialogTitle>
              <AlertDialogDescription>
                현재 초안 r{snapshot.activeDraft?.revision}과 브랜드 스냅샷 r
                {snapshot.activeDraft?.brandSnapshot.brandRevision} (
                {snapshot.activeDraft?.brandSnapshot.name})을 고정해 로컬 캔버스 미리보기와
                내보내기의 기준으로 사용합니다. 장면과 카피는 유지됩니다.
              </AlertDialogDescription>
              <div className="dialog-actions">
                <AlertDialogCancel className="ctl" type="button">
                  취소
                </AlertDialogCancel>
                <AlertDialogAction
                  className="ctl"
                  onClick={() => {
                    void handleCreateJob();
                  }}
                  type="button"
                >
                  렌더 작업 만들기
                </AlertDialogAction>
              </div>
            </AlertDialogContent>
          </AlertDialog>
          {displayJob !== null ? (
            <Button
              className="ctl"
              disabled={busy}
              onClick={() => {
                setPlaying(false);
                void flow.selectDraft(displayDraft.id);
              }}
              size="sm"
              type="button"
              variant="secondary"
            >
              초안 미리보기로 전환
            </Button>
          ) : null}
        </div>
        <p className="field-hint">
          렌더 작업은 현재 초안 revision과 브랜드 스냅샷을 고정합니다. 생성과 변경은 로컬에만
          저장되며 외부 전송이나 유료 호출은 발생하지 않습니다.
        </p>
      </section>
    );
  }

  function renderExportSection() {
    const activeExportJob = displayJob;
    return (
      <section className="video-section" aria-labelledby="video-export-title">
        <div className="video-section-head">
          <h2 className="form-heading" id="video-export-title">
            프레임 · 영상 내보내기
          </h2>
        </div>

        {activeExportJob === null ? (
          <Alert
            className="alert-compact"
            role="status"
            title="렌더 작업을 먼저 만들어 주세요."
            variant="info"
          >
            <p>
              렌더 작업을 만들면 현재 초안과 브랜드 스냅샷이 고정되고 프레임 저장과 로컬 영상
              내보내기를 사용할 수 있습니다.
            </p>
          </Alert>
        ) : (
          <div className="video-binding-row">
            <strong>
              고정 스냅샷 · 초안 r{activeExportJob.draftRevision} · 브랜드 r
              {activeExportJob.brandRevision}
            </strong>
            <span>
              {FORMAT_LABELS[activeExportJob.format]} · {CHANNEL_LABELS[activeExportJob.channel]} ·{" "}
              {JOB_STATUS_LABELS[activeExportJob.status]}
            </span>
          </div>
        )}

        {recorderSupport.supported ? (
          <p className="field-hint" id="video-recorder-support">
            이 브라우저는 canvas.captureStream과 MediaRecorder(
            {recorderSupport.recorderMimeType})를 지원합니다. 짧은 로컬 영상(
            {recorderSupport.extension})으로 내보낼 수 있습니다.
          </p>
        ) : (
          <Alert
            className="alert-compact"
            id="video-recorder-fallback"
            role="status"
            title="MediaRecorder를 사용할 수 없습니다."
            variant="warning"
          >
            <p>
              {recorderSupport.reason} 대신 로컬 캔버스에서 4개 장면을 합친 대체 PNG 스냅샷을 생성해
              저장합니다. 영상 대신 정지 이미지 아티팩트가 저장됩니다.
            </p>
          </Alert>
        )}

        <div className="form-actions video-export-actions">
          <Button
            className="ctl"
            disabled={exportDisabled || !recorderSupport.supported || exporting}
            id="video-export-button"
            onClick={() => {
              void handleExportVideo();
            }}
            size="sm"
            type="button"
            variant="primary"
          >
            {exporting && recorderSupport.supported
              ? (exportStage ?? "내보내는 중…")
              : recorderSupport.supported
                ? "영상 내보내기"
                : "MediaRecorder 미지원"}
          </Button>
          <Button
            className="ctl"
            disabled={exportDisabled}
            id="video-fallback-button"
            onClick={() => {
              void handleExportFallback();
            }}
            size="sm"
            type="button"
            variant={recorderSupport.supported ? "secondary" : "primary"}
          >
            {exporting && !recorderSupport.supported
              ? (exportStage ?? "생성 중…")
              : "대체 PNG 내보내기"}
          </Button>
          <Button
            className="ctl"
            disabled={exportDisabled}
            id="video-save-frame-button"
            onClick={() => {
              void handleSavePreviewFrame();
            }}
            size="sm"
            type="button"
            variant="secondary"
          >
            {snapshot.savingArtifact
              ? "아티팩트 저장 중…"
              : `현재 프레임 저장 (${formatVideoTime(safePlayhead)})`}
          </Button>
        </div>
        <p className="field-hint">
          아티팩트는 로컬 저장소에 원본 바이트와 SHA-256 해시로 저장되며 최대 4 MB입니다. 서버는
          로컬 작업 스냅샷에 대해 revision을 검사하고 저장된 bytes와 해시를 다시 검증합니다.
        </p>

        {exportError !== null ? (
          <Alert
            className="alert-compact"
            id="video-export-error"
            role="alert"
            title="로컬 내보내기에 실패했습니다."
            variant="danger"
          >
            <p>{exportError}</p>
            <div className="alert-actions">
              <Button
                className="ctl"
                disabled={exportDisabled}
                onClick={() => {
                  void handleExportFallback();
                }}
                size="sm"
                type="button"
                variant="secondary"
              >
                대체 PNG로 내보내기
              </Button>
            </div>
          </Alert>
        ) : null}
        {snapshot.artifactProblem !== null
          ? problemAlert(snapshot.artifactProblem, "artifact", "최신 상태 불러오기")
          : null}
        {snapshot.artifactNotice !== null ? (
          <Alert className="alert-compact" role="status" variant="success">
            {snapshot.artifactNotice}
          </Alert>
        ) : null}
      </section>
    );
  }

  function renderArtifactsSection() {
    return (
      <section className="video-section" aria-labelledby="video-artifacts-title">
        <div className="video-section-head">
          <h2 className="form-heading" id="video-artifacts-title">
            저장된 아티팩트
          </h2>
        </div>
        {snapshot.artifacts.length === 0 ? (
          <p className="field-hint">
            아직 저장된 프레임이나 내보내기 아티팩트가 없습니다. 렌더 작업을 만든 뒤 프레임을
            저장하거나 내보내기를 실행해 주세요.
          </p>
        ) : (
          <ul className="video-artifact-list">
            {snapshot.artifacts.map((artifact) => (
              <li className="video-artifact-item" key={artifact.id}>
                <div className="video-artifact-head">
                  <div className="video-artifact-title">
                    <span className="video-artifact-kind">
                      {ARTIFACT_KIND_LABELS[artifact.kind]}
                    </span>
                    <strong>{artifact.filename}</strong>
                  </div>
                  <Button
                    className="ctl"
                    disabled={previewLoading || busy}
                    onClick={() => {
                      void handleLoadArtifact(artifact);
                    }}
                    size="sm"
                    type="button"
                    variant="secondary"
                  >
                    {previewLoading ? "불러오는 중…" : "미리보기 · 다운로드"}
                  </Button>
                </div>
                <div className="video-artifact-meta">
                  <span>
                    초안 r{artifact.draftRevision} · 브랜드 r{artifact.brandRevision} (
                    {artifact.brandSnapshot.name})
                  </span>
                  <span>
                    {formatBytes(artifact.byteSize)} · {formatArtifactTime(artifact.createdAt)}
                  </span>
                  <code>sha256 {artifact.sha256}</code>
                </div>
              </li>
            ))}
          </ul>
        )}
        {previewError !== null ? (
          <Alert
            className="alert-compact"
            id="video-artifact-preview-error"
            role="alert"
            title="아티팩트를 불러오지 못했습니다."
            variant="danger"
          >
            <p>{previewError}</p>
          </Alert>
        ) : null}
        {previewArtifact !== null ? (
          <div className="video-artifact-preview" id="video-artifact-preview">
            <div className="video-artifact-preview-head">
              <strong>{previewArtifact.artifact.filename}</strong>
              <Button asChild className="ctl" size="sm" variant="secondary">
                <a download={previewArtifact.artifact.filename} href={previewArtifact.url}>
                  다운로드
                </a>
              </Button>
            </div>
            {previewArtifact.artifact.mimeType === "image/png" ? (
              <img
                alt={`저장된 ${ARTIFACT_KIND_LABELS[previewArtifact.artifact.kind]} ${previewArtifact.artifact.filename}`}
                className="video-artifact-media"
                src={previewArtifact.url}
              />
            ) : (
              <video
                aria-label={`저장된 영상 아티팩트 ${previewArtifact.artifact.filename}`}
                className="video-artifact-media"
                controls
                src={previewArtifact.url}
              >
                <track kind="captions" label="자막 없음" srcLang="ko" />
              </video>
            )}
            <p className="field-hint">
              서버에서 불러온 로컬 아티팩트 바이트의 크기와 SHA-256 해시를 확인했습니다.
            </p>
          </div>
        ) : null}
      </section>
    );
  }

  function renderPreviewSection() {
    if (displayDraft === null || renderSnapshot === null) return null;
    return (
      <section
        className="video-section video-preview-section"
        aria-labelledby="video-preview-title"
      >
        <div className="video-section-head">
          <h2 className="form-heading" id="video-preview-title" ref={stageHeadingRef} tabIndex={-1}>
            타임라인 미리보기
          </h2>
          <div className="video-head-actions">
            <Button
              aria-controls="video-settings-title"
              className="ctl jump-link"
              onClick={() => jumpToSection("video-settings-title")}
              size="sm"
              type="button"
              variant="ghost"
            >
              <ArrowUpIcon /> 설정으로
            </Button>
          </div>
        </div>
        <div className={`video-canvas-shell ${FORMAT_CLASSES[displayFormat]}`}>
          <canvas
            aria-label={`${FORMAT_LABELS[displayFormat]} ${CHANNEL_LABELS[displayChannel]} 로컬 캔버스 미리보기${currentScene === null ? "" : ` · ${SCENE_ROLE_LABELS[currentScene.role]} 장면`}`}
            className="video-canvas"
            ref={canvasRef}
            role="img"
          />
        </div>
        <div className="video-transport">
          <Tooltip>
            <TooltipTrigger asChild>
              <IconButton
                aria-label={playing ? "일시정지" : "재생"}
                className="ctl-icon"
                disabled={busy}
                id="video-play-toggle"
                onClick={() => {
                  if (playing) {
                    setPlaying(false);
                    return;
                  }
                  if (safePlayhead >= totalDuration) setPlayhead(0);
                  setPlaying(true);
                }}
                size="sm"
                variant="outline"
              >
                <span aria-hidden="true">{playing ? "❚❚" : "▶"}</span>
              </IconButton>
            </TooltipTrigger>
            <TooltipContent>{playing ? "일시정지" : "재생"}</TooltipContent>
          </Tooltip>
          <Slider
            aria-label="타임라인 위치"
            className="video-slider"
            disabled={busy}
            getValueText={(value) =>
              `경과 ${formatVideoTime(value)} / 전체 ${formatVideoTime(totalDuration)}`
            }
            max={Math.max(totalDuration, 0.01)}
            min={0}
            onValueChange={(values) => {
              const next = values[0];
              if (typeof next !== "number") return;
              setPlaying(false);
              setPlayhead(next);
            }}
            step={0.01}
            value={[safePlayhead]}
          />
          <span className="mono video-time-readout">
            {formatVideoTime(safePlayhead)} / {formatVideoTime(totalDuration)}
          </span>
        </div>
        <fieldset className="preview-fieldset video-scene-fieldset">
          <legend className="field-legend">장면</legend>
          <RadioGroup
            aria-label="타임라인 장면 선택"
            className="video-scene-list"
            onValueChange={(value) => {
              if (displayScenes.some((scene) => scene.role === value)) {
                void handleSelectScene(value as StoryboardSceneRole);
              }
            }}
            value={checkedRole}
          >
            {displayScenes.map((scene, index) => {
              const start = sceneStarts[index] ?? 0;
              const end = start + scene.durationSeconds;
              const active = checkedRole === scene.role;
              return (
                <div
                  className={`radio-choice video-scene-choice${active ? " is-selected" : ""}`}
                  key={scene.role}
                >
                  <RadioGroupItem
                    aria-label={`${SCENE_ROLE_LABELS[scene.role]} 장면 선택`}
                    className="choice-radio"
                    disabled={selectionDisabled(active)}
                    id={`video-scene-${scene.role}`}
                    value={scene.role}
                  />
                  <Label
                    className="radio-choice-label video-scene-label"
                    htmlFor={`video-scene-${scene.role}`}
                  >
                    <span className="video-scene-role">{SCENE_ROLE_LABELS[scene.role]}</span>
                    <span className="video-scene-title">{scene.title}</span>
                    <span className="mono video-scene-time">
                      {formatVideoTime(start)}–{formatVideoTime(end)}
                    </span>
                  </Label>
                </div>
              );
            })}
          </RadioGroup>
        </fieldset>
        {currentScene !== null && currentPosition !== null ? (
          <div className="video-frame-caption">
            <strong>{currentScene.title}</strong>
            <p>{currentScene.script}</p>
            {renderSnapshot.captionsEnabled ? (
              <span className="video-frame-cc">{currentScene.caption}</span>
            ) : null}
            <span className="mono video-frame-meta">
              {formatVideoTime(currentPosition.startSeconds)}–
              {formatVideoTime(currentPosition.endSeconds)} · {CHANNEL_LABELS[displayChannel]} ·{" "}
              {FORMAT_LABELS[displayFormat]}
              {displayJob === null ? " · 실시간 초안" : " · 고정 작업"}
            </span>
          </div>
        ) : null}
        <p className="preview-note">
          로컬 캔버스 미리보기만 실행됩니다. 음성, 외부 영상 생성, 게시, 외부 전송은 없습니다.
        </p>
      </section>
    );
  }

  return (
    <section className="view" id="view-video" aria-labelledby="video-title">
      <header className="page-head">
        <div className="page-head-copy">
          <h1 className="page-title" id="video-title" tabIndex={-1}>
            로컬 비디오 스튜디오
          </h1>
          <p className="page-lead">
            스토리보드 타임라인을 로컬 캔버스에서 재생하고 탐색한 뒤, 고정된 초안 revision과 브랜드
            스냅샷에 묶인 프레임과 영상 아티팩트를 로컬에 저장합니다.
          </p>
        </div>
      </header>

      {snapshot.loading ? (
        <div aria-busy="true" aria-live="polite" className="state-box" role="status">
          <Spinner label="비디오 스튜디오 상태를 불러오는 중" />
          <p>비디오 스튜디오 상태를 불러오는 중…</p>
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
      ) : snapshot.drafts.length === 0 ? (
        <EmptyState
          action={
            <Button asChild className="ctl" size="sm" variant="primary">
              <a href="#/composer">컴포저에서 스토리보드 만들기</a>
            </Button>
          }
          description="이 워크스페이스에 저장된 스토리보드 초안이 없습니다. 컴포저에서 소스로 스토리보드를 만든 뒤 로컬 비디오 스튜디오로 돌아오세요."
          title="렌더할 스토리보드가 없습니다"
        />
      ) : (
        <>
          {renderToolbar()}
          <Separator className="section-sep" />
          {displayDraft === null ? (
            <EmptyState
              description="위의 저장된 스토리보드 초안 중 하나를 선택하면 타임라인 미리보기와 렌더 작업 목록이 표시됩니다."
              title="선택된 스토리보드가 없습니다"
            />
          ) : (
            <>
              <div className="video-layout">
                <div className="video-main-col">
                  {renderSettingsSection()}
                  <Separator className="section-sep" />
                  {renderExportSection()}
                </div>
                <div className="video-preview-col">{renderPreviewSection()}</div>
              </div>
              <Separator className="section-sep" />
              {renderArtifactsSection()}
            </>
          )}
        </>
      )}
    </section>
  );
}
