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
  EmptyState,
  Label,
  RadioGroup,
  RadioGroupItem,
  Separator,
  Spinner,
} from "@theorvane/design-system";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type {
  BudgetLedgerEntry,
  CostApproval,
  CostApprovalStatus,
  CostBudgetSummary,
  CostEstimate,
  CostEstimateStatus,
  DeliveryFormat,
  StoryChannel,
  VideoRenderJob,
  WorkspaceId,
} from "../../../src/studio.ts";
import type { StudioClient } from "../sources/client.ts";
import {
  createCostStudioFlow,
  focusCostTriggerOnClose,
  restoreCostFocusIfUnclaimed,
} from "./cost-flow.ts";

interface CostStudioProps {
  readonly client: StudioClient;
  readonly workspaceId: WorkspaceId;
  readonly workspaceName: string;
}

type CostBadgeVariant = "success" | "warning" | "info" | "neutral" | "danger" | "brand";

const FORMAT_LABELS: Record<DeliveryFormat, string> = {
  "9:16": "9:16 · 세로",
  "16:9": "16:9 · 가로",
  "1:1": "1:1 · 정사각",
  "4:5": "4:5 · 피드",
};

const CHANNEL_LABELS: Record<StoryChannel, string> = {
  youtube: "YouTube",
  instagram: "Instagram",
  tiktok: "TikTok",
};

const JOB_STATUS_LABELS: Record<VideoRenderJob["status"], string> = {
  ready: "준비됨",
  preview: "프리뷰 저장됨",
  exported: "영상 내보내기 완료",
  fallback: "대체 PNG 저장됨",
};

const ESTIMATE_STATUS_LABELS: Record<CostEstimateStatus, string> = {
  pending: "승인 대기",
  approved: "승인됨 · 예산 예약",
  consumed: "1회 사용 완료",
  declined: "거절됨",
  released: "예약 해제됨",
  expired: "만료됨",
  invalidated: "무효화됨",
};

const APPROVAL_STATUS_LABELS: Record<CostApprovalStatus, string> = {
  reserved: "예약 중",
  consumed: "사용 완료",
  declined: "거절됨",
  released: "예약 해제됨",
  expired: "만료됨",
  invalidated: "무효화됨",
};

const LEDGER_TYPE_LABELS: Record<BudgetLedgerEntry["entryType"], string> = {
  reserve: "예산 예약",
  consume: "예산 사용",
  release: "예산 해제",
};

const LEDGER_NOTE_LABELS: Record<string, string> = {
  declined: "거절로 해제",
  released: "예약 해제",
  expired: "만료로 해제",
  invalidated: "스냅샷 변경으로 무효화",
};

const ESTIMATE_STATUS_HINTS: Record<CostEstimateStatus, string> = {
  pending:
    "무료 경로는 항상 사용할 수 있습니다. 1회 승인을 확정하면 현재 스냅샷에 묶인 예산이 예약됩니다.",
  approved:
    "1회 승인이 예약되어 있습니다. 시뮬레이션 실행으로 예산을 사용 처리하거나 예약을 해제할 수 있습니다.",
  consumed:
    "승인은 1회 사용으로 소진되었습니다. 다시 실행하려면 새 견적과 새 1회 승인이 필요합니다.",
  declined: "승인이 거절되어 예약한 예산이 반환되었습니다. 새 견적과 승인이 필요합니다.",
  released: "예약이 해제되어 예산이 반환되었습니다. 새 견적과 승인이 필요합니다.",
  expired: "15분 유효 시간이 지나 견적과 승인이 만료되었습니다. 새 견적을 만들어 주세요.",
  invalidated:
    "초안·브랜드·렌더 작업 스냅샷이 바뀌어 이전 승인이 무효화되었습니다. 새 견적과 승인이 필요합니다.",
};

function formatKrw(amount: number): string {
  return `${amount.toLocaleString("ko-KR")}원`;
}

function formatKstTime(iso: string): string {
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

function estimateBadgeVariant(status: CostEstimateStatus): CostBadgeVariant {
  if (status === "pending") return "warning";
  if (status === "approved") return "info";
  if (status === "consumed") return "success";
  if (status === "declined" || status === "invalidated") return "danger";
  return "neutral";
}

function approvalBadgeVariant(status: CostApprovalStatus): CostBadgeVariant {
  if (status === "reserved") return "info";
  if (status === "consumed") return "success";
  if (status === "declined" || status === "invalidated") return "danger";
  return "neutral";
}

export function CostStudio({ client, workspaceId }: CostStudioProps) {
  const [flow] = useState(() => createCostStudioFlow(client, workspaceId));
  const snapshot = useSyncExternalStore(flow.subscribe, flow.getSnapshot);
  const jobHeadingRef = useRef<HTMLHeadingElement>(null);
  const estimateHeadingRef = useRef<HTMLHeadingElement>(null);
  const approveTriggerRef = useRef<HTMLButtonElement>(null);
  const approveFocusPendingRef = useRef(false);

  useEffect(() => {
    flow.activate();
    void flow.load();
    return () => {
      flow.dispose();
    };
  }, [flow]);

  useEffect(() => {
    if (!approveFocusPendingRef.current || snapshot.submitting) return;
    approveFocusPendingRef.current = false;
    restoreCostFocusIfUnclaimed(
      document.activeElement,
      document.body,
      document.documentElement,
      approveTriggerRef.current,
      estimateHeadingRef.current,
    );
  });

  const busy =
    snapshot.loading || snapshot.submitting || snapshot.reloading || snapshot.loadProblem !== null;
  const selectedJob =
    snapshot.selectedJobId === null
      ? null
      : (snapshot.jobs.find((job) => job.id === snapshot.selectedJobId) ?? null);
  const selectedEstimate =
    snapshot.selectedEstimateId === null
      ? null
      : (snapshot.estimates.find((estimate) => estimate.id === snapshot.selectedEstimateId) ??
        null);
  const selectedApproval: CostApproval | null =
    selectedEstimate?.approvalId === null || selectedEstimate?.approvalId === undefined
      ? null
      : (snapshot.approvals.find((approval) => approval.id === selectedEstimate.approvalId) ??
        null);

  function handleReloadConflict(): void {
    void flow.reloadAfterConflict().then((succeeded) => {
      if (!succeeded) return;
      const target = estimateHeadingRef.current ?? jobHeadingRef.current;
      target?.scrollIntoView({ block: "start" });
      target?.focus({ preventScroll: true });
    });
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

  function renderBudgetSection(budget: CostBudgetSummary) {
    const usedKrw = budget.spentKrw + budget.reservedKrw;
    const meterMax = Math.max(budget.monthlyBudgetKrw, 1);
    const meterValue = Math.min(usedKrw, meterMax);
    const usagePercent =
      budget.monthlyBudgetKrw > 0
        ? Math.min(100, Math.round((usedKrw / budget.monthlyBudgetKrw) * 100))
        : 0;
    return (
      <section className="flat-block cost-block" aria-labelledby="cost-budget-title">
        <div className="flat-block-head">
          <h2 className="section-heading" id="cost-budget-title">
            월 KRW 예산과 시뮬레이션 지출
          </h2>
        </div>
        <p className="field-hint" id="cost-budget-month">
          기준 월 {budget.month} (Asia/Seoul KST) · 월 예산은 KST 월 경계에 초기화됩니다.
        </p>
        <dl className="cost-summary-list" id="cost-budget-summary">
          <div className="cost-dl-row">
            <dt>월 생성 예산</dt>
            <dd className="cost-num">{formatKrw(budget.monthlyBudgetKrw)}</dd>
          </div>
          <div className="cost-dl-row">
            <dt>사용한 금액</dt>
            <dd className="cost-num">{formatKrw(budget.spentKrw)}</dd>
          </div>
          <div className="cost-dl-row">
            <dt>예약된 금액</dt>
            <dd className="cost-num">{formatKrw(budget.reservedKrw)}</dd>
          </div>
          <div className="cost-dl-row">
            <dt>사용 가능 금액</dt>
            <dd className="cost-num">{formatKrw(budget.availableKrw)}</dd>
          </div>
          <div className="cost-dl-row">
            <dt>시뮬레이션 사용액</dt>
            <dd className="cost-num">{formatKrw(budget.simulatedSpentKrw)}</dd>
          </div>
          <div className="cost-dl-row">
            <dt>실제 유료 사용액</dt>
            <dd className="cost-num">{formatKrw(budget.realSpentKrw)}</dd>
          </div>
        </dl>
        <div className="cost-meter-block">
          <Label className="cost-meter-label" htmlFor="cost-budget-meter">
            예산 사용률 (사용 + 예약)
          </Label>
          <meter
            aria-describedby="cost-budget-meter-hint"
            className="cost-meter"
            id="cost-budget-meter"
            max={meterMax}
            min={0}
            value={meterValue}
          />
          <p className="field-hint" id="cost-budget-meter-hint">
            {usagePercent}% 사용 · 사용 {formatKrw(budget.spentKrw)} + 예약{" "}
            {formatKrw(budget.reservedKrw)} / 예산 {formatKrw(budget.monthlyBudgetKrw)}. 실제 유료
            생성 호출과 외부 전송은 실행되지 않으며 실제 사용액은 항상 0원입니다.
          </p>
        </div>
      </section>
    );
  }

  function renderJobSection() {
    return (
      <section className="cost-section" aria-labelledby="cost-job-title">
        <div className="cost-section-head">
          <h2 className="form-heading" id="cost-job-title" ref={jobHeadingRef} tabIndex={-1}>
            렌더 작업 선택과 견적
          </h2>
        </div>
        {snapshot.jobs.length === 0 ? (
          <EmptyState
            action={
              <Button asChild className="ctl" size="sm" variant="primary">
                <a href="#/video">로컬 비디오에서 렌더 작업 만들기</a>
              </Button>
            }
            description="비용 견적은 고정된 초안 revision과 브랜드 스냅샷이 있는 렌더 작업에만 만들 수 있습니다. 로컬 비디오 스튜디오에서 렌더 작업을 먼저 만들어 주세요."
            title="견적을 만들 렌더 작업이 없습니다"
          />
        ) : (
          <>
            <div className="draft-picker cost-picker-first">
              <span className="draft-picker-label" id="cost-job-picker-label">
                저장된 렌더 작업
              </span>
              <RadioGroup
                aria-labelledby="cost-job-picker-label"
                className="draft-list cost-job-list"
                onValueChange={(value) => {
                  if (snapshot.jobs.some((job) => job.id === value)) flow.selectJob(value);
                }}
                value={snapshot.selectedJobId ?? ""}
              >
                {snapshot.jobs.map((job) => {
                  const active = snapshot.selectedJobId === job.id;
                  return (
                    <div className={`draft-option${active ? " is-selected" : ""}`} key={job.id}>
                      <RadioGroupItem
                        className="choice-radio"
                        disabled={busy}
                        id={`cost-job-${job.id}`}
                        value={job.id}
                      />
                      <Label className="draft-option-label" htmlFor={`cost-job-${job.id}`}>
                        <span className="draft-option-name">{job.snapshot.name}</span>
                        <span className="draft-option-meta">
                          작업 r{job.revision} · 초안 r{job.draftRevision} · 브랜드 스냅샷 r
                          {job.brandRevision} ({job.snapshot.brandSnapshot.name}) ·{" "}
                          {FORMAT_LABELS[job.format]} · {CHANNEL_LABELS[job.channel]} ·{" "}
                          {JOB_STATUS_LABELS[job.status]}
                        </span>
                      </Label>
                    </div>
                  );
                })}
              </RadioGroup>
            </div>
            {selectedJob !== null ? (
              <div className="cost-binding-row">
                <strong>
                  선택한 스냅샷 · {selectedJob.snapshot.name} · 작업 r{selectedJob.revision}
                </strong>
                <span>
                  초안 r{selectedJob.draftRevision} · 브랜드 스냅샷 r{selectedJob.brandRevision} (
                  {selectedJob.snapshot.brandSnapshot.name}) · 최대 1회 시뮬레이션 호출 전용
                </span>
              </div>
            ) : null}
            <div className="form-actions cost-actions">
              <Button
                className="ctl"
                disabled={busy || selectedJob === null}
                id="cost-estimate-button"
                onClick={() => {
                  void flow.createEstimate();
                }}
                size="sm"
                type="button"
                variant="primary"
              >
                {snapshot.pendingAction === "estimate" && snapshot.submitting
                  ? "견적 만드는 중…"
                  : "시뮬레이션 견적 만들기"}
              </Button>
            </div>
            <p className="field-hint">
              견적은 선택한 렌더 작업의 작업 revision·초안 revision·브랜드 스냅샷에 묶이며 15분
              동안만 유효합니다. 무료 로컬 비디오 경로는 승인 없이 항상 사용할 수 있습니다.
            </p>
          </>
        )}
      </section>
    );
  }

  function renderFeedback() {
    if (
      snapshot.actionProblem === null &&
      snapshot.actionNotice === null &&
      snapshot.reloadProblem === null
    ) {
      return null;
    }
    return (
      <div className="cost-feedback">
        {snapshot.actionProblem !== null
          ? problemAlert(snapshot.actionProblem, "cost-action", "최신 상태 불러오기")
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
    );
  }

  function renderEstimateActions(estimate: CostEstimate, approval: CostApproval | null) {
    if (estimate.status === "pending") {
      return (
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button
              className="ctl"
              disabled={busy}
              id="cost-approve-button"
              ref={approveTriggerRef}
              size="sm"
              type="button"
              variant="primary"
            >
              {snapshot.pendingAction === "approve" && snapshot.submitting
                ? "승인 처리 중…"
                : "1회 승인하고 예산 예약"}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent
            className="dialog-panel"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              if (approveFocusPendingRef.current) return;
              if (!focusCostTriggerOnClose(approveTriggerRef.current)) {
                focusCostTriggerOnClose(estimateHeadingRef.current);
              }
            }}
          >
            <AlertDialogTitle>시뮬레이션 생성을 1회 승인할까요?</AlertDialogTitle>
            <AlertDialogDescription>
              총 {formatKrw(estimate.totalKrw)}을 이 워크스페이스의 월 예산에 예약합니다. 승인은
              현재 렌더 작업 r{estimate.jobRevision} · 초안 r{estimate.draftRevision} · 브랜드 r
              {estimate.brandRevision} 스냅샷에만 1회 유효하며, 초안·브랜드·작업이 바뀌거나{" "}
              {formatKstTime(estimate.expiresAt)}에 만료되면 예약이 자동으로 해제됩니다. 실제 유료
              호출이나 외부 전송은 실행되지 않습니다.
            </AlertDialogDescription>
            <div className="dialog-actions">
              <AlertDialogCancel className="ctl" type="button">
                취소
              </AlertDialogCancel>
              <AlertDialogAction
                className="ctl"
                onClick={() => {
                  approveFocusPendingRef.current = true;
                  void flow.approveEstimate(estimate.id);
                }}
                type="button"
              >
                승인하고 예약
              </AlertDialogAction>
            </div>
          </AlertDialogContent>
        </AlertDialog>
      );
    }
    if (estimate.status === "approved" && approval !== null && approval.status === "reserved") {
      return (
        <>
          <Button
            className="ctl"
            disabled={busy}
            id="cost-consume-button"
            onClick={() => {
              void flow.consumeApproval(approval.id);
            }}
            size="sm"
            type="button"
            variant="primary"
          >
            {snapshot.pendingAction === "consume" && snapshot.submitting
              ? "실행 처리 중…"
              : "시뮬레이션 1회 실행"}
          </Button>
          <Button
            className="ctl"
            disabled={busy}
            id="cost-release-button"
            onClick={() => {
              void flow.releaseApproval(approval.id, "released");
            }}
            size="sm"
            type="button"
            variant="secondary"
          >
            {snapshot.pendingAction === "release" && snapshot.submitting
              ? "예약 해제 중…"
              : "예약 해제"}
          </Button>
        </>
      );
    }
    return null;
  }

  function renderEstimateSection() {
    const estimate = selectedEstimate;
    const approval = selectedApproval;
    return (
      <section className="cost-section" aria-labelledby="cost-estimate-title">
        <div className="cost-section-head">
          <h2
            className="form-heading"
            id="cost-estimate-title"
            ref={estimateHeadingRef}
            tabIndex={-1}
          >
            견적 상세와 1회 승인
          </h2>
          {estimate !== null ? (
            <div className="cost-head-badges">
              <Badge variant={estimateBadgeVariant(estimate.status)}>
                {ESTIMATE_STATUS_LABELS[estimate.status]}
              </Badge>
              {approval !== null ? (
                <Badge variant={approvalBadgeVariant(approval.status)}>
                  승인 {APPROVAL_STATUS_LABELS[approval.status]}
                </Badge>
              ) : null}
            </div>
          ) : null}
        </div>
        {estimate === null ? (
          <p className="field-hint" id="cost-estimate-empty-hint">
            아직 선택된 견적이 없습니다. 렌더 작업을 선택하고 시뮬레이션 견적을 만들면 항목별 견적와
            1회 승인 버튼이 표시됩니다. 무료 로컬 비디오 경로는 항상 사용할 수 있습니다.
          </p>
        ) : (
          <>
            <dl className="cost-meta-list">
              <div className="cost-meta-row">
                <dt>견적 ID</dt>
                <dd>
                  <code className="cost-code">{estimate.id}</code>
                </dd>
              </div>
              <div className="cost-meta-row">
                <dt>고정 스냅샷</dt>
                <dd>
                  작업 {estimate.jobId} · 작업 r{estimate.jobRevision} · 초안 r
                  {estimate.draftRevision} · 브랜드 r{estimate.brandRevision}
                </dd>
              </div>
              <div className="cost-meta-row">
                <dt>만료 시각 (KST)</dt>
                <dd className="cost-num">{formatKstTime(estimate.expiresAt)}</dd>
              </div>
              <div className="cost-meta-row">
                <dt>스냅샷 해시</dt>
                <dd>
                  <code className="cost-code">{estimate.bindingSha256}</code>
                </dd>
              </div>
              {approval !== null ? (
                <div className="cost-meta-row">
                  <dt>승인 ID</dt>
                  <dd>
                    <code className="cost-code">{approval.id}</code>
                  </dd>
                </div>
              ) : null}
            </dl>
            <section aria-label="항목별 시뮬레이션 견적 표" className="cost-table-wrap">
              <table className="cost-table" id="cost-estimate-items">
                <caption>
                  항목별 시뮬레이션 견적 (KRW) · 실행 모드 {estimate.executionMode} · 무료 경로{" "}
                  {formatKrw(estimate.freePathKrw)}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">항목</th>
                    <th className="cost-num" scope="col">
                      단가
                    </th>
                    <th className="cost-num" scope="col">
                      수량
                    </th>
                    <th className="cost-num" scope="col">
                      합계
                    </th>
                    <th scope="col">승인</th>
                  </tr>
                </thead>
                <tbody>
                  {estimate.items.map((item) => (
                    <tr key={item.kind}>
                      <th scope="row">{item.label}</th>
                      <td className="cost-num cost-amount">{formatKrw(item.unitPriceKrw)}</td>
                      <td className="cost-num">
                        {item.quantity} {item.unit}
                      </td>
                      <td className="cost-num cost-amount">{formatKrw(item.amountKrw)}</td>
                      <td>시뮬레이션 · 1회 승인 필요</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row">합계</th>
                    <td className="cost-num" colSpan={2}>
                      무료 경로 {formatKrw(estimate.freePathKrw)}
                    </td>
                    <td className="cost-num cost-amount">{formatKrw(estimate.totalKrw)}</td>
                    <td>승인 1회당 예약</td>
                  </tr>
                </tfoot>
              </table>
            </section>
            <p className="field-hint" id="cost-estimate-hint">
              {ESTIMATE_STATUS_HINTS[estimate.status]}
            </p>
            <div className="form-actions cost-actions">
              {renderEstimateActions(estimate, approval)}
            </div>
          </>
        )}
      </section>
    );
  }

  function renderHistorySection() {
    return (
      <section className="cost-section" aria-labelledby="cost-history-title">
        <div className="cost-section-head">
          <h2 className="form-heading" id="cost-history-title">
            저장된 견적 이력
          </h2>
        </div>
        {snapshot.estimates.length === 0 ? (
          <p className="field-hint">
            아직 저장된 견적이 없습니다. 렌더 작업을 선택해 첫 시뮬레이션 견적을 만들어 주세요.
          </p>
        ) : (
          <section aria-label="저장된 견적 이력 표" className="cost-table-wrap">
            <table className="cost-table" id="cost-history-table">
              <caption>저장된 시뮬레이션 견적과 승인 상태 (KST 시각 · KRW 금액)</caption>
              <thead>
                <tr>
                  <th scope="col">견적</th>
                  <th scope="col">생성</th>
                  <th scope="col">스냅샷</th>
                  <th className="cost-num" scope="col">
                    합계
                  </th>
                  <th scope="col">상태</th>
                  <th scope="col">만료</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.estimates.map((estimate) => {
                  const selected = snapshot.selectedEstimateId === estimate.id;
                  return (
                    <tr className={selected ? "is-selected" : undefined} key={estimate.id}>
                      <th scope="row">
                        <span className="cost-history-id">
                          <code className="cost-code">{estimate.id.slice(0, 12)}…</code>
                          <Button
                            aria-label={`견적 ${estimate.id.slice(0, 12)} 상세 보기`}
                            aria-pressed={selected}
                            className="ctl"
                            disabled={busy}
                            id={`cost-open-${estimate.id}`}
                            onClick={() => {
                              flow.selectEstimate(estimate.id);
                            }}
                            size="sm"
                            type="button"
                            variant="secondary"
                          >
                            {selected ? "선택됨" : "열기"}
                          </Button>
                        </span>
                      </th>
                      <td className="cost-num">{formatKstTime(estimate.createdAt)}</td>
                      <td>
                        작업 r{estimate.jobRevision} · 초안 r{estimate.draftRevision} · 브랜드 r
                        {estimate.brandRevision}
                      </td>
                      <td className="cost-num cost-amount">{formatKrw(estimate.totalKrw)}</td>
                      <td>
                        <Badge variant={estimateBadgeVariant(estimate.status)}>
                          {ESTIMATE_STATUS_LABELS[estimate.status]}
                        </Badge>
                      </td>
                      <td className="cost-num">{formatKstTime(estimate.expiresAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        )}
      </section>
    );
  }

  function renderLedgerSection() {
    return (
      <section className="cost-section" aria-labelledby="cost-ledger-title">
        <div className="cost-section-head">
          <h2 className="form-heading" id="cost-ledger-title">
            예산 원장
          </h2>
        </div>
        {snapshot.ledger.length === 0 ? (
          <p className="field-hint" id="cost-ledger-empty-hint">
            아직 예산 원장 기록이 없습니다. 견적을 1회 승인하면 예약 행이, 실행하면 사용 행이,
            해제하면 반환 행이 추가됩니다.
          </p>
        ) : (
          <section aria-label="예산 예약 사용 해제 원장 표" className="cost-table-wrap">
            <table className="cost-table" id="cost-ledger-table">
              <caption>불변 예산 원장 · 예약 · 사용 · 해제 (KST 시각 · KRW 금액)</caption>
              <thead>
                <tr>
                  <th scope="col">일시</th>
                  <th scope="col">유형</th>
                  <th className="cost-num" scope="col">
                    금액
                  </th>
                  <th scope="col">구분</th>
                  <th scope="col">승인</th>
                  <th scope="col">비고</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.ledger.map((entry) => (
                  <tr key={entry.id}>
                    <td className="cost-num">{formatKstTime(entry.createdAt)}</td>
                    <th scope="row">{LEDGER_TYPE_LABELS[entry.entryType]}</th>
                    <td className="cost-num cost-amount">{formatKrw(entry.amountKrw)}</td>
                    <td>{entry.spendKind === "simulated" ? "시뮬레이션" : "실제"}</td>
                    <td>
                      <code className="cost-code" title={entry.approvalId}>
                        {entry.approvalId.slice(0, 9)}…
                      </code>
                    </td>
                    <td>
                      {entry.note === null ? "—" : (LEDGER_NOTE_LABELS[entry.note] ?? entry.note)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </section>
    );
  }

  return (
    <section className="view" id="view-cost" aria-labelledby="cost-title">
      <header className="page-head">
        <div className="page-head-copy">
          <h1 className="page-title" id="cost-title" tabIndex={-1}>
            비용 승인과 예산 원장
          </h1>
          <p className="page-lead">
            유료 생성을 대신하는 시뮬레이션 호출은 항목별 견적과 명시적 1회 승인 뒤에만 예산을
            예약하고 사용 처리합니다. 모든 금액은 로컬 KRW 원장에만 기록되며 실제 유료 호출은
            실행되지 않습니다.
          </p>
        </div>
      </header>

      {snapshot.loading ? (
        <div aria-busy="true" aria-live="polite" className="state-box" role="status">
          <Spinner label="비용 승인과 예산 상태를 불러오는 중" />
          <p>비용 승인과 예산 상태를 불러오는 중…</p>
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
          <Alert
            className="alert-compact cost-free-path"
            id="cost-free-path"
            role="note"
            title="무료 경로 · 0 KRW · 항상 사용 가능"
            variant="info"
          >
            <p>
              무료 로컬 비디오 스튜디오는 견적·승인·예산 예약 없이 항상 사용할 수 있습니다. 비용
              승인은 시뮬레이션 유료 생성 호출에만 적용됩니다.
            </p>
            <div className="alert-actions">
              <Button asChild className="ctl" size="sm" variant="secondary">
                <a href="#/video">무료 경로 열기 · 로컬 비디오</a>
              </Button>
            </div>
          </Alert>
          {snapshot.budget !== null ? renderBudgetSection(snapshot.budget) : null}
          <Separator className="section-sep" />
          {renderJobSection()}
          {renderFeedback()}
          <Separator className="section-sep" />
          {renderEstimateSection()}
          <Separator className="section-sep" />
          {renderHistorySection()}
          <Separator className="section-sep" />
          {renderLedgerSection()}
        </>
      )}
    </section>
  );
}
