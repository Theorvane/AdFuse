import {
  Alert,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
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
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  ToggleGroup,
  ToggleGroupItem,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@theorvane/design-system";
import { type FormEvent, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  isCanonicalTargetCopy,
  isKstSlotAligned,
  isPublishResolutionOutcome,
  isTargetAccount,
  kstScheduleToUtc,
  PUBLISH_MAX_ATTEMPTS,
  PUBLISH_OUTCOMES,
  PUBLISH_RESOLUTION_OUTCOMES,
  type PublishAttempt,
  type PublishEvent,
  type PublishEventKind,
  type PublishOutcome,
  type PublishReceipt,
  type PublishResolutionOutcome,
  publishDefaultOutcomeForChannel,
  type ReviewTarget,
  type StoryChannel,
  TARGET_CAPTION_MAX_LENGTH,
  TARGET_TITLE_MAX_LENGTH,
  type TargetApproval,
  type TargetApprovalStatus,
  type TargetInput,
  type TargetRevokeReason,
  type TargetStatus,
  type WorkspaceId,
} from "../../../src/studio.ts";
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon } from "../components/Icons.tsx";
import { createQueueStudioFlow, type QueueStudioSnapshot } from "../queue/queue-flow.ts";
import type { StudioClient } from "../sources/client.ts";
import {
  createTargetStudioFlow,
  focusTargetOnClose,
  restoreTargetFocusIfUnclaimed,
  type TargetStudioSnapshot,
} from "../targets/target-flow.ts";
import {
  addDays,
  buildMonthCells,
  buildWeekDays,
  type CalendarView,
  calendarRangeLabel,
  formatDateLong,
  formatHourMinute,
  formatKstDateTime,
  formatKstShort,
  kstDayKey,
  kstParts,
  MONTH_WEEKDAYS_KO,
  PLATFORM_FILTERS,
  type Platform,
  type PlatformFilters,
  pad2,
  shiftCalendarAnchor,
} from "./calendar.ts";

interface CalendarProps {
  readonly client: StudioClient;
  readonly workspaceId: WorkspaceId;
  readonly workspaceName: string;
  readonly now: number;
  readonly filters: PlatformFilters;
  readonly view: CalendarView;
  readonly anchor: number;
  readonly onViewChange: (view: CalendarView) => void;
  readonly onAnchorChange: (anchor: number) => void;
  readonly onToday: () => void;
  readonly onTogglePlatform: (platform: Platform) => void;
}

type TargetBadgeVariant = "success" | "warning" | "info" | "neutral" | "danger" | "brand";

const CHANNEL_LABELS: Record<StoryChannel, string> = {
  youtube: "YouTube",
  instagram: "Instagram",
  tiktok: "TikTok",
};

const TARGET_STATUS_LABELS: Record<TargetStatus, string> = {
  draft: "초안 · 승인 대기",
  approved: "예약 승인됨",
  revoked: "승인 철회됨",
};

const TARGET_APPROVAL_LABELS: Record<TargetApprovalStatus, string> = {
  approved: "예약 승인",
  revoked: "취소됨",
};

const REVOKE_REASON_LABELS: Record<TargetRevokeReason, string> = {
  changed: "변경으로 자동 철회",
  "channel-disconnected": "채널 연결 해제로 철회",
  manual: "사용자가 직접 철회",
};

const TARGET_FILTERS: readonly { readonly id: "all" | TargetStatus; readonly label: string }[] = [
  { id: "all", label: "전체" },
  { id: "draft", label: "초안" },
  { id: "approved", label: "승인됨" },
  { id: "revoked", label: "철회됨" },
];

const FORMAT_LABELS: Record<ReviewTarget["format"], string> = {
  "9:16": "9:16 · 세로",
  "16:9": "16:9 · 가로",
  "1:1": "1:1 · 정사각",
  "4:5": "4:5 · 피드",
};

function targetStatusVariant(status: TargetStatus): TargetBadgeVariant {
  if (status === "approved") return "success";
  if (status === "draft") return "warning";
  return "neutral";
}

function targetApprovalVariant(status: TargetApprovalStatus): TargetBadgeVariant {
  return status === "approved" ? "success" : "neutral";
}

function kstDateStringFromMs(ms: number): string {
  const parts = kstParts(ms);
  return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`;
}

function defaultScheduleDate(now: number): string {
  return kstDateStringFromMs(addDays(now, 1));
}

function availableSlotsFor(
  snapshot: TargetStudioSnapshot,
  scheduledDate: string,
  channel: StoryChannel | null,
  now: number,
  excludeTargetId: string | null,
): string[] {
  if (channel === null || !/^\d{4}-\d{2}-\d{2}$/.test(scheduledDate)) return [];
  const slotMinutes = snapshot.settings?.scheduleSlotMinutes ?? 15;
  const slots: string[] = [];
  for (let minutes = 0; minutes < 24 * 60; minutes += slotMinutes) {
    const time = `${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`;
    const schedule = kstScheduleToUtc(scheduledDate, time);
    if (schedule === null || !isKstSlotAligned(time, slotMinutes)) continue;
    if (Date.parse(schedule.scheduledAt) <= now) continue;
    const occupied = snapshot.targets.some((target) => {
      if (target.id === excludeTargetId || target.status === "revoked") return false;
      if (target.channel !== channel || target.scheduledAt !== schedule.scheduledAt) return false;
      const targetJob = snapshot.jobs.find((job) => job.id === target.jobId);
      return targetJob !== undefined && targetJob.revision === target.jobRevision;
    });
    if (!occupied) slots.push(time);
  }
  return slots;
}

function targetFormErrors(
  values: {
    readonly account: string;
    readonly title: string;
    readonly caption: string;
    readonly scheduledDate: string;
    readonly scheduledTime: string;
  },
  artifactId: string | null,
  availableSlots: readonly string[],
  channel: StoryChannel | null,
): {
  readonly artifact?: string;
  readonly account?: string;
  readonly title?: string;
  readonly caption?: string;
  readonly scheduledDate?: string;
  readonly scheduledTime?: string;
} {
  const errors: {
    artifact?: string;
    account?: string;
    title?: string;
    caption?: string;
    scheduledDate?: string;
    scheduledTime?: string;
  } = {};
  if (artifactId === null) errors.artifact = "저장된 미디어 아티팩트를 선택해 주세요.";
  if (!isTargetAccount(values.account)) {
    errors.account = "계정은 @로 시작할 수 있는 안전한 모의 핸들(최대 41자)이어야 합니다.";
  }
  if (!isCanonicalTargetCopy(values.title, TARGET_TITLE_MAX_LENGTH)) {
    errors.title = `제목은 앞뒤 공백 없는 ${TARGET_TITLE_MAX_LENGTH}자 이하 문구여야 합니다.`;
  }
  if (!isCanonicalTargetCopy(values.caption, TARGET_CAPTION_MAX_LENGTH)) {
    errors.caption = `캡션은 앞뒤 공백 없는 ${TARGET_CAPTION_MAX_LENGTH}자 이하 문구여야 합니다.`;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(values.scheduledDate)) {
    errors.scheduledDate = "KST 날짜를 YYYY-MM-DD 형식으로 선택해 주세요.";
  }
  if (channel === null) {
    errors.scheduledTime = "렌더 작업을 선택하면 KST 슬롯이 표시됩니다.";
  } else if (values.scheduledTime.length === 0) {
    errors.scheduledTime = "사용 가능한 KST 시간 슬롯을 선택해 주세요.";
  } else if (!availableSlots.includes(values.scheduledTime)) {
    errors.scheduledTime = "선택한 KST 슬롯은 지났거나 이미 다른 타겟에서 사용 중입니다.";
  }
  return errors;
}

function targetEventItems(
  targets: readonly ReviewTarget[],
  approvals: readonly TargetApproval[],
): { readonly time: number; readonly kind: string; readonly text: string }[] {
  const items: { readonly time: number; readonly kind: string; readonly text: string }[] = [];
  for (const target of targets) {
    items.push({
      time: Date.parse(target.createdAt),
      kind: "타겟",
      text: `${target.title} 초안 저장 · ${target.scheduledDate} ${target.scheduledTime} KST (${CHANNEL_LABELS[target.channel]})`,
    });
  }
  for (const approval of approvals) {
    const target = targets.find((item) => item.id === approval.targetId);
    const label = target === undefined ? approval.targetId : target.title;
    items.push({
      time: Date.parse(approval.approvedAt),
      kind: "승인",
      text: `${label} 예약 승인 기록 · 정확한 스냅샷 바인딩 (시뮬레이션)`,
    });
    if (approval.revokedAt !== null) {
      items.push({
        time: Date.parse(approval.revokedAt),
        kind: "철회",
        text: `${label} 예약 승인 철회 · ${approval.revokeReason === null ? "사유 없음" : REVOKE_REASON_LABELS[approval.revokeReason]}`,
      });
    }
  }
  return items.sort((left, right) => right.time - left.time).slice(0, 8);
}

function copyDefaultsFor(
  channelCopies: Record<StoryChannel, { title: string; caption: string }>,
  channel: StoryChannel,
): { readonly title: string; readonly caption: string } {
  const copy = channelCopies[channel];
  return {
    title: copy.title.slice(0, TARGET_TITLE_MAX_LENGTH).trim(),
    caption: copy.caption.slice(0, TARGET_CAPTION_MAX_LENGTH).trim(),
  };
}

const QUEUE_OUTCOME_LABELS: Record<PublishOutcome, string> = {
  uploaded: "업로드됨",
  published: "게시됨",
  "inbox-draft": "받은편지함 초안",
  failed: "실패",
  unknown: "미확인(unknown)",
};

const QUEUE_OUTCOME_OPTIONS: readonly {
  readonly id: PublishOutcome;
  readonly label: string;
}[] = PUBLISH_OUTCOMES.map((outcome) => ({
  id: outcome,
  label: QUEUE_OUTCOME_LABELS[outcome],
}));

const QUEUE_EVENT_KIND_LABELS: Record<PublishEventKind, string> = {
  "attempt-claimed": "클레임",
  "attempt-retried": "재시도",
  "receipt-recorded": "영수증",
  "receipt-reconciled": "조정",
};

const QUEUE_ATTEMPT_STATUS_LABELS: Record<PublishAttempt["status"], string> = {
  completed: "완료",
  failed: "실패",
  unknown: "미확인",
};

function queueOutcomeVariant(
  outcome: PublishOutcome | PublishAttempt["status"],
): "success" | "warning" | "info" | "neutral" | "danger" {
  if (outcome === "failed") return "danger";
  if (outcome === "unknown") return "warning";
  if (outcome === "uploaded") return "info";
  if (outcome === "published" || outcome === "inbox-draft" || outcome === "completed")
    return "success";
  return "neutral";
}

interface QueueFocusTarget {
  readonly disabled?: boolean;
  readonly isConnected?: boolean;
  focus(options?: { readonly preventScroll?: boolean }): void;
  scrollIntoView(options?: {
    readonly block?: "start" | "center" | "end" | "nearest";
    readonly inline?: "start" | "center" | "end" | "nearest";
  }): void;
}

function focusQueueOnClose(target: QueueFocusTarget | null): boolean {
  if (target === null || target.disabled === true || target.isConnected === false) return false;
  target.focus({ preventScroll: false });
  target.scrollIntoView({ block: "nearest", inline: "nearest" });
  return true;
}

function restoreQueueFocusIfUnclaimed(
  activeElement: unknown,
  body: unknown,
  documentElement: unknown,
  trigger: QueueFocusTarget | null,
  fallback: QueueFocusTarget | null = null,
): boolean {
  if (!(activeElement === null || activeElement === body || activeElement === documentElement)) {
    return false;
  }
  return focusQueueOnClose(trigger) || focusQueueOnClose(fallback);
}

function newQueueIdempotencyKey(): string {
  return `idem_${crypto.randomUUID()}`;
}

function latestQueueAttemptFor(
  attempts: readonly PublishAttempt[],
  attempt: PublishAttempt,
): PublishAttempt | undefined {
  const forRevision = attempts.filter(
    (candidate) =>
      candidate.targetId === attempt.targetId &&
      candidate.targetRevision === attempt.targetRevision &&
      candidate.bindingSha256 === attempt.bindingSha256,
  );
  return forRevision.sort((left, right) => right.attemptNumber - left.attemptNumber)[0];
}

function queueRetryEligible(
  snapshot: QueueStudioSnapshot,
  attempt: PublishAttempt,
  receipt: PublishReceipt,
): boolean {
  if (receipt.outcome !== "failed" || attempt.status !== "failed") return false;
  if (attempt.attemptNumber >= PUBLISH_MAX_ATTEMPTS) return false;
  const latest = latestQueueAttemptFor(snapshot.attempts, attempt);
  return latest?.id === attempt.id;
}

function queueTargetOutcomeLabel(channel: StoryChannel): string {
  return QUEUE_OUTCOME_LABELS[publishDefaultOutcomeForChannel(channel)];
}

function queueEventText(
  event: PublishEvent,
  attemptsById: ReadonlyMap<string, PublishAttempt>,
): string {
  const attempt = attemptsById.get(event.attemptId);
  const title = attempt?.title ?? event.targetId;
  return `${title} · ${QUEUE_EVENT_KIND_LABELS[event.kind]} · ${QUEUE_OUTCOME_LABELS[event.outcome]} · 시도 ${attempt?.attemptNumber ?? "?"} (시뮬레이션)`;
}

export function Calendar({
  client,
  workspaceId,
  workspaceName,
  now,
  filters,
  view,
  anchor,
  onViewChange,
  onAnchorChange,
  onToday,
  onTogglePlatform,
}: CalendarProps) {
  const [flow] = useState(() => createTargetStudioFlow(client, workspaceId));
  const snapshot = useSyncExternalStore(flow.subscribe, flow.getSnapshot);
  const [statusFilter, setStatusFilter] = useState<"all" | TargetStatus>("all");
  const [reviewTargetId, setReviewTargetId] = useState<string | null>(null);
  const [editTargetId, setEditTargetId] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    readonly kind: "approve" | "revoke";
    readonly targetId: string;
  } | null>(null);
  const [createForm, setCreateForm] = useState(() => ({
    account: "@theorvane",
    title: "",
    caption: "",
    scheduledDate: defaultScheduleDate(now),
    scheduledTime: "",
  }));
  const [createTouched, setCreateTouched] = useState(false);
  const [editForm, setEditForm] = useState<TargetInput>({
    artifactId: "",
    format: "9:16",
    channel: "youtube",
    account: "@theorvane",
    title: "",
    caption: "",
    scheduledDate: defaultScheduleDate(now),
    scheduledTime: "",
  });
  const [editTouched, setEditTouched] = useState(false);
  const targetHeadingRef = useRef<HTMLHeadingElement>(null);
  const reviewTriggerRef = useRef<HTMLElement | null>(null);
  const editTriggerRef = useRef<HTMLElement | null>(null);
  const confirmTriggerRef = useRef<HTMLElement | null>(null);
  const confirmFocusPendingRef = useRef(false);
  const seededJobIdRef = useRef<string | null>(null);
  const [queueFlow] = useState(() => createQueueStudioFlow(client, workspaceId));
  const queueSnapshot = useSyncExternalStore(queueFlow.subscribe, queueFlow.getSnapshot);
  const [queueOutcomeChoice, setQueueOutcomeChoice] = useState<"channel-default" | PublishOutcome>(
    "channel-default",
  );
  const [queueClaimTargetId, setQueueClaimTargetId] = useState<string | null>(null);
  const [queueRetryAttemptId, setQueueRetryAttemptId] = useState<string | null>(null);
  const [queueReconcileAttemptId, setQueueReconcileAttemptId] = useState<string | null>(null);
  const [queueReconcileOutcome, setQueueReconcileOutcome] =
    useState<PublishResolutionOutcome>("published");
  const [queueDetailReceiptId, setQueueDetailReceiptId] = useState<string | null>(null);
  const queueHeadingRef = useRef<HTMLHeadingElement>(null);
  const queueTriggerRef = useRef<HTMLElement | null>(null);
  const queueFocusPendingRef = useRef(false);

  useEffect(() => {
    flow.activate();
    void flow.load();
    return () => {
      flow.dispose();
    };
  }, [flow]);

  useEffect(() => {
    queueFlow.activate();
    void queueFlow.load();
    return () => {
      queueFlow.dispose();
    };
  }, [queueFlow]);

  useEffect(() => {
    if (!confirmFocusPendingRef.current || snapshot.submitting) return;
    confirmFocusPendingRef.current = false;
    restoreTargetFocusIfUnclaimed(
      document.activeElement,
      document.body,
      document.documentElement,
      confirmTriggerRef.current,
      targetHeadingRef.current,
    );
  });

  useEffect(() => {
    if (!queueFocusPendingRef.current || queueSnapshot.submitting) return;
    queueFocusPendingRef.current = false;
    restoreQueueFocusIfUnclaimed(
      document.activeElement,
      document.body,
      document.documentElement,
      queueTriggerRef.current,
      queueHeadingRef.current,
    );
  });

  const busy =
    snapshot.loading || snapshot.submitting || snapshot.reloading || snapshot.loadProblem !== null;
  const activePlatforms = PLATFORM_FILTERS.filter((platform) => filters[platform.id]).map(
    (platform) => platform.id,
  );
  const visibleByChannel = snapshot.targets.filter((target) => filters[target.channel]);
  const visibleTargets =
    statusFilter === "all"
      ? visibleByChannel
      : visibleByChannel.filter((target) => target.status === statusFilter);
  const selectedJob =
    snapshot.selectedJobId === null
      ? null
      : (snapshot.jobs.find((job) => job.id === snapshot.selectedJobId) ?? null);
  const jobArtifacts =
    selectedJob === null
      ? []
      : snapshot.artifacts.filter((artifact) => artifact.jobId === selectedJob.id);
  const createAvailableSlots = availableSlotsFor(
    snapshot,
    createForm.scheduledDate,
    selectedJob?.channel ?? null,
    now,
    null,
  );
  const createErrors = targetFormErrors(
    createForm,
    snapshot.selectedArtifactId,
    createAvailableSlots,
    selectedJob?.channel ?? null,
  );
  const reviewTarget =
    reviewTargetId === null
      ? null
      : (snapshot.targets.find((target) => target.id === reviewTargetId) ?? null);
  const reviewApproval: TargetApproval | null =
    reviewTarget?.approvalId === null || reviewTarget?.approvalId === undefined
      ? null
      : (snapshot.approvals.find((approval) => approval.id === reviewTarget.approvalId) ?? null);
  const editTarget =
    editTargetId === null
      ? null
      : (snapshot.targets.find((target) => target.id === editTargetId) ?? null);
  const editJob =
    editTarget === null ? null : (snapshot.jobs.find((job) => job.id === editTarget.jobId) ?? null);
  const editArtifacts =
    editTarget === null
      ? []
      : snapshot.artifacts.filter((artifact) => artifact.jobId === editTarget.jobId);
  const editAvailableSlots = availableSlotsFor(
    snapshot,
    editForm.scheduledDate,
    editTarget?.channel ?? null,
    now,
    editTarget?.id ?? null,
  );
  const editErrors = targetFormErrors(
    editForm,
    editForm.artifactId.length > 0 ? editForm.artifactId : null,
    editAvailableSlots,
    editTarget?.channel ?? null,
  );
  const confirmTarget =
    confirmAction === null
      ? null
      : (snapshot.targets.find((target) => target.id === confirmAction.targetId) ?? null);
  const confirmApproval: TargetApproval | null =
    confirmTarget?.approvalId === null || confirmTarget?.approvalId === undefined
      ? null
      : (snapshot.approvals.find((approval) => approval.id === confirmTarget.approvalId) ?? null);

  const queueBusy =
    queueSnapshot.loading ||
    queueSnapshot.submitting ||
    queueSnapshot.reloading ||
    queueSnapshot.loadProblem !== null;
  const queueAttemptsById = new Map(
    queueSnapshot.attempts.map((attempt) => [attempt.id, attempt] as const),
  );
  const queueReceiptsByAttemptId = new Map(
    queueSnapshot.receipts.map((receipt) => [receipt.attemptId, receipt] as const),
  );
  const queueReceiptsById = new Map(
    queueSnapshot.receipts.map((receipt) => [receipt.id, receipt] as const),
  );
  const dueApprovedTargets = snapshot.targets.filter(
    (target) =>
      target.status === "approved" &&
      filters[target.channel] &&
      Date.parse(target.scheduledAt) <= now,
  );
  const queueClaimTarget =
    queueClaimTargetId === null
      ? null
      : (snapshot.targets.find((target) => target.id === queueClaimTargetId) ?? null);
  const queueRetryAttempt =
    queueRetryAttemptId === null ? null : (queueAttemptsById.get(queueRetryAttemptId) ?? null);
  const queueRetryReceipt =
    queueRetryAttempt === null
      ? null
      : (queueReceiptsByAttemptId.get(queueRetryAttempt.id) ?? null);
  const queueReconcileAttempt =
    queueReconcileAttemptId === null
      ? null
      : (queueAttemptsById.get(queueReconcileAttemptId) ?? null);
  const queueReconcileReceipt =
    queueReconcileAttempt === null
      ? null
      : (queueReceiptsByAttemptId.get(queueReconcileAttempt.id) ?? null);
  const queueDetailReceipt =
    queueDetailReceiptId === null ? null : (queueReceiptsById.get(queueDetailReceiptId) ?? null);
  const queueDetailAttempt =
    queueDetailReceipt === null
      ? null
      : (queueAttemptsById.get(queueDetailReceipt.attemptId) ?? null);
  const selectedQueueOutcome =
    queueOutcomeChoice === "channel-default" ? undefined : queueOutcomeChoice;

  useEffect(() => {
    if (snapshot.loading || snapshot.loadProblem !== null) return;
    const job =
      snapshot.selectedJobId === null
        ? undefined
        : snapshot.jobs.find((item) => item.id === snapshot.selectedJobId);
    if (job === undefined || seededJobIdRef.current === job.id) return;
    seededJobIdRef.current = job.id;
    const copy = copyDefaultsFor(job.snapshot.channelCopies, job.channel);
    setCreateForm((previous) => ({
      ...previous,
      title: copy.title,
      caption: copy.caption,
    }));
  }, [snapshot.jobs, snapshot.selectedJobId, snapshot.loading, snapshot.loadProblem]);

  useEffect(() => {
    if (createAvailableSlots.length === 0) {
      if (createForm.scheduledTime.length > 0) {
        setCreateForm((previous) => ({ ...previous, scheduledTime: "" }));
      }
      return;
    }
    if (!createAvailableSlots.includes(createForm.scheduledTime)) {
      setCreateForm((previous) => ({
        ...previous,
        scheduledTime: createAvailableSlots[0] ?? "",
      }));
    }
  }, [createAvailableSlots, createForm.scheduledTime]);

  useEffect(() => {
    if (editTarget === null) return;
    if (editAvailableSlots.length === 0) {
      if (editForm.scheduledTime.length > 0) {
        setEditForm((previous) => ({ ...previous, scheduledTime: "" }));
      }
      return;
    }
    if (!editAvailableSlots.includes(editForm.scheduledTime)) {
      setEditForm((previous) => ({
        ...previous,
        scheduledTime: editAvailableSlots[0] ?? "",
      }));
    }
  }, [editAvailableSlots, editForm.scheduledTime, editTarget]);

  const byDay = new Map<string, ReviewTarget[]>();
  for (const target of visibleTargets) {
    const key = kstDayKey(Date.parse(target.scheduledAt));
    const existing = byDay.get(key);
    if (existing) existing.push(target);
    else byDay.set(key, [target]);
  }
  const weekDays = buildWeekDays(anchor, now);
  const monthCells = buildMonthCells(anchor, now);
  const rangeLabel = calendarRangeLabel(anchor, view);
  const eventItems = targetEventItems(snapshot.targets, snapshot.approvals);
  const statusCounts: Record<"all" | TargetStatus, number> = {
    all: visibleByChannel.length,
    draft: visibleByChannel.filter((target) => target.status === "draft").length,
    approved: visibleByChannel.filter((target) => target.status === "approved").length,
    revoked: visibleByChannel.filter((target) => target.status === "revoked").length,
  };

  function changePlatformFilters(next: string[]): void {
    const nextSet = new Set(next);
    for (const platform of PLATFORM_FILTERS) {
      if (nextSet.has(platform.id) !== filters[platform.id]) {
        onTogglePlatform(platform.id);
      }
    }
  }

  function changeView(value: string): void {
    if (value === "week" || value === "month") onViewChange(value);
  }

  function shiftPeriod(delta: number): void {
    onAnchorChange(shiftCalendarAnchor(anchor, view, delta));
  }

  function openReview(targetId: string, trigger: HTMLElement | null): void {
    reviewTriggerRef.current = trigger;
    setReviewTargetId(targetId);
  }

  function openEdit(target: ReviewTarget, trigger: HTMLElement | null): void {
    editTriggerRef.current = trigger;
    setEditForm({
      artifactId: target.artifactId,
      format: target.format,
      channel: target.channel,
      account: target.account,
      title: target.title,
      caption: target.caption,
      scheduledDate: target.scheduledDate,
      scheduledTime: target.scheduledTime,
    });
    setEditTouched(false);
    setEditTargetId(target.id);
  }

  function openConfirm(
    kind: "approve" | "revoke",
    targetId: string,
    trigger: HTMLElement | null,
  ): void {
    confirmTriggerRef.current = trigger;
    setConfirmAction({ kind, targetId });
  }

  async function handleCreateSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setCreateTouched(true);
    if (
      selectedJob === null ||
      snapshot.selectedArtifactId === null ||
      Object.keys(createErrors).length > 0
    ) {
      return;
    }
    await flow.createTarget({
      artifactId: snapshot.selectedArtifactId,
      format: selectedJob.format,
      channel: selectedJob.channel,
      account: createForm.account,
      title: createForm.title,
      caption: createForm.caption,
      scheduledDate: createForm.scheduledDate,
      scheduledTime: createForm.scheduledTime,
    });
  }

  async function handleEditSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setEditTouched(true);
    if (editTarget === null || Object.keys(editErrors).length > 0) return;
    const saved = await flow.saveTarget(editTarget.id, editForm);
    if (saved) setEditTargetId(null);
  }

  async function handleConfirmAction(): Promise<void> {
    if (confirmAction === null) return;
    confirmFocusPendingRef.current = true;
    if (confirmAction.kind === "approve") {
      await flow.approveTarget(confirmAction.targetId);
    } else {
      await flow.revokeTarget(confirmAction.targetId);
    }
  }

  function handleReloadConflict(): void {
    void flow.reloadAfterConflict().then((succeeded) => {
      if (!succeeded) return;
      const target = targetHeadingRef.current;
      target?.scrollIntoView({ block: "start" });
      target?.focus({ preventScroll: true });
    });
  }

  function openQueueClaim(targetId: string, trigger: HTMLElement | null): void {
    queueTriggerRef.current = trigger;
    setQueueClaimTargetId(targetId);
  }

  function openQueueRetry(attemptId: string, trigger: HTMLElement | null): void {
    queueTriggerRef.current = trigger;
    setQueueRetryAttemptId(attemptId);
  }

  function openQueueReconcile(attemptId: string, trigger: HTMLElement | null): void {
    queueTriggerRef.current = trigger;
    setQueueReconcileOutcome("published");
    setQueueReconcileAttemptId(attemptId);
  }

  function openQueueReceipt(receiptId: string, trigger: HTMLElement | null): void {
    queueTriggerRef.current = trigger;
    setQueueDetailReceiptId(receiptId);
  }

  async function handleQueueClaimConfirm(): Promise<void> {
    if (queueClaimTarget === null || queueClaimTarget.status !== "approved") return;
    queueFocusPendingRef.current = true;
    const succeeded = await queueFlow.claimTarget({
      targetId: queueClaimTarget.id,
      expectedRevision: queueClaimTarget.revision,
      confirmedBindingSha256: queueClaimTarget.bindingSha256,
      idempotencyKey: newQueueIdempotencyKey(),
      ...(selectedQueueOutcome === undefined ? {} : { simulatedOutcome: selectedQueueOutcome }),
    });
    if (succeeded) setQueueClaimTargetId(null);
  }

  async function handleQueueRetryConfirm(): Promise<void> {
    if (queueRetryAttempt === null) return;
    queueFocusPendingRef.current = true;
    const succeeded = await queueFlow.retryAttempt({
      attemptId: queueRetryAttempt.id,
      expectedAttemptRevision: queueRetryAttempt.revision,
      idempotencyKey: newQueueIdempotencyKey(),
      ...(selectedQueueOutcome === undefined ? {} : { simulatedOutcome: selectedQueueOutcome }),
    });
    if (succeeded) setQueueRetryAttemptId(null);
  }

  async function handleQueueReconcileSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (queueReconcileAttempt === null) return;
    queueFocusPendingRef.current = true;
    const succeeded = await queueFlow.reconcileAttempt({
      attemptId: queueReconcileAttempt.id,
      expectedAttemptRevision: queueReconcileAttempt.revision,
      idempotencyKey: newQueueIdempotencyKey(),
      resolvedOutcome: queueReconcileOutcome,
    });
    if (succeeded) setQueueReconcileAttemptId(null);
  }

  function handleQueueReloadConflict(): void {
    void queueFlow.reloadAfterConflict().then((succeeded) => {
      if (!succeeded) return;
      const heading = queueHeadingRef.current;
      heading?.scrollIntoView({ block: "start" });
      heading?.focus({ preventScroll: true });
    });
  }

  function queueProblemAlert(
    problem: NonNullable<typeof queueSnapshot.actionProblem>,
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
              disabled={queueBusy}
              onClick={handleQueueReloadConflict}
              size="sm"
              type="button"
              variant="secondary"
            >
              {queueSnapshot.reloading ? "불러오는 중…" : reloadLabel}
            </Button>
          </div>
        ) : null}
      </Alert>
    );
  }

  function problemAlert(
    problem: NonNullable<typeof snapshot.actionProblem>,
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
              onClick={handleReloadConflict}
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

  function renderWeekGrid() {
    return (
      <div className="calendar-scroll">
        <div className="calendar-grid week">
          {weekDays.map((day) => {
            const dayTargets = byDay.get(day.key) ?? [];
            return (
              <div className={`cal-day-col${day.isToday ? " is-today" : ""}`} key={day.key}>
                <div className="cal-day-head">
                  <span className="cal-day-name">{day.dayName}</span>
                  <span className="cal-day-date">{day.dateLabel}</span>
                </div>
                <div className="cal-day-events">
                  {dayTargets.length > 0 ? (
                    dayTargets.map((target) => (
                      <Button
                        className={`cal-event is-${target.status}`}
                        key={target.id}
                        onClick={(event) => openReview(target.id, event.currentTarget)}
                        size="sm"
                        type="button"
                        variant="ghost"
                      >
                        <span className="cal-event-top">
                          <span className="cal-event-time">
                            {formatHourMinute(Date.parse(target.scheduledAt))}
                          </span>
                          <span className="cal-event-status">
                            {TARGET_STATUS_LABELS[target.status]}
                          </span>
                        </span>
                        <span className="cal-event-title">{target.title}</span>
                        <span className="tv-sr-only">{` · ${formatKstDateTime(Date.parse(target.scheduledAt))} · ${CHANNEL_LABELS[target.channel]}`}</span>
                      </Button>
                    ))
                  ) : (
                    <span className="cal-day-empty">–</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  function renderMonthGrid() {
    return (
      <div className="calendar-scroll">
        <div className="month-wrap">
          <div className="cal-month-dow">
            {MONTH_WEEKDAYS_KO.map((day) => (
              <span key={day}>{day}</span>
            ))}
          </div>
          <div className="calendar-grid month">
            {monthCells.map((cell) => {
              const dayTargets = byDay.get(cell.key) ?? [];
              return (
                <fieldset
                  aria-label={`${formatDateLong(cell.dayStart)}${cell.inMonth ? "" : " · 다른 달"}`}
                  className={`cal-month-cell${cell.inMonth ? "" : " is-outside"}${cell.isToday ? " is-today" : ""}`}
                  key={cell.key}
                >
                  <span aria-hidden="true" className="cal-month-day">
                    {cell.dayLabel}
                  </span>
                  {dayTargets.length > 0 ? (
                    <div className="cal-month-events">
                      {dayTargets.slice(0, 3).map((target) => (
                        <Button
                          className={`cal-month-chip is-${target.status}`}
                          key={target.id}
                          onClick={(event) => openReview(target.id, event.currentTarget)}
                          size="sm"
                          type="button"
                          variant="ghost"
                        >
                          <span className="cal-chip-time">
                            {formatHourMinute(Date.parse(target.scheduledAt))}
                          </span>
                          <span className="cal-month-chip-text">{target.title}</span>
                          <span className="tv-sr-only">{` · ${formatKstDateTime(Date.parse(target.scheduledAt))}`}</span>
                        </Button>
                      ))}
                      {dayTargets.length > 3 ? (
                        <span className="cal-month-more">+{dayTargets.length - 3}개 더</span>
                      ) : null}
                    </div>
                  ) : null}
                </fieldset>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  function renderCreateSection() {
    const hasJobAndArtifact = snapshot.jobs.length > 0 && snapshot.artifacts.length > 0;
    return (
      <section className="target-section flat-block" aria-labelledby="target-create-heading">
        <div className="flat-block-head">
          <h2 className="section-heading" id="target-create-heading">
            타겟 리뷰 예약 만들기
          </h2>
        </div>
        {!hasJobAndArtifact ? (
          <EmptyState
            action={
              <Button asChild className="ctl" size="sm" variant="primary">
                <a href="#/video">로컬 비디오에서 렌더 작업과 아티팩트 만들기</a>
              </Button>
            }
            description="타겟은 렌더 작업의 미디어 아티팩트 해시와 채널·계정·문구·KST 슬롯에 묶입니다. 로컬 비디오 스튜디오에서 렌더 작업과 아티팩트를 먼저 저장해 주세요."
            title="저장된 렌더 작업이나 미디어 아티팩트가 없습니다"
          />
        ) : (
          <form
            className="target-form"
            noValidate
            onSubmit={(event) => void handleCreateSubmit(event)}
          >
            <div className="target-form-grid">
              <Field className="form-field" id="target-create-job" label="렌더 작업" required>
                <Select
                  disabled={busy}
                  onValueChange={(value) => {
                    flow.selectJob(value);
                    const nextJob = snapshot.jobs.find((job) => job.id === value);
                    if (nextJob !== undefined) {
                      const copy = copyDefaultsFor(nextJob.snapshot.channelCopies, nextJob.channel);
                      setCreateForm((previous) => ({
                        ...previous,
                        title: copy.title,
                        caption: copy.caption,
                      }));
                      seededJobIdRef.current = nextJob.id;
                    }
                  }}
                  value={snapshot.selectedJobId ?? ""}
                >
                  <SelectTrigger className="ctl-input" id="target-create-job">
                    <SelectValue placeholder="렌더 작업 선택" />
                  </SelectTrigger>
                  <SelectContent>
                    {snapshot.jobs.map((job) => (
                      <SelectItem key={job.id} value={job.id}>
                        {job.snapshot.name} · r{job.revision} · {FORMAT_LABELS[job.format]} ·{" "}
                        {CHANNEL_LABELS[job.channel]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field
                className="form-field"
                error={createTouched ? createErrors.artifact : undefined}
                id="target-create-artifact"
                label="미디어 아티팩트"
                required
              >
                <Select
                  disabled={busy}
                  onValueChange={(value) => {
                    flow.selectArtifact(value);
                  }}
                  value={snapshot.selectedArtifactId ?? ""}
                >
                  <SelectTrigger
                    aria-invalid={createTouched && createErrors.artifact !== undefined}
                    className="ctl-input"
                    id="target-create-artifact"
                  >
                    <SelectValue placeholder="미디어 아티팩트 선택" />
                  </SelectTrigger>
                  <SelectContent>
                    {jobArtifacts.map((artifact) => (
                      <SelectItem key={artifact.id} value={artifact.id}>
                        {artifact.filename} · {artifact.kind} ·{" "}
                        {artifact.byteSize.toLocaleString("ko-KR")} bytes ·{" "}
                        {artifact.sha256.slice(0, 12)}…
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
            {selectedJob !== null ? (
              <p className="field-hint" id="target-create-job-hint">
                선택한 렌더 작업 스냅샷 · 작업 r{selectedJob.revision} · 초안 r
                {selectedJob.draftRevision} · 브랜드 r{selectedJob.brandRevision} · 형식{" "}
                {FORMAT_LABELS[selectedJob.format]} · 채널 {CHANNEL_LABELS[selectedJob.channel]}{" "}
                (형식과 채널은 렌더 작업과 정확히 일치해야 합니다.)
              </p>
            ) : null}
            <div className="target-form-grid">
              <Field
                className="form-field"
                error={createTouched ? createErrors.account : undefined}
                id="target-create-account"
                label="모의 채널 계정"
                required
              >
                <Input
                  aria-describedby="target-create-account-hint"
                  aria-invalid={createTouched && createErrors.account !== undefined}
                  autoComplete="off"
                  className="ctl-input"
                  disabled={busy}
                  id="target-create-account"
                  onChange={(event) => {
                    setCreateTouched(true);
                    setCreateForm((previous) => ({ ...previous, account: event.target.value }));
                  }}
                  value={createForm.account}
                />
              </Field>
              <Field
                className="form-field"
                error={createTouched ? createErrors.title : undefined}
                id="target-create-title"
                label="채널 제목"
                required
              >
                <Input
                  aria-invalid={createTouched && createErrors.title !== undefined}
                  className="ctl-input"
                  disabled={busy}
                  id="target-create-title"
                  maxLength={TARGET_TITLE_MAX_LENGTH}
                  onChange={(event) => {
                    setCreateTouched(true);
                    setCreateForm((previous) => ({ ...previous, title: event.target.value }));
                  }}
                  value={createForm.title}
                />
              </Field>
            </div>
            <Field
              className="form-field"
              error={createTouched ? createErrors.caption : undefined}
              id="target-create-caption"
              label="채널 캡션"
              required
            >
              <Textarea
                aria-invalid={createTouched && createErrors.caption !== undefined}
                className="ctl-textarea"
                disabled={busy}
                id="target-create-caption"
                maxLength={TARGET_CAPTION_MAX_LENGTH}
                onChange={(event) => {
                  setCreateTouched(true);
                  setCreateForm((previous) => ({ ...previous, caption: event.target.value }));
                }}
                rows={2}
                value={createForm.caption}
              />
            </Field>
            <div className="target-form-grid">
              <Field
                className="form-field"
                description="Asia/Seoul (KST · UTC+9) 기준 날짜입니다."
                error={createTouched ? createErrors.scheduledDate : undefined}
                id="target-create-date"
                label="예약 날짜 (KST)"
                required
              >
                <Input
                  aria-invalid={createTouched && createErrors.scheduledDate !== undefined}
                  className="ctl-input"
                  disabled={busy}
                  id="target-create-date"
                  onChange={(event) => {
                    setCreateTouched(true);
                    setCreateForm((previous) => ({
                      ...previous,
                      scheduledDate: event.target.value,
                    }));
                  }}
                  type="date"
                  value={createForm.scheduledDate}
                />
              </Field>
              <Field
                className="form-field"
                description="Asia/Seoul (KST · UTC+9) 슬롯만 표시되며 UTC ISO 시각으로 저장됩니다."
                error={createTouched ? createErrors.scheduledTime : undefined}
                id="target-create-time"
                label={`예약 시간 (KST · ${snapshot.settings?.scheduleSlotMinutes ?? 15}분 슬롯)`}
                required
              >
                <Select
                  disabled={busy || createAvailableSlots.length === 0}
                  onValueChange={(value) => {
                    setCreateTouched(true);
                    setCreateForm((previous) => ({ ...previous, scheduledTime: value }));
                  }}
                  value={createForm.scheduledTime}
                >
                  <SelectTrigger
                    aria-invalid={createTouched && createErrors.scheduledTime !== undefined}
                    className="ctl-input"
                    id="target-create-time"
                  >
                    <SelectValue placeholder="사용 가능한 KST 슬롯 선택" />
                  </SelectTrigger>
                  <SelectContent>
                    {createAvailableSlots.map((time) => (
                      <SelectItem key={time} value={time}>
                        {time} KST (Asia/Seoul)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
            <p className="field-hint" id="target-create-account-hint">
              모의 계정 핸들은 로컬 메타데이터로만 저장됩니다. 채널 연결이 해제되면 연결된 예약
              승인이 자동으로 철회됩니다.
            </p>
            {createTouched && Object.keys(createErrors).length > 0 ? (
              <div className="field-error" id="target-create-errors" role="alert">
                <p>입력 내용을 확인해 주세요.</p>
                <ul>
                  {Object.values(createErrors).map((message) => (
                    <li key={message}>{message}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div className="form-actions target-form-actions">
              <Button
                className="ctl"
                disabled={busy || selectedJob === null || snapshot.selectedArtifactId === null}
                id="target-create-submit"
                size="sm"
                type="submit"
                variant="primary"
              >
                {snapshot.pendingAction === "create" && snapshot.submitting
                  ? "타겟 저장 중…"
                  : "타겟 초안 저장"}
              </Button>
              <p className="field-hint">
                저장된 타겟은 초안 상태로 시작합니다. 예약 승인은 검토 대화상자에서 정확한 스냅샷
                해시를 확인한 뒤 별도로 확정하며 실제 게시·업로드·외부 전송은 실행되지 않습니다.
              </p>
            </div>
          </form>
        )}
      </section>
    );
  }

  function renderReviewDialog() {
    if (reviewTarget === null) return null;
    const targetApproval = reviewApproval;
    const canApprove = reviewTarget.status !== "approved";
    const canRevoke = reviewTarget.status === "approved" || reviewTarget.status === "draft";
    return (
      <Dialog
        onOpenChange={(open) => {
          if (!open) setReviewTargetId(null);
        }}
        open
      >
        <DialogContent
          className="dialog-panel target-dialog"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (!focusTargetOnClose(reviewTriggerRef.current)) {
              focusTargetOnClose(targetHeadingRef.current);
            }
          }}
        >
          <div className="dialog-head">
            <span className="dialog-mode">타겟 검토</span>
            <DialogClose asChild>
              <IconButton
                aria-label="타겟 검토 닫기"
                className="ctl-icon"
                size="sm"
                variant="ghost"
              >
                <CloseIcon />
              </IconButton>
            </DialogClose>
          </div>
          <DialogTitle>{reviewTarget.title}</DialogTitle>
          <DialogDescription>
            {CHANNEL_LABELS[reviewTarget.channel]} · {reviewTarget.account} · 정확한 미디어 해시와
            문구·KST 슬롯 스냅샷에 묶인 예약 승인 검토입니다. 실제 업로드는 실행되지 않습니다.
          </DialogDescription>
          <dl className="detail-list target-detail-list">
            <div className="detail-row">
              <dt>상태</dt>
              <dd>
                <Badge variant={targetStatusVariant(reviewTarget.status)}>
                  {TARGET_STATUS_LABELS[reviewTarget.status]}
                </Badge>
              </dd>
            </div>
            <div className="detail-row">
              <dt>타겟 ID · 리비전</dt>
              <dd>
                <code className="cost-code">{reviewTarget.id}</code> · r{reviewTarget.revision}
              </dd>
            </div>
            <div className="detail-row">
              <dt>예약 KST</dt>
              <dd>
                {formatKstDateTime(Date.parse(reviewTarget.scheduledAt))} · Asia/Seoul (UTC+9)
              </dd>
            </div>
            <div className="detail-row">
              <dt>예약 UTC 저장값</dt>
              <dd>
                <code className="cost-code">{reviewTarget.scheduledAt}</code>
              </dd>
            </div>
            <div className="detail-row">
              <dt>채널 · 계정 · 형식</dt>
              <dd>
                {CHANNEL_LABELS[reviewTarget.channel]} · {reviewTarget.account} ·{" "}
                {FORMAT_LABELS[reviewTarget.format]}
              </dd>
            </div>
            <div className="detail-row">
              <dt>채널 제목</dt>
              <dd>{reviewTarget.title}</dd>
            </div>
            <div className="detail-row">
              <dt>채널 캡션</dt>
              <dd>{reviewTarget.caption}</dd>
            </div>
            <div className="detail-row">
              <dt>미디어 아티팩트</dt>
              <dd>
                {reviewTarget.mediaFilename} · {reviewTarget.mediaKind} ·{" "}
                {reviewTarget.mediaMimeType} · {reviewTarget.mediaByteSize.toLocaleString("ko-KR")}{" "}
                bytes
              </dd>
            </div>
            <div className="detail-row">
              <dt>미디어 SHA-256</dt>
              <dd>
                <code className="cost-code">{reviewTarget.mediaSha256}</code>
              </dd>
            </div>
            <div className="detail-row">
              <dt>스냅샷 바인딩</dt>
              <dd>
                작업 r{reviewTarget.jobRevision} · 초안 r{reviewTarget.draftRevision} · 브랜드 r
                {reviewTarget.brandRevision} ·{" "}
                <code className="cost-code">{reviewTarget.bindingSha256}</code>
              </dd>
            </div>
            <div className="detail-row">
              <dt>예약 승인</dt>
              <dd>
                {targetApproval === null ? (
                  "아직 승인 기록이 없습니다."
                ) : (
                  <>
                    <Badge variant={targetApprovalVariant(targetApproval.status)}>
                      {TARGET_APPROVAL_LABELS[targetApproval.status]}
                    </Badge>{" "}
                    <code className="cost-code">{targetApproval.id}</code> · 승인{" "}
                    {formatKstDateTime(Date.parse(targetApproval.approvedAt))}
                    {targetApproval.revokedAt !== null
                      ? ` · 철회 ${formatKstDateTime(Date.parse(targetApproval.revokedAt))} (${targetApproval.revokeReason === null ? "사유 없음" : REVOKE_REASON_LABELS[targetApproval.revokeReason]})`
                      : ""}
                  </>
                )}
              </dd>
            </div>
            <div className="detail-row">
              <dt>워크스페이스</dt>
              <dd>{workspaceName}</dd>
            </div>
          </dl>
          <p className="detail-note">
            예약 승인은 현재 렌더 작업·초안·브랜드·미디어 아티팩트·문구·채널·계정·KST 슬롯
            스냅샷에만 유효합니다. 문구·미디어·계정·시간을 바꾸거나 채널 연결을 해제하면 승인이
            자동으로 철회됩니다.
          </p>
          <div className="dialog-actions target-dialog-actions">
            <Button
              className="ctl"
              disabled={busy}
              onClick={(event) => {
                event.preventDefault();
                setReviewTargetId(null);
                openEdit(reviewTarget, reviewTriggerRef.current);
              }}
              size="sm"
              type="button"
              variant="secondary"
            >
              수정
            </Button>
            {canApprove ? (
              <Button
                className="ctl"
                disabled={busy}
                id={`target-approve-${reviewTarget.id}`}
                onClick={(event) => {
                  openConfirm("approve", reviewTarget.id, event.currentTarget);
                }}
                size="sm"
                type="button"
                variant="primary"
              >
                {snapshot.pendingAction === "approve" && snapshot.submitting
                  ? "승인 처리 중…"
                  : "예약 승인 확정"}
              </Button>
            ) : null}
            {canRevoke ? (
              <Button
                className="ctl"
                disabled={busy}
                id={`target-revoke-${reviewTarget.id}`}
                onClick={(event) => {
                  openConfirm("revoke", reviewTarget.id, event.currentTarget);
                }}
                size="sm"
                type="button"
                variant="secondary"
              >
                {snapshot.pendingAction === "revoke" && snapshot.submitting
                  ? "철회 처리 중…"
                  : reviewTarget.status === "draft"
                    ? "초안 해제"
                    : "예약 승인 철회"}
              </Button>
            ) : null}
            <DialogClose asChild>
              <Button className="ctl" size="sm" type="button" variant="ghost">
                닫기
              </Button>
            </DialogClose>
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  function renderEditDialog() {
    if (editTarget === null) return null;
    return (
      <Dialog
        onOpenChange={(open) => {
          if (!open) setEditTargetId(null);
        }}
        open
      >
        <DialogContent
          className="dialog-panel target-dialog"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (!focusTargetOnClose(editTriggerRef.current)) {
              focusTargetOnClose(targetHeadingRef.current);
            }
          }}
        >
          <div className="dialog-head">
            <span className="dialog-mode">타겟 수정</span>
            <DialogClose asChild>
              <IconButton
                aria-label="타겟 수정 닫기"
                className="ctl-icon"
                size="sm"
                variant="ghost"
              >
                <CloseIcon />
              </IconButton>
            </DialogClose>
          </div>
          <DialogTitle>타겟 수정 · {editTarget.title}</DialogTitle>
          <DialogDescription>
            승인된 타겟의 문구·미디어·계정·시간을 바꾸면 기존 예약 승인이 즉시 철회되며 다시
            검토하고 승인해야 합니다. 현재 워크스페이스 채널 연결과 슬롯 규칙도 다시 검사합니다.
          </DialogDescription>
          <form
            className="target-form"
            noValidate
            onSubmit={(event) => void handleEditSubmit(event)}
          >
            <Field
              className="form-field"
              id="target-edit-artifact"
              label="미디어 아티팩트"
              required
              error={editTouched ? editErrors.artifact : undefined}
            >
              <Select
                disabled={busy}
                onValueChange={(value) => {
                  setEditTouched(true);
                  setEditForm((previous) => ({ ...previous, artifactId: value }));
                }}
                value={editForm.artifactId}
              >
                <SelectTrigger className="ctl-input" id="target-edit-artifact">
                  <SelectValue placeholder="미디어 아티팩트 선택" />
                </SelectTrigger>
                <SelectContent>
                  {editArtifacts.map((artifact) => (
                    <SelectItem key={artifact.id} value={artifact.id}>
                      {artifact.filename} · {artifact.kind} · {artifact.sha256.slice(0, 12)}…
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <div className="target-form-grid">
              <Field
                className="form-field"
                error={editTouched ? editErrors.account : undefined}
                id="target-edit-account"
                label="모의 채널 계정"
                required
              >
                <Input
                  aria-invalid={editTouched && editErrors.account !== undefined}
                  className="ctl-input"
                  disabled={busy}
                  id="target-edit-account"
                  onChange={(event) => {
                    setEditTouched(true);
                    setEditForm((previous) => ({ ...previous, account: event.target.value }));
                  }}
                  value={editForm.account}
                />
              </Field>
              <Field
                className="form-field"
                error={editTouched ? editErrors.title : undefined}
                id="target-edit-title"
                label="채널 제목"
                required
              >
                <Input
                  aria-invalid={editTouched && editErrors.title !== undefined}
                  className="ctl-input"
                  disabled={busy}
                  id="target-edit-title"
                  maxLength={TARGET_TITLE_MAX_LENGTH}
                  onChange={(event) => {
                    setEditTouched(true);
                    setEditForm((previous) => ({ ...previous, title: event.target.value }));
                  }}
                  value={editForm.title}
                />
              </Field>
            </div>
            <Field
              className="form-field"
              error={editTouched ? editErrors.caption : undefined}
              id="target-edit-caption"
              label="채널 캡션"
              required
            >
              <Textarea
                aria-invalid={editTouched && editErrors.caption !== undefined}
                className="ctl-textarea"
                disabled={busy}
                id="target-edit-caption"
                maxLength={TARGET_CAPTION_MAX_LENGTH}
                onChange={(event) => {
                  setEditTouched(true);
                  setEditForm((previous) => ({ ...previous, caption: event.target.value }));
                }}
                rows={2}
                value={editForm.caption}
              />
            </Field>
            <div className="target-form-grid">
              <Field
                className="form-field"
                error={editTouched ? editErrors.scheduledDate : undefined}
                id="target-edit-date"
                label="예약 날짜 (KST)"
                required
                description="Asia/Seoul (KST · UTC+9) 기준"
              >
                <Input
                  aria-invalid={editTouched && editErrors.scheduledDate !== undefined}
                  className="ctl-input"
                  disabled={busy}
                  id="target-edit-date"
                  onChange={(event) => {
                    setEditTouched(true);
                    setEditForm((previous) => ({ ...previous, scheduledDate: event.target.value }));
                  }}
                  type="date"
                  value={editForm.scheduledDate}
                />
              </Field>
              <Field
                className="form-field"
                error={editTouched ? editErrors.scheduledTime : undefined}
                id="target-edit-time"
                label={`예약 시간 (KST · ${snapshot.settings?.scheduleSlotMinutes ?? 15}분 슬롯)`}
                required
                description="사용 가능한 KST 슬롯만 표시됩니다."
              >
                <Select
                  disabled={busy || editAvailableSlots.length === 0}
                  onValueChange={(value) => {
                    setEditTouched(true);
                    setEditForm((previous) => ({ ...previous, scheduledTime: value }));
                  }}
                  value={editForm.scheduledTime}
                >
                  <SelectTrigger className="ctl-input" id="target-edit-time">
                    <SelectValue placeholder="사용 가능한 KST 슬롯 선택" />
                  </SelectTrigger>
                  <SelectContent>
                    {editAvailableSlots.map((time) => (
                      <SelectItem key={time} value={time}>
                        {time} KST (Asia/Seoul)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
            <p className="field-hint">
              {editJob !== null
                ? `고정 렌더 작업 ${editJob.snapshot.name} · ${FORMAT_LABELS[editJob.format]} · ${CHANNEL_LABELS[editJob.channel]}`
                : "고정 렌더 작업 스냅샷"}
            </p>
            {editTouched && Object.keys(editErrors).length > 0 ? (
              <div className="field-error" id="target-edit-errors" role="alert">
                <p>입력 내용을 확인해 주세요.</p>
                <ul>
                  {Object.values(editErrors).map((message) => (
                    <li key={message}>{message}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div className="dialog-actions">
              <DialogClose asChild>
                <Button className="ctl" size="sm" type="button" variant="ghost">
                  취소
                </Button>
              </DialogClose>
              <Button
                className="ctl"
                disabled={busy || Object.keys(editErrors).length > 0}
                id="target-edit-submit"
                size="sm"
                type="submit"
                variant="primary"
              >
                {snapshot.pendingAction === "save" && snapshot.submitting
                  ? "저장 중…"
                  : "변경 저장"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    );
  }

  function renderConfirmDialog() {
    if (confirmTarget === null || confirmAction === null) return null;
    const isApprove = confirmAction.kind === "approve";
    const isDraftRelease = !isApprove && confirmTarget.status === "draft";
    return (
      <AlertDialog
        onOpenChange={(open) => {
          if (!open) setConfirmAction(null);
        }}
        open
      >
        <AlertDialogContent
          className="dialog-panel target-dialog"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (confirmFocusPendingRef.current) return;
            if (!focusTargetOnClose(confirmTriggerRef.current)) {
              focusTargetOnClose(targetHeadingRef.current);
            }
          }}
        >
          <AlertDialogTitle>
            {isApprove
              ? "정확한 스냅샷으로 예약 승인을 확정할까요?"
              : isDraftRelease
                ? "초안 타겟을 해제할까요?"
                : "예약 승인을 철회할까요?"}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {isApprove
              ? "이 승인은 현재 미디어 해시·문구·채널·계정·KST 슬롯 스냅샷에만 묶이며 실제 게시나 업로드는 실행되지 않습니다. 문구·미디어·계정·시간을 바꾸거나 채널 연결을 해제하면 자동으로 철회됩니다."
              : isDraftRelease
                ? "초안 타겟을 해제하면 철회 상태로 전환되어 KST 슬롯 점유가 풀립니다. 이후 수정하거나 다시 명시적으로 승인할 수 있으며 실제 게시는 실행되지 않습니다."
                : "철회하면 이 타겟은 승인 상태에서 제거되며 다시 게시 승인을 받을 수 없습니다. 이후 수정하거나 다시 명시적으로 승인해야 합니다."}
          </AlertDialogDescription>
          <dl className="detail-list target-detail-list" id="target-confirm-summary">
            <div className="detail-row">
              <dt>타겟</dt>
              <dd>{confirmTarget.title}</dd>
            </div>
            <div className="detail-row">
              <dt>예약 KST · UTC</dt>
              <dd>
                {formatKstDateTime(Date.parse(confirmTarget.scheduledAt))} ·{" "}
                <code className="cost-code">{confirmTarget.scheduledAt}</code>
              </dd>
            </div>
            <div className="detail-row">
              <dt>채널 · 계정 · 형식</dt>
              <dd>
                {CHANNEL_LABELS[confirmTarget.channel]} · {confirmTarget.account} ·{" "}
                {FORMAT_LABELS[confirmTarget.format]}
              </dd>
            </div>
            <div className="detail-row">
              <dt>미디어 해시 · 스냅샷 바인딩</dt>
              <dd>
                <code className="cost-code">{confirmTarget.mediaSha256}</code> ·{" "}
                <code className="cost-code">{confirmTarget.bindingSha256}</code>
              </dd>
            </div>
            {confirmApproval !== null ? (
              <div className="detail-row">
                <dt>현재 승인</dt>
                <dd>
                  <code className="cost-code">{confirmApproval.id}</code> ·{" "}
                  {TARGET_APPROVAL_LABELS[confirmApproval.status]}
                </dd>
              </div>
            ) : null}
          </dl>
          <div className="dialog-actions">
            <AlertDialogCancel className="ctl" type="button">
              취소
            </AlertDialogCancel>
            <AlertDialogAction
              className="ctl"
              onClick={() => {
                void handleConfirmAction();
              }}
              type="button"
            >
              {isApprove ? "승인 확정" : isDraftRelease ? "초안 해제" : "승인 철회"}
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    );
  }

  function renderQueueClaimDialog() {
    if (queueClaimTarget === null) return null;
    const target = queueClaimTarget;
    const previewOutcome = selectedQueueOutcome ?? publishDefaultOutcomeForChannel(target.channel);
    return (
      <AlertDialog
        onOpenChange={(open) => {
          if (!open) setQueueClaimTargetId(null);
        }}
        open
      >
        <AlertDialogContent
          className="dialog-panel queue-dialog"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (queueFocusPendingRef.current) return;
            if (!focusQueueOnClose(queueTriggerRef.current)) {
              focusQueueOnClose(queueHeadingRef.current);
            }
          }}
        >
          <AlertDialogTitle>승인된 타겟을 시뮬레이션 게시 큐에 클레임할까요?</AlertDialogTitle>
          <AlertDialogDescription>
            승인된 타겟 리비전과 스냅샷 바인딩을 다시 검증한 뒤 오프라인 시뮬레이션 게시 시도와
            멱등성 영수증을 SQLite에 기록합니다. 실제 소셜 업로드, 외부 요청, 유료 호출은 실행되지
            않습니다.
          </AlertDialogDescription>
          <dl className="detail-list queue-detail-list" id="queue-claim-summary">
            <div className="detail-row">
              <dt>타겟</dt>
              <dd>{target.title}</dd>
            </div>
            <div className="detail-row">
              <dt>타겟 ID · 리비전</dt>
              <dd>
                <code className="cost-code">{target.id}</code> · r{target.revision}
              </dd>
            </div>
            <div className="detail-row">
              <dt>채널 · 계정 · 형식</dt>
              <dd>
                {CHANNEL_LABELS[target.channel]} · {target.account} · {FORMAT_LABELS[target.format]}
              </dd>
            </div>
            <div className="detail-row">
              <dt>예약 KST · UTC</dt>
              <dd>
                {formatKstDateTime(Date.parse(target.scheduledAt))} ·{" "}
                <code className="cost-code">{target.scheduledAt}</code>
              </dd>
            </div>
            <div className="detail-row">
              <dt>스냅샷 바인딩</dt>
              <dd>
                <code className="cost-code">{target.bindingSha256}</code>
              </dd>
            </div>
            <div className="detail-row">
              <dt>시뮬레이션 결과</dt>
              <dd>
                {QUEUE_OUTCOME_LABELS[previewOutcome]} ({previewOutcome}) ·{" "}
                {selectedQueueOutcome === undefined
                  ? `채널 기본값 (${queueTargetOutcomeLabel(target.channel)})`
                  : "명시 선택"}
              </dd>
            </div>
            <div className="detail-row">
              <dt>실행 모드</dt>
              <dd>simulated only · 외부 전송 없음 · 외부 호스팅 고정 OFF</dd>
            </div>
          </dl>
          <div className="dialog-actions">
            <AlertDialogCancel className="ctl" type="button">
              취소
            </AlertDialogCancel>
            <AlertDialogAction
              className="ctl"
              disabled={queueSnapshot.submitting}
              id="queue-claim-confirm-action"
              onClick={() => {
                void handleQueueClaimConfirm();
              }}
              type="button"
            >
              시뮬레이션 클레임 확정
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    );
  }

  function renderQueueRetryDialog() {
    if (queueRetryAttempt === null || queueRetryReceipt === null) return null;
    const attempt = queueRetryAttempt;
    const receipt = queueRetryReceipt;
    const previewOutcome = selectedQueueOutcome ?? publishDefaultOutcomeForChannel(attempt.channel);
    return (
      <AlertDialog
        onOpenChange={(open) => {
          if (!open) setQueueRetryAttemptId(null);
        }}
        open
      >
        <AlertDialogContent
          className="dialog-panel queue-dialog"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (queueFocusPendingRef.current) return;
            if (!focusQueueOnClose(queueTriggerRef.current)) {
              focusQueueOnClose(queueHeadingRef.current);
            }
          }}
        >
          <AlertDialogTitle>실패한 시뮬레이션 게시를 재시도할까요?</AlertDialogTitle>
          <AlertDialogDescription>
            실패한 영수증에 연결된 승인 타겟 스냅샷과 재시도 한도({PUBLISH_MAX_ATTEMPTS}회)를 다시
            검사한 뒤 새 시도와 새 멱등성 영수증을 기록합니다. 미확인(unknown) 영수증은 먼저
            조정해야 하며 실제 업로드는 실행되지 않습니다.
          </AlertDialogDescription>
          <dl className="detail-list queue-detail-list" id="queue-retry-summary">
            <div className="detail-row">
              <dt>이전 시도 · 영수증</dt>
              <dd>
                <code className="cost-code">{attempt.id}</code> · 시도 {attempt.attemptNumber}/
                {PUBLISH_MAX_ATTEMPTS} · {QUEUE_OUTCOME_LABELS[receipt.outcome]}
              </dd>
            </div>
            <div className="detail-row">
              <dt>영수증 참조 · 키</dt>
              <dd>
                <code className="cost-code">{receipt.reference}</code> ·{" "}
                <code className="cost-code">{attempt.idempotencyKey}</code>
              </dd>
            </div>
            <div className="detail-row">
              <dt>타겟 · 채널 · 형식</dt>
              <dd>
                {attempt.title} · {CHANNEL_LABELS[attempt.channel]} · {attempt.account} ·{" "}
                {FORMAT_LABELS[attempt.format]}
              </dd>
            </div>
            <div className="detail-row">
              <dt>스냅샷 바인딩</dt>
              <dd>
                <code className="cost-code">{attempt.bindingSha256}</code>
              </dd>
            </div>
            <div className="detail-row">
              <dt>다음 시뮬레이션 결과</dt>
              <dd>
                {QUEUE_OUTCOME_LABELS[previewOutcome]} ({previewOutcome}) ·{" "}
                {selectedQueueOutcome === undefined ? "채널 기본값" : "명시 선택"}
              </dd>
            </div>
            <div className="detail-row">
              <dt>실행 모드</dt>
              <dd>simulated only · 외부 전송 없음</dd>
            </div>
          </dl>
          <div className="dialog-actions">
            <AlertDialogCancel className="ctl" type="button">
              취소
            </AlertDialogCancel>
            <AlertDialogAction
              className="ctl"
              disabled={queueSnapshot.submitting}
              id="queue-retry-confirm-action"
              onClick={() => {
                void handleQueueRetryConfirm();
              }}
              type="button"
            >
              제한된 재시도 확정
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    );
  }

  function renderQueueReconcileDialog() {
    if (queueReconcileAttempt === null || queueReconcileReceipt === null) return null;
    const attempt = queueReconcileAttempt;
    const receipt = queueReconcileReceipt;
    return (
      <Dialog
        onOpenChange={(open) => {
          if (!open) setQueueReconcileAttemptId(null);
        }}
        open
      >
        <DialogContent
          className="dialog-panel queue-dialog"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (queueFocusPendingRef.current) return;
            if (!focusQueueOnClose(queueTriggerRef.current)) {
              focusQueueOnClose(queueHeadingRef.current);
            }
          }}
        >
          <div className="dialog-head">
            <span className="dialog-mode">미확인 영수증 조정</span>
            <DialogClose asChild>
              <IconButton
                aria-label="미확인 영수증 조정 닫기"
                className="ctl-icon"
                size="sm"
                variant="ghost"
              >
                <CloseIcon />
              </IconButton>
            </DialogClose>
          </div>
          <DialogTitle>미확인(unknown) 영수증을 조정합니다</DialogTitle>
          <DialogDescription>
            응답이 불확실했던 시뮬레이션 게시 시도의 최종 결과를 확정합니다. 조정 전에는 재시도할 수
            없으며, 조정 결과도 로컬 SQLite 영수증과 이벤트에만 기록됩니다.
          </DialogDescription>
          <dl className="detail-list queue-detail-list" id="queue-reconcile-summary">
            <div className="detail-row">
              <dt>미확인 시도</dt>
              <dd>
                <code className="cost-code">{attempt.id}</code> · 시도 {attempt.attemptNumber}/
                {PUBLISH_MAX_ATTEMPTS} · r{attempt.revision}
              </dd>
            </div>
            <div className="detail-row">
              <dt>미확인 영수증</dt>
              <dd>
                <code className="cost-code">{receipt.reference}</code> ·{" "}
                {QUEUE_OUTCOME_LABELS[receipt.outcome]} ·{" "}
                {formatKstDateTime(Date.parse(attempt.createdAt))}
              </dd>
            </div>
            <div className="detail-row">
              <dt>타겟 · 스냅샷 바인딩</dt>
              <dd>
                {attempt.title} · <code className="cost-code">{attempt.bindingSha256}</code>
              </dd>
            </div>
          </dl>
          <form
            className="queue-reconcile-form"
            noValidate
            onSubmit={(event) => void handleQueueReconcileSubmit(event)}
          >
            <Field
              className="form-field"
              description="조정 결과는 최종 영수증 outcome으로 저장되며 failed로 조정된 경우에만 제한된 재시도가 가능합니다."
              id="queue-reconcile-outcome"
              label="조정 결과"
              required
            >
              <Select
                disabled={queueSnapshot.submitting}
                onValueChange={(value) => {
                  if (isPublishResolutionOutcome(value)) setQueueReconcileOutcome(value);
                }}
                value={queueReconcileOutcome}
              >
                <SelectTrigger className="ctl-input" id="queue-reconcile-outcome">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PUBLISH_RESOLUTION_OUTCOMES.map((outcome) => (
                    <SelectItem key={outcome} value={outcome}>
                      {QUEUE_OUTCOME_LABELS[outcome]} · {outcome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <div className="dialog-actions">
              <Button
                className="ctl"
                onClick={() => setQueueReconcileAttemptId(null)}
                size="sm"
                type="button"
                variant="secondary"
              >
                취소
              </Button>
              <Button
                className="ctl"
                disabled={queueSnapshot.submitting}
                id="queue-reconcile-submit"
                size="sm"
                type="submit"
                variant="primary"
              >
                {queueSnapshot.submitting ? "조정 기록 중…" : "조정 결과 확정"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    );
  }

  function renderQueueReceiptDialog() {
    if (queueDetailReceipt === null || queueDetailAttempt === null) return null;
    const receipt = queueDetailReceipt;
    const attempt = queueDetailAttempt;
    return (
      <Dialog
        onOpenChange={(open) => {
          if (!open) setQueueDetailReceiptId(null);
        }}
        open
      >
        <DialogContent
          className="dialog-panel queue-dialog"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (!focusQueueOnClose(queueTriggerRef.current)) {
              focusQueueOnClose(queueHeadingRef.current);
            }
          }}
        >
          <div className="dialog-head">
            <span className="dialog-mode">시뮬레이션 영수증 상세</span>
            <DialogClose asChild>
              <IconButton
                aria-label="영수증 상세 닫기"
                className="ctl-icon"
                size="sm"
                variant="ghost"
              >
                <CloseIcon />
              </IconButton>
            </DialogClose>
          </div>
          <DialogTitle>{receipt.title}</DialogTitle>
          <DialogDescription>
            완전 오프라인 시뮬레이션 게시 시도와 영수증의 감사 상세입니다. 외부 채널 응답이나 실제
            업로드는 존재하지 않습니다.
          </DialogDescription>
          <dl className="detail-list queue-detail-list" id="queue-receipt-detail">
            <div className="detail-row">
              <dt>영수증 ID · 결과</dt>
              <dd>
                <code className="cost-code">{receipt.id}</code> ·{" "}
                <Badge variant={queueOutcomeVariant(receipt.outcome)}>
                  {QUEUE_OUTCOME_LABELS[receipt.outcome]}
                </Badge>{" "}
                · {receipt.outcome}
              </dd>
            </div>
            <div className="detail-row">
              <dt>참조 · 메시지</dt>
              <dd>
                <code className="cost-code">{receipt.reference}</code> · {receipt.message}
              </dd>
            </div>
            <div className="detail-row">
              <dt>시도 ID · 번호 · 상태</dt>
              <dd>
                <code className="cost-code">{attempt.id}</code> · 시도 {attempt.attemptNumber}/
                {PUBLISH_MAX_ATTEMPTS} · {QUEUE_ATTEMPT_STATUS_LABELS[attempt.status]} · r
                {attempt.revision}
              </dd>
            </div>
            <div className="detail-row">
              <dt>이전 시도 ID</dt>
              <dd>
                {attempt.parentAttemptId === null ? (
                  "없음 (초기 클레임)"
                ) : (
                  <code className="cost-code">{attempt.parentAttemptId}</code>
                )}
              </dd>
            </div>
            <div className="detail-row">
              <dt>대상 · 타겟 리비전</dt>
              <dd>
                {receipt.title} · <code className="cost-code">{receipt.targetId}</code> · r
                {receipt.targetRevision}
              </dd>
            </div>
            <div className="detail-row">
              <dt>채널 · 계정 · 형식</dt>
              <dd>
                {CHANNEL_LABELS[receipt.channel]} · {receipt.account} ·{" "}
                {FORMAT_LABELS[receipt.format]}
              </dd>
            </div>
            <div className="detail-row">
              <dt>스냅샷 바인딩</dt>
              <dd>
                <code className="cost-code">{receipt.bindingSha256}</code>
              </dd>
            </div>
            <div className="detail-row">
              <dt>시도 멱등성 키</dt>
              <dd>
                <code className="cost-code">{attempt.idempotencyKey}</code> · 영수증 키{" "}
                <code className="cost-code">{receipt.idempotencyKey}</code>
              </dd>
            </div>
            <div className="detail-row">
              <dt>기록 시각 (KST · UTC)</dt>
              <dd>
                {formatKstDateTime(Date.parse(receipt.createdAt))} ·{" "}
                <code className="cost-code">{receipt.createdAt}</code>
              </dd>
            </div>
            <div className="detail-row">
              <dt>재시도 · 조정</dt>
              <dd>
                {receipt.retryable ? "재시도 가능" : "재시도 불필요"} ·{" "}
                {receipt.reconciledFromUnknown
                  ? `미확인에서 조정됨 · ${receipt.reconciledAt === null ? "시각 없음" : formatKstDateTime(Date.parse(receipt.reconciledAt))} · 키 ${receipt.reconciliationIdempotencyKey ?? "없음"}`
                  : "조정 이력 없음"}
              </dd>
            </div>
            <div className="detail-row">
              <dt>실행 모드</dt>
              <dd>simulated only · 외부 전송 없음 · 외부 호스팅 고정 OFF</dd>
            </div>
          </dl>
        </DialogContent>
      </Dialog>
    );
  }

  function renderQueueSection() {
    return (
      <section className="flat-block queue-panel" aria-labelledby="queue-title">
        <div className="flat-block-head">
          <div>
            <h2 className="section-heading" id="queue-title" ref={queueHeadingRef} tabIndex={-1}>
              시뮬레이션 게시 큐 · 영수증
            </h2>
            <p className="page-lead">
              KST 예약 시각이 지난 승인 타겟을 트랜잭션으로 클레임하고, 멱등성 영수증·제한된 재시도·
              미확인(unknown) 조정·로컬 이벤트를 SQLite에서 확인합니다. 모든 결과는 오프라인
              시뮬레이션이며 실제 소셜 업로드나 외부 요청은 실행되지 않습니다.
            </p>
          </div>
        </div>
        {queueSnapshot.loading ? (
          <div aria-busy="true" aria-live="polite" className="state-box" role="status">
            <Spinner label="시뮬레이션 게시 큐와 영수증을 불러오는 중" />
            <p>시뮬레이션 게시 큐와 영수증을 불러오는 중…</p>
          </div>
        ) : queueSnapshot.loadProblem !== null ? (
          <Alert
            className="alert-compact"
            role="alert"
            title={queueSnapshot.loadProblem.title}
            variant="danger"
          >
            <p>{queueSnapshot.loadProblem.detail}</p>
            <div className="alert-actions">
              <Button
                className="ctl"
                onClick={() => {
                  void queueFlow.load();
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
            <div className="queue-controls">
              <Field
                className="form-field"
                description="채널 기본값은 YouTube 게시, Instagram 업로드, TikTok 받은편지함 초안입니다. 모든 결과는 로컬 시뮬레이션입니다."
                id="queue-sim-outcome"
                label="시뮬레이션 결과 (오프라인 전용)"
              >
                <Select
                  disabled={queueBusy}
                  onValueChange={(value) => {
                    if (value === "channel-default") {
                      setQueueOutcomeChoice("channel-default");
                      return;
                    }
                    if (QUEUE_OUTCOME_OPTIONS.some((option) => option.id === value)) {
                      setQueueOutcomeChoice(value as PublishOutcome);
                    }
                  }}
                  value={queueOutcomeChoice}
                >
                  <SelectTrigger className="ctl-input" id="queue-sim-outcome">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="channel-default">
                      채널 기본값 · YouTube 게시 / IG 업로드 / TikTok 받은편지함
                    </SelectItem>
                    {QUEUE_OUTCOME_OPTIONS.map((option) => (
                      <SelectItem key={option.id} value={option.id}>
                        {option.label} · {option.id}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <div className="queue-control-actions">
                <Button
                  className="ctl"
                  disabled={queueBusy}
                  onClick={() => {
                    void queueFlow.load();
                  }}
                  size="sm"
                  type="button"
                  variant="secondary"
                >
                  큐 새로고침
                </Button>
                <span className="count-note">
                  시도 {queueSnapshot.attempts.length}건 · 영수증 {queueSnapshot.receipts.length}건
                </span>
              </div>
            </div>

            {queueSnapshot.actionProblem !== null
              ? queueProblemAlert(
                  queueSnapshot.actionProblem,
                  "queue-action",
                  "최신 게시 큐 불러오기",
                )
              : null}
            {queueSnapshot.actionNotice !== null ? (
              <Alert className="alert-compact" role="status" variant="success">
                {queueSnapshot.actionNotice}
              </Alert>
            ) : null}
            {queueSnapshot.reloadProblem !== null ? (
              <Alert
                className="alert-compact"
                role="alert"
                title={queueSnapshot.reloadProblem.title}
                variant="danger"
              >
                <p>{queueSnapshot.reloadProblem.detail}</p>
              </Alert>
            ) : null}

            <section aria-labelledby="queue-due-title" className="queue-subsection">
              <h3 className="section-heading" id="queue-due-title">
                예약 시각이 지난 승인 타겟
              </h3>
              {dueApprovedTargets.length === 0 ? (
                <p className="field-hint">
                  현재 KST 시각 기준으로 예약 시각이 지난 승인 타겟이 없습니다. 타겟을 승인하고 예약
                  슬롯이 지나면 이 큐에서 시뮬레이션 클레임을 실행할 수 있습니다.
                </p>
              ) : (
                <div className="queue-due-list">
                  {dueApprovedTargets.map((target) => {
                    const attemptsForTarget = queueSnapshot.attempts.filter(
                      (attempt) =>
                        attempt.targetId === target.id &&
                        attempt.targetRevision === target.revision,
                    );
                    const latestAttempt = attemptsForTarget.sort(
                      (left, right) => right.attemptNumber - left.attemptNumber,
                    )[0];
                    const latestReceipt =
                      latestAttempt === undefined
                        ? undefined
                        : queueReceiptsByAttemptId.get(latestAttempt.id);
                    return (
                      <article className="queue-due-card" key={target.id}>
                        <div className="queue-due-copy">
                          <h4 className="job-title">{target.title}</h4>
                          <p className="job-meta">
                            {CHANNEL_LABELS[target.channel]} · {FORMAT_LABELS[target.format]} · 예약{" "}
                            {formatKstDateTime(Date.parse(target.scheduledAt))} · r{target.revision}
                          </p>
                          <p className="field-hint">
                            스냅샷 바인딩{" "}
                            <code className="cost-code">{target.bindingSha256.slice(0, 16)}…</code>{" "}
                            · {target.account}
                          </p>
                        </div>
                        {latestAttempt === undefined ? (
                          <Button
                            className="ctl"
                            disabled={queueBusy || busy}
                            id={`queue-claim-${target.id}`}
                            onClick={(event) => openQueueClaim(target.id, event.currentTarget)}
                            size="sm"
                            type="button"
                            variant="primary"
                          >
                            시뮬레이션 게시 클레임
                          </Button>
                        ) : (
                          <div className="queue-due-state">
                            <Badge
                              variant={queueOutcomeVariant(
                                latestReceipt?.outcome ?? latestAttempt.status,
                              )}
                            >
                              {latestReceipt === undefined
                                ? QUEUE_ATTEMPT_STATUS_LABELS[latestAttempt.status]
                                : QUEUE_OUTCOME_LABELS[latestReceipt.outcome]}
                            </Badge>
                            <span className="job-status-note">
                              시도 {latestAttempt.attemptNumber}/{PUBLISH_MAX_ATTEMPTS} · 이미
                              클레임됨
                            </span>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            <section aria-labelledby="queue-attempts-title" className="queue-subsection">
              <h3 className="section-heading" id="queue-attempts-title">
                시뮬레이션 게시 시도와 영수증
              </h3>
              {queueSnapshot.attempts.length === 0 ? (
                <EmptyState
                  description="KST 예약 시각이 지난 승인 타겟을 클레임하면 시도·영수증·이벤트가 로컬 SQLite에 기록됩니다. 실제 업로드나 외부 전송은 없습니다."
                  title="아직 시뮬레이션 게시 시도가 없습니다"
                />
              ) : (
                <div className="queue-attempt-list">
                  {queueSnapshot.attempts.map((attempt) => {
                    const receipt = queueReceiptsByAttemptId.get(attempt.id);
                    if (receipt === undefined) return null;
                    const canRetry = queueRetryEligible(queueSnapshot, attempt, receipt);
                    const canReconcile = receipt.outcome === "unknown";
                    const isLatest =
                      latestQueueAttemptFor(queueSnapshot.attempts, attempt)?.id === attempt.id;
                    return (
                      <article
                        aria-label={`${attempt.title} ${QUEUE_OUTCOME_LABELS[receipt.outcome]} 시도 ${attempt.attemptNumber}`}
                        className="queue-attempt-card"
                        key={attempt.id}
                      >
                        <div className="queue-attempt-head">
                          <div className="queue-attempt-copy">
                            <div className="job-id-line">
                              <span className="job-id">{attempt.id.slice(0, 14)}…</span>
                              <span className="job-format">{CHANNEL_LABELS[attempt.channel]}</span>
                              <span className="job-format">
                                시도 {attempt.attemptNumber}/{PUBLISH_MAX_ATTEMPTS}
                              </span>
                            </div>
                            <h4 className="job-title">{attempt.title}</h4>
                            <p className="job-meta">
                              {formatKstDateTime(Date.parse(attempt.createdAt))} · UTC{" "}
                              {attempt.createdAt} · 시도 r{attempt.revision}
                            </p>
                            <p className="field-hint">
                              타겟 {attempt.targetId.slice(0, 14)}… r{attempt.targetRevision} ·{" "}
                              {attempt.account} · {FORMAT_LABELS[attempt.format]}
                            </p>
                            <div className="job-tags">
                              <span className="job-tag">키 {attempt.idempotencyKey}</span>
                              <span className="job-tag">영수증 {receipt.reference}</span>
                              <span className="job-tag">
                                바인딩 {attempt.bindingSha256.slice(0, 10)}…
                              </span>
                            </div>
                          </div>
                          <div className="queue-attempt-status">
                            <Badge variant={queueOutcomeVariant(receipt.outcome)}>
                              {QUEUE_OUTCOME_LABELS[receipt.outcome]}
                            </Badge>
                            <span className="job-status-note">
                              시도 상태 {QUEUE_ATTEMPT_STATUS_LABELS[attempt.status]} ·{" "}
                              {receipt.retryable
                                ? "재시도 가능"
                                : receipt.outcome === "unknown"
                                  ? "조정 필요"
                                  : "재시도 불필요"}
                            </span>
                          </div>
                        </div>
                        <div className="queue-attempt-actions">
                          <Button
                            className="ctl"
                            disabled={queueBusy}
                            onClick={(event) => openQueueReceipt(receipt.id, event.currentTarget)}
                            size="sm"
                            type="button"
                            variant="secondary"
                          >
                            영수증 상세
                          </Button>
                          {canReconcile ? (
                            <Button
                              className="ctl"
                              disabled={queueBusy}
                              onClick={(event) =>
                                openQueueReconcile(attempt.id, event.currentTarget)
                              }
                              size="sm"
                              type="button"
                              variant="primary"
                            >
                              미확인 조정
                            </Button>
                          ) : null}
                          {canRetry && isLatest ? (
                            <Button
                              className="ctl"
                              disabled={queueBusy}
                              onClick={(event) => openQueueRetry(attempt.id, event.currentTarget)}
                              size="sm"
                              type="button"
                              variant="primary"
                            >
                              실패 재시도
                            </Button>
                          ) : null}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            <section aria-labelledby="queue-events-title" className="queue-subsection">
              <h3 className="section-heading" id="queue-events-title">
                시뮬레이션 게시 이벤트 로그 (KST)
              </h3>
              <ol aria-label="시뮬레이션 게시 이벤트 로그" className="event-list queue-event-list">
                {queueSnapshot.events.length > 0 ? (
                  queueSnapshot.events.map((event) => (
                    <li
                      className={`event-item queue-event-item kind-${event.outcome}`}
                      key={event.id}
                    >
                      <time className="event-time" dateTime={event.occurredAt}>
                        {formatKstShort(Date.parse(event.occurredAt))}
                      </time>
                      <div className="event-body">
                        <span
                          className={`event-kind${event.outcome === "failed" ? " kind-failed" : event.outcome === "published" || event.outcome === "uploaded" || event.outcome === "inbox-draft" ? " kind-published" : ""}`}
                        >
                          {QUEUE_EVENT_KIND_LABELS[event.kind]}
                        </span>
                        <p className="event-text">
                          {queueEventText(event, queueAttemptsById)} ·{" "}
                          <span className="tv-sr-only">
                            {formatKstDateTime(Date.parse(event.occurredAt))} ·{" "}
                          </span>
                          <code className="cost-code">{event.id.slice(0, 14)}…</code>
                        </p>
                      </div>
                    </li>
                  ))
                ) : (
                  <li className="event-item">
                    <time className="event-time" dateTime={new Date(now).toISOString()}>
                      {formatKstShort(now)}
                    </time>
                    <div className="event-body">
                      <span className="event-kind">대기</span>
                      <p className="event-text">아직 시뮬레이션 게시 시도 이벤트가 없습니다.</p>
                    </div>
                  </li>
                )}
              </ol>
            </section>
          </>
        )}
      </section>
    );
  }

  return (
    <section className="view" id="view-calendar" aria-labelledby="calendar-title">
      <header className="page-head">
        <div className="page-head-copy">
          <h1 className="page-title" id="calendar-title" tabIndex={-1}>
            런치 캘린더 · 타겟 리뷰
          </h1>
          <p className="page-lead">
            저장된 타겟을 KST 슬롯과 채널별로 검토하고, 정확한 미디어 해시·문구·채널·계정·시간
            스냅샷에 묶인 예약 승인을 명시적으로 확정하거나 철회합니다. 모든 시간은 Asia/Seoul(KST)
            기준이며 UTC ISO로 저장되고 외부 전송은 없습니다.
          </p>
        </div>
        <ToggleGroup
          aria-label="채널 필터"
          className="channel-filters"
          onValueChange={changePlatformFilters}
          type="multiple"
          value={activePlatforms}
        >
          {PLATFORM_FILTERS.map((platform) => {
            const active = filters[platform.id];
            const count = snapshot.targets.filter(
              (target) => target.channel === platform.id,
            ).length;
            return (
              <Tooltip key={platform.id}>
                <TooltipTrigger asChild>
                  <ToggleGroupItem
                    aria-pressed={active}
                    className="filter-chip ctl"
                    data-state={active ? "on" : "off"}
                    value={platform.id}
                  >
                    <span>{platform.label}</span>
                    <span className="filter-count">{count}</span>
                  </ToggleGroupItem>
                </TooltipTrigger>
                <TooltipContent>{platform.title}</TooltipContent>
              </Tooltip>
            );
          })}
        </ToggleGroup>
      </header>

      {snapshot.loading ? (
        <div aria-busy="true" aria-live="polite" className="state-box" role="status">
          <Spinner label="저장된 타겟과 스케줄 상태를 불러오는 중" />
          <p>저장된 타겟과 스케줄 상태를 불러오는 중…</p>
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
          <section className="calendar-panel" aria-labelledby="calendar-panel-title">
            <h2 className="tv-sr-only" id="calendar-panel-title">
              저장된 타겟 캘린더 그리드
            </h2>
            <Tabs className="calendar-tabs" onValueChange={changeView} value={view}>
              <div className="calendar-top">
                <div className="calendar-range">
                  <div className="cal-nav">
                    <IconButton
                      aria-label="이전 기간"
                      className="ctl-icon"
                      onClick={() => shiftPeriod(-1)}
                      size="sm"
                      variant="outline"
                    >
                      <ChevronLeftIcon />
                    </IconButton>
                    <IconButton
                      aria-label="다음 기간"
                      className="ctl-icon"
                      onClick={() => shiftPeriod(1)}
                      size="sm"
                      variant="outline"
                    >
                      <ChevronRightIcon />
                    </IconButton>
                  </div>
                  <Button className="ctl" onClick={onToday} size="sm" variant="secondary">
                    오늘
                  </Button>
                  <span className="calendar-range-label">{rangeLabel}</span>
                </div>
                <TabsList aria-label="캘린더 보기">
                  <TabsTrigger value="week">Week · 주</TabsTrigger>
                  <TabsTrigger value="month">Month · 월</TabsTrigger>
                </TabsList>
              </div>
              {visibleTargets.length === 0 ? (
                <EmptyState
                  description={
                    visibleByChannel.length === 0
                      ? "채널 필터를 조정하거나 아래 타겟 만들기 양식으로 첫 저장 타겟을 예약해 주세요."
                      : "이 상태의 저장 타겟이 없습니다. 상태 필터를 전체로 변경해 주세요."
                  }
                  title="표시할 저장 타겟이 없습니다"
                />
              ) : (
                <>
                  <TabsContent className="calendar-tab" value="week">
                    {renderWeekGrid()}
                  </TabsContent>
                  <TabsContent className="calendar-tab" value="month">
                    {renderMonthGrid()}
                  </TabsContent>
                </>
              )}
            </Tabs>
          </section>

          {renderCreateSection()}

          <div className="target-feedback">
            {snapshot.actionProblem !== null
              ? problemAlert(snapshot.actionProblem, "target-action", "최신 타겟 상태 불러오기")
              : null}
            {snapshot.actionNotice !== null ? (
              <Alert className="alert-compact" role="status" variant="success">
                {snapshot.actionNotice}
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
          </div>

          <Separator className="section-sep" />

          <div className="section-head" id="queue-section">
            <div>
              <h2
                className="section-title"
                id="target-list-title"
                ref={targetHeadingRef}
                tabIndex={-1}
              >
                저장된 타겟 검토
              </h2>
              <p className="page-lead">
                각 타겟의 승인 상태, KST·UTC 예약 시각, 미디어 해시, 스냅샷 바인딩을 확인하고 검토
                대화상자에서 승인·철회를 명시적으로 실행합니다.
              </p>
            </div>
          </div>

          <RadioGroup
            aria-label="타겟 상태 필터"
            className="status-filter"
            id="publish-filters"
            onValueChange={(value) => {
              if (TARGET_FILTERS.some((filter) => filter.id === value)) {
                setStatusFilter(value as "all" | TargetStatus);
              }
            }}
            value={statusFilter}
          >
            {TARGET_FILTERS.map((filter) => (
              <div
                className={`status-option${statusFilter === filter.id ? " is-selected" : ""}`}
                key={filter.id}
              >
                <RadioGroupItem
                  className="status-radio"
                  id={`target-filter-${filter.id}`}
                  value={filter.id}
                />
                <Label className="status-label" htmlFor={`target-filter-${filter.id}`}>
                  {filter.label}
                </Label>
                <span className="status-count">{statusCounts[filter.id]}</span>
              </div>
            ))}
          </RadioGroup>

          <section className="ledger-panel target-list-panel" aria-labelledby="target-list-title">
            <div className="ledger-head">
              <h3 className="ledger-title">{workspaceName} 저장 타겟</h3>
              <span className="count-note">표시 {visibleTargets.length}건</span>
            </div>
            {visibleTargets.length === 0 ? (
              <EmptyState
                description={
                  visibleByChannel.length === 0
                    ? "채널 필터에서 하나 이상의 채널을 켜면 저장 타겟이 표시됩니다."
                    : "이 상태의 저장 타겟이 없습니다. 다른 상태 필터를 선택하거나 전체로 돌아가세요."
                }
                title="저장된 타겟이 없습니다"
              />
            ) : (
              <div className="target-card-list">
                {visibleTargets.map((target) => (
                  <article
                    aria-label={`${target.title} ${TARGET_STATUS_LABELS[target.status]}`}
                    className="target-card"
                    key={target.id}
                  >
                    <div className="target-card-head">
                      <div className="target-card-title-wrap">
                        <div className="job-id-line">
                          <span className="job-id">{target.id.slice(0, 14)}…</span>
                          <span className="job-format">{FORMAT_LABELS[target.format]}</span>
                          <span className="job-format">{CHANNEL_LABELS[target.channel]}</span>
                        </div>
                        <h3 className="job-title">{target.title}</h3>
                        <p className="job-meta">
                          {formatKstDateTime(Date.parse(target.scheduledAt))} · UTC{" "}
                          {target.scheduledAt} · {target.account}
                        </p>
                        <p className="target-caption-line">{target.caption}</p>
                        <div className="job-tags">
                          <span className="job-tag">{target.mediaFilename}</span>
                          <span className="job-tag">SHA {target.mediaSha256.slice(0, 10)}…</span>
                          <span className="job-tag">r{target.revision}</span>
                        </div>
                      </div>
                      <div className="target-card-status">
                        <Badge variant={targetStatusVariant(target.status)}>
                          {TARGET_STATUS_LABELS[target.status]}
                        </Badge>
                        {target.revokedReason !== null ? (
                          <span className="job-status-note">
                            {REVOKE_REASON_LABELS[target.revokedReason]}
                          </span>
                        ) : (
                          <span className="job-status-note">
                            작업 r{target.jobRevision} · 초안 r{target.draftRevision} · 브랜드 r
                            {target.brandRevision}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="target-card-actions">
                      <Button
                        className="ctl"
                        disabled={busy}
                        onClick={(event) => openReview(target.id, event.currentTarget)}
                        size="sm"
                        type="button"
                        variant="primary"
                      >
                        검토 · 상세 <ChevronRightIcon />
                      </Button>
                      <Button
                        className="ctl"
                        disabled={busy}
                        onClick={(event) => openEdit(target, event.currentTarget)}
                        size="sm"
                        type="button"
                        variant="secondary"
                      >
                        문구 · 슬롯 수정
                      </Button>
                      {target.status === "approved" ? (
                        <Button
                          className="ctl"
                          disabled={busy}
                          onClick={(event) => openConfirm("revoke", target.id, event.currentTarget)}
                          size="sm"
                          type="button"
                          variant="secondary"
                        >
                          예약 승인 철회
                        </Button>
                      ) : target.status === "draft" ? (
                        <>
                          <Button
                            className="ctl"
                            disabled={busy}
                            onClick={(event) =>
                              openConfirm("approve", target.id, event.currentTarget)
                            }
                            size="sm"
                            type="button"
                            variant="secondary"
                          >
                            예약 승인 확정
                          </Button>
                          <Button
                            className="ctl"
                            disabled={busy}
                            onClick={(event) =>
                              openConfirm("revoke", target.id, event.currentTarget)
                            }
                            size="sm"
                            type="button"
                            variant="secondary"
                          >
                            초안 해제
                          </Button>
                        </>
                      ) : (
                        <Button
                          className="ctl"
                          disabled={busy}
                          onClick={(event) =>
                            openConfirm("approve", target.id, event.currentTarget)
                          }
                          size="sm"
                          type="button"
                          variant="secondary"
                        >
                          예약 승인 확정
                        </Button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>

          <Separator className="section-sep" />

          {renderQueueSection()}

          <Separator className="section-sep" />

          <div className="publish-bottom">
            <section className="flat-block" aria-labelledby="events-title">
              <div className="flat-block-head">
                <h3 className="section-heading" id="events-title">
                  타겟 · 승인 이력
                </h3>
              </div>
              <ol className="event-list">
                {eventItems.length > 0 ? (
                  eventItems.map((event) => (
                    <li className="event-item" key={`${event.time}-${event.kind}-${event.text}`}>
                      <time className="event-time" dateTime={new Date(event.time).toISOString()}>
                        {formatKstShort(event.time)}
                      </time>
                      <div className="event-body">
                        <span
                          className={`event-kind${event.kind === "철회" ? " kind-failed" : event.kind === "승인" ? " kind-published" : ""}`}
                        >
                          {event.kind}
                        </span>
                        <p className="event-text">{event.text}</p>
                      </div>
                    </li>
                  ))
                ) : (
                  <li className="event-item">
                    <time className="event-time" dateTime={new Date(now).toISOString()}>
                      {formatKstShort(now)}
                    </time>
                    <div className="event-body">
                      <span className="event-kind">대기</span>
                      <p className="event-text">아직 저장된 타겟이나 예약 승인 이력이 없습니다.</p>
                    </div>
                  </li>
                )}
              </ol>
            </section>
            <aside className="flat-block" aria-labelledby="policy-title">
              <details className="policy-details">
                <summary className="section-heading" id="policy-title">
                  예약 · 승인 규칙
                </summary>
                <ul className="rule-list">
                  <li>
                    <strong>KST 슬롯 · UTC 저장</strong>
                    <span>
                      선택한 Asia/Seoul 슬롯은 워크스페이스 슬롯 간격에 맞아야 하며 UTC ISO 시각으로
                      함께 저장됩니다.
                    </span>
                  </li>
                  <li>
                    <strong>정확한 스냅샷 바인딩</strong>
                    <span>
                      승인은 미디어 SHA-256, 문구, 채널, 계정, 형식, 예약 시각과 렌더
                      작업·초안·브랜드 리비전에 묶입니다.
                    </span>
                  </li>
                  <li>
                    <strong>변경 · 연결 해제 시 철회</strong>
                    <span>
                      타겟을 수정하거나 채널 연결을 해제하거나 렌더 스냅샷이 바뀌면 승인이 자동으로
                      철회됩니다.
                    </span>
                  </li>
                  <li>
                    <strong>오프라인 시뮬레이션</strong>
                    <span>
                      실제 소셜 업로드, 외부 요청, 유료 호출, 비밀값은 이 단계에 존재하지 않습니다.
                    </span>
                  </li>
                </ul>
              </details>
            </aside>
          </div>

          {renderReviewDialog()}
          {renderEditDialog()}
          {renderConfirmDialog()}
          {renderQueueClaimDialog()}
          {renderQueueRetryDialog()}
          {renderQueueReconcileDialog()}
          {renderQueueReceiptDialog()}
        </>
      )}
    </section>
  );
}
