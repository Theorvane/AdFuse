import {
  Avatar,
  AvatarFallback,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  EmptyState,
  IconButton,
  Label,
  RadioGroup,
  RadioGroupItem,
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
  msUntilNextKstMidnight,
  type Platform,
  type PlatformFilters,
  refreshKstNow,
  todayAnchor,
  type WorkspaceId,
} from "./calendar/calendar.ts";
import { createWorkspaceFixtures, WORKSPACE_MAP, WORKSPACES } from "./calendar/fixtures.ts";
import { Composer } from "./composer/Composer.tsx";
import { CostStudio } from "./cost/CostStudio.tsx";
import { BrandKit } from "./settings/BrandKit.tsx";
import { Settings } from "./settings/Settings.tsx";
import type { StudioClient } from "./sources/client.ts";
import { Sources } from "./sources/Sources.tsx";
import { VideoStudio } from "./video/VideoStudio.tsx";

type Route =
  "calendar" | "composer" | "video" | "cost" | "sources" | "brand" | "analytics" | "settings";

const ROUTES: readonly Route[] = [
  "calendar",
  "composer",
  "video",
  "cost",
  "sources",
  "brand",
  "analytics",
  "settings",
];

const NAV_ITEMS: readonly { readonly id: Route; readonly label: string }[] = [
  { id: "calendar", label: "런치 캘린더" },
  { id: "composer", label: "컴포저" },
  { id: "video", label: "로컬 비디오" },
  { id: "cost", label: "비용 승인" },
  { id: "sources", label: "소스" },
  { id: "brand", label: "미디어 · 브랜드 키트" },
  { id: "analytics", label: "애널리틱스" },
  { id: "settings", label: "설정" },
];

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
  if (route === "video") {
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
        <rect height="14" rx="2" width="18" x="3" y="5" />
        <path d="m10 9 5 3-5 3V9Z" />
      </svg>
    );
  }
  if (route === "cost") {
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
        <rect height="16" rx="2" width="18" x="3" y="4" />
        <path d="M3 9h18M8 14h4M8 17h7" />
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

function OfflineRoute() {
  return (
    <section aria-labelledby="analytics-title" className="view" id="view-analytics">
      <header className="page-head">
        <div className="page-head-copy">
          <h1 className="page-title" id="analytics-title" tabIndex={-1}>
            애널리틱스
          </h1>
        </div>
      </header>
      <EmptyState
        action={
          <Button asChild className="ctl" size="sm" variant="secondary">
            <a href="#/calendar">
              런치 캘린더로 돌아가기 <span aria-hidden="true">→</span>
            </a>
          </Button>
        }
        description="승인된 게시와 로컬 영수증이 쌓이면 채널별 결과를 이 화면에서 확인할 수 있습니다."
        title="애널리틱스는 아직 오프라인 준비 단계입니다"
      />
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
  const routeLabel = NAV_ITEMS.find((item) => item.id === route)?.label ?? "런치 캘린더";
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
        <span className="brand-name">AdFuse</span>
      </div>
    );
  }

  function renderWorkspaceControl(variant: "desktop" | "drawer") {
    if (variant === "drawer") {
      return (
        <RadioGroup
          aria-label="워크스페이스 선택"
          className="drawer-workspaces"
          onValueChange={(value) => {
            if (value === "growth" || value === "launch") setWorkspaceId(value);
          }}
          value={workspaceId}
        >
          {WORKSPACES.map((item) => {
            const selected = item.id === workspaceId;
            return (
              <div className={`drawer-workspace${selected ? " is-selected" : ""}`} key={item.id}>
                <RadioGroupItem
                  className="drawer-radio"
                  id={`drawer-workspace-${item.id}`}
                  value={item.id}
                />
                <Label className="drawer-workspace-label" htmlFor={`drawer-workspace-${item.id}`}>
                  <Avatar className="ws-avatar">
                    <AvatarFallback className="ws-avatar-fallback">{item.initial}</AvatarFallback>
                  </Avatar>
                  <span>{item.name}</span>
                </Label>
              </div>
            );
          })}
        </RadioGroup>
      );
    }
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            aria-label={`워크스페이스 전환: ${workspace.name}`}
            className="workspace-btn ctl"
            variant="outline"
          >
            <Avatar className="ws-avatar">
              <AvatarFallback className="ws-avatar-fallback">{workspace.initial}</AvatarFallback>
            </Avatar>
            <span className="workspace-name">{workspace.name}</span>
            <span aria-hidden="true" className="workspace-chevron">
              ▾
            </span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="workspace-menu">
          <DropdownMenuLabel>워크스페이스</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            onValueChange={(value) => {
              if (value === "growth" || value === "launch") setWorkspaceId(value);
            }}
            value={workspaceId}
          >
            {WORKSPACES.map((item) => (
              <DropdownMenuRadioItem className="workspace-option" key={item.id} value={item.id}>
                <Avatar className="ws-avatar">
                  <AvatarFallback className="ws-avatar-fallback">{item.initial}</AvatarFallback>
                </Avatar>
                <span className="workspace-option-name">{item.name}</span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  function renderNav() {
    return (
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
              <span className="nav-label">{item.label}</span>
            </a>
          );
        })}
      </nav>
    );
  }

  function renderSidebarFoot() {
    return (
      <div className="sidebar-foot">
        <p className="side-note">로컬 데모 · 외부 전송 없음</p>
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
            <div className="nav-wrap">{renderNav()}</div>
            {renderSidebarFoot()}
          </aside>

          <div className="main">
            <header className="topbar">
              <div className="topbar-left">
                <Sheet onOpenChange={setMobileMenuOpen} open={mobileMenuOpen}>
                  <SheetTrigger asChild>
                    <IconButton
                      aria-label="내비게이션 메뉴 열기"
                      className="mobile-menu-btn ctl-icon"
                      size="sm"
                      variant="outline"
                    >
                      <span aria-hidden="true">≡</span>
                    </IconButton>
                  </SheetTrigger>
                  <SheetContent className="drawer-panel" side="left">
                    <SheetTitle className="tv-sr-only">AdFuse Studio 내비게이션</SheetTitle>
                    <SheetDescription className="tv-sr-only">
                      워크스페이스와 스튜디오 섹션을 이동합니다.
                    </SheetDescription>
                    <div className="mobile-drawer-head">
                      {renderBrand()}
                      <SheetClose asChild>
                        <IconButton
                          aria-label="내비게이션 닫기"
                          className="ctl-icon"
                          size="sm"
                          variant="ghost"
                        >
                          <span aria-hidden="true">×</span>
                        </IconButton>
                      </SheetClose>
                    </div>
                    {renderWorkspaceControl("drawer")}
                    <div className="nav-wrap">{renderNav()}</div>
                    {renderSidebarFoot()}
                  </SheetContent>
                </Sheet>
                <div className="topbar-crumb">
                  <span className="topbar-workspace">{workspace.name}</span>
                  <span aria-hidden="true" className="topbar-sep">
                    /
                  </span>
                  <span className="topbar-route">{routeLabel}</span>
                </div>
              </div>

              <div className="topbar-actions">
                <Button asChild className="topbar-new ctl" size="sm" variant="primary">
                  <a href="#/composer">
                    <span aria-hidden="true">+</span> 새 캠페인
                  </a>
                </Button>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <IconButton
                      aria-label={themeAction}
                      className="ctl-icon"
                      onClick={toggleTheme}
                      size="sm"
                      variant="outline"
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
                    </IconButton>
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
                  onTogglePlatform={togglePlatform}
                  onViewChange={setCalendarView}
                  view={calendarView}
                />
              ) : route === "composer" ? (
                <Composer
                  client={client}
                  key={workspaceId}
                  workspaceId={workspaceId}
                  workspaceName={workspace.name}
                />
              ) : route === "video" ? (
                <VideoStudio
                  client={client}
                  key={workspaceId}
                  workspaceId={workspaceId}
                  workspaceName={workspace.name}
                />
              ) : route === "cost" ? (
                <CostStudio
                  client={client}
                  key={workspaceId}
                  workspaceId={workspaceId}
                  workspaceName={workspace.name}
                />
              ) : route === "sources" ? (
                <Sources
                  client={client}
                  key={workspaceId}
                  workspaceId={workspaceId}
                  workspaceName={workspace.name}
                />
              ) : route === "brand" ? (
                <BrandKit
                  client={client}
                  key={workspaceId}
                  workspaceId={workspaceId}
                  workspaceName={workspace.name}
                />
              ) : route === "settings" ? (
                <Settings
                  client={client}
                  key={workspaceId}
                  workspaceId={workspaceId}
                  workspaceName={workspace.name}
                />
              ) : (
                <OfflineRoute />
              )}
            </main>
          </div>
        </div>
      </div>
    </TooltipProvider>
  );
}
