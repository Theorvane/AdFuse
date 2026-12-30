import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildMonthCells,
  buildWeekDays,
  CHANNELS,
  calendarRangeLabel,
  countJobsByStatus,
  filterJobs,
  filtersAllOff,
  formatDateLong,
  groupJobsByDay,
  kstDayKey,
  kstDayStart,
  kstParts,
  type PlatformFilters,
  platformCounts,
  platformVisibleJobs,
  shiftCalendarAnchor,
  startOfMonth,
  startOfWeek,
  todayAnchor,
  weekdayMondayIndex,
} from "../frontend/src/calendar/calendar.ts";
import { createWorkspaceFixtures, WORKSPACES } from "../frontend/src/calendar/fixtures.ts";

const ALL_ON: PlatformFilters = { youtube: true, instagram: true, tiktok: true };
const NOW = Date.UTC(2026, 11, 30, 3, 0, 0); // 2026-12-30 12:00 KST

function filters(overrides: Partial<PlatformFilters>): PlatformFilters {
  return { ...ALL_ON, ...overrides };
}

describe("KST date helpers", () => {
  it("rolls over the KST calendar day at 15:00 UTC", () => {
    const beforeMidnight = Date.UTC(2026, 11, 30, 14, 59, 59); // 2026-12-30 23:59:59 KST
    const atMidnight = Date.UTC(2026, 11, 30, 15, 0, 0); // 2026-12-31 00:00:00 KST

    assert.equal(kstDayKey(beforeMidnight), "2026-12-30");
    assert.equal(kstDayKey(atMidnight), "2026-12-31");
    assert.equal(kstParts(beforeMidnight).hour, 23);
    assert.equal(kstParts(atMidnight).hour, 0);
    assert.equal(kstDayStart(atMidnight), atMidnight);
    assert.equal(kstDayStart(beforeMidnight) + 24 * 60 * 60 * 1000, atMidnight);
    assert.equal(formatDateLong(atMidnight), "2026. 12. 31. (목)");
  });

  it("starts weeks on Monday and rolls over a year boundary", () => {
    const newYearNoonKst = Date.UTC(2027, 0, 1, 3, 0, 0); // Friday 2027-01-01 12:00 KST
    const yearEndWeekStart = Date.UTC(2026, 11, 27, 15, 0, 0); // Monday 2026-12-28 00:00 KST

    assert.equal(weekdayMondayIndex(newYearNoonKst), 4);
    assert.equal(startOfWeek(newYearNoonKst), yearEndWeekStart);
    assert.equal(startOfWeek(Date.UTC(2027, 0, 3, 3, 0, 0)), yearEndWeekStart); // Sunday

    const nextWeek = shiftCalendarAnchor(newYearNoonKst, "week", 1);
    assert.equal(kstDayKey(nextWeek), "2027-01-04");
    assert.equal(calendarRangeLabel(nextWeek, "week"), "2027. 01. 04. – 2027. 01. 10. · KST");

    const days = buildWeekDays(newYearNoonKst, newYearNoonKst);
    assert.equal(days.length, 7);
    assert.equal(days[0]?.dayName, "월요일");
    assert.equal(days[6]?.dayName, "일요일");
    assert.equal(days[0]?.key, "2026-12-28");
    assert.equal(days[4]?.isToday, true);
    assert.equal(days.filter((day) => day.isToday).length, 1);
  });

  it("handles leap and non-leap month lengths", () => {
    const feb2028Anchor = Date.UTC(2028, 1, 10, 3, 0, 0); // 2028-02-10 12:00 KST
    const feb2028 = buildMonthCells(feb2028Anchor, feb2028Anchor);
    const febDays = feb2028.filter((cell) => cell.inMonth);

    assert.equal(febDays.length, 29);
    assert.equal(febDays[0]?.key, "2028-02-01");
    assert.equal(febDays[28]?.key, "2028-02-29");
    assert.equal(startOfMonth(feb2028Anchor), Date.UTC(2028, 1, 1) - 9 * 60 * 60 * 1000);
    assert.equal(calendarRangeLabel(feb2028Anchor, "month"), "2028년 2월 · KST");

    const march = shiftCalendarAnchor(feb2028Anchor, "month", 1);
    assert.equal(kstDayKey(march), "2028-03-01");
    assert.equal(calendarRangeLabel(march, "month"), "2028년 3월 · KST");

    const feb2027Anchor = Date.UTC(2027, 1, 15, 3, 0, 0);
    const feb2027Days = buildMonthCells(feb2027Anchor, feb2027Anchor).filter(
      (cell) => cell.inMonth,
    );
    assert.equal(feb2027Days.length, 28);
  });

  it("resets the calendar anchor back to today", () => {
    const now = Date.UTC(2027, 0, 1, 3, 30, 0); // 2027-01-01 12:30 KST
    const today = todayAnchor(now);
    const navigated = shiftCalendarAnchor(today, "month", 2);

    assert.notEqual(kstDayKey(navigated), "2027-01-01");
    assert.equal(todayAnchor(now), today);
    assert.equal(kstDayKey(today), "2027-01-01");
    assert.equal(kstDayStart(now), today);
    assert.equal(calendarRangeLabel(today, "month"), "2027년 1월 · KST");

    const resetWeek = buildWeekDays(today, now);
    assert.equal(resetWeek[4]?.key, "2027-01-01");
    assert.equal(resetWeek[4]?.isToday, true);
  });
});

describe("workspace fixtures and queue filtering", () => {
  it("maps each channel to its platform and format", () => {
    assert.deepEqual(
      CHANNELS.map((channel) => [channel.id, channel.platform, channel.format]),
      [
        ["youtube-shorts", "youtube", "9:16"],
        ["youtube-long", "youtube", "16:9"],
        ["instagram-reels", "instagram", "9:16"],
        ["tiktok-inbox", "tiktok", "9:16"],
      ],
    );
  });

  it("keeps workspace fixture sets isolated", () => {
    const fixtures = createWorkspaceFixtures(NOW);
    const growth = fixtures.growth;
    const launch = fixtures.launch;

    assert.deepEqual(
      WORKSPACES.map((workspace) => workspace.id),
      ["growth", "launch"],
    );
    assert.equal(growth.id, "growth");
    assert.equal(launch.id, "launch");
    assert.equal(growth.jobs.length, 5);
    assert.equal(launch.jobs.length, 4);

    const growthIds = new Set(growth.jobs.map((job) => job.id));
    const launchIds = new Set(launch.jobs.map((job) => job.id));
    for (const id of launchIds) {
      assert.equal(growthIds.has(id), false, `${id} must not leak across workspaces`);
    }
    assert.equal(new Set(growth.events.map((event) => event.text)).size > 0, true);
    assert.equal(
      growth.events.some((event) => launch.events.some((other) => other.text === event.text)),
      false,
    );

    assert.deepEqual(countJobsByStatus(growth.jobs), {
      all: 5,
      draft: 1,
      scheduled: 2,
      published: 1,
      failed: 1,
    });
    assert.deepEqual(countJobsByStatus(launch.jobs), {
      all: 4,
      draft: 1,
      scheduled: 1,
      published: 1,
      failed: 1,
    });

    assert.deepEqual(
      {
        youtube: platformCounts(growth.jobs, "youtube"),
        instagram: platformCounts(growth.jobs, "instagram"),
        tiktok: platformCounts(growth.jobs, "tiktok"),
      },
      { youtube: 3, instagram: 1, tiktok: 1 },
    );
    assert.deepEqual(
      {
        youtube: platformCounts(launch.jobs, "youtube"),
        instagram: platformCounts(launch.jobs, "instagram"),
        tiktok: platformCounts(launch.jobs, "tiktok"),
      },
      { youtube: 2, instagram: 1, tiktok: 1 },
    );
  });

  it("anchors dated fixtures to fixed KST day offsets from today", () => {
    const fixtures = createWorkspaceFixtures(NOW);
    const todayKey = kstDayKey(todayAnchor(NOW));
    const byDay = groupJobsByDay(fixtures.growth.jobs);

    assert.equal(todayKey, "2026-12-30");
    assert.deepEqual(
      byDay.get("2026-12-31")?.map((entry) => entry.job.id),
      ["JOB-1041", "JOB-1044"],
    );
    assert.deepEqual(
      byDay.get("2026-12-29")?.map((entry) => entry.job.id),
      ["JOB-1042"],
    );

    const scheduledEntries = byDay.get("2026-12-31") ?? [];
    assert.equal(kstParts(scheduledEntries[0]?.ms ?? 0).hour, 10);
    assert.equal(kstParts(scheduledEntries[0]?.ms ?? 0).minute, 30);
    assert.equal(kstParts(scheduledEntries[1]?.ms ?? 0).hour, 14);
    assert.equal(kstParts(scheduledEntries[1]?.ms ?? 0).minute, 15);

    const launchByDay = groupJobsByDay(fixtures.launch.jobs);
    assert.deepEqual(
      launchByDay.get("2027-01-01")?.map((entry) => entry.job.id),
      ["JOB-2042"],
    );
    assert.deepEqual(
      launchByDay.get("2026-12-29")?.map((entry) => entry.job.id),
      ["JOB-2040"],
    );
  });

  it("combines platform and status filters for queue counts", () => {
    const jobs = createWorkspaceFixtures(NOW).growth.jobs;

    assert.deepEqual(countJobsByStatus(platformVisibleJobs(jobs, ALL_ON)), {
      all: 5,
      draft: 1,
      scheduled: 2,
      published: 1,
      failed: 1,
    });

    const youtube = filters({ instagram: false, tiktok: false });
    const youtubeVisible = platformVisibleJobs(jobs, youtube);
    assert.deepEqual(
      youtubeVisible.map((job) => job.id),
      ["JOB-1045", "JOB-1042", "JOB-1041"],
    );
    assert.deepEqual(countJobsByStatus(youtubeVisible), {
      all: 3,
      draft: 1,
      scheduled: 1,
      published: 1,
      failed: 0,
    });
    assert.deepEqual(
      filterJobs(jobs, youtube, "published").map((job) => job.id),
      ["JOB-1042"],
    );
    assert.deepEqual(filterJobs(jobs, youtube, "failed"), []);

    const youtubeAndInstagram = filters({ tiktok: false });
    assert.deepEqual(countJobsByStatus(platformVisibleJobs(jobs, youtubeAndInstagram)), {
      all: 4,
      draft: 1,
      scheduled: 2,
      published: 1,
      failed: 0,
    });

    assert.deepEqual(
      filterJobs(jobs, filters({ youtube: false, tiktok: false }), "scheduled").map(
        (job) => job.id,
      ),
      ["JOB-1044"],
    );
    assert.deepEqual(
      filterJobs(jobs, filters({ youtube: false, instagram: false }), "failed").map(
        (job) => job.id,
      ),
      ["JOB-1043"],
    );
    assert.deepEqual(
      filterJobs(jobs, filters({ youtube: false, instagram: false }), "published"),
      [],
    );

    const none: PlatformFilters = { youtube: false, instagram: false, tiktok: false };
    assert.equal(filtersAllOff(none), true);
    assert.equal(filtersAllOff(ALL_ON), false);
    assert.deepEqual(platformVisibleJobs(jobs, none), []);
    assert.deepEqual(filterJobs(jobs, none, "all"), []);
  });
});
