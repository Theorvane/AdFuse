/**
 * Pure calendar and queue helpers for the AdFuse Studio shell.
 *
 * All business dates are interpreted in Asia/Seoul (UTC+9, no daylight saving).
 * Keeping these helpers free of React and DOM APIs makes the KST boundary rules
 * deterministic and testable with fixed clocks.
 */

import type { WorkspaceId } from "../../../src/studio.ts";

export type { WorkspaceId };

export const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;

export const WEEKDAYS_KO = ["일", "월", "화", "수", "목", "금", "토"] as const;
export const MONTH_WEEKDAYS_KO = ["월", "화", "수", "목", "금", "토", "일"] as const;

export type Platform = "youtube" | "instagram" | "tiktok";
export type ChannelId = "youtube-shorts" | "youtube-long" | "instagram-reels" | "tiktok-inbox";
export type JobStatus = "draft" | "scheduled" | "published" | "failed";
export type StatusFilter = "all" | JobStatus;
export type CalendarView = "week" | "month";
export type PlatformFilters = Record<Platform, boolean>;

export interface ChannelDefinition {
  readonly id: ChannelId;
  readonly label: string;
  readonly mark: string;
  readonly format: "9:16" | "16:9";
  readonly platform: Platform;
  readonly previewLabel: string;
}

const YOUTUBE_SHORTS: ChannelDefinition = {
  id: "youtube-shorts",
  label: "YouTube Shorts",
  mark: "YT",
  format: "9:16",
  platform: "youtube",
  previewLabel: "SHORTS",
};

const YOUTUBE_LONG: ChannelDefinition = {
  id: "youtube-long",
  label: "YouTube Long",
  mark: "YL",
  format: "16:9",
  platform: "youtube",
  previewLabel: "LONG",
};

const INSTAGRAM_REELS: ChannelDefinition = {
  id: "instagram-reels",
  label: "Instagram Reels",
  mark: "IG",
  format: "9:16",
  platform: "instagram",
  previewLabel: "REELS",
};

const TIKTOK_INBOX: ChannelDefinition = {
  id: "tiktok-inbox",
  label: "TikTok inbox",
  mark: "TT",
  format: "9:16",
  platform: "tiktok",
  previewLabel: "TIKTOK",
};

export const CHANNELS: readonly ChannelDefinition[] = [
  YOUTUBE_SHORTS,
  YOUTUBE_LONG,
  INSTAGRAM_REELS,
  TIKTOK_INBOX,
];

export const CHANNEL_MAP: Record<ChannelId, ChannelDefinition> = {
  "youtube-shorts": YOUTUBE_SHORTS,
  "youtube-long": YOUTUBE_LONG,
  "instagram-reels": INSTAGRAM_REELS,
  "tiktok-inbox": TIKTOK_INBOX,
};

export const PLATFORM_FILTERS: readonly {
  readonly id: Platform;
  readonly label: string;
  readonly mark: string;
  readonly title: string;
}[] = [
  { id: "youtube", label: "YouTube", mark: "YT", title: "YouTube 채널 필터" },
  { id: "instagram", label: "IG Reels", mark: "IG", title: "Instagram Reels 채널 필터" },
  { id: "tiktok", label: "TikTok", mark: "TT", title: "TikTok 채널 필터" },
];

export const STATUS_FILTERS: readonly { readonly id: StatusFilter; readonly label: string }[] = [
  { id: "all", label: "전체" },
  { id: "draft", label: "초안" },
  { id: "scheduled", label: "예약" },
  { id: "published", label: "게시됨" },
  { id: "failed", label: "실패" },
];

export const STATUS_LABELS: Record<JobStatus, string> = {
  draft: "초안",
  scheduled: "예약됨",
  published: "게시됨",
  failed: "실패",
};

export interface StudioJob {
  readonly id: string;
  readonly title: string;
  readonly campaign: string;
  readonly format: "9:16" | "16:9";
  readonly channels: readonly ChannelId[];
  readonly status: JobStatus;
  readonly scheduledAt: number | null;
  readonly publishedAt: number | null;
  readonly createdAt: number;
  readonly sourceType: "seed";
  readonly error: string | null;
  readonly retryKey: string | null;
}

export interface QueueEvent {
  readonly time: number;
  readonly kind: "시드" | "예약" | "실패" | "게시";
  readonly text: string;
}

export interface WorkspaceFixture {
  readonly id: WorkspaceId;
  readonly jobs: readonly StudioJob[];
  readonly events: readonly QueueEvent[];
}

export interface KstParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
  readonly weekday: number;
}

export function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function kstParts(ms: number): KstParts {
  const date = new Date(ms + KST_OFFSET_MS);
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    hour: date.getUTCHours(),
    minute: date.getUTCMinutes(),
    second: date.getUTCSeconds(),
    weekday: date.getUTCDay(),
  };
}

/** Start of the Asia/Seoul calendar day that contains `ms`, returned as UTC epoch ms. */
export function kstDayStart(ms: number): number {
  const parts = kstParts(ms);
  return Date.UTC(parts.year, parts.month - 1, parts.day) - KST_OFFSET_MS;
}

export function addDays(ms: number, days: number): number {
  return ms + days * DAY_MS;
}

export function weekdayMondayIndex(ms: number): number {
  return (kstParts(ms).weekday + 6) % 7;
}

/** Monday 00:00 KST of the week containing `ms`. */
export function startOfWeek(ms: number): number {
  const dayStart = kstDayStart(ms);
  return addDays(dayStart, -weekdayMondayIndex(dayStart));
}

/** First day 00:00 KST of the month containing `ms`. */
export function startOfMonth(ms: number): number {
  const parts = kstParts(ms);
  return Date.UTC(parts.year, parts.month - 1, 1) - KST_OFFSET_MS;
}

/** Shift the calendar anchor by one week or one calendar month. */
export function shiftCalendarAnchor(anchor: number, view: CalendarView, delta: number): number {
  if (view === "week") {
    return addDays(startOfWeek(anchor), delta * 7);
  }
  const parts = kstParts(startOfMonth(anchor));
  return Date.UTC(parts.year, parts.month - 1 + delta, 1) - KST_OFFSET_MS;
}

/** The "Today" reset anchor for a given clock reading. */
export function todayAnchor(now: number): number {
  return kstDayStart(now);
}

/** Milliseconds from `now` until the next Asia/Seoul midnight. */
export function msUntilNextKstMidnight(now: number): number {
  return addDays(kstDayStart(now), 1) - now;
}

/**
 * Refresh a stored clock reading when the KST calendar day changes at midnight
 * or on resume. Same-day observations keep the previous reading stable.
 */
export function refreshKstNow(previousNow: number, observedNow: number): number {
  return kstDayKey(observedNow) === kstDayKey(previousNow) ? previousNow : observedNow;
}

export function kstDayKey(ms: number): string {
  const parts = kstParts(ms);
  return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`;
}

export function formatDotDate(ms: number): string {
  const parts = kstParts(ms);
  return `${parts.year}. ${pad2(parts.month)}. ${pad2(parts.day)}.`;
}

export function formatDateLong(ms: number): string {
  const parts = kstParts(ms);
  return `${parts.year}. ${pad2(parts.month)}. ${pad2(parts.day)}. (${WEEKDAYS_KO[parts.weekday]})`;
}

export function formatKstDateTime(ms: number): string {
  const parts = kstParts(ms);
  return `${formatDateLong(ms)} ${pad2(parts.hour)}:${pad2(parts.minute)} KST`;
}

/** Full KST context appended after an event's visible label for assistive technology. */
export function eventAccessibleContext(ms: number, status: JobStatus): string {
  return `${formatKstDateTime(ms)} · ${STATUS_LABELS[status]}`;
}

export function formatKstShort(ms: number): string {
  const parts = kstParts(ms);
  return `${pad2(parts.month)}. ${pad2(parts.day)}. ${pad2(parts.hour)}:${pad2(parts.minute)}`;
}

export function formatHourMinute(ms: number): string {
  const parts = kstParts(ms);
  return `${pad2(parts.hour)}:${pad2(parts.minute)}`;
}

export function calendarRangeLabel(anchor: number, view: CalendarView): string {
  if (view === "week") {
    const weekStart = startOfWeek(anchor);
    return `${formatDotDate(weekStart)} – ${formatDotDate(addDays(weekStart, 6))} · KST`;
  }
  const parts = kstParts(startOfMonth(anchor));
  return `${parts.year}년 ${parts.month}월 · KST`;
}

export interface WeekDay {
  readonly dayStart: number;
  readonly key: string;
  readonly dateLabel: string;
  readonly dayName: string;
  readonly isToday: boolean;
}

export function buildWeekDays(anchor: number, now: number): WeekDay[] {
  const weekStart = startOfWeek(anchor);
  const todayKey = kstDayKey(todayAnchor(now));
  const days: WeekDay[] = [];
  for (let index = 0; index < 7; index += 1) {
    const dayStart = addDays(weekStart, index);
    const parts = kstParts(dayStart);
    days.push({
      dayStart,
      key: kstDayKey(dayStart),
      dateLabel: `${pad2(parts.month)}.${pad2(parts.day)}`,
      dayName: `${WEEKDAYS_KO[parts.weekday]}요일`,
      isToday: kstDayKey(dayStart) === todayKey,
    });
  }
  return days;
}

export interface MonthCell {
  readonly dayStart: number;
  readonly key: string;
  readonly dayLabel: string;
  readonly inMonth: boolean;
  readonly isToday: boolean;
}

export function buildMonthCells(anchor: number, now: number): MonthCell[] {
  const monthStart = startOfMonth(anchor);
  const monthParts = kstParts(monthStart);
  const gridStart = addDays(monthStart, -weekdayMondayIndex(monthStart));
  const todayKey = kstDayKey(todayAnchor(now));
  const cells: MonthCell[] = [];
  for (let index = 0; index < 42; index += 1) {
    const dayStart = addDays(gridStart, index);
    const parts = kstParts(dayStart);
    cells.push({
      dayStart,
      key: kstDayKey(dayStart),
      dayLabel: String(parts.day),
      inMonth: parts.year === monthParts.year && parts.month === monthParts.month,
      isToday: kstDayKey(dayStart) === todayKey,
    });
  }
  return cells;
}

export interface DatedJob {
  readonly job: StudioJob;
  readonly ms: number;
}

export function datedJobs(jobs: readonly StudioJob[]): DatedJob[] {
  const dated: DatedJob[] = [];
  for (const job of jobs) {
    if (job.status === "scheduled" && job.scheduledAt !== null) {
      dated.push({ job, ms: job.scheduledAt });
    } else if (job.status === "published" && job.publishedAt !== null) {
      dated.push({ job, ms: job.publishedAt });
    }
  }
  return dated.sort((left, right) => left.ms - right.ms);
}

export function groupJobsByDay(jobs: readonly StudioJob[]): Map<string, DatedJob[]> {
  const byDay = new Map<string, DatedJob[]>();
  for (const entry of datedJobs(jobs)) {
    const key = kstDayKey(entry.ms);
    const existing = byDay.get(key);
    if (existing) existing.push(entry);
    else byDay.set(key, [entry]);
  }
  return byDay;
}

export function unscheduledJobs(jobs: readonly StudioJob[]): StudioJob[] {
  return jobs.filter((job) => job.status === "draft" || job.status === "failed");
}

export function weeklyScheduledCount(jobs: readonly StudioJob[], now: number): number {
  const weekStart = startOfWeek(kstDayStart(now));
  const weekEnd = addDays(weekStart, 7);
  return jobs.filter(
    (job) =>
      job.status === "scheduled" &&
      job.scheduledAt !== null &&
      job.scheduledAt >= weekStart &&
      job.scheduledAt < weekEnd,
  ).length;
}

export function jobMatchesPlatforms(job: StudioJob, filters: PlatformFilters): boolean {
  return job.channels.some((channelId) => filters[CHANNEL_MAP[channelId].platform]);
}

export function platformVisibleJobs(
  jobs: readonly StudioJob[],
  filters: PlatformFilters,
): StudioJob[] {
  return jobs.filter((job) => jobMatchesPlatforms(job, filters));
}

export function filterJobs(
  jobs: readonly StudioJob[],
  filters: PlatformFilters,
  status: StatusFilter,
): StudioJob[] {
  const visible = platformVisibleJobs(jobs, filters);
  return status === "all" ? visible : visible.filter((job) => job.status === status);
}

export type StatusCounts = Record<StatusFilter, number>;

export function countJobsByStatus(jobs: readonly StudioJob[]): StatusCounts {
  const counts: StatusCounts = {
    all: jobs.length,
    draft: 0,
    scheduled: 0,
    published: 0,
    failed: 0,
  };
  for (const job of jobs) {
    counts[job.status] += 1;
  }
  return counts;
}

export function platformCounts(jobs: readonly StudioJob[], platform: Platform): number {
  return jobs.filter((job) =>
    job.channels.some((channelId) => CHANNEL_MAP[channelId].platform === platform),
  ).length;
}

export function filtersAllOff(filters: PlatformFilters): boolean {
  return !PLATFORM_FILTERS.some((platform) => filters[platform.id]);
}
