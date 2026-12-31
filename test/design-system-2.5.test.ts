import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const TARBALL =
  "https://github.com/Theorvane/design-system/releases/download/v2.5.0/theorvane-design-system-2.5.0.tgz";
const SRI =
  "sha512-GygZQRKeLXMW6vOlUtPLeRqHCZZ/as0P4bj/ef0tgY4u6ZSuCYZlzKIcyQbA1eiBKae/FhY6eVPijawqF5EcjA==";

function root(path: string): string {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
}

describe("design-system 2.5.0 upgrade", () => {
  it("pins the verified release tarball and SRI in package metadata and lockfile", () => {
    const pkg = JSON.parse(root("package.json")) as {
      readonly dependencies: Record<string, string>;
    };
    assert.equal(pkg.dependencies["@theorvane/design-system"], TARBALL);

    const lock = JSON.parse(root("package-lock.json")) as {
      readonly packages: Record<
        string,
        {
          readonly version?: string;
          readonly resolved?: string;
          readonly integrity?: string;
          readonly dependencies?: Record<string, string>;
        }
      >;
    };
    assert.equal(lock.packages[""]?.dependencies?.["@theorvane/design-system"], TARBALL);
    const entry = lock.packages["node_modules/@theorvane/design-system"];
    assert.ok(entry !== undefined);
    assert.equal(entry.version, "2.5.0");
    assert.equal(entry.resolved, TARBALL);
    assert.equal(entry.integrity, SRI);
  });

  it("replaces channel filter buttons with a multiple ToggleGroup and connection buttons with Toggle", () => {
    const calendar = root("frontend/src/calendar/Calendar.tsx");
    assert.match(calendar, /<ToggleGroup\b/);
    assert.match(calendar, /type="multiple"/);
    assert.match(calendar, /<ToggleGroupItem\b/);
    assert.match(calendar, /className="filter-chip ctl"/);
    assert.match(calendar, /<TooltipTrigger asChild>/);
    assert.match(calendar, /data-state=\{active \? "on" : "off"\}/);
    assert.match(calendar, /onTogglePlatform\(platform\.id\)/);
    assert.match(calendar, /value=\{activePlatforms\}/);

    const settings = root("frontend/src/settings/Settings.tsx");
    assert.match(settings, /<Toggle\b/);
    assert.match(settings, /pressed=\{connected\}/);
    assert.match(settings, /onPressedChange=\{\(\) => toggleConnection\(service\.id\)\}/);
    assert.equal(settings.includes("aria-pressed={connected}"), false);
  });

  it("wires localized elapsed and total Slider value text for the timeline thumb", () => {
    const video = root("frontend/src/video/VideoStudio.tsx");
    assert.match(video, /<Slider\b/);
    assert.match(video, /aria-label="타임라인 위치"/);
    assert.match(video, /getValueText=\{/);
    assert.equal(
      video.includes(`경과 \${formatVideoTime(value)} / 전체 \${formatVideoTime(totalDuration)}`),
      true,
    );
  });

  it("keeps shell.css free of DS class selectors, !important and filter pressed overrides", () => {
    const css = root("frontend/src/shell.css");
    assert.equal(/\.tv-[a-z]/i.test(css), false);
    assert.equal(css.includes("!important"), false);
    assert.equal(/filter-chip\[aria-pressed/.test(css), false);
  });
});
