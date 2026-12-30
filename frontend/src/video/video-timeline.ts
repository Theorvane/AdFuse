import type { DeliveryFormat, StoryboardScene, StoryboardSceneRole } from "../../../src/studio.ts";

export interface TimelineScenePosition {
  readonly scene: StoryboardScene;
  readonly index: number;
  readonly startSeconds: number;
  readonly endSeconds: number;
  readonly localSeconds: number;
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
