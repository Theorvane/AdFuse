import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

function source(path: string): string {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
}

const APP = source("frontend/src/App.tsx");
const MAIN = source("frontend/src/main.tsx");
const HOST_STATUS = source("frontend/src/host/HostStatus.tsx");
const HOST_CAPABILITY = source("frontend/src/host/host-capability.ts");
const DESKTOP_CLIENT = source("frontend/src/host/desktop-client.ts");
const SHELL_CSS = source("frontend/src/shell.css");
const DESKTOP_HOST = source("desktop/host.ts");
const DESKTOP_PRELOAD = source("desktop/preload.ts");

describe("desktop host status in the DS v2.5 calm flat shell", () => {
  it("uses DS Badge with explicit text, optional Tooltip details, and a polite live region", () => {
    assert.match(HOST_STATUS, /<Badge\b/);
    assert.match(HOST_STATUS, /variant="neutral"|variant=/);
    assert.match(HOST_STATUS, /<Tooltip\b/);
    assert.match(HOST_STATUS, /<TooltipTrigger asChild/);
    assert.match(HOST_STATUS, /<TooltipContent\b/);
    assert.match(HOST_STATUS, /role="status"/);
    assert.match(HOST_STATUS, /aria-live="polite"/);
    assert.match(HOST_STATUS, /aria-atomic="true"/);
    assert.match(HOST_STATUS, /hostStatusText/);
    assert.match(HOST_STATUS, /useHostStatusPhase/);
    assert.match(HOST_STATUS, /useState<HostStatusPhase>\("checking"\)/);
    assert.match(HOST_STATUS, /setPhase\(capability\.mode\)/);
    assert.match(HOST_STATUS, /host-status-full/);
    assert.match(HOST_STATUS, /host-status-short/);
    assert.match(HOST_STATUS, /data-host-mode=\{text\.mode\}/);
    assert.match(HOST_STATUS, /data-host-transport=/);
    assert.equal(HOST_STATUS.includes("<button"), false, "no raw button in host status");
    assert.equal(HOST_STATUS.includes("<input"), false, "no raw input in host status");
    assert.equal(HOST_STATUS.includes("<select"), false, "no raw select in host status");
    assert.equal((HOST_STATUS.match(/<Badge\b/g) ?? []).length, 1, "one calm Badge only");
    assert.equal(HOST_STATUS.includes("!important"), false);
    assert.match(HOST_CAPABILITY, /브라우저 · 로컬 HTTP/);
    assert.match(HOST_CAPABILITY, /데스크톱 · 로컬 IPC/);
    assert.match(HOST_CAPABILITY, /로컬 HTTP/);
    assert.match(HOST_CAPABILITY, /로컬 IPC/);
    assert.match(HOST_CAPABILITY, /외부 호스팅·외부 전송·유료 호출은 꺼져 있습니다/);
    assert.match(HOST_CAPABILITY, /DESKTOP_OFFLINE_POLICY/);
    assert.match(HOST_CAPABILITY, /DESKTOP_BRIDGE_METHODS/);
  });

  it("wires host status into App without adding raw controls or clutter", () => {
    assert.match(APP, /import \{ HostStatus \} from "\.\/host\/HostStatus\.tsx"/);
    assert.match(APP, /import type \{ HostCapability \} from "\.\/host\/host-capability\.ts"/);
    assert.match(APP, /hostCapability: HostCapability/);
    assert.match(APP, /<HostStatus capability=\{hostCapability\} \/>/);
    assert.match(
      APP,
      /<div className="topbar-actions">\s*<HostStatus capability=\{hostCapability\} \/>/,
    );
    assert.equal((APP.match(/<button\b/g) ?? []).length, 1, "only the native skip control");
    assert.equal((APP.match(/<input\b/g) ?? []).length, 0, "no raw inputs added to App");
    assert.equal(APP.includes("OfflineRoute"), false);
  });

  it("keeps shell.css free of DS selectors, !important, and focus suppression for host status", () => {
    assert.equal(/\.tv-[a-z]/i.test(SHELL_CSS), false, "no direct DS class selectors");
    assert.equal(SHELL_CSS.includes("!important"), false, "no !important patches");
    assert.equal(
      /outline\s*:\s*none/i.test(SHELL_CSS),
      false,
      "focus outlines are never suppressed",
    );
    assert.match(SHELL_CSS, /\.host-status \{/);
    assert.match(SHELL_CSS, /\.host-status-trigger \{[^}]*min-height:\s*32px/);
    assert.match(SHELL_CSS, /\.host-status-badge \{[^}]*display:\s*inline-flex/);
    assert.match(SHELL_CSS, /\.host-status-live \{[^}]*clip:\s*rect\(0, 0, 0, 0\)/);
    assert.match(
      SHELL_CSS,
      /@media \(max-width: 680px\)[\s\S]*?\.host-status-full \{\s*display:\s*none;\s*\}[\s\S]*?\.host-status-short \{\s*display:\s*inline;\s*\}/,
    );
  });

  it("detects desktop capability before creating the desktop client and keeps browser fetch isolated", () => {
    assert.match(MAIN, /detectDesktopHost\(globalThis\)/);
    assert.match(MAIN, /host\.bridge === null/);
    assert.match(MAIN, /createDesktopStudioClient\(host\.bridge/);
    assert.match(MAIN, /createStudioClient\(\{/);
    assert.match(MAIN, /fetch: window\.fetch\.bind\(window\)/);
    assert.match(MAIN, /hostCapability=\{host\.capability\}/);
    assert.equal(
      DESKTOP_CLIENT.includes("window.fetch"),
      false,
      "desktop transport never falls back to network fetch",
    );
    assert.equal(DESKTOP_CLIENT.includes("XMLHttpRequest"), false);
    assert.equal(DESKTOP_CLIENT.includes("WebSocket"), false);
    assert.match(MAIN, /createDesktopAuthClient/);
    assert.match(MAIN, /createAuthClient/);
    assert.match(APP, /AuthScreen/);
    assert.equal(APP.includes("topbar-new"), false, "PR #13 workspace-menu campaign action stays");
    assert.match(DESKTOP_CLIENT, /isDesktopBridge\(bridge\)/);
    assert.match(DESKTOP_CLIENT, /SYNTHETIC_DESKTOP_DOCUMENT_BASE/);
    assert.equal(DESKTOP_HOST.includes("createHash"), true);
    assert.equal(/https?\.request|fetch\(/.test(DESKTOP_HOST), false, "host has no outbound fetch");
    assert.equal(DESKTOP_PRELOAD.includes("exposeInMainWorld"), true);
    assert.match(
      DESKTOP_PRELOAD,
      /exposeInMainWorld\(DESKTOP_BRIDGE_GLOBAL,\s*bridge\)/,
      "only the narrow bridge API is exposed",
    );
    assert.equal(
      DESKTOP_PRELOAD.includes("exposeInMainWorld(DESKTOP_BRIDGE_GLOBAL, deps.ipcRenderer"),
      false,
      "raw ipcRenderer is never exposed",
    );
  });
});
