import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  EmptyState,
  IconButton,
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@theorvane/design-system";
import { applyTheme, type ThemeMode } from "@theorvane/design-system/themes";
import { useEffect, useRef, useState } from "react";
import { Calendar } from "./calendar/Calendar.tsx";
import {
  type CalendarView,
  countJobsByStatus,
  formatDateLong,
  msUntilNextKstMidnight,
  PLATFORM_FILTERS,
  type Platform,
  type PlatformFilters,
  platformCounts,
  refreshKstNow,
  todayAnchor,
  type WorkspaceId,
  weeklyScheduledCount,
} from "./calendar/calendar.ts";
import { createWorkspaceFixtures, WORKSPACE_MAP, WORKSPACES } from "./calendar/fixtures.ts";
import type { StudioClient } from "./sources/client.ts";
import { Sources } from "./sources/Sources.tsx";

type Route = "calendar" | "composer" | "sources" | "brand" | "analytics" | "settings";

const ROUTES: readonly Route[] = [
  "calendar",
  "composer",
  "sources",
  "brand",
  "analytics",
  "settings",
];

const NAV_ITEMS: readonly { readonly id: Route; readonly label: string; readonly en: string }[] = [
  { id: "calendar", label: "런치 캘린더", en: "LAUNCHES / CALENDAR" },
  { id: "composer", label: "컴포저", en: "COMPOSER / PROMO STUDIO" },
  { id: "sources", label: "소스", en: "SOURCES" },
  { id: "brand", label: "미디어 · 브랜드 키트", en: "MEDIA / BRAND KIT" },
  { id: "analytics", label: "애널리틱스", en: "ANALYTICS" },
  { id: "settings", label: "설정", en: "SETTINGS" },
];

interface OfflineCopy {
  readonly eyebrow: string;
  readonly en: string;
  readonly title: string;
  readonly lead: string;
  readonly emptyTitle: string;
  readonly emptyDescription: string;
}

type OfflineRouteId = Exclude<Route, "calendar" | "sources">;

const OFFLINE_COPY: Record<OfflineRouteId, OfflineCopy> = {
  composer: {
    eyebrow: "02",
    en: "Composer / Promo Studio",
    title: "컴포저",
    lead: "소스를 검증해 스토리보드로 넘기고, 후킹·장면·채널별 미리보기를 다듬은 뒤 유료 생성 승인을 진행하는 화면입니다. 생성과 청구는 아직 구현되지 않았습니다.",
    emptyTitle: "컴포저는 다음 단계에서 연결됩니다",
    emptyDescription:
      "소스 수집, 브랜드 설정, 장면 편집과 초안 저장이 준비되면 이 화면에서 스토리보드를 만들 수 있습니다. 지금은 런치 캘린더의 샘플 일정만 둘러볼 수 있습니다.",
  },
  brand: {
    eyebrow: "04",
    en: "Media / Brand Kit",
    title: "미디어 · 브랜드 키트",
    lead: "브랜드명·팔레트·톤과 로컬 미디어 자산을 관리하는 화면입니다. 브랜드 설정과 업로드는 이후 단계에서 구현됩니다.",
    emptyTitle: "브랜드 키트는 아직 오프라인 준비 단계입니다",
    emptyDescription:
      "워크스페이스별 브랜드 프리셋, 대비 확인, 기본 형식과 로컬 미디어 자산이 준비되면 이 화면에서 편집할 수 있습니다. 현재는 어떤 파일도 업로드하거나 저장하지 않습니다.",
  },
  analytics: {
    eyebrow: "05",
    en: "Analytics",
    title: "애널리틱스",
    lead: "연결된 채널과 상단 채널 필터를 기준으로 조회·도달·참여·팔로워 변화를 요약하는 화면입니다. 모든 수치는 이후 로컬 영수증에서 계산됩니다.",
    emptyTitle: "애널리틱스는 아직 오프라인 준비 단계입니다",
    emptyDescription:
      "승인된 게시와 로컬 영수증이 쌓이면 이 화면에서 채널별 결과를 확인할 수 있습니다. 지금은 어떤 채널 지표도 수집하거나 시뮬레이션하지 않습니다.",
  },
  settings: {
    eyebrow: "06",
    en: "Settings",
    title: "설정",
    lead: "채널 연결, 외부 호스팅, 워크스페이스 기본값과 로컬 데이터를 관리하는 화면입니다. 외부 호스팅은 기본값 OFF로 유지됩니다.",
    emptyTitle: "설정은 아직 오프라인 준비 단계입니다",
    emptyDescription:
      "워크스페이스 기본값과 채널 연결 상태, 로컬 데이터 초기화는 이후 단계에서 연결됩니다. 현재 셸은 외부 요청이나 호스팅을 사용하지 않습니다.",
  },
};

const THEME_STORAGE_KEY = "adfuse.theme-mode";
const ALL_PLATFORMS_ON: PlatformFilters = { youtube: true, instagram: true, tiktok: true };

function routeFromHash(hash: string): Route {
  const match = /^#\/?([a-z-]+)/i.exec(hash);
  const candidate = match?.[1]?.toLowerCase();
  if (candidate !== undefined && (ROUTES as readonly string[]).includes(candidate)) {
    return candidate as Route;
  }
  return "calendar";
}

function readInitialThemeMode(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // Storage may be unavailable in hardened renderer contexts; fall back to system.
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function hasStoredThemeOverride(): boolean {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    return saved === "light" || saved === "dark";
  } catch {
    return false;
  }
}

function navMeta(route: Route, jobCount: number): string {
  switch (route) {
    case "calendar":
      return String(jobCount);
    case "composer":
      return "예정";
    case "sources":
      return "LOCAL";
    case "brand":
      return "KIT";
    case "analytics":
      return "예정";
    case "settings":
      return "LOCAL";
  }
}

function NavIcon({ route }: { readonly route: Route }) {
  if (route === "calendar") {
    return (
      <svg
        aria-hidden="true"
        fill="none"
        focusable="false"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.7"
        viewBox="0 0 24 24"
      >
        <rect height="16" rx="2" width="18" x="3" y="5" />
        <path d="M16 3v4M8 3v4M3 10h18" />
      </svg>
    );
  }
  if (route === "composer") {
    return (
      <svg
        aria-hidden="true"
        fill="none"
        focusable="false"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.7"
        viewBox="0 0 24 24"
      >
        <path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3Z" />
        <path d="M13.5 6.5l4 4" />
      </svg>
    );
  }
  if (route === "sources") {
    return (
      <svg
        aria-hidden="true"
        fill="none"
        focusable="false"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.7"
        viewBox="0 0 24 24"
      >
        <path d="M10 13a5 5 0 0 0 7.5.5l2-2a5 5 0 0 0-7-7l-1 1" />
        <path d="M14 11a5 5 0 0 0-7.5-.5l-2 2a5 5 0 0 0 7 7l1-1" />
      </svg>
    );
  }
  if (route === "brand") {
    return (
      <svg
        aria-hidden="true"
        fill="none"
        focusable="false"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.7"
        viewBox="0 0 24 24"
      >
        <rect height="8" rx="1" width="8" x="3" y="3" />
        <rect height="8" rx="1" width="8" x="13" y="3" />
        <rect height="8" rx="1" width="8" x="3" y="13" />
        <rect height="8" rx="1" width="8" x="13" y="13" />
      </svg>
    );
  }
  if (route === "analytics") {
    return (
      <svg
        aria-hidden="true"
        fill="none"
        focusable="false"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.7"
        viewBox="0 0 24 24"
      >
        <path d="M4 20V11M10 20V4M16 20v-6M21 20H3" />
      </svg>
    );
  }
  return (
    <svg
      aria-hidden="true"
      fill="none"
      focusable="false"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.7"
      viewBox="0 0 24 24"
    >
      <path d="M4 6h9M18 6h2M4 12h2M11 12h9M4 18h6M15 18h5" />
      <circle cx="15.5" cy="6" r="2.2" />
      <circle cx="8.5" cy="12" r="2.2" />
      <circle cx="12.5" cy="18" r="2.2" />
    </svg>
  );
}

function BrandMark() {
  return (
    <svg aria-hidden="true" className="brand-mark" focusable="false" viewBox="0 0 32 32">
      <rect className="lm-main" height="12" width="12" x="2" y="2" />
      <rect className="lm-accent" height="12" width="12" x="18" y="2" />
      <rect className="lm-accent" height="12" width="12" x="2" y="18" />
      <rect className="lm-main" height="12" width="12" x="18" y="18" />
    </svg>
  );
}

function OfflineRoute({ route }: { readonly route: OfflineRouteId }) {
  const copy = OFFLINE_COPY[route];
  return (
    <section aria-labelledby={`${route}-title`} className="view" id={`view-${route}`}>
      <header className="page-head">
        <div className="page-head-copy">
          <div className="eyebrow">
            <span className="eyebrow-num">{copy.eyebrow}</span>
            <span>{copy.en}</span>
          </div>
          <h1 className="page-title" id={`${route}-title`} tabIndex={-1}>
            {copy.title}
          </h1>
          <p className="page-lead">{copy.lead}</p>
        </div>
        <div className="page-head-aside">
          <Badge className="badge-demo" variant="neutral">
            OFFLINE · 준비 중
          </Badge>
        </div>
      </header>
      <div className="panel offline-panel">
        <EmptyState
          action={
            <Button asChild size="sm" variant="primary">
              <a href="#/calendar">
                런치 캘린더로 돌아가기 <span aria-hidden="true">→</span>
              </a>
            </Button>
          }
          description={copy.emptyDescription}
          icon={
            <span aria-hidden="true" className="offline-mark">
              {copy.eyebrow}
            </span>
          }
          title={copy.emptyTitle}
        />
      </div>
    </section>
  );
}

export function App({ client }: { readonly client: StudioClient }) {
  const [seedNow] = useState(() => Date.now());
  const [now, setNow] = useState(seedNow);
  const [fixtures] = useState(() => createWorkspaceFixtures(seedNow));
  const [route, setRoute] = useState<Route>(() => routeFromHash(window.location.hash));
  const [workspaceId, setWorkspaceId] = useState<WorkspaceId>("growth");
  const [filters, setFilters] = useState<PlatformFilters>(() => ({ ...ALL_PLATFORMS_ON }));
  const [calendarView, setCalendarView] = useState<CalendarView>("week");
  const [calendarAnchor, setCalendarAnchor] = useState(() => todayAnchor(now));
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => readInitialThemeMode());
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const lastRouteRef = useRef(route);

  useEffect(() => {
    const onHashChange = () => {
      setRoute(routeFromHash(window.location.hash));
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    applyTheme(document.documentElement, "theorvane", themeMode);
  }, [themeMode]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (event: MediaQueryListEvent) => {
      if (hasStoredThemeOverride()) return;
      setThemeMode(event.matches ? "dark" : "light");
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    let timeoutId = 0;
    const syncClock = () => {
      const observed = Date.now();
      setNow((previous) => refreshKstNow(previous, observed));
      return observed;
    };
    const scheduleNextMidnight = () => {
      const observed = syncClock();
      window.clearTimeout(timeoutId);
      timeoutId = window.setTimeout(scheduleNextMidnight, msUntilNextKstMidnight(observed) + 50);
    };
    scheduleNextMidnight();
    const refreshOnVisibility = () => {
      if (document.visibilityState === "visible") scheduleNextMidnight();
    };
    window.addEventListener("focus", scheduleNextMidnight);
    window.addEventListener("pageshow", scheduleNextMidnight);
    document.addEventListener("visibilitychange", refreshOnVisibility);
    return () => {
      window.clearTimeout(timeoutId);
      window.removeEventListener("focus", scheduleNextMidnight);
      window.removeEventListener("pageshow", scheduleNextMidnight);
      document.removeEventListener("visibilitychange", refreshOnVisibility);
    };
  }, []);

  useEffect(() => {
    if (lastRouteRef.current === route) return;
    lastRouteRef.current = route;
    const title = document.getElementById(`${route}-title`);
    title?.focus({ preventScroll: true });
  }, [route]);

  const workspace = WORKSPACE_MAP[workspaceId];
  const fixture = fixtures[workspaceId];
  const counts = countJobsByStatus(fixture.jobs);
  const weekScheduled = weeklyScheduledCount(fixture.jobs, now);
  const queueSummary = `큐 ${fixture.jobs.length} · 예약 ${counts.scheduled} · 초안 ${counts.draft}${
    counts.failed > 0 ? ` · 실패 ${counts.failed}` : ""
  }`;
  const themeLabel = themeMode === "dark" ? "라이트 모드" : "다크 모드";
  const themeAction = `${themeLabel}로 전환`;

  function toggleTheme(): void {
    const next: ThemeMode = themeMode === "dark" ? "light" : "dark";
    setThemeMode(next);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // The theme still applies for this session when storage is unavailable.
    }
  }

  function togglePlatform(platform: Platform): void {
    setFilters((current) => ({ ...current, [platform]: !current[platform] }));
  }

  function resetToToday(): void {
    const observed = Date.now();
    setNow((previous) => refreshKstNow(previous, observed));
    setCalendarAnchor(todayAnchor(observed));
  }

  function renderBrand() {
    return (
      <div className="app-brand">
        <BrandMark />
        <span className="brand-text">
          <span className="brand-name">AdFuse</span>
          <span className="app-tag">STUDIO</span>
        </span>
      </div>
    );
  }

  function renderWorkspaceControl(variant: "desktop" | "drawer") {
    if (variant === "drawer") {
      return (
        <fieldset aria-label="워크스페이스 선택" className="drawer-workspaces">
          {WORKSPACES.map((item) => {
            const selected = item.id === workspaceId;
            return (
              <Button
                aria-pressed={selected}
                className="drawer-workspace-btn"
                key={item.id}
                onClick={() => setWorkspaceId(item.id)}
                size="sm"
                variant={selected ? "primary" : "secondary"}
              >
                <span aria-hidden="true" className="workspace-avatar workspace-avatar-sm">
                  {item.initial}
                </span>
                <span className="workspace-option-copy">
                  <span className="workspace-option-name">{item.name}</span>
                  <span className="workspace-option-sub">{item.sub}</span>
                </span>
              </Button>
            );
          })}
        </fieldset>
      );
    }
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            aria-label={`워크스페이스 전환: ${workspace.name}`}
            className="workspace-btn"
            variant="outline"
          >
            <span aria-hidden="true" className="workspace-avatar">
              {workspace.initial}
            </span>
            <span className="workspace-copy">
              <span className="workspace-name">{workspace.name}</span>
              <span className="workspace-sub">{workspace.sub}</span>
            </span>
            <span aria-hidden="true" className="workspace-chevron">
              ▾
            </span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="workspace-menu">
          <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            onValueChange={(value) => {
              if (value === "growth" || value === "launch") setWorkspaceId(value);
            }}
            value={workspaceId}
          >
            {WORKSPACES.map((item) => (
              <DropdownMenuRadioItem className="workspace-option" key={item.id} value={item.id}>
                <span aria-hidden="true" className="workspace-avatar workspace-avatar-sm">
                  {item.initial}
                </span>
                <span className="workspace-option-copy">
                  <span className="workspace-option-name">{item.name}</span>
                  <span className="workspace-option-sub">{item.sub}</span>
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  function renderNav() {
    return (
      <div className="nav-wrap">
        <span className="nav-section-label">Workspace</span>
        <nav aria-label="워크스페이스 섹션" className="nav">
          {NAV_ITEMS.map((item) => {
            const active = route === item.id;
            return (
              <a
                aria-current={active ? "page" : undefined}
                className={`nav-item${active ? " is-active" : ""}`}
                href={`#/${item.id}`}
                key={item.id}
                onClick={() => setMobileMenuOpen(false)}
              >
                <span aria-hidden="true" className="nav-ico">
                  <NavIcon route={item.id} />
                </span>
                <span className="nav-copy">
                  <span className="nav-label">{item.label}</span>
                  <span className="nav-en">{item.en}</span>
                </span>
                <span className="nav-meta">{navMeta(item.id, fixture.jobs.length)}</span>
              </a>
            );
          })}
        </nav>
      </div>
    );
  }

  function renderSidebarFoot() {
    const meterWidth = Math.min(100, Math.round((weekScheduled / 8) * 100));
    return (
      <div className="sidebar-foot">
        <div className="side-meter">
          <div className="side-meter-head">
            <span>이번 주 예약</span>
            <span>{weekScheduled} / 8</span>
          </div>
          <div aria-hidden="true" className="meter-track">
            <span style={{ width: `${meterWidth}%` }} />
          </div>
        </div>
        <p className="side-kicker">LOCAL / OFFLINE</p>
        <p>
          생성·예약·게시·연결은 아직 구현되지 않았습니다. 소스 라이브러리는 로컬 SQLite에 저장되며,
          캘린더 샘플 픽스처는 새로고침하면 초기화됩니다.
        </p>
        <p className="side-ver">
          THEORVANE DS v2.4.0 · SIGNAL PINK
          <br />
          STUDIO SHELL / PR 1
        </p>
      </div>
    );
  }

  return (
    <TooltipProvider delayDuration={300}>
      <div className="studio-app">
        <button
          className="skip-link"
          onClick={() => {
            document.getElementById("main-content")?.focus();
          }}
          type="button"
        >
          본문으로 건너뛰기
        </button>
        <div className="app-shell">
          <aside aria-label="AdFuse 스튜디오" className="sidebar">
            <div className="sidebar-head">
              {renderBrand()}
              {renderWorkspaceControl("desktop")}
            </div>
            {renderNav()}
            {renderSidebarFoot()}
          </aside>

          <div className="main">
            <header className="topbar">
              <div className="topbar-left">
                <Sheet onOpenChange={setMobileMenuOpen} open={mobileMenuOpen}>
                  <SheetTrigger asChild>
                    <IconButton
                      aria-label="내비게이션 메뉴 열기"
                      className="mobile-menu-btn"
                      size="sm"
                      variant="outline"
                    >
                      <span aria-hidden="true">≡</span>
                    </IconButton>
                  </SheetTrigger>
                  <SheetContent className="mobile-drawer" side="left">
                    <SheetTitle className="tv-sr-only">AdFuse Studio 내비게이션</SheetTitle>
                    <SheetDescription className="tv-sr-only">
                      워크스페이스와 스튜디오 섹션을 이동합니다.
                    </SheetDescription>
                    <div className="mobile-drawer-head">
                      {renderBrand()}
                      <SheetClose asChild>
                        <IconButton aria-label="내비게이션 닫기" size="sm" variant="ghost">
                          <span aria-hidden="true">×</span>
                        </IconButton>
                      </SheetClose>
                    </div>
                    {renderWorkspaceControl("drawer")}
                    {renderNav()}
                    {renderSidebarFoot()}
                  </SheetContent>
                </Sheet>
                <div className="topbar-status">
                  <span className="topbar-date">{formatDateLong(now)} · KST</span>
                  <span className="topbar-queue">{queueSummary}</span>
                </div>
              </div>

              <fieldset aria-label="채널 필터" className="topbar-filters">
                {PLATFORM_FILTERS.map((platform) => {
                  const active = filters[platform.id];
                  const count = platformCounts(fixture.jobs, platform.id);
                  return (
                    <Button
                      aria-pressed={active}
                      className="filter-chip"
                      key={platform.id}
                      onClick={() => togglePlatform(platform.id)}
                      size="sm"
                      title={platform.title}
                      variant="secondary"
                    >
                      <span aria-hidden="true" className="avatar">
                        {platform.mark}
                      </span>
                      <span>{platform.label}</span>
                      <span className="filter-chip-count">{count}</span>
                    </Button>
                  );
                })}
              </fieldset>

              <div className="topbar-actions">
                <Button asChild className="topbar-new" size="sm" variant="primary">
                  <a href="#/composer">
                    <span aria-hidden="true">+</span> 새 캠페인
                  </a>
                </Button>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      aria-label={themeAction}
                      className="theme-toggle"
                      onClick={toggleTheme}
                      size="sm"
                      variant="secondary"
                    >
                      {themeMode === "dark" ? (
                        <svg
                          aria-hidden="true"
                          className="theme-icon"
                          fill="none"
                          focusable="false"
                          stroke="currentColor"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="1.8"
                          viewBox="0 0 24 24"
                        >
                          <circle cx="12" cy="12" r="4" />
                          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
                        </svg>
                      ) : (
                        <svg
                          aria-hidden="true"
                          className="theme-icon"
                          fill="none"
                          focusable="false"
                          stroke="currentColor"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="1.8"
                          viewBox="0 0 24 24"
                        >
                          <path d="M20 15.2A8.5 8.5 0 0 1 8.8 4 8.5 8.5 0 1 0 20 15.2Z" />
                        </svg>
                      )}
                      <span className="theme-label">{themeLabel}</span>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{themeAction}</TooltipContent>
                </Tooltip>
              </div>
            </header>

            <main id="main-content" tabIndex={-1}>
              {route === "calendar" ? (
                <Calendar
                  anchor={calendarAnchor}
                  fixture={fixture}
                  filters={filters}
                  key={workspaceId}
                  now={now}
                  onAnchorChange={setCalendarAnchor}
                  onToday={resetToToday}
                  onViewChange={setCalendarView}
                  view={calendarView}
                />
              ) : route === "sources" ? (
                <Sources
                  client={client}
                  key={workspaceId}
                  workspaceId={workspaceId}
                  workspaceName={workspace.name}
                />
              ) : (
                <OfflineRoute route={route} />
              )}
            </main>

            <footer className="main-foot">
              <span>AdFuse Studio · Theorvane flat system · Signal Pink</span>
              <span>Offline shell · No billing, no external calls</span>
            </footer>
          </div>
        </div>
      </div>
    </TooltipProvider>
  );
}
