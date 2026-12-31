import {
  Badge,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  EmptyState,
  IconButton,
  Label,
  RadioGroup,
  RadioGroupItem,
  Separator,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  ToggleGroup,
  ToggleGroupItem,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@theorvane/design-system";
import { useEffect, useRef, useState } from "react";
import {
  buildMonthCells,
  buildWeekDays,
  type CalendarView,
  CHANNEL_MAP,
  calendarRangeLabel,
  countJobsByStatus,
  eventAccessibleContext,
  filterJobs,
  filtersAllOff,
  formatDateLong,
  formatHourMinute,
  formatKstDateTime,
  formatKstShort,
  groupJobsByDay,
  MONTH_WEEKDAYS_KO,
  PLATFORM_FILTERS,
  type Platform,
  type PlatformFilters,
  platformCounts,
  platformVisibleJobs,
  STATUS_FILTERS,
  STATUS_LABELS,
  type StatusFilter,
  type StudioJob,
  shiftCalendarAnchor,
  unscheduledJobs,
  type WorkspaceFixture,
} from "./calendar.ts";

interface CalendarProps {
  readonly fixture: WorkspaceFixture;
  readonly now: number;
  readonly filters: PlatformFilters;
  readonly view: CalendarView;
  readonly anchor: number;
  readonly onViewChange: (view: CalendarView) => void;
  readonly onAnchorChange: (anchor: number) => void;
  readonly onToday: () => void;
  readonly onTogglePlatform: (platform: Platform) => void;
}

interface FocusRequest {
  readonly jobId: string;
}

function statusVariant(status: StudioJob["status"]): "neutral" | "brand" | "success" | "danger" {
  switch (status) {
    case "draft":
      return "neutral";
    case "scheduled":
      return "brand";
    case "published":
      return "success";
    case "failed":
      return "danger";
  }
}

function statusNote(job: StudioJob): string {
  switch (job.status) {
    case "draft":
      return "시드 초안 · 예약 대기";
    case "scheduled":
      return "예약됨 · 외부 전송 없음";
    case "published":
      return "게시 완료 기록 · 샘플";
    case "failed":
      return "재시도 대기 · 샘플";
  }
}

export function Calendar({
  fixture,
  now,
  filters,
  view,
  anchor,
  onViewChange,
  onAnchorChange,
  onToday,
  onTogglePlatform,
}: CalendarProps) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null);
  const dialogTriggerRef = useRef<HTMLElement | null>(null);
  const jumpToQueueRef = useRef(false);
  const rowRefs = useRef(new Map<string, HTMLElement>());
  const queueHeadingRef = useRef<HTMLHeadingElement>(null);
  const filterAllRef = useRef<HTMLButtonElement>(null);

  const visibleJobs = platformVisibleJobs(fixture.jobs, filters);
  const counts = countJobsByStatus(visibleJobs);
  const queueJobs = filterJobs(fixture.jobs, filters, statusFilter);
  const byDay = groupJobsByDay(visibleJobs);
  const weekDays = buildWeekDays(anchor, now);
  const monthCells = buildMonthCells(anchor, now);
  const rangeLabel = calendarRangeLabel(anchor, view);
  const selectedJob = fixture.jobs.find((job) => job.id === selectedJobId) ?? null;

  const pendingTrayJobs = unscheduledJobs(visibleJobs);
  const allFiltersOff = filtersAllOff(filters);
  const noVisibleJobs = visibleJobs.length === 0;
  const activePlatforms = PLATFORM_FILTERS.filter((platform) => filters[platform.id]).map(
    (platform) => platform.id,
  );

  function changePlatformFilters(next: string[]): void {
    const nextSet = new Set(next);
    for (const platform of PLATFORM_FILTERS) {
      if (nextSet.has(platform.id) !== filters[platform.id]) {
        onTogglePlatform(platform.id);
      }
    }
  }

  useEffect(() => {
    if (focusRequest === null) return;
    const row = rowRefs.current.get(focusRequest.jobId) ?? null;
    if (row !== null) {
      row.scrollIntoView({ block: "center" });
      row.focus({ preventScroll: true });
      return;
    }
    queueHeadingRef.current?.focus({ preventScroll: true });
  }, [focusRequest]);

  function changeView(value: string): void {
    if (value === "week" || value === "month") onViewChange(value);
  }

  function shiftPeriod(delta: number): void {
    onAnchorChange(shiftCalendarAnchor(anchor, view, delta));
  }

  function changeStatusFilter(next: StatusFilter): void {
    setStatusFilter(next);
    setFocusRequest(null);
  }

  function openJob(jobId: string, trigger: HTMLElement): void {
    dialogTriggerRef.current = trigger;
    setSelectedJobId(jobId);
  }

  function jumpToQueue(jobId: string): void {
    jumpToQueueRef.current = true;
    dialogTriggerRef.current = null;
    setSelectedJobId(null);
    setStatusFilter("all");
    setFocusRequest({ jobId });
  }

  function renderJobAction(job: StudioJob) {
    if (job.status === "draft") {
      return (
        <div className="job-action-note">
          <span className="mini-label">예약</span>
          <p className="sched-hint">
            아직 예약되지 않음 · 예약 편집은 로컬 저장 단계에서 연결됩니다.
          </p>
        </div>
      );
    }
    if (job.status === "scheduled" && job.scheduledAt !== null) {
      return (
        <div className="job-action-note">
          <span className="mini-label">예약 시간 · Asia/Seoul</span>
          <p className="sched-value">{formatKstDateTime(job.scheduledAt)}</p>
          <p className="sched-hint">15분 슬롯 · 외부 전송 없음</p>
        </div>
      );
    }
    if (job.status === "published" && job.publishedAt !== null) {
      return (
        <div className="job-action-note">
          <span className="mini-label">게시 기록 · 샘플</span>
          <p className="sched-value">{formatKstDateTime(job.publishedAt)}</p>
          <p className="sched-hint">외부 전송 없음 · 원장 기록만 유지</p>
        </div>
      );
    }
    return (
      <div className="retry-box">
        <p className="retry-error">{job.error ?? "업로드 시뮬레이션 실패"}</p>
        <p className="idem-line">
          <span className="idem-key">{job.retryKey ?? `IDEMP-${job.id}`}</span>
          <span>재시도는 오프라인 큐 단계에서 연결됩니다.</span>
        </p>
      </div>
    );
  }

  function renderCalendarEmpty() {
    return (
      <EmptyState
        description={
          allFiltersOff
            ? "채널 필터에서 하나 이상의 채널을 켜면 캘린더와 큐가 다시 표시됩니다."
            : "이 워크스페이스에 표시할 샘플 런치가 없습니다."
        }
        title={allFiltersOff ? "선택된 채널 필터가 없습니다." : "표시할 런치가 없습니다."}
      />
    );
  }

  function renderWeekGrid() {
    return (
      <div className="calendar-scroll">
        <div className="calendar-grid week">
          {weekDays.map((day) => {
            const events = byDay.get(day.key) ?? [];
            return (
              <div className={`cal-day-col${day.isToday ? " is-today" : ""}`} key={day.key}>
                <div className="cal-day-head">
                  <span className="cal-day-name">{day.dayName}</span>
                  <span className="cal-day-date">{day.dateLabel}</span>
                </div>
                <div className="cal-day-events">
                  {events.length > 0 ? (
                    events.map((entry) => (
                      <Button
                        className={`cal-event is-${entry.job.status}`}
                        key={`${entry.job.id}-${entry.ms}`}
                        onClick={(event) => openJob(entry.job.id, event.currentTarget)}
                        size="sm"
                        type="button"
                        variant="ghost"
                      >
                        <span className="cal-event-top">
                          <span className="cal-event-time">{formatHourMinute(entry.ms)}</span>
                          <span className="cal-event-status">
                            {STATUS_LABELS[entry.job.status]}
                          </span>
                        </span>
                        <span className="cal-event-title">{entry.job.title}</span>
                        <span className="tv-sr-only">{` · ${eventAccessibleContext(
                          entry.ms,
                          entry.job.status,
                        )}`}</span>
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
              const events = byDay.get(cell.key) ?? [];
              return (
                <fieldset
                  aria-label={`${formatDateLong(cell.dayStart)}${cell.inMonth ? "" : " · 다른 달"}`}
                  className={`cal-month-cell${cell.inMonth ? "" : " is-outside"}${
                    cell.isToday ? " is-today" : ""
                  }`}
                  key={cell.key}
                >
                  <span aria-hidden="true" className="cal-month-day">
                    {cell.dayLabel}
                  </span>
                  {events.length > 0 ? (
                    <div className="cal-month-events">
                      {events.slice(0, 3).map((entry) => (
                        <Button
                          className={`cal-month-chip is-${entry.job.status}`}
                          key={`${entry.job.id}-${entry.ms}`}
                          onClick={(event) => openJob(entry.job.id, event.currentTarget)}
                          size="sm"
                          type="button"
                          variant="ghost"
                        >
                          <span className="cal-chip-time">{formatHourMinute(entry.ms)}</span>
                          <span className="cal-month-chip-text">{entry.job.title}</span>
                          <span className="tv-sr-only">{` · ${eventAccessibleContext(
                            entry.ms,
                            entry.job.status,
                          )}`}</span>
                        </Button>
                      ))}
                      {events.length > 3 ? (
                        <span className="cal-month-more">+{events.length - 3}개 더</span>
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

  const tabEmpty = noVisibleJobs ? renderCalendarEmpty() : null;

  return (
    <section className="view" id="view-calendar" aria-labelledby="calendar-title">
      <header className="page-head">
        <div className="page-head-copy">
          <h1 className="page-title" id="calendar-title" tabIndex={-1}>
            런치 캘린더
          </h1>
          <p className="page-lead">
            예약·초안·게시·실패 작업을 한 화면에서 계획하고, 아래 런치 큐에서 상태와 원장을
            확인합니다. 모든 시간은 Asia/Seoul(KST) 기준이며 외부 전송은 없습니다.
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
            const count = platformCounts(fixture.jobs, platform.id);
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

      <section className="calendar-panel" aria-labelledby="calendar-panel-title">
        <h2 className="tv-sr-only" id="calendar-panel-title">
          런치 캘린더 그리드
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
                  ←
                </IconButton>
                <IconButton
                  aria-label="다음 기간"
                  className="ctl-icon"
                  onClick={() => shiftPeriod(1)}
                  size="sm"
                  variant="outline"
                >
                  →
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

          <div className="calendar-tray">
            <span className="tray-label">미예약 · 대기</span>
            <div className="tray-chips">
              {pendingTrayJobs.length > 0 ? (
                pendingTrayJobs.map((job) => (
                  <Button
                    className={`cal-chip is-${job.status}`}
                    key={job.id}
                    onClick={(event) => openJob(job.id, event.currentTarget)}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    <span className="cal-chip-time">
                      {job.status === "failed" ? "실패" : "미예약"}
                    </span>
                    <span className="cal-chip-title">{job.title}</span>
                  </Button>
                ))
              ) : (
                <span className="tray-empty">
                  {visibleJobs.length > 0
                    ? "미예약 초안이나 실패 작업이 없습니다."
                    : "표시할 작업이 없습니다."}
                </span>
              )}
            </div>
          </div>

          <TabsContent className="calendar-tab" value="week">
            {tabEmpty ?? renderWeekGrid()}
          </TabsContent>
          <TabsContent className="calendar-tab" value="month">
            {tabEmpty ?? renderMonthGrid()}
          </TabsContent>
        </Tabs>
      </section>

      <Separator className="section-sep" />

      <div className="section-head" id="queue-section">
        <div>
          <h2 className="section-title" id="queue-heading" ref={queueHeadingRef} tabIndex={-1}>
            멀티채널 런치 큐
          </h2>
          <p className="page-lead">
            초안·예약·게시·실패 작업을 확인하고 상세를 엽니다. 예약과 재시도는 이후 단계에서
            연결됩니다.
          </p>
        </div>
      </div>

      <RadioGroup
        aria-label="상태별 작업 필터"
        className="status-filter"
        id="publish-filters"
        onValueChange={(value) => {
          if (STATUS_FILTERS.some((filter) => filter.id === value)) {
            changeStatusFilter(value as StatusFilter);
          }
        }}
        value={statusFilter}
      >
        {STATUS_FILTERS.map((filter) => (
          <div
            className={`status-option${statusFilter === filter.id ? " is-selected" : ""}`}
            key={filter.id}
          >
            <RadioGroupItem
              className="status-radio"
              id={`filter-${filter.id}`}
              ref={filter.id === "all" ? filterAllRef : undefined}
              value={filter.id}
            />
            <Label className="status-label" htmlFor={`filter-${filter.id}`}>
              {filter.label}
            </Label>
            <span className="status-count">{counts[filter.id]}</span>
          </div>
        ))}
      </RadioGroup>

      <section className="ledger-panel" aria-labelledby="ledger-title">
        <div className="ledger-head">
          <h3 className="ledger-title" id="ledger-title">
            배포 작업
          </h3>
          <span className="count-note">표시 {visibleJobs.length}건</span>
        </div>
        <div className="job-head" aria-hidden="true">
          <span>작업</span>
          <span>상태</span>
          <span>예약 · 조치</span>
        </div>
        <div className="job-list">
          {queueJobs.length === 0 ? (
            <EmptyState
              action={
                statusFilter !== "all" ? (
                  <Button
                    className="ctl"
                    onClick={() => {
                      setStatusFilter("all");
                      setFocusRequest(null);
                      filterAllRef.current?.focus();
                    }}
                    size="sm"
                    variant="secondary"
                  >
                    전체 작업 보기
                  </Button>
                ) : undefined
              }
              description={
                noVisibleJobs
                  ? allFiltersOff
                    ? "채널 필터에서 하나 이상의 채널을 켜면 런치 큐와 캘린더가 다시 표시됩니다."
                    : "이 워크스페이스에 표시할 샘플 작업이 없습니다."
                  : "다른 상태 필터를 선택하거나 전체 작업으로 돌아가세요."
              }
              title={
                noVisibleJobs
                  ? allFiltersOff
                    ? "선택된 채널 필터가 없습니다."
                    : "표시할 작업이 없습니다."
                  : "이 상태의 작업이 없습니다."
              }
            />
          ) : (
            queueJobs.map((job) => (
              <article
                aria-label={`${job.id} ${job.title}`}
                className={`job-row${focusRequest?.jobId === job.id ? " is-focused" : ""}`}
                data-job-id={job.id}
                key={job.id}
                ref={(node) => {
                  if (node !== null) rowRefs.current.set(job.id, node);
                  else rowRefs.current.delete(job.id);
                }}
                tabIndex={-1}
              >
                <div className="job-main">
                  <div className="job-id-line">
                    <span className="job-id">{job.id}</span>
                    <span className="job-format">{job.format} · 4장면</span>
                  </div>
                  <h3 className="job-title">{job.title}</h3>
                  <p className="job-meta">{job.campaign}</p>
                  <div className="job-tags">
                    {job.channels.map((channelId) => (
                      <span className="job-tag" key={channelId}>
                        {CHANNEL_MAP[channelId].label}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="job-status">
                  <Badge variant={statusVariant(job.status)}>
                    <span className="status-dot" aria-hidden="true" />
                    <span>{STATUS_LABELS[job.status]}</span>
                  </Badge>
                  <span className="job-status-note">{statusNote(job)}</span>
                </div>
                <div className="job-action">
                  {renderJobAction(job)}
                  <Button
                    className="job-detail-btn ctl"
                    onClick={(event) => openJob(job.id, event.currentTarget)}
                    size="sm"
                    variant="ghost"
                  >
                    상세 보기 <span aria-hidden="true">→</span>
                  </Button>
                </div>
              </article>
            ))
          )}
        </div>
      </section>

      <Separator className="section-sep" />

      <div className="publish-bottom">
        <section className="flat-block" aria-labelledby="events-title">
          <div className="flat-block-head">
            <h3 className="section-heading" id="events-title">
              원장 이벤트
            </h3>
          </div>
          <ol className="event-list">
            {fixture.events.slice(0, 8).map((event) => (
              <li className="event-item" key={`${event.time}-${event.kind}`}>
                <time className="event-time" dateTime={new Date(event.time).toISOString()}>
                  {formatKstShort(event.time)}
                </time>
                <div className="event-body">
                  <span
                    className={`event-kind${
                      event.kind === "실패"
                        ? " kind-failed"
                        : event.kind === "게시"
                          ? " kind-published"
                          : ""
                    }`}
                  >
                    {event.kind}
                  </span>
                  <p className="event-text">{event.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
        <aside className="flat-block" aria-labelledby="policy-title">
          <details className="policy-details">
            <summary className="section-heading" id="policy-title">
              예약 · 재시도 규칙
            </summary>
            <ul className="rule-list">
              <li>
                <strong>15분 슬롯</strong>
                <span>로컬 예약 단계에서 00·15·30·45분 슬롯만 저장할 예정입니다.</span>
              </li>
              <li>
                <strong>Asia/Seoul (KST)</strong>
                <span>날짜와 시각은 서울 시간(UTC+9, 서머타임 없음)으로 해석합니다.</span>
              </li>
              <li>
                <strong>멱등 재시도 · 중복 방지</strong>
                <span>재시도는 같은 작업 ID와 멱등키를 제자리에서 갱신하도록 설계합니다.</span>
              </li>
              <li>
                <strong>게시는 기록일 뿐</strong>
                <span>게시됨 항목은 샘플 원장 기록이며 실제 업로드나 외부 호출은 없습니다.</span>
              </li>
            </ul>
          </details>
        </aside>
      </div>

      <Dialog
        onOpenChange={(open) => {
          if (!open) setSelectedJobId(null);
        }}
        open={selectedJob !== null}
      >
        {selectedJob !== null ? (
          <DialogContent
            className="dialog-panel"
            onCloseAutoFocus={(event) => {
              if (jumpToQueueRef.current) {
                jumpToQueueRef.current = false;
                event.preventDefault();
                return;
              }
              const trigger = dialogTriggerRef.current;
              dialogTriggerRef.current = null;
              if (trigger?.isConnected) {
                event.preventDefault();
                trigger.focus();
              }
            }}
          >
            <div className="dialog-head">
              <span className="dialog-mode">읽기 전용</span>
              <DialogClose asChild>
                <IconButton aria-label="상세 닫기" className="ctl-icon" size="sm" variant="ghost">
                  <span aria-hidden="true">×</span>
                </IconButton>
              </DialogClose>
            </div>
            <DialogTitle>{selectedJob.title}</DialogTitle>
            <DialogDescription>
              {selectedJob.campaign} · 샘플 픽스처 상세 · 읽기 전용
            </DialogDescription>
            <dl className="detail-list">
              <div className="detail-row">
                <dt>작업 ID</dt>
                <dd className="mono">{selectedJob.id}</dd>
              </div>
              <div className="detail-row">
                <dt>상태</dt>
                <dd>
                  <Badge variant={statusVariant(selectedJob.status)}>
                    <span className="status-dot" aria-hidden="true" />
                    <span>{STATUS_LABELS[selectedJob.status]}</span>
                  </Badge>
                </dd>
              </div>
              <div className="detail-row">
                <dt>형식</dt>
                <dd>{selectedJob.format} · 4장면</dd>
              </div>
              <div className="detail-row">
                <dt>채널</dt>
                <dd>
                  {selectedJob.channels.map((channelId) => CHANNEL_MAP[channelId].label).join(", ")}
                </dd>
              </div>
              <div className="detail-row">
                <dt>예약 · 게시</dt>
                <dd>
                  {selectedJob.status === "scheduled" && selectedJob.scheduledAt !== null
                    ? `예약 ${formatKstDateTime(selectedJob.scheduledAt)}`
                    : selectedJob.status === "published" && selectedJob.publishedAt !== null
                      ? `게시 ${formatKstDateTime(selectedJob.publishedAt)}`
                      : "미예약"}
                </dd>
              </div>
              {selectedJob.error !== null ? (
                <div className="detail-row">
                  <dt>오류 · 멱등키</dt>
                  <dd>
                    {selectedJob.error}
                    {selectedJob.retryKey !== null ? ` · ${selectedJob.retryKey}` : ""}
                  </dd>
                </div>
              ) : null}
              <div className="detail-row">
                <dt>작업 생성</dt>
                <dd>{formatKstDateTime(selectedJob.createdAt)}</dd>
              </div>
              <div className="detail-row">
                <dt>워크스페이스</dt>
                <dd>{fixture.id === "growth" ? "Theorvane Growth" : "Theorvane Launch"}</dd>
              </div>
            </dl>
            <p className="detail-note">
              예약 편집·재시도·게시는 이후 단계에서 연결됩니다. 지금은 샘플 픽스처를 읽기 전용으로
              보여줍니다.
            </p>
            <div className="dialog-actions">
              <Button
                className="ctl"
                onClick={() => jumpToQueue(selectedJob.id)}
                size="sm"
                variant="primary"
              >
                큐에서 보기
              </Button>
              <DialogClose asChild>
                <Button className="ctl" size="sm" variant="secondary">
                  닫기
                </Button>
              </DialogClose>
            </div>
          </DialogContent>
        ) : null}
      </Dialog>
    </section>
  );
}
