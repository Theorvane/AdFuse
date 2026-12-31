import {
  Alert,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Avatar,
  AvatarFallback,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Field,
  IconButton,
  Input,
  Label,
  RadioGroup,
  RadioGroupItem,
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@theorvane/design-system";
import { applyTheme, type ThemeMode } from "@theorvane/design-system/themes";
import {
  type ComponentType,
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type { AuthSessionResponse, AuthUser } from "../../src/studio.ts";
import { Analytics } from "./analytics/Analytics.tsx";
import { AuthScreen } from "./auth/AuthScreen.tsx";
import {
  applyLogoutOutcome,
  authErrorMessage,
  beginAuthAction,
  bumpAuthEpoch,
  endAuthAction,
  getAuthEpoch,
  performLogout,
  subscribeUnauthorized,
} from "./auth/auth-actions.ts";
import { type AuthClient, AuthClientError } from "./auth/auth-client.ts";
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
import { WORKSPACE_MAP, WORKSPACES } from "./calendar/fixtures.ts";
import {
  AnalyticsIcon,
  BrandIcon,
  BrandLogo,
  CalendarIcon,
  ChevronDownIcon,
  CloseIcon,
  CreateIcon,
  LogOutIcon,
  MenuIcon,
  MoonIcon,
  PlusIcon,
  SettingsIcon,
  SunIcon,
} from "./components/Icons.tsx";
import { Composer } from "./composer/Composer.tsx";
import { CostStudio } from "./cost/CostStudio.tsx";
import { HostStatus } from "./host/HostStatus.tsx";
import type { HostCapability } from "./host/host-capability.ts";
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

interface NavItem {
  readonly id: Route;
  readonly label: string;
  readonly icon: ComponentType<{ readonly size?: 16 | 18 }>;
  readonly routes: readonly Route[];
}

const NAV_ITEMS: readonly NavItem[] = [
  { id: "calendar", label: "캘린더", icon: CalendarIcon, routes: ["calendar"] },
  {
    id: "composer",
    label: "제작",
    icon: CreateIcon,
    routes: ["composer", "sources", "video", "cost"],
  },
  { id: "brand", label: "브랜드", icon: BrandIcon, routes: ["brand"] },
  { id: "analytics", label: "분석", icon: AnalyticsIcon, routes: ["analytics"] },
  { id: "settings", label: "설정", icon: SettingsIcon, routes: ["settings"] },
];

const CREATE_STEPS: readonly { readonly id: Route; readonly label: string }[] = [
  { id: "sources", label: "소스" },
  { id: "composer", label: "스토리보드" },
  { id: "video", label: "비디오" },
  { id: "cost", label: "비용" },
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

export function App({
  client,
  authClient,
  hostCapability,
}: {
  readonly client: StudioClient;
  readonly authClient: AuthClient;
  readonly hostCapability: HostCapability;
}) {
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [allowSignup, setAllowSignup] = useState(true);
  const [hasUsers, setHasUsers] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [reauthPassword, setReauthPassword] = useState("");
  const [reauthSubmitting, setReauthSubmitting] = useState(false);
  const [reauthError, setReauthError] = useState<string | null>(null);
  const [seedNow] = useState(() => Date.now());
  const [now, setNow] = useState(seedNow);
  const [route, setRoute] = useState<Route>(() => routeFromHash(window.location.hash));
  const [workspaceId, setWorkspaceId] = useState<WorkspaceId>("growth");
  const [filters, setFilters] = useState<PlatformFilters>(() => ({ ...ALL_PLATFORMS_ON }));
  const [calendarView, setCalendarView] = useState<CalendarView>("week");
  const [calendarAnchor, setCalendarAnchor] = useState(() => todayAnchor(now));
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => readInitialThemeMode());
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [createRequested, setCreateRequested] = useState(false);
  const [pendingLeave, setPendingLeave] = useState<{
    readonly action: () => void;
    readonly preserveDirty: boolean;
  } | null>(null);
  const composerDirtyRef = useRef(false);
  const leaveFocusRef = useRef<HTMLElement | null>(null);
  const leaveConfirmedRef = useRef(false);
  const lastRouteRef = useRef(route);
  const routeRef = useRef(route);
  const loggingOutRef = useRef(false);
  const authActionBusyRef = useRef(false);
  const authActionBusy = loggingOut || reauthSubmitting;

  routeRef.current = route;

  // Unsaved composer edits live only in the mounted Composer, so anything that
  // would unmount it asks first.
  const requestLeave = useCallback(
    (action: () => void, options?: { readonly preserveDirty?: boolean }) => {
      if (!composerDirtyRef.current) {
        action();
        return;
      }
      const focused = document.activeElement;
      leaveFocusRef.current = focused instanceof HTMLElement ? focused : null;
      leaveConfirmedRef.current = false;
      setPendingLeave(() => ({ action, preserveDirty: options?.preserveDirty === true }));
    },
    [],
  );
  useEffect(() => {
    if (currentUser === null || sessionExpired) return;
    return subscribeUnauthorized(() => {
      setReauthPassword("");
      setReauthError(null);
      setSessionExpired(true);
    });
  }, [currentUser, sessionExpired]);

  const handleComposerDirtyChange = useCallback((dirty: boolean) => {
    composerDirtyRef.current = dirty;
  }, []);
  const handleCreateRequestHandled = useCallback(() => setCreateRequested(false), []);

  useEffect(() => {
    let active = true;
    setAuthLoading(true);
    setAuthError(null);
    void authClient
      .getStatus()
      .then((status) => {
        if (!active) return;
        bumpAuthEpoch();
        setCurrentUser(status.user);
        setAllowSignup(status.allowSignup);
        setHasUsers(status.hasUsers);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setAuthError(
          error instanceof AuthClientError ? error.message : "계정 상태를 불러오지 못했습니다.",
        );
      })
      .finally(() => {
        if (active) setAuthLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authClient]);

  useEffect(() => {
    const onHashChange = () => {
      if (loggingOutRef.current) {
        window.history.replaceState(null, "", `#/${routeRef.current}`);
        return;
      }
      const next = routeFromHash(window.location.hash);
      if (next !== "composer" && composerDirtyRef.current) {
        window.history.replaceState(null, "", `#/${routeRef.current}`);
        requestLeave(() => {
          window.location.hash = `#/${next}`;
        });
        return;
      }
      routeRef.current = next;
      setRoute(next);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [requestLeave]);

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
  const routeLabel = NAV_ITEMS.find((item) => item.routes.includes(route))?.label ?? "캘린더";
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

  function selectWorkspace(value: string): void {
    if ((value !== "growth" && value !== "launch") || value === workspaceId) return;
    requestLeave(() => setWorkspaceId(value));
  }

  function startCampaign(): void {
    setCreateRequested(true);
    window.location.hash = "#/composer";
    setMobileMenuOpen(false);
  }

  function confirmLeave(): void {
    const pending = pendingLeave;
    leaveConfirmedRef.current = true;
    leaveFocusRef.current = null;
    setPendingLeave(null);
    if (pending === null) return;
    if (!pending.preserveDirty) composerDirtyRef.current = false;
    pending.action();
  }

  function requestLogout(): void {
    requestLeave(
      () => {
        void handleLogout();
      },
      { preserveDirty: true },
    );
  }

  async function retryAuthStatus(): Promise<void> {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const status = await authClient.getStatus();
      bumpAuthEpoch();
      setCurrentUser(status.user);
      setAllowSignup(status.allowSignup);
      setHasUsers(status.hasUsers);
    } catch (error) {
      setAuthError(
        error instanceof AuthClientError ? error.message : "계정 상태를 불러오지 못했습니다.",
      );
    } finally {
      setAuthLoading(false);
    }
  }

  function handleAuthenticated(session: AuthSessionResponse): void {
    bumpAuthEpoch();
    setCurrentUser(session.user);
    setAllowSignup(session.allowSignup);
    setHasUsers(session.hasUsers);
    setAuthError(null);
    setLogoutError(null);
    setSessionExpired(false);
    setReauthPassword("");
    setReauthError(null);
  }

  async function handleLogout(): Promise<void> {
    if (!beginAuthAction(authActionBusyRef)) return;
    bumpAuthEpoch();
    loggingOutRef.current = true;
    setLoggingOut(true);
    setLogoutError(null);
    try {
      const outcome = await performLogout(authClient, () => {
        bumpAuthEpoch();
        composerDirtyRef.current = false;
        leaveConfirmedRef.current = false;
        leaveFocusRef.current = null;
        setPendingLeave(null);
        setCurrentUser(null);
        setSessionExpired(false);
        setMobileMenuOpen(false);
        setAuthLoading(true);
        setReauthPassword("");
        setReauthError(null);
        setLogoutError(null);
      });
      const transition = applyLogoutOutcome(outcome);
      if (transition.signedIn) {
        setLogoutError(transition.logoutError);
        return;
      }
      setLogoutError(transition.logoutError);
      setAuthError(transition.authError);
      if (outcome.kind === "signed-out" && outcome.status !== null) {
        setAllowSignup(outcome.status.allowSignup);
        setHasUsers(outcome.status.hasUsers);
      }
    } finally {
      setAuthLoading(false);
      endAuthAction(authActionBusyRef);
      loggingOutRef.current = false;
      setLoggingOut(false);
    }
  }

  async function handleReauth(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (currentUser === null || loggingOut || reauthSubmitting || authActionBusyRef.current) return;
    const loginEpoch = getAuthEpoch();
    if (!beginAuthAction(authActionBusyRef)) return;
    setReauthSubmitting(true);
    setReauthError(null);
    try {
      const session = await authClient.login(currentUser.email, reauthPassword);
      if (loginEpoch !== getAuthEpoch()) return;
      handleAuthenticated(session);
    } catch (error) {
      if (loginEpoch !== getAuthEpoch()) return;
      setReauthError(authErrorMessage(error, "다시 로그인하지 못했습니다."));
    } finally {
      endAuthAction(authActionBusyRef);
      setReauthSubmitting(false);
    }
  }

  function renderWorkspaceControl(variant: "desktop" | "drawer") {
    if (variant === "drawer") {
      return (
        <div className="drawer-workspace-section" inert={loggingOut}>
          <RadioGroup
            aria-label="워크스페이스 선택"
            className="drawer-workspaces"
            onValueChange={selectWorkspace}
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
          <Button
            className="drawer-new-campaign"
            onClick={startCampaign}
            size="sm"
            type="button"
            variant="primary"
          >
            <PlusIcon />새 캠페인
          </Button>
        </div>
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
            <Avatar className="ws-avatar">
              <AvatarFallback className="ws-avatar-fallback">{workspace.initial}</AvatarFallback>
            </Avatar>
            <span className="workspace-name">{workspace.name}</span>
            <ChevronDownIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="workspace-menu">
          <DropdownMenuLabel>워크스페이스</DropdownMenuLabel>
          <DropdownMenuRadioGroup onValueChange={selectWorkspace} value={workspaceId}>
            {WORKSPACES.map((item) => (
              <DropdownMenuRadioItem className="workspace-option" key={item.id} value={item.id}>
                <Avatar className="ws-avatar">
                  <AvatarFallback className="ws-avatar-fallback">{item.initial}</AvatarFallback>
                </Avatar>
                <span className="workspace-option-name">{item.name}</span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem className="workspace-new-campaign" onSelect={startCampaign}>
            <PlusIcon />
            <span>새 캠페인</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  function renderNav() {
    return (
      <nav aria-label="워크스페이스 섹션" className="nav">
        {NAV_ITEMS.map((item) => {
          const active = item.routes.includes(route);
          const NavIcon = item.icon;
          return (
            <a
              aria-current={active ? "page" : undefined}
              className={`nav-item${active ? " is-active" : ""}`}
              href={`#/${item.id}`}
              key={item.id}
              onClick={() => setMobileMenuOpen(false)}
            >
              <NavIcon size={18} />
              <span className="nav-label">{item.label}</span>
            </a>
          );
        })}
      </nav>
    );
  }

  function renderCreateSteps() {
    return (
      <nav aria-label="제작 단계" className="step-nav">
        {CREATE_STEPS.map((step) => (
          <a
            aria-current={route === step.id ? "page" : undefined}
            className="step-link"
            href={`#/${step.id}`}
            key={step.id}
          >
            {step.label}
          </a>
        ))}
      </nav>
    );
  }

  function renderSidebarFoot(user: AuthUser) {
    return (
      <div className="sidebar-foot">
        <div className="account-meta">
          <span className="account-email" title={user.email}>
            {user.email}
          </span>
          <span className="account-role">{user.role === "admin" ? "관리자" : "사용자"}</span>
        </div>
        <Tooltip>
          <TooltipTrigger asChild>
            <IconButton
              aria-label="로그아웃"
              disabled={authActionBusy}
              onClick={requestLogout}
              size="sm"
              variant="ghost"
            >
              <LogOutIcon />
            </IconButton>
          </TooltipTrigger>
          <TooltipContent>로그아웃</TooltipContent>
        </Tooltip>
        {logoutError !== null ? (
          <div className="logout-error" role="alert">
            <span>{logoutError}</span>
            <Button
              disabled={authActionBusy}
              onClick={requestLogout}
              size="sm"
              type="button"
              variant="secondary"
            >
              다시 시도
            </Button>
          </div>
        ) : null}
      </div>
    );
  }

  if (authLoading) {
    return (
      <TooltipProvider delayDuration={300}>
        <div className="auth-shell">
          <div aria-busy="true" aria-live="polite" className="state-box" role="status">
            <Spinner label="계정 상태를 확인하는 중" />
            <p>계정 상태를 확인하는 중…</p>
          </div>
        </div>
      </TooltipProvider>
    );
  }

  if (authError !== null) {
    return (
      <TooltipProvider delayDuration={300}>
        <div className="auth-shell">
          <Alert role="alert" title="계정 서비스에 연결하지 못했습니다" variant="danger">
            <p>{authError}</p>
            <div className="alert-actions">
              <Button
                onClick={() => {
                  void retryAuthStatus();
                }}
                size="sm"
                type="button"
                variant="secondary"
              >
                다시 시도
              </Button>
            </div>
          </Alert>
        </div>
      </TooltipProvider>
    );
  }

  if (currentUser === null) {
    return (
      <TooltipProvider delayDuration={300}>
        <AuthScreen
          allowSignup={allowSignup}
          authClient={authClient}
          hasUsers={hasUsers}
          onAuthenticated={handleAuthenticated}
          onToggleTheme={toggleTheme}
          themeMode={themeMode}
        />
      </TooltipProvider>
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
            <div className="sidebar-head" inert={loggingOut}>
              <BrandLogo />
              {renderWorkspaceControl("desktop")}
            </div>
            <div className="nav-wrap" inert={loggingOut}>
              {renderNav()}
            </div>
            {renderSidebarFoot(currentUser)}
          </aside>

          <div className="main">
            <header className="topbar" inert={loggingOut}>
              <div className="topbar-left">
                <Sheet onOpenChange={setMobileMenuOpen} open={mobileMenuOpen}>
                  <SheetTrigger asChild>
                    <IconButton
                      aria-label="내비게이션 메뉴 열기"
                      className="mobile-menu-btn ctl-icon"
                      size="sm"
                      variant="outline"
                    >
                      <MenuIcon />
                    </IconButton>
                  </SheetTrigger>
                  <SheetContent className="drawer-panel" side="left">
                    <SheetTitle className="tv-sr-only">AdFuse Studio 내비게이션</SheetTitle>
                    <SheetDescription className="tv-sr-only">
                      워크스페이스와 스튜디오 섹션을 이동합니다.
                    </SheetDescription>
                    <div className="mobile-drawer-head" inert={loggingOut}>
                      <BrandLogo />
                      <SheetClose asChild>
                        <IconButton
                          aria-label="내비게이션 닫기"
                          className="ctl-icon"
                          size="sm"
                          variant="ghost"
                        >
                          <CloseIcon />
                        </IconButton>
                      </SheetClose>
                    </div>
                    {renderWorkspaceControl("drawer")}
                    <div className="nav-wrap" inert={loggingOut}>
                      {renderNav()}
                    </div>
                    {renderSidebarFoot(currentUser)}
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
                <HostStatus capability={hostCapability} />
                <Tooltip>
                  <TooltipTrigger asChild>
                    <IconButton
                      aria-label={themeAction}
                      onClick={toggleTheme}
                      size="sm"
                      variant="outline"
                    >
                      {themeMode === "dark" ? <SunIcon /> : <MoonIcon />}
                    </IconButton>
                  </TooltipTrigger>
                  <TooltipContent>{themeAction}</TooltipContent>
                </Tooltip>
              </div>
            </header>

            <main
              id="main-content"
              aria-busy={loggingOut ? "true" : undefined}
              inert={loggingOut}
              tabIndex={-1}
            >
              {route === "composer" || route === "sources" || route === "video" || route === "cost"
                ? renderCreateSteps()
                : null}
              {route === "calendar" ? (
                <Calendar
                  anchor={calendarAnchor}
                  client={client}
                  filters={filters}
                  key={workspaceId}
                  now={now}
                  onAnchorChange={setCalendarAnchor}
                  onToday={resetToToday}
                  onTogglePlatform={togglePlatform}
                  onViewChange={setCalendarView}
                  view={calendarView}
                  workspaceId={workspaceId}
                  workspaceName={workspace.name}
                />
              ) : route === "composer" ? (
                <Composer
                  client={client}
                  createRequested={createRequested}
                  key={workspaceId}
                  onCreateRequestHandled={handleCreateRequestHandled}
                  onDirtyChange={handleComposerDirtyChange}
                  workspaceId={workspaceId}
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
                <BrandKit client={client} key={workspaceId} workspaceId={workspaceId} />
              ) : route === "analytics" ? (
                <Analytics
                  client={client}
                  key={workspaceId}
                  workspaceId={workspaceId}
                  workspaceName={workspace.name}
                />
              ) : (
                <Settings
                  authClient={authClient}
                  client={client}
                  currentUser={currentUser}
                  key={workspaceId}
                  onSignupSettingChange={setAllowSignup}
                  workspaceId={workspaceId}
                  workspaceName={workspace.name}
                />
              )}
            </main>
          </div>
        </div>
        <AlertDialog
          onOpenChange={(open) => {
            if (!open) setPendingLeave(null);
          }}
          open={pendingLeave !== null}
        >
          <AlertDialogContent
            className="dialog-panel"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              const target = leaveFocusRef.current;
              leaveFocusRef.current = null;
              const confirmed = leaveConfirmedRef.current;
              leaveConfirmedRef.current = false;
              if (target?.isConnected) {
                target.focus({ preventScroll: true });
                return;
              }
              if (!confirmed) {
                document.getElementById("main-content")?.focus({ preventScroll: true });
              }
            }}
          >
            <AlertDialogTitle>저장하지 않고 나갈까요?</AlertDialogTitle>
            <AlertDialogDescription>
              스토리보드에 저장하지 않은 변경이 있습니다. 지금 나가면 변경 내용이 사라집니다.
            </AlertDialogDescription>
            <div className="dialog-actions">
              <AlertDialogCancel type="button">계속 편집</AlertDialogCancel>
              <AlertDialogAction onClick={confirmLeave} type="button">
                저장하지 않고 나가기
              </AlertDialogAction>
            </div>
          </AlertDialogContent>
        </AlertDialog>
        {sessionExpired && currentUser !== null ? (
          <Dialog open onOpenChange={() => undefined}>
            <DialogContent
              className="dialog-panel"
              onEscapeKeyDown={(event) => {
                event.preventDefault();
              }}
              onInteractOutside={(event) => {
                event.preventDefault();
              }}
            >
              <DialogTitle>세션이 만료되었습니다</DialogTitle>
              <DialogDescription>
                다시 로그인하면 현재 작업을 그대로 이어서 저장할 수 있습니다. 저장하지 않은 변경은
                유지되며 실패한 요청은 자동으로 다시 보내지 않습니다.
              </DialogDescription>
              {logoutError !== null ? (
                <Alert className="alert-compact" role="alert" variant="danger">
                  <p>{logoutError}</p>
                  <div className="alert-actions">
                    <Button
                      disabled={authActionBusy}
                      onClick={requestLogout}
                      size="sm"
                      type="button"
                      variant="secondary"
                    >
                      다시 시도
                    </Button>
                  </div>
                </Alert>
              ) : null}
              <form className="auth-form" noValidate onSubmit={handleReauth}>
                <Field id="reauth-email" label="이메일">
                  <Input autoComplete="username" readOnly value={currentUser.email} />
                </Field>
                <Field id="reauth-password" label="비밀번호" required>
                  <Input
                    autoComplete="current-password"
                    disabled={authActionBusy}
                    onChange={(event) => setReauthPassword(event.target.value)}
                    type="password"
                    value={reauthPassword}
                  />
                </Field>
                {reauthError !== null ? (
                  <Alert className="alert-compact" role="alert" variant="danger">
                    {reauthError}
                  </Alert>
                ) : null}
                <div className="dialog-actions">
                  <Button
                    disabled={authActionBusy}
                    onClick={requestLogout}
                    size="sm"
                    type="button"
                    variant="secondary"
                  >
                    로그아웃
                  </Button>
                  <Button
                    disabled={authActionBusy || reauthPassword.length === 0}
                    size="sm"
                    type="submit"
                    variant="primary"
                  >
                    {reauthSubmitting ? "다시 로그인 중…" : "다시 로그인"}
                  </Button>
                </div>
              </form>
            </DialogContent>
          </Dialog>
        ) : null}
      </div>
    </TooltipProvider>
  );
}
