import type { DeliveryFormat, StoryboardScene, StoryboardSceneRole } from "../../../src/studio.ts";

export interface TimelineScenePosition {
  readonly scene: StoryboardScene;
  readonly index: number;
  readonly startSeconds: number;
  readonly endSeconds: number;
  readonly localSeconds: number;
}

export function wrapVideoText(
  text: string,
  maxWidth: number,
  maxLines: number,
  measure: (text: string) => number,
): string[] {
  const characters = Array.from(text.trim());
  if (characters.length === 0 || maxLines <= 0) return [];
  const lines: string[] = [];
  let current = "";
  for (const character of characters) {
    const candidate = `${current}${character}`;
    if (measure(candidate) <= maxWidth || current.length === 0) {
      current = candidate;
      continue;
    }
    lines.push(current);
    current = character.trimStart();
    if (lines.length === maxLines) break;
  }
  if (current.length > 0 && lines.length < maxLines) lines.push(current);
  if (lines.length === maxLines && characters.join("").length > lines.join("").length) {
    let last = lines[maxLines - 1] ?? "";
    while (last.length > 1 && measure(`${last}…`) > maxWidth) {
      last = last.slice(0, -1);
    }
    lines[maxLines - 1] = `${last}…`;
  }
  return lines;
}

export interface VideoCaptionLayout {
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly padX: number;
  readonly padY: number;
  readonly textWidth: number;
  readonly lines: readonly string[];
  readonly boxHeight: number;
  readonly boxTop: number;
  readonly boxBottom: number;
}

export function layoutVideoCaption(
  width: number,
  height: number,
  pad: number,
  innerWidth: number,
  footerReserve: number,
  caption: string,
  measureText: (text: string, fontSize: number) => number,
): VideoCaptionLayout {
  const fontSize = Math.max(11, Math.round(width * 0.027));
  const lineHeight = Math.max(14, Math.round(fontSize * 1.32));
  const padX = Math.max(12, Math.round(width * 0.03));
  const padY = Math.max(8, Math.round(height * 0.015));
  const textWidth = Math.max(40, innerWidth - padX * 2);
  const lines = wrapVideoText(caption, textWidth, 2, (text) => measureText(text, fontSize));
  const requiredHeight = padY * 2 + lines.length * lineHeight;
  const boxHeight = Math.max(Math.round(height * 0.115), requiredHeight);
  const gap = Math.max(6, Math.round(height * 0.012));
  const boxBottom = height - pad - footerReserve - gap;
  const boxTop = boxBottom - boxHeight;
  return {
    fontSize,
    lineHeight,
    padX,
    padY,
    textWidth,
    lines,
    boxHeight,
    boxTop,
    boxBottom,
  };
}

export function sceneAtTime(
  scenes: readonly StoryboardScene[],
  timeSeconds: number,
): TimelineScenePosition | null {
  if (scenes.length === 0) return null;
  const total = scenes.reduce((sum, scene) => sum + scene.durationSeconds, 0);
  const clamped = Math.min(Math.max(Number.isFinite(timeSeconds) ? timeSeconds : 0, 0), total);
  let start = 0;
  for (let index = 0; index < scenes.length; index += 1) {
    const scene = scenes[index];
    if (scene === undefined) continue;
    const end = start + scene.durationSeconds;
    if (clamped < end || index === scenes.length - 1) {
      return {
        scene,
        index,
        startSeconds: start,
        endSeconds: end,
        localSeconds: Math.min(Math.max(clamped - start, 0), scene.durationSeconds),
      };
    }
    start = end;
  }
  return null;
}

export function sceneStartForRole(
  scenes: readonly StoryboardScene[],
  role: StoryboardSceneRole,
): number | null {
  let start = 0;
  for (const scene of scenes) {
    if (scene.role === role) return start;
    start += scene.durationSeconds;
  }
  return null;
}

export function formatVideoTime(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const minutes = Math.floor(safe / 60);
  const remainder = safe % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

export function videoFormatDimensions(format: DeliveryFormat): {
  readonly width: number;
  readonly height: number;
} {
  if (format === "16:9") return { width: 640, height: 360 };
  if (format === "1:1") return { width: 480, height: 480 };
  if (format === "4:5") return { width: 400, height: 500 };
  return { width: 360, height: 640 };
}

export function videoContactSheetDimensions(format: DeliveryFormat): {
  readonly width: number;
  readonly height: number;
} {
  if (format === "16:9") return { width: 768, height: 432 };
  if (format === "1:1") return { width: 512, height: 512 };
  if (format === "4:5") return { width: 480, height: 600 };
  return { width: 432, height: 768 };
}
