import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  ToggleGroup,
  ToggleGroupItem,
} from "@theorvane/design-system";
import { type FormEvent, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  isPublishResolutionOutcome,
  PUBLISH_MAX_ATTEMPTS,
  PUBLISH_OUTCOMES,
  PUBLISH_RESOLUTION_OUTCOMES,
  type PublishAttempt,
  type PublishDailySeriesPoint,
  type PublishEvent,
  type PublishOutcome,
  type PublishReceipt,
  type PublishResolutionOutcome,
  publishDefaultOutcomeForChannel,
  STORY_CHANNELS,
  type StoryChannel,
  type WorkspaceId,
} from "../../../src/studio.ts";
import { formatKstDateTime, formatKstShort, PLATFORM_FILTERS } from "../calendar/calendar.ts";
import { ArrowDownIcon, ArrowUpIcon, ChevronRightIcon, CloseIcon } from "../components/Icons.tsx";
import { createQueueStudioFlow, type QueueStudioSnapshot } from "../queue/queue-flow.ts";
import type { StudioClient } from "../sources/client.ts";

interface AnalyticsProps {
  readonly client: StudioClient;
  readonly workspaceId: WorkspaceId;
  readonly workspaceName: string;
}

type AnalyticsSortKey = "date" | "channel" | "totalReceipts" | PublishOutcome;

const CHANNEL_LABELS: Record<StoryChannel, string> = {
  youtube: "YouTube",
  instagram: "Instagram",
  tiktok: "TikTok",
};

const OUTCOME_LABELS: Record<PublishOutcome, string> = {
  uploaded: "업로드됨",
  published: "게시됨",
  "inbox-draft": "받은편지함 초안",
  failed: "실패",
  unknown: "미확인(unknown)",
};

const EVENT_KIND_LABELS: Record<PublishEvent["kind"], string> = {
  "attempt-claimed": "클레임",
  "attempt-retried": "재시도",
  "receipt-recorded": "영수증",
  "receipt-reconciled": "조정",
};

const ATTEMPT_STATUS_LABELS: Record<PublishAttempt["status"], string> = {
  completed: "완료",
  failed: "실패",
  unknown: "미확인",
};

const CHANNEL_ORDER = new Map(STORY_CHANNELS.map((channel, index) => [channel, index]));

function outcomeVariant(
  outcome: PublishOutcome | PublishAttempt["status"],
): "success" | "warning" | "info" | "neutral" | "danger" {
  if (outcome === "failed") return "danger";
  if (outcome === "unknown") return "warning";
  if (outcome === "uploaded") return "info";
  if (outcome === "published" || outcome === "inbox-draft" || outcome === "completed")
    return "success";
  return "neutral";
}

interface AnalyticsFocusTarget {
  readonly disabled?: boolean;
  readonly isConnected?: boolean;
  focus(options?: { readonly preventScroll?: boolean }): void;
  scrollIntoView(options?: {
    readonly block?: "start" | "center" | "end" | "nearest";
    readonly inline?: "start" | "center" | "end" | "nearest";
  }): void;
}

function focusAnalyticsOnClose(target: AnalyticsFocusTarget | null): boolean {
  if (target === null || target.disabled === true || target.isConnected === false) return false;
  target.focus({ preventScroll: false });
  target.scrollIntoView({ block: "nearest", inline: "nearest" });
  return true;
}

function restoreAnalyticsFocusIfUnclaimed(
  activeElement: unknown,
  body: unknown,
  documentElement: unknown,
  trigger: AnalyticsFocusTarget | null,
  fallback: AnalyticsFocusTarget | null = null,
): boolean {
  if (!(activeElement === null || activeElement === body || activeElement === documentElement)) {
    return false;
  }
  return focusAnalyticsOnClose(trigger) || focusAnalyticsOnClose(fallback);
}

function newAnalyticsIdempotencyKey(): string {
  return `idem_${crypto.randomUUID()}`;
}

function latestAttemptFor(
  attempts: readonly PublishAttempt[],
  attempt: PublishAttempt,
): PublishAttempt | undefined {
  return attempts
    .filter(
      (candidate) =>
        candidate.targetId === attempt.targetId &&
        candidate.targetRevision === attempt.targetRevision &&
        candidate.bindingSha256 === attempt.bindingSha256,
    )
    .sort((left, right) => right.attemptNumber - left.attemptNumber)[0];
}

function retryEligible(
  snapshot: QueueStudioSnapshot,
  attempt: PublishAttempt,
  receipt: PublishReceipt,
): boolean {
  if (receipt.outcome !== "failed" || attempt.status !== "failed") return false;
  if (attempt.attemptNumber >= PUBLISH_MAX_ATTEMPTS) return false;
  return latestAttemptFor(snapshot.attempts, attempt)?.id === attempt.id;
}

function sortSeriesRows(
  rows: readonly PublishDailySeriesPoint[],
  key: AnalyticsSortKey,
  direction: "ascending" | "descending",
): PublishDailySeriesPoint[] {
  const sign = direction === "ascending" ? 1 : -1;
  return [...rows].sort((left, right) => {
    let difference = 0;
    if (key === "date") difference = left.date.localeCompare(right.date);
    else if (key === "channel") {
      difference = (CHANNEL_ORDER.get(left.channel) ?? 0) - (CHANNEL_ORDER.get(right.channel) ?? 0);
    } else if (key === "totalReceipts") difference = left.totalReceipts - right.totalReceipts;
    else difference = left.outcomes[key] - right.outcomes[key];
    if (difference === 0) {
      difference =
        left.date.localeCompare(right.date) ||
        (CHANNEL_ORDER.get(left.channel) ?? 0) - (CHANNEL_ORDER.get(right.channel) ?? 0);
    }
    return difference * sign;
  });
}

export function Analytics({ client, workspaceId, workspaceName }: AnalyticsProps) {
  const [flow] = useState(() => createQueueStudioFlow(client, workspaceId));
  const snapshot = useSyncExternalStore(flow.subscribe, flow.getSnapshot);
  const [seriesFilter, setSeriesFilter] = useState<readonly PublishOutcome[]>([
    ...PUBLISH_OUTCOMES,
  ]);
  const [channelFilter, setChannelFilter] = useState<readonly StoryChannel[]>([...STORY_CHANNELS]);
  const [sortKey, setSortKey] = useState<AnalyticsSortKey>("date");
  const [sortDirection, setSortDirection] = useState<"ascending" | "descending">("ascending");
  const [detailReceiptId, setDetailReceiptId] = useState<string | null>(null);
  const [retryAttemptId, setRetryAttemptId] = useState<string | null>(null);
  const [reconcileAttemptId, setReconcileAttemptId] = useState<string | null>(null);
  const [reconcileOutcome, setReconcileOutcome] = useState<PublishResolutionOutcome>("published");
  const headingRef = useRef<HTMLHeadingElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const focusPendingRef = useRef(false);

  useEffect(() => {
    flow.activate();
    void flow.load();
    return () => {
      flow.dispose();
    };
  }, [flow]);

  useEffect(() => {
    if (!focusPendingRef.current || snapshot.submitting) return;
    focusPendingRef.current = false;
    restoreAnalyticsFocusIfUnclaimed(
      document.activeElement,
      document.body,
      document.documentElement,
      triggerRef.current,
      headingRef.current,
    );
  });

  const busy =
    snapshot.loading || snapshot.submitting || snapshot.reloading || snapshot.loadProblem !== null;
  const analytics = snapshot.analytics;
  const attemptsById = new Map(snapshot.attempts.map((attempt) => [attempt.id, attempt] as const));
  const receiptsByAttemptId = new Map(
    snapshot.receipts.map((receipt) => [receipt.attemptId, receipt] as const),
  );
  const receiptsById = new Map(snapshot.receipts.map((receipt) => [receipt.id, receipt] as const));
  const filteredReceipts = snapshot.receipts.filter(
    (receipt) => channelFilter.includes(receipt.channel) && seriesFilter.includes(receipt.outcome),
  );
  const filteredAttempts = snapshot.attempts.filter((attempt) =>
    channelFilter.includes(attempt.channel),
  );
  const filteredOutcomeCounts: Record<PublishOutcome, number> = {
    uploaded: 0,
    published: 0,
    "inbox-draft": 0,
    failed: 0,
    unknown: 0,
  };
  for (const receipt of filteredReceipts) filteredOutcomeCounts[receipt.outcome] += 1;
  const filteredRetries = filteredAttempts.filter((attempt) => attempt.attemptNumber > 1).length;
  const filteredReconciliations = filteredReceipts.filter(
    (receipt) => receipt.reconciledFromUnknown,
  ).length;
  const filteredPendingUnknown = filteredOutcomeCounts.unknown;
  const tableOutcomes = PUBLISH_OUTCOMES.filter((outcome) => seriesFilter.includes(outcome));
  const seriesRows = sortSeriesRows(
    (analytics?.series ?? []).filter((point) => channelFilter.includes(point.channel)),
    sortKey,
    sortDirection,
  );

  const chartByDate = new Map<
    string,
    { total: number; outcomes: Record<PublishOutcome, number> }
  >();
  for (const point of seriesRows) {
    const entry = chartByDate.get(point.date) ?? {
      total: 0,
      outcomes: {
        uploaded: 0,
        published: 0,
        "inbox-draft": 0,
        failed: 0,
        unknown: 0,
      },
    };
    for (const outcome of tableOutcomes) {
      entry.outcomes[outcome] += point.outcomes[outcome];
      entry.total += point.outcomes[outcome];
    }
    chartByDate.set(point.date, entry);
  }
  const chartRows = [...chartByDate.entries()].sort((left, right) =>
    left[0].localeCompare(right[0]),
  );
  const maxChartTotal = Math.max(1, ...chartRows.map(([, entry]) => entry.total));

  const detailReceipt =
    detailReceiptId === null ? null : (receiptsById.get(detailReceiptId) ?? null);
  const detailAttempt =
    detailReceipt === null ? null : (attemptsById.get(detailReceipt.attemptId) ?? null);
  const retryAttempt = retryAttemptId === null ? null : (attemptsById.get(retryAttemptId) ?? null);
  const retryReceipt =
    retryAttempt === null ? null : (receiptsByAttemptId.get(retryAttempt.id) ?? null);
  const reconcileAttempt =
    reconcileAttemptId === null ? null : (attemptsById.get(reconcileAttemptId) ?? null);
  const reconcileReceipt =
    reconcileAttempt === null ? null : (receiptsByAttemptId.get(reconcileAttempt.id) ?? null);

  function toggleSort(key: AnalyticsSortKey): void {
    if (sortKey === key) {
      setSortDirection((current) => (current === "ascending" ? "descending" : "ascending"));
      return;
    }
    setSortKey(key);
    setSortDirection(key === "date" ? "ascending" : "descending");
  }

  function ariaSortFor(key: AnalyticsSortKey): "ascending" | "descending" | "none" {
    if (sortKey !== key) return "none";
    return sortDirection;
  }

  function openDetailReceipt(receiptId: string, trigger: HTMLElement | null): void {
    triggerRef.current = trigger;
    setDetailReceiptId(receiptId);
  }

  function openRetry(attemptId: string, trigger: HTMLElement | null): void {
    triggerRef.current = trigger;
    setRetryAttemptId(attemptId);
  }

  function openReconcile(attemptId: string, trigger: HTMLElement | null): void {
    triggerRef.current = trigger;
    setReconcileOutcome("published");
    setReconcileAttemptId(attemptId);
  }

  async function handleRetryConfirm(): Promise<void> {
    if (retryAttempt === null) return;
    focusPendingRef.current = true;
    const succeeded = await flow.retryAttempt({
      attemptId: retryAttempt.id,
      expectedAttemptRevision: retryAttempt.revision,
      idempotencyKey: newAnalyticsIdempotencyKey(),
    });
    if (succeeded) setRetryAttemptId(null);
  }

  async function handleReconcileSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (reconcileAttempt === null) return;
    focusPendingRef.current = true;
    const succeeded = await flow.reconcileAttempt({
      attemptId: reconcileAttempt.id,
      expectedAttemptRevision: reconcileAttempt.revision,
      idempotencyKey: newAnalyticsIdempotencyKey(),
      resolvedOutcome: reconcileOutcome,
    });
    if (succeeded) setReconcileAttemptId(null);
  }

  function handleReloadConflict(): void {
    void flow.reloadAfterConflict().then((succeeded) => {
      if (!succeeded) return;
      const heading = headingRef.current;
      heading?.scrollIntoView({ block: "start" });
      heading?.focus({ preventScroll: true });
    });
  }

  function renderHeader() {
    return (
      <header className="page-head">
        <div className="page-head-copy">
          <h1 className="page-title" id="analytics-title" ref={headingRef} tabIndex={-1}>
            애널리틱스 · 로컬 시뮬레이션 결과
          </h1>
          <p className="page-lead">
            {workspaceName} 워크스페이스의 로컬 SQLite 영수증과 이벤트에서만 파생된 시뮬레이션 게시
            결과입니다. 실제 소셜 지표나 외부 수집은 없으며 모든 시각은 Asia/Seoul(KST · UTC+9)
            기준으로 집계됩니다.
          </p>
        </div>
      </header>
    );
  }

  function renderReceiptDialog() {
    if (detailReceipt === null || detailAttempt === null) return null;
    const receipt = detailReceipt;
    const attempt = detailAttempt;
    return (
      <Dialog
        onOpenChange={(open) => {
          if (!open) setDetailReceiptId(null);
        }}
        open
      >
        <DialogContent
          className="dialog-panel analytics-dialog"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (!focusAnalyticsOnClose(triggerRef.current)) {
              focusAnalyticsOnClose(headingRef.current);
            }
          }}
        >
          <div className="dialog-head">
            <span className="dialog-mode">로컬 영수증 상세</span>
            <DialogClose asChild>
              <IconButton
                aria-label="로컬 영수증 상세 닫기"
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
            오프라인 시뮬레이션 게시 시도와 영수증의 감사 상세입니다. 외부 채널 응답, 실제 업로드,
            유료 호출은 존재하지 않습니다.
          </DialogDescription>
          <dl className="detail-list analytics-detail-list" id="analytics-receipt-detail">
            <div className="detail-row">
              <dt>영수증 ID · 결과</dt>
              <dd>
                <code className="cost-code">{receipt.id}</code> ·{" "}
                <Badge variant={outcomeVariant(receipt.outcome)}>
                  {OUTCOME_LABELS[receipt.outcome]}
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
                {PUBLISH_MAX_ATTEMPTS} · {ATTEMPT_STATUS_LABELS[attempt.status]} · r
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
              <dt>타겟 · 리비전</dt>
              <dd>
                <code className="cost-code">{receipt.targetId}</code> · r{receipt.targetRevision}
              </dd>
            </div>
            <div className="detail-row">
              <dt>채널 · 계정 · 형식</dt>
              <dd>
                {CHANNEL_LABELS[receipt.channel]} · {receipt.account} · {receipt.format}
              </dd>
            </div>
            <div className="detail-row">
              <dt>스냅샷 바인딩</dt>
              <dd>
                <code className="cost-code">{receipt.bindingSha256}</code>
              </dd>
            </div>
            <div className="detail-row">
              <dt>시도 · 영수증 멱등성 키</dt>
              <dd>
                <code className="cost-code">{attempt.idempotencyKey}</code> ·{" "}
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
                  ? `미확인에서 조정됨 · ${
                      receipt.reconciledAt === null
                        ? "시각 없음"
                        : formatKstDateTime(Date.parse(receipt.reconciledAt))
                    } · ${receipt.reconciliationIdempotencyKey ?? "키 없음"}`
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

  function renderRetryDialog() {
    if (retryAttempt === null || retryReceipt === null) return null;
    const attempt = retryAttempt;
    const receipt = retryReceipt;
    const nextOutcome = publishDefaultOutcomeForChannel(attempt.channel);
    return (
      <AlertDialog
        onOpenChange={(open) => {
          if (!open) setRetryAttemptId(null);
        }}
        open
      >
        <AlertDialogContent
          className="dialog-panel analytics-dialog"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (focusPendingRef.current) return;
            if (!focusAnalyticsOnClose(triggerRef.current)) {
              focusAnalyticsOnClose(headingRef.current);
            }
          }}
        >
          <AlertDialogTitle>실패한 시뮬레이션 게시를 재시도할까요?</AlertDialogTitle>
          <AlertDialogDescription>
            실패 영수증에 연결된 승인 타겟 스냅샷과 제한된 재시도 횟수({PUBLISH_MAX_ATTEMPTS}회)를
            다시 검증한 뒤 새 시도와 영수증을 로컬 SQLite에 기록합니다. 미확인(unknown) 영수증은
            먼저 조정해야 하며 외부 전송은 실행되지 않습니다.
          </AlertDialogDescription>
          <dl className="detail-list analytics-detail-list" id="analytics-retry-summary">
            <div className="detail-row">
              <dt>이전 시도 · 영수증</dt>
              <dd>
                <code className="cost-code">{attempt.id}</code> · 시도 {attempt.attemptNumber}/
                {PUBLISH_MAX_ATTEMPTS} · {OUTCOME_LABELS[receipt.outcome]}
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
                {attempt.format}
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
                {OUTCOME_LABELS[nextOutcome]} ({nextOutcome}) · 채널 기본값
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
              disabled={snapshot.submitting}
              id="analytics-retry-confirm-action"
              onClick={() => {
                void handleRetryConfirm();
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

  function renderReconcileDialog() {
    if (reconcileAttempt === null || reconcileReceipt === null) return null;
    const attempt = reconcileAttempt;
    const receipt = reconcileReceipt;
    return (
      <Dialog
        onOpenChange={(open) => {
          if (!open) setReconcileAttemptId(null);
        }}
        open
      >
        <DialogContent
          className="dialog-panel analytics-dialog"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (focusPendingRef.current) return;
            if (!focusAnalyticsOnClose(triggerRef.current)) {
              focusAnalyticsOnClose(headingRef.current);
            }
          }}
        >
          <div className="dialog-head">
            <span className="dialog-mode">미확인 영수증 조정</span>
            <DialogClose asChild>
              <IconButton
                aria-label="애널리틱스 조정 대화상자 닫기"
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
            응답이 불확실했던 시뮬레이션 게시 시도의 최종 결과를 확정합니다. 조정 결과는 로컬 SQLite
            영수증과 이벤트에만 기록되며 실제 채널 상태와 통신하지 않습니다.
          </DialogDescription>
          <dl className="detail-list analytics-detail-list" id="analytics-reconcile-summary">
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
            onSubmit={(event) => void handleReconcileSubmit(event)}
          >
            <Field
              className="form-field"
              description="failed로 조정된 경우에만 제한된 재시도가 허용됩니다."
              id="analytics-reconcile-outcome"
              label="조정 결과"
              required
            >
              <Select
                disabled={snapshot.submitting}
                onValueChange={(value) => {
                  if (isPublishResolutionOutcome(value)) setReconcileOutcome(value);
                }}
                value={reconcileOutcome}
              >
                <SelectTrigger className="ctl-input" id="analytics-reconcile-outcome">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PUBLISH_RESOLUTION_OUTCOMES.map((outcome) => (
                    <SelectItem key={outcome} value={outcome}>
                      {OUTCOME_LABELS[outcome]} · {outcome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <div className="dialog-actions">
              <Button
                className="ctl"
                onClick={() => setReconcileAttemptId(null)}
                size="sm"
                type="button"
                variant="secondary"
              >
                취소
              </Button>
              <Button
                className="ctl"
                disabled={snapshot.submitting}
                id="analytics-reconcile-submit"
                size="sm"
                type="submit"
                variant="primary"
              >
                {snapshot.submitting ? "조정 기록 중…" : "조정 결과 확정"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    );
  }

  function renderSortHeader(key: AnalyticsSortKey, label: string) {
    const active = sortKey === key;
    const direction = sortDirection === "ascending" ? "오름차순" : "내림차순";
    return (
      <th aria-sort={ariaSortFor(key)} key={key} scope="col">
        <Button
          aria-label={`${label} 기준 정렬${active ? ` · 현재 ${direction}` : ""}`}
          className="ctl analytics-sort-button"
          onClick={() => toggleSort(key)}
          size="sm"
          type="button"
          variant="ghost"
        >
          <span>{label}</span>
          <span aria-hidden="true" className="analytics-sort-indicator">
            {active ? sortDirection === "ascending" ? <ArrowUpIcon /> : <ArrowDownIcon /> : null}
          </span>
        </Button>
      </th>
    );
  }

  if (snapshot.loading) {
    return (
      <section aria-labelledby="analytics-title" className="view" id="view-analytics">
        {renderHeader()}
        <div aria-busy="true" aria-live="polite" className="state-box" role="status">
          <Spinner label="로컬 애널리틱스 영수증을 불러오는 중" />
          <p>로컬 애널리틱스 영수증을 불러오는 중…</p>
        </div>
      </section>
    );
  }

  if (snapshot.loadProblem !== null) {
    return (
      <section aria-labelledby="analytics-title" className="view" id="view-analytics">
        {renderHeader()}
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
      </section>
    );
  }

  if (analytics === null || analytics.totalReceipts === 0) {
    return (
      <section aria-labelledby="analytics-title" className="view" id="view-analytics">
        {renderHeader()}
        <EmptyState
          action={
            <Button asChild className="ctl" size="sm" variant="secondary">
              <a href="#/calendar">
                런치 캘린더 · 게시 큐로 이동 <ChevronRightIcon />
              </a>
            </Button>
          }
          description="승인된 타겟을 KST 예약 시각이 지난 뒤 시뮬레이션 게시 큐에서 클레임하면 로컬 SQLite 영수증과 이벤트가 쌓이고 이 화면에서 시리즈·채널별로 집계됩니다."
          title="아직 로컬 시뮬레이션 영수증이 없습니다"
        />
      </section>
    );
  }

  const selectedChannelCount = channelFilter.length;
  const selectedSeriesCount = seriesFilter.length;
  const maxBarPercent = 100;

  return (
    <section aria-labelledby="analytics-title" className="view" id="view-analytics">
      {renderHeader()}

      <div className="analytics-filters">
        <div className="analytics-filter-block">
          <h2 className="section-heading" id="analytics-series-filter-title">
            시리즈 필터
          </h2>
          <ToggleGroup
            aria-label="시리즈 지표 필터"
            className="analytics-toggle-group"
            onValueChange={(values) => {
              const next = PUBLISH_OUTCOMES.filter((outcome) => values.includes(outcome));
              setSeriesFilter(next);
              if (
                typeof sortKey === "string" &&
                (PUBLISH_OUTCOMES as readonly string[]).includes(sortKey) &&
                !next.includes(sortKey as PublishOutcome)
              ) {
                setSortKey("date");
              }
            }}
            type="multiple"
            value={[...seriesFilter]}
          >
            {PUBLISH_OUTCOMES.map((outcome) => {
              const active = seriesFilter.includes(outcome);
              return (
                <ToggleGroupItem
                  aria-pressed={active}
                  className="filter-chip ctl"
                  data-state={active ? "on" : "off"}
                  key={outcome}
                  value={outcome}
                >
                  <span>{OUTCOME_LABELS[outcome]}</span>
                  <span className="filter-count">{analytics.outcomes[outcome]}</span>
                </ToggleGroupItem>
              );
            })}
          </ToggleGroup>
        </div>
        <div className="analytics-filter-block">
          <h2 className="section-heading" id="analytics-channel-filter-title">
            채널 필터
          </h2>
          <ToggleGroup
            aria-label="애널리틱스 채널 필터"
            className="analytics-toggle-group"
            onValueChange={(values) => {
              setChannelFilter(STORY_CHANNELS.filter((channel) => values.includes(channel)));
            }}
            type="multiple"
            value={[...channelFilter]}
          >
            {PLATFORM_FILTERS.map((platform) => {
              const active = channelFilter.includes(platform.id);
              return (
                <ToggleGroupItem
                  aria-pressed={active}
                  className="filter-chip ctl"
                  data-state={active ? "on" : "off"}
                  key={platform.id}
                  value={platform.id}
                >
                  <span>{platform.label}</span>
                  <span className="filter-count">
                    {analytics.channels.find((entry) => entry.channel === platform.id)
                      ?.totalReceipts ?? 0}
                  </span>
                </ToggleGroupItem>
              );
            })}
          </ToggleGroup>
        </div>
      </div>

      <section
        aria-labelledby="analytics-summary-title"
        className="flat-block analytics-summary-panel"
      >
        <div className="flat-block-head">
          <h2 className="section-heading" id="analytics-summary-title">
            텍스트 요약
          </h2>
        </div>
        <p className="analytics-summary" id="analytics-summary">
          {workspaceName} · 채널 {selectedChannelCount}개 · 시리즈 {selectedSeriesCount}개 선택 ·
          로컬 영수증 {filteredReceipts.length}건 · 시도 {filteredAttempts.length}건 · 재시도{" "}
          {filteredRetries}건 · 미확인 조정 {filteredReconciliations}건 · 조정 대기 unknown{" "}
          {filteredPendingUnknown}건 · 업로드 {filteredOutcomeCounts.uploaded}건 · 게시{" "}
          {filteredOutcomeCounts.published}건 · 받은편지함 초안{" "}
          {filteredOutcomeCounts["inbox-draft"]}건 · 실패 {filteredOutcomeCounts.failed}건 · 미확인{" "}
          {filteredOutcomeCounts.unknown}건. 일자·시리즈 집계는 영수증 생성 시각의 KST
          날짜(영수증일) 기준이며 조정·재시도 이벤트 발생일 기준이 아닙니다. 모든 수치는 로컬 SQLite
          영수증과 이벤트에서만 파생되며 외부 채널 지표가 아닙니다.
        </p>
        <dl className="detail-list analytics-summary-list">
          <div className="detail-row">
            <dt>전체 로컬 영수증</dt>
            <dd>{analytics.totalReceipts}건</dd>
          </div>
          <div className="detail-row">
            <dt>전체 시도 · 재시도</dt>
            <dd>
              {analytics.totalAttempts}건 · {analytics.totalRetries}건
            </dd>
          </div>
          <div className="detail-row">
            <dt>미확인 조정 · 대기</dt>
            <dd>
              {analytics.totalReconciliations}건 · {analytics.pendingUnknown}건
            </dd>
          </div>
          <div className="detail-row">
            <dt>기준 시각</dt>
            <dd>
              {formatKstDateTime(Date.parse(analytics.generatedAt))} ·{" "}
              <code className="cost-code">{analytics.generatedAt}</code>
            </dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="analytics-chart-title" className="flat-block analytics-chart-panel">
        <div className="flat-block-head">
          <h2 className="section-heading" id="analytics-chart-title">
            KST 영수증 생성일별 시리즈
          </h2>
          <span className="count-note">영수증 생성일(receipt day) 기준 · {chartRows.length}일</span>
        </div>
        <p className="field-hint">
          조정 이벤트가 다른 날짜에 발생해도 최종 outcome과 조정 건수는 영수증 생성일(KST)에
          귀속됩니다. 이벤트 로그는 별도로 실제 이벤트 발생 시각을 표시합니다.
        </p>
        {chartRows.length === 0 ? (
          <EmptyState
            description="선택한 시리즈 또는 채널 필터에 해당하는 로컬 영수증이 없습니다. 필터를 조정해 주세요."
            title="표시할 시리즈 데이터가 없습니다"
          />
        ) : (
          <div aria-hidden="true" className="analytics-bars">
            {chartRows.map(([date, entry]) => {
              const widthPercent =
                entry.total === 0
                  ? 0
                  : Math.max(2, Math.round((entry.total / maxChartTotal) * maxBarPercent));
              return (
                <div className="analytics-bar-row" key={date}>
                  <span className="analytics-bar-label">{date}</span>
                  <span className="analytics-bar-track">
                    <span className="analytics-bar-fill" style={{ width: `${widthPercent}%` }} />
                  </span>
                  <span className="analytics-bar-value">{entry.total}</span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section aria-labelledby="analytics-table-title" className="flat-block analytics-table-panel">
        <div className="flat-block-head">
          <h2 className="section-heading" id="analytics-table-title">
            정렬 가능한 데이터 표
          </h2>
          <span className="count-note">KST 영수증 생성일 · 채널별 로컬 영수증</span>
        </div>
        <div className="analytics-table-scroll">
          <table className="analytics-table">
            <caption>
              KST 영수증 생성일 기준 · 채널별 시뮬레이션 영수증 집계 표 (정렬 가능; 조정 이벤트
              발생일이 아닌 영수증 생성일 귀속)
            </caption>
            <thead>
              <tr>
                {renderSortHeader("date", "날짜 (KST)")}
                {renderSortHeader("channel", "채널")}
                {renderSortHeader("totalReceipts", "전체")}
                {tableOutcomes.map((outcome) => renderSortHeader(outcome, OUTCOME_LABELS[outcome]))}
              </tr>
            </thead>
            <tbody>
              {seriesRows.length === 0 ? (
                <tr>
                  <td colSpan={3 + tableOutcomes.length} className="analytics-table-empty">
                    선택한 채널·시리즈 필터에 해당하는 집계 행이 없습니다.
                  </td>
                </tr>
              ) : (
                seriesRows.map((point) => (
                  <tr key={`${point.date}:${point.channel}`}>
                    <th scope="row">{point.date}</th>
                    <td>{CHANNEL_LABELS[point.channel]}</td>
                    <td>{point.totalReceipts}</td>
                    {tableOutcomes.map((outcome) => (
                      <td key={outcome}>{point.outcomes[outcome]}</td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section
        aria-labelledby="analytics-receipts-title"
        className="flat-block analytics-receipts-panel"
      >
        <div className="flat-block-head">
          <h2 className="section-heading" id="analytics-receipts-title">
            영수증 · 재시도 상세
          </h2>
          <span className="count-note">표시 {filteredReceipts.length}건</span>
        </div>
        {snapshot.actionProblem !== null ? (
          <Alert
            className="alert-compact"
            role="alert"
            title={snapshot.actionProblem.title}
            variant={snapshot.actionProblem.code === "conflict" ? "warning" : "danger"}
          >
            <p>{snapshot.actionProblem.detail}</p>
            {snapshot.actionProblem.issues.length > 0 ? (
              <ul className="alert-issues">
                {snapshot.actionProblem.issues.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            ) : null}
            {snapshot.actionProblem.code === "conflict" ? (
              <div className="alert-actions">
                <Button
                  className="ctl"
                  disabled={busy}
                  onClick={handleReloadConflict}
                  size="sm"
                  type="button"
                  variant="secondary"
                >
                  {snapshot.reloading ? "불러오는 중…" : "최신 영수증 상태 불러오기"}
                </Button>
              </div>
            ) : null}
          </Alert>
        ) : null}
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
        {filteredReceipts.length === 0 ? (
          <EmptyState
            description="선택한 시리즈·채널 필터에 표시할 영수증이 없습니다. 필터를 조정하거나 게시 큐에서 새 시뮬레이션 시도를 실행해 주세요."
            title="표시할 로컬 영수증이 없습니다"
          />
        ) : (
          <Accordion className="analytics-accordion" collapsible type="single">
            {filteredReceipts.map((receipt) => {
              const attempt = attemptsById.get(receipt.attemptId);
              if (attempt === undefined) return null;
              const canRetry = retryEligible(snapshot, attempt, receipt);
              const canReconcile = receipt.outcome === "unknown";
              return (
                <AccordionItem key={receipt.id} value={receipt.id}>
                  <AccordionTrigger className="analytics-accordion-trigger">
                    <span className="analytics-receipt-trigger-content">
                      <Badge variant={outcomeVariant(receipt.outcome)}>
                        {OUTCOME_LABELS[receipt.outcome]}
                      </Badge>
                      <span className="analytics-receipt-title">{receipt.title}</span>
                      <span className="job-meta">
                        {CHANNEL_LABELS[receipt.channel]} · 시도 {attempt.attemptNumber}/
                        {PUBLISH_MAX_ATTEMPTS} · {receipt.reference}
                      </span>
                    </span>
                  </AccordionTrigger>
                  <AccordionContent className="analytics-accordion-content">
                    <dl className="detail-list analytics-detail-list">
                      <div className="detail-row">
                        <dt>영수증 ID · 결과</dt>
                        <dd>
                          <code className="cost-code">{receipt.id}</code> · {receipt.outcome} ·{" "}
                          {receipt.retryable ? "재시도 가능" : "재시도 불필요"}
                        </dd>
                      </div>
                      <div className="detail-row">
                        <dt>시도 ID · 번호 · 상태</dt>
                        <dd>
                          <code className="cost-code">{attempt.id}</code> · 시도{" "}
                          {attempt.attemptNumber}/{PUBLISH_MAX_ATTEMPTS} ·{" "}
                          {ATTEMPT_STATUS_LABELS[attempt.status]} · r{attempt.revision}
                        </dd>
                      </div>
                      <div className="detail-row">
                        <dt>참조 · 멱등성 키</dt>
                        <dd>
                          <code className="cost-code">{receipt.reference}</code> ·{" "}
                          <code className="cost-code">{attempt.idempotencyKey}</code>
                        </dd>
                      </div>
                      <div className="detail-row">
                        <dt>타겟 · 스냅샷 바인딩</dt>
                        <dd>
                          <code className="cost-code">{receipt.targetId}</code> · r
                          {receipt.targetRevision} ·{" "}
                          <code className="cost-code">{receipt.bindingSha256}</code>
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
                        <dt>조정 이력</dt>
                        <dd>
                          {receipt.reconciledFromUnknown
                            ? `미확인에서 조정됨 · ${
                                receipt.reconciledAt === null
                                  ? "시각 없음"
                                  : formatKstDateTime(Date.parse(receipt.reconciledAt))
                              } · 키 ${receipt.reconciliationIdempotencyKey ?? "없음"}`
                            : "조정 이력 없음"}
                        </dd>
                      </div>
                    </dl>
                    <div className="queue-attempt-actions">
                      <Button
                        className="ctl"
                        disabled={busy}
                        onClick={(event) => openDetailReceipt(receipt.id, event.currentTarget)}
                        size="sm"
                        type="button"
                        variant="secondary"
                      >
                        영수증 상세 Dialog
                      </Button>
                      {canReconcile ? (
                        <Button
                          className="ctl"
                          disabled={busy}
                          onClick={(event) => openReconcile(attempt.id, event.currentTarget)}
                          size="sm"
                          type="button"
                          variant="primary"
                        >
                          미확인 조정
                        </Button>
                      ) : null}
                      {canRetry ? (
                        <Button
                          className="ctl"
                          disabled={busy}
                          onClick={(event) => openRetry(attempt.id, event.currentTarget)}
                          size="sm"
                          type="button"
                          variant="primary"
                        >
                          실패 재시도
                        </Button>
                      ) : null}
                    </div>
                  </AccordionContent>
                </AccordionItem>
              );
            })}
          </Accordion>
        )}
      </section>

      <section
        aria-labelledby="analytics-events-title"
        className="flat-block analytics-events-panel"
      >
        <div className="flat-block-head">
          <h2 className="section-heading" id="analytics-events-title">
            최근 로컬 이벤트 로그 (KST · 이벤트 발생 시각)
          </h2>
          <span className="count-note">표시 {Math.min(snapshot.events.length, 12)}건</span>
        </div>
        <ol aria-label="애널리틱스 최근 로컬 이벤트 로그" className="event-list">
          {snapshot.events.slice(0, 12).map((event) => (
            <li className={`event-item analytics-event-item kind-${event.outcome}`} key={event.id}>
              <time className="event-time" dateTime={event.occurredAt}>
                {formatKstShort(Date.parse(event.occurredAt))}
              </time>
              <div className="event-body">
                <span
                  className={`event-kind${event.outcome === "failed" ? " kind-failed" : event.outcome === "published" || event.outcome === "uploaded" || event.outcome === "inbox-draft" ? " kind-published" : ""}`}
                >
                  {EVENT_KIND_LABELS[event.kind]}
                </span>
                <p className="event-text">
                  {event.message} · {OUTCOME_LABELS[event.outcome]} ·{" "}
                  {formatKstDateTime(Date.parse(event.occurredAt))}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {renderReceiptDialog()}
      {renderRetryDialog()}
      {renderReconcileDialog()}
    </section>
  );
}
