/**
 * Offline fixture data for the Studio shell.
 *
 * Every fixture is anchored to the local "today" in Asia/Seoul and each
 * workspace owns an isolated set of jobs and ledger events. No network, storage
 * or backend calls are involved.
 */

import {
  addDays,
  formatKstDateTime,
  type QueueEvent,
  type StudioJob,
  todayAnchor,
  type WorkspaceFixture,
  type WorkspaceId,
} from "./calendar.ts";

export interface WorkspaceDefinition {
  readonly id: WorkspaceId;
  readonly name: string;
  readonly sub: string;
  readonly initial: string;
}

const GROWTH_WORKSPACE: WorkspaceDefinition = {
  id: "growth",
  name: "Theorvane Growth",
  sub: "Pro · 3 channels",
  initial: "T",
};

const LAUNCH_WORKSPACE: WorkspaceDefinition = {
  id: "launch",
  name: "Theorvane Launch",
  sub: "Sandbox · 3 channels",
  initial: "L",
};

export const WORKSPACES: readonly WorkspaceDefinition[] = [GROWTH_WORKSPACE, LAUNCH_WORKSPACE];

export const WORKSPACE_MAP: Record<WorkspaceId, WorkspaceDefinition> = {
  growth: GROWTH_WORKSPACE,
  launch: LAUNCH_WORKSPACE,
};

function createGrowthFixture(now: number): WorkspaceFixture {
  const todayStart = todayAnchor(now);
  const tomorrow = addDays(todayStart, 1);
  const yesterday = addDays(todayStart, -1);
  const slotA = tomorrow + (10 * 60 + 30) * 60_000;
  const slotB = tomorrow + (14 * 60 + 15) * 60_000;
  const publishedAt = yesterday + 18 * 60 * 60_000;
  const publishedCreatedAt = publishedAt - 3 * 60 * 60_000;
  const campaign = "Theorvane 2026 리서치 캠페인";

  const jobs: StudioJob[] = [
    {
      id: "JOB-1045",
      title: "캡션 하나로 완성되는 숏폼",
      campaign,
      format: "9:16",
      channels: ["youtube-shorts"],
      status: "draft",
      scheduledAt: null,
      publishedAt: null,
      createdAt: now - 12 * 60_000,
      sourceType: "seed",
      error: null,
      retryKey: null,
    },
    {
      id: "JOB-1044",
      title: "반복되는 수작업, 3문장으로 정리",
      campaign,
      format: "9:16",
      channels: ["instagram-reels"],
      status: "scheduled",
      scheduledAt: slotB,
      publishedAt: null,
      createdAt: now - 40 * 60_000,
      sourceType: "seed",
      error: null,
      retryKey: null,
    },
    {
      id: "JOB-1043",
      title: "브랜드 보이스, 문장으로 지키기",
      campaign,
      format: "9:16",
      channels: ["tiktok-inbox"],
      status: "failed",
      scheduledAt: null,
      publishedAt: null,
      createdAt: now - 70 * 60_000,
      sourceType: "seed",
      error: "업로드 시뮬레이션 실패 · 채널 응답 시간 초과",
      retryKey: "IDEMP-RETRY-1043",
    },
    {
      id: "JOB-1042",
      title: "3초 안에 시선을 붙잡는 훅",
      campaign,
      format: "16:9",
      channels: ["youtube-long"],
      status: "published",
      scheduledAt: null,
      publishedAt,
      createdAt: publishedCreatedAt,
      sourceType: "seed",
      error: null,
      retryKey: null,
    },
    {
      id: "JOB-1041",
      title: "승인 전에는 비용 0원",
      campaign,
      format: "9:16",
      channels: ["youtube-shorts"],
      status: "scheduled",
      scheduledAt: slotA,
      publishedAt: null,
      createdAt: now - 3 * 60 * 60_000,
      sourceType: "seed",
      error: null,
      retryKey: null,
    },
  ];

  const events: QueueEvent[] = [
    {
      time: now - 10 * 60_000,
      kind: "시드",
      text: "JOB-1045 초안이 시드 데이터로 추가되었습니다.",
    },
    {
      time: now - 22 * 60_000,
      kind: "예약",
      text: `JOB-1044 예약 저장 · ${formatKstDateTime(slotB)} (시뮬레이션)`,
    },
    {
      time: now - 55 * 60_000,
      kind: "실패",
      text: "JOB-1043 업로드 시뮬레이션 실패 · 재시도 대기 (IDEMP-RETRY-1043)",
    },
    {
      time: now - 150 * 60_000,
      kind: "예약",
      text: `JOB-1041 예약 저장 · ${formatKstDateTime(slotA)} (시뮬레이션)`,
    },
    {
      time: publishedAt,
      kind: "게시",
      text: "JOB-1042 게시 완료 기록 · 외부 전송 없음 (시뮬레이션)",
    },
  ];

  return { id: "growth", jobs, events };
}

function createLaunchFixture(now: number): WorkspaceFixture {
  const todayStart = todayAnchor(now);
  const launchDay = addDays(todayStart, 2);
  const yesterday = addDays(todayStart, -1);
  const scheduledAt = launchDay + 11 * 60 * 60_000;
  const publishedAt = yesterday + 9.5 * 60 * 60_000;
  const publishedCreatedAt = publishedAt - 2 * 60 * 60_000;
  const campaign = "Theorvane Launch 2027 티저 캠페인";

  const jobs: StudioJob[] = [
    {
      id: "JOB-2043",
      title: "런치 티저 15초 컷",
      campaign,
      format: "9:16",
      channels: ["instagram-reels"],
      status: "draft",
      scheduledAt: null,
      publishedAt: null,
      createdAt: now - 18 * 60_000,
      sourceType: "seed",
      error: null,
      retryKey: null,
    },
    {
      id: "JOB-2042",
      title: "런치 웨비나 다시보기",
      campaign,
      format: "16:9",
      channels: ["youtube-long"],
      status: "scheduled",
      scheduledAt,
      publishedAt: null,
      createdAt: now - 2 * 60 * 60_000,
      sourceType: "seed",
      error: null,
      retryKey: null,
    },
    {
      id: "JOB-2041",
      title: "런치 카운트다운 초안",
      campaign,
      format: "9:16",
      channels: ["tiktok-inbox"],
      status: "failed",
      scheduledAt: null,
      publishedAt: null,
      createdAt: now - 4 * 60 * 60_000,
      sourceType: "seed",
      error: "받은편지함 초안 시뮬레이션 실패 · 재시도 대기",
      retryKey: "IDEMP-RETRY-2041",
    },
    {
      id: "JOB-2040",
      title: "런치 하이라이트",
      campaign,
      format: "9:16",
      channels: ["youtube-shorts"],
      status: "published",
      scheduledAt: null,
      publishedAt,
      createdAt: publishedCreatedAt,
      sourceType: "seed",
      error: null,
      retryKey: null,
    },
  ];

  const events: QueueEvent[] = [
    {
      time: now - 8 * 60_000,
      kind: "시드",
      text: "JOB-2043 초안이 Launch 워크스페이스 시드로 추가되었습니다.",
    },
    {
      time: now - 25 * 60_000,
      kind: "예약",
      text: `JOB-2042 예약 저장 · ${formatKstDateTime(scheduledAt)} (시뮬레이션)`,
    },
    {
      time: now - 60 * 60_000,
      kind: "실패",
      text: "JOB-2041 받은편지함 초안 시뮬레이션 실패 · 재시도 대기 (IDEMP-RETRY-2041)",
    },
    {
      time: publishedAt,
      kind: "게시",
      text: "JOB-2040 게시 완료 기록 · 외부 전송 없음 (시뮬레이션)",
    },
  ];

  return { id: "launch", jobs, events };
}

export function createWorkspaceFixtures(now: number): Record<WorkspaceId, WorkspaceFixture> {
  return {
    growth: createGrowthFixture(now),
    launch: createLaunchFixture(now),
  };
}
