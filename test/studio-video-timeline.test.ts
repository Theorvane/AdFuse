import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatVideoTime,
  layoutVideoCaption,
  sceneAtTime,
  sceneStartForRole,
  videoContactSheetDimensions,
  videoFormatDimensions,
  wrapVideoText,
} from "../frontend/src/video/video-timeline.ts";
import type { StoryboardScene } from "../src/studio.ts";

const SCENES: readonly StoryboardScene[] = [
  {
    role: "hook",
    title: "Hook",
    script: "Hook script",
    caption: "Hook caption",
    durationSeconds: 3,
  },
  {
    role: "problem",
    title: "Problem",
    script: "Problem script",
    caption: "Problem caption",
    durationSeconds: 6,
  },
  {
    role: "demo",
    title: "Demo",
    script: "Demo script",
    caption: "Demo caption",
    durationSeconds: 8,
  },
  { role: "cta", title: "CTA", script: "CTA script", caption: "CTA caption", durationSeconds: 6 },
];

describe("video timeline helpers", () => {
  it("maps playback times to scenes, boundaries, and clamped endpoints", () => {
    const start = sceneAtTime(SCENES, 0);
    assert.equal(start?.scene.role, "hook");
    assert.equal(start?.index, 0);
    assert.equal(start?.startSeconds, 0);
    assert.equal(start?.endSeconds, 3);
    assert.equal(start?.localSeconds, 0);

    const hook = sceneAtTime(SCENES, 2.5);
    assert.equal(hook?.scene.role, "hook");
    assert.equal(hook?.localSeconds, 2.5);

    const boundary = sceneAtTime(SCENES, 3);
    assert.equal(boundary?.scene.role, "problem");
    assert.equal(boundary?.startSeconds, 3);
    assert.equal(boundary?.localSeconds, 0);

    const demo = sceneAtTime(SCENES, 12);
    assert.equal(demo?.scene.role, "demo");
    assert.equal(demo?.startSeconds, 9);
    assert.equal(demo?.endSeconds, 17);
    assert.equal(demo?.localSeconds, 3);

    const end = sceneAtTime(SCENES, 23);
    assert.equal(end?.scene.role, "cta");
    assert.equal(end?.localSeconds, 6);

    const clamped = sceneAtTime(SCENES, 999);
    assert.equal(clamped?.scene.role, "cta");
    assert.equal(clamped?.startSeconds, 17);
    assert.equal(clamped?.localSeconds, 6);

    const negative = sceneAtTime(SCENES, -5);
    assert.equal(negative?.scene.role, "hook");
    assert.equal(negative?.localSeconds, 0);

    assert.equal(sceneAtTime([], 2), null);
  });

  it("computes scene start offsets and formatted clock labels", () => {
    assert.equal(sceneStartForRole(SCENES, "hook"), 0);
    assert.equal(sceneStartForRole(SCENES, "problem"), 3);
    assert.equal(sceneStartForRole(SCENES, "demo"), 9);
    assert.equal(sceneStartForRole(SCENES, "cta"), 17);
    assert.equal(sceneStartForRole(SCENES, "hook"), 0);
    assert.equal(formatVideoTime(0), "00:00");
    assert.equal(formatVideoTime(0.9), "00:00");
    assert.equal(formatVideoTime(23), "00:23");
    assert.equal(formatVideoTime(65.8), "01:05");
    assert.equal(formatVideoTime(-2), "00:00");
    assert.equal(formatVideoTime(Number.NaN), "00:00");
  });

  it("wraps and positions two-line captions inside the rendered frame for every aspect ratio", () => {
    const caption =
      "두 줄 캡션은 모든 비율의 프레임 안에서 잘리지 않고 표시되어야 합니다. 아주 긴 문장도 말줄임으로 안전하게 줄바꿈됩니다. ".repeat(
        3,
      );
    const measure = (text: string, fontSize: number): number =>
      Array.from(text).reduce(
        (total, character) =>
          total + (/[가-힣]/.test(character) ? fontSize * 0.95 : fontSize * 0.55),
        0,
      );
    for (const format of ["9:16", "16:9", "1:1", "4:5"] as const) {
      const { width, height } = videoFormatDimensions(format);
      const pad = Math.max(18, Math.round(Math.min(width, height) * 0.075));
      const innerWidth = width - pad * 2;
      const footerReserve = Math.max(26, Math.round(height * 0.075));
      const layout = layoutVideoCaption(
        width,
        height,
        pad,
        innerWidth,
        footerReserve,
        caption,
        measure,
      );
      assert.equal(layout.lines.length, 2, `${format} caption should use two lines`);
      for (const line of layout.lines) {
        assert.ok(
          measure(line, layout.fontSize) <= layout.textWidth + 0.001,
          `${format} line width`,
        );
      }
      assert.equal(
        wrapVideoText(caption, layout.textWidth, 2, (text) => measure(text, layout.fontSize))
          .length,
        2,
      );
      assert.ok(layout.lines[1]?.endsWith("…"), `${format} long caption ends with ellipsis`);
      const firstBaselineTop = layout.boxTop + layout.padY;
      const lastLineBottom =
        firstBaselineTop + (layout.lines.length - 1) * layout.lineHeight + layout.lineHeight;
      assert.ok(firstBaselineTop >= layout.boxTop, `${format} caption starts inside box`);
      assert.ok(lastLineBottom <= layout.boxBottom, `${format} caption bottom fits box`);
      assert.ok(
        layout.boxHeight >= layout.padY * 2 + layout.lines.length * layout.lineHeight,
        `${format} box height fits two lines`,
      );
      assert.ok(layout.boxTop >= 0, `${format} caption top is on canvas`);
      assert.ok(
        layout.boxBottom <= height - pad - footerReserve,
        `${format} caption stays above footer reserve`,
      );
    }
  });

  it("keeps deterministic canvas and contact-sheet dimensions per format", () => {
    assert.deepEqual(videoFormatDimensions("9:16"), { width: 360, height: 640 });
    assert.deepEqual(videoFormatDimensions("16:9"), { width: 640, height: 360 });
    assert.deepEqual(videoFormatDimensions("1:1"), { width: 480, height: 480 });
    assert.deepEqual(videoFormatDimensions("4:5"), { width: 400, height: 500 });
    assert.deepEqual(videoContactSheetDimensions("9:16"), { width: 432, height: 768 });
    assert.deepEqual(videoContactSheetDimensions("16:9"), { width: 768, height: 432 });
    assert.deepEqual(videoContactSheetDimensions("1:1"), { width: 512, height: 512 });
    assert.deepEqual(videoContactSheetDimensions("4:5"), { width: 480, height: 600 });
  });
});
