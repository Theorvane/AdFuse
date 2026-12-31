import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

function source(path: string): string {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
}

const APP = "frontend/src/App.tsx";
const CALENDAR = "frontend/src/calendar/Calendar.tsx";
const SOURCES = "frontend/src/sources/Sources.tsx";
const BRAND = "frontend/src/settings/BrandKit.tsx";
const SETTINGS = "frontend/src/settings/Settings.tsx";
const COMPOSER = "frontend/src/composer/Composer.tsx";
const VIDEO = "frontend/src/video/VideoStudio.tsx";
const COST = "frontend/src/cost/CostStudio.tsx";
const ANALYTICS = "frontend/src/analytics/Analytics.tsx";
const SHELL_CSS = "frontend/src/shell.css";
const ALL_VIEWS = [APP, CALENDAR, SOURCES, BRAND, SETTINGS, COMPOSER, VIDEO, COST, ANALYTICS];

describe("UI overhaul: DS cascade and calm shell geometry", () => {
  it("loads design-system styles before shell.css and never selects DS classes in shell.css", () => {
    const main = source("frontend/src/main.tsx");
    const dsIndex = main.indexOf("@theorvane/design-system/styles.css");
    const shellIndex = main.indexOf("./shell.css");
    assert.ok(dsIndex >= 0, "design system stylesheet import is present");
    assert.ok(shellIndex > dsIndex, "shell.css is imported after design system styles");

    const css = source(SHELL_CSS);
    assert.equal(/\.tv-[a-z]/i.test(css), false, "no direct DS class selectors");
    assert.equal(css.includes("!important"), false, "no !important patches");
    assert.equal(/outline\s*:\s*none/i.test(css), false, "focus outlines are never suppressed");
    assert.match(css, /box-sizing:\s*border-box/);
    assert.match(css, /\*::before/);
  });

  it("uses Graphstead proportions and restrained active/focus treatment", () => {
    const css = source(SHELL_CSS);
    assert.match(css, /grid-template-columns:\s*260px minmax\(0, 1fr\)/);
    assert.match(css, /height:\s*30px/);
    assert.match(css, /min-height:\s*32px/);
    assert.match(css, /height:\s*48px/);
    assert.match(css, /color-mix\(in srgb, var\(--tv-fg\) 6%, var\(--tv-surface\)\)/);
    assert.match(css, /border-left-color:\s*var\(--tv-accent-mark\)/);
    assert.match(css, /@media \(max-width: 1100px\)/);
    assert.match(css, /:focus-visible/);
    assert.match(css, /scroll-margin-top:\s*64px/);
    assert.equal(css.includes("min-width: 820px"), false);
    assert.equal(css.includes("min-width: 760px"), false);
  });

  it("ships responsive layout rules for calendar, tablet rail and mobile composer jumps", () => {
    const css = source(SHELL_CSS);
    assert.match(css, /\.calendar-grid\.week \{\s*grid-template-columns:\s*minmax\(0, 1fr\)/);
    assert.match(css, /\.cal-day-col\.is-today \{[^}]*box-shadow:\s*inset 2px 0 0/);
    assert.match(css, /\.jump-link \{\s*display:\s*none;/);
    assert.match(
      css,
      /@media \(max-width: 1020px\)[\s\S]*?\.jump-link \{\s*display:\s*inline-flex;/,
    );
    assert.match(css, /@media \(max-width: 1100px\)[\s\S]*?\.media-add-row/);
    assert.match(css, /@media \(max-width: 680px\)[\s\S]*?\.palette-field/);
  });
});

describe("UI overhaul: DS component adoption and clutter removal", () => {
  it("replaces raw button/input sites while keeping the native skip control and color picker", () => {
    for (const file of ALL_VIEWS) {
      const text = source(file);
      if (file === APP) {
        assert.equal((text.match(/<button\b/g) ?? []).length, 1, "only the native skip control");
        assert.match(text, /className="skip-link"/);
      } else {
        assert.equal((text.match(/<button\b/g) ?? []).length, 0, `${file} has no raw button`);
      }
      const rawInputs = text.match(/<input\b/g) ?? [];
      if (file === BRAND) {
        assert.equal(rawInputs.length, 1, "only the native color input remains");
        assert.match(text, /type="color"/);
        assert.match(text, /htmlFor=\{`brand-\$\{field\.key\}-hex`\}/);
      } else {
        assert.equal(rawInputs.length, 0, `${file} has no raw input`);
      }
    }
  });

  it("imports and uses the required DS control families", () => {
    const combined = ALL_VIEWS.map(source).join("\n");
    for (const symbol of [
      "Button",
      "IconButton",
      "Badge",
      "EmptyState",
      "Separator",
      "Tooltip",
      "RadioGroup",
      "RadioGroupItem",
      "Tabs",
      "Dialog",
      "AlertDialog",
      "Sheet",
      "DropdownMenu",
      "Field",
      "Input",
      "Textarea",
      "Label",
      "Select",
      "Checkbox",
      "Alert",
    ]) {
      assert.match(combined, new RegExp(`\\b${symbol}\\b`), `${symbol} is used`);
    }
    assert.match(source(APP), /<IconButton/);
    assert.match(source(APP), /<Avatar/);
    assert.match(source(APP), /<TooltipProvider/);
    assert.match(source(CALENDAR), /<Tabs/);
    assert.match(source(CALENDAR), /<EmptyState/);
    assert.match(source(COMPOSER), /<IconButton/);
    assert.match(source(COMPOSER), /<Tooltip/);
    assert.match(source(SETTINGS), /<AlertDialog/);
    assert.match(source(VIDEO), /<Slider/);
    assert.match(source(VIDEO), /<RadioGroup/);
    assert.match(source(VIDEO), /<AlertDialog/);
    assert.match(source(VIDEO), /<Separator/);
    assert.match(source(VIDEO), /<Tooltip/);
    assert.match(source(VIDEO), /<IconButton/);
  });

  it("moves channel filters to Calendar and keeps cross-route filter state in App", () => {
    const app = source(APP);
    const calendar = source(CALENDAR);
    assert.equal(app.includes("PLATFORM_FILTERS"), false);
    assert.match(app, /useState<PlatformFilters>/);
    assert.match(app, /onTogglePlatform=\{togglePlatform\}/);
    assert.match(calendar, /PLATFORM_FILTERS\.map/);
    assert.match(calendar, /onTogglePlatform\(platform\.id\)/);
    assert.match(calendar, /aria-pressed=\{active\}/);
    assert.match(calendar, /className="filter-chip ctl"/);
  });

  it("replaces the analytics placeholder with DS v2.5 local analytics and keeps theme wiring", () => {
    const app = source(APP);
    const analytics = source(ANALYTICS);
    assert.equal(app.includes("OfflineRoute"), false, "offline placeholder removed");
    assert.match(app, /<Analytics\b/);
    assert.match(analytics, /<EmptyState/);
    assert.match(analytics, /href="#\/calendar"/);
    assert.match(analytics, /<ToggleGroup\b/);
    assert.match(analytics, /type="multiple"/);
    assert.match(analytics, /<ToggleGroupItem\b/);
    assert.match(analytics, /<table\b/);
    assert.match(analytics, /<caption>/);
    assert.match(analytics, /aria-sort=/);
    assert.match(analytics, /<Button\b/);
    assert.match(analytics, /<Accordion\b/);
    assert.match(analytics, /<Dialog\b/);
    assert.match(analytics, /<AlertDialog\b/);
    assert.match(analytics, /<dl\b/);
    assert.match(analytics, /aria-label="로컬 영수증 상세 닫기"|focusAnalyticsOnClose/);
    assert.equal((analytics.match(/<button\b/g) ?? []).length, 0, "no raw button");
    assert.equal((analytics.match(/<input\b/g) ?? []).length, 0, "no raw input");
    assert.equal((analytics.match(/<select\b/g) ?? []).length, 0, "no raw select");
    assert.equal(analytics.includes("Badge"), true);
    assert.equal(analytics.includes("eyebrow"), false);
    assert.equal(analytics.includes("panel-kicker"), false);
    assert.match(app, /applyTheme\(document\.documentElement, "theorvane", themeMode\)/);
    assert.match(app, /localStorage\.getItem\(THEME_STORAGE_KEY\)/);
    assert.match(app, /prefers-color-scheme: dark/);
  });

  it("adds mobile composer jump controls and scroll/focus targets", () => {
    const composer = source(COMPOSER);
    assert.match(composer, /aria-controls="composer-preview-title"/);
    assert.match(composer, /aria-controls="composer-scenes-title"/);
    assert.match(composer, /function jumpToSection/);
    assert.match(composer, /heading\.scrollIntoView\(\{ block: "start" \}\)/);
    assert.match(composer, /heading\.focus\(\{ preventScroll: true \}\)/);
    assert.match(composer, /id="composer-scenes-title" tabIndex=\{-1\}/);
    assert.match(composer, /id="composer-preview-title"/);
  });

  it("removes numbered kickers, repeated demo/local pills and stale panel chrome", () => {
    const combined = ALL_VIEWS.map(source).join("\n");
    assert.equal(combined.includes("panel-kicker"), false);
    assert.equal(combined.includes("eyebrow-num"), false);
    assert.equal(combined.includes("LOCAL SQLITE"), false);
    assert.equal(combined.includes("badge-demo"), false);
    assert.equal(combined.includes('sidebar-foot">'), true);
    assert.equal(combined.includes("side-meter"), false);
    assert.equal(combined.includes("nav-en"), false);
    const sources = source(SOURCES);
    assert.equal(sources.includes("source-form-note"), false);
    const brand = source(BRAND);
    assert.equal(/className="brand-live-head"/.test(brand), false);
    assert.equal(brand.includes("kit-code"), false);
    const settings = source(SETTINGS);
    assert.equal(settings.includes("setting-rows"), false);
    assert.equal(settings.includes("panel-kicker"), false);
  });

  it("keeps ledger event time tracks content-sized and scene radio names distinct", () => {
    const css = source(SHELL_CSS);
    assert.match(css, /\.event-item \{[^}]*grid-template-columns: max-content minmax\(0, 1fr\)/);
    assert.equal(/\.event-item \{[^}]*78px/.test(css), false);

    const composer = source(COMPOSER);
    assert.match(composer, /aria-label=\{`\$\{roleLabel\} 장면 미리보기`\}/);
    assert.equal(composer.match(/disabled=\{selectionDisabled\(/g)?.length, 4);
    assert.match(composer, /shouldConfirmDraftSwitch/);
    assert.match(composer, /변경 버리고 전환/);
    assert.match(source(VIDEO), /aria-label="타임라인 위치"/);
    assert.match(source(VIDEO), /function jumpToSection/);
    assert.match(source(VIDEO), /scrollIntoView\(\{ block: "nearest", inline: "nearest" \}\)/);
    assert.match(source(VIDEO), /#view-video \[role="radio"\]\[aria-checked="false"\]/);
    assert.match(source(VIDEO), /MediaRecorder를 사용할 수 없습니다\./);
    assert.match(source(VIDEO), /selectedSceneStart/);
    assert.match(source(VIDEO), /video-job-list/);
    assert.equal(source(VIDEO).match(/const originatingJob = snapshot\.activeJob/g)?.length, 3);
    assert.equal(source(VIDEO).match(/flow\.saveArtifact\(originatingJob/g)?.length, 3);
    assert.equal(
      source(VIDEO).match(/const saved = await flow\.saveArtifact\(originatingJob/g)?.length,
      3,
    );
    assert.match(source(VIDEO), /capturingFrame/);
    assert.match(source(VIDEO), /snapshot\.exporting/);
    assert.equal(source(VIDEO).match(/flow\.beginExport\(\)/g)?.length, 3);
    assert.equal(source(VIDEO).match(/flow\.endExport\(\)/g)?.length, 3);
    assert.match(source(VIDEO), /완료된 영상을 저장하지 못했습니다/);
    assert.match(source(VIDEO), /완료된 대체 PNG를 저장하지 못했습니다/);
    assert.match(source(VIDEO), /완료된 프레임을 저장하지 못했습니다/);
    assert.match(
      source("frontend/src/video/video-flow.ts"),
      /완료된 내보내기와 프레임은 저장이 끝나면 자동으로 저장됩니다/,
    );
  });

  it("renders the cost approval route with semantic tables, dl, labeled native meter, and one-use AlertDialog", () => {
    const cost = source(COST);
    const css = source(SHELL_CSS);
    const app = source(APP);
    assert.match(cost, /<table\b/);
    assert.match(cost, /<caption>/);
    assert.match(cost, /scope="col"/);
    assert.match(cost, /scope="row"/);
    assert.match(cost, /<dl\b/);
    assert.match(cost, /<meter\b/);
    assert.match(cost, /htmlFor="cost-budget-meter"/);
    assert.match(cost, /id="cost-budget-meter"/);
    assert.match(cost, /<AlertDialog>/);
    assert.match(cost, /<AlertDialogTrigger asChild>/);
    assert.match(cost, /<AlertDialogCancel/);
    assert.match(cost, /<AlertDialogAction/);
    assert.match(cost, /<Badge variant=/);
    assert.match(cost, /onCloseAutoFocus/);
    assert.match(cost, /focusCostTriggerOnClose/);
    assert.match(cost, /restoreCostFocusIfUnclaimed/);
    assert.match(cost, /href="#\/video"/);
    assert.match(cost, /무료 경로 · 0 KRW · 항상 사용 가능/);
    assert.match(cost, /aria-label="항목별 시뮬레이션 견적 표"/);
    assert.match(cost, /aria-label="항목별 시뮬레이션 견적 표"/);
    assert.match(cost, /aria-label="저장된 견적 이력 표"/);
    assert.match(cost, /aria-label="예산 예약 사용 해제 원장 표"/);
    assert.match(cost, /id="cost-approve-button"/);
    assert.match(cost, /id="cost-budget-month"/);
    assert.match(cost, /기준 월 \{budget\.month\}/);
    assert.match(cost, /aria-pressed=\{selected\}/);
    assert.equal(cost.includes("disabled={busy || selected}"), false);
    assert.match(app, /\{ id: "cost", label: "비용 승인" \}/);
    assert.match(app, /<CostStudio/);
    assert.match(css, /\.cost-summary-list \{[^}]*grid-template-columns:/);
    assert.match(css, /@media \(max-width: 680px\)[\s\S]*?\.cost-meta-list/);
  });
});
