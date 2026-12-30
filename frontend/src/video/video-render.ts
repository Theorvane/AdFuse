import type {
  BrandSnapshot,
  DeliveryFormat,
  StoryboardChannelCopies,
  StoryboardScene,
  StoryChannel,
} from "../../../src/studio.ts";
import {
  formatVideoTime,
  sceneAtTime,
  videoContactSheetDimensions,
  videoFormatDimensions,
} from "./video-timeline.ts";

export interface VideoRenderSnapshot {
  readonly name: string;
  readonly sourceTitle: string;
  readonly scenes: readonly StoryboardScene[];
  readonly channelCopies: StoryboardChannelCopies;
  readonly captionsEnabled: boolean;
  readonly brandSnapshot: BrandSnapshot;
}

export interface MediaRecorderSupport {
  readonly supported: boolean;
  readonly reason: string | null;
  readonly recorderMimeType: string | null;
  readonly uploadMimeType: "video/webm" | "video/mp4" | null;
  readonly extension: "webm" | "mp4" | null;
}

export interface RecordedVideo {
  readonly blob: Blob;
  readonly mimeType: "video/webm" | "video/mp4";
  readonly extension: "webm" | "mp4";
}

const SCENE_ROLE_EN = {
  hook: "HOOK",
  problem: "PROBLEM",
  demo: "DEMO",
  cta: "CTA",
} as const;

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const characters = Array.from(text.trim());
  if (characters.length === 0) return [];
  const lines: string[] = [];
  let current = "";
  for (const character of characters) {
    const candidate = `${current}${character}`;
    if (ctx.measureText(candidate).width <= maxWidth || current.length === 0) {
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
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1);
    }
    lines[maxLines - 1] = `${last}…`;
  }
  return lines;
}

export function drawTimelineFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  snapshot: VideoRenderSnapshot,
  timeSeconds: number,
  format: DeliveryFormat,
  channel: StoryChannel,
): void {
  const position = sceneAtTime(snapshot.scenes, timeSeconds);
  if (position === null) return;
  const brand = snapshot.brandSnapshot;
  const scene = position.scene;
  const copy = snapshot.channelCopies[channel];
  const pad = Math.max(18, Math.round(Math.min(width, height) * 0.075));
  const innerWidth = width - pad * 2;
  const totalDuration = snapshot.scenes.reduce((sum, item) => sum + item.durationSeconds, 0);

  ctx.save();
  ctx.fillStyle = brand.paper;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = brand.accent;
  ctx.fillRect(0, 0, width, Math.max(5, Math.round(height * 0.018)));
  ctx.fillStyle = brand.ink;
  ctx.fillRect(0, height - Math.max(4, Math.round(height * 0.012)), width, height);

  const markSize = Math.max(13, Math.round(width * 0.035));
  const markGap = Math.max(2, Math.round(markSize * 0.14));
  const square = (markSize - markGap) / 2;
  ctx.fillStyle = brand.ink;
  ctx.fillRect(pad, pad, square, square);
  ctx.fillStyle = brand.accent;
  ctx.fillRect(pad + square + markGap, pad, square, square);
  ctx.fillRect(pad, pad + square + markGap, square, square);
  ctx.fillStyle = brand.ink;
  ctx.fillRect(pad + square + markGap, pad + square + markGap, square, square);

  const headerX = pad + markSize + Math.round(pad * 0.35);
  ctx.fillStyle = brand.ink;
  ctx.textBaseline = "top";
  ctx.font = `800 ${Math.max(11, Math.round(width * 0.027))}px Inter, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif`;
  ctx.fillText(brand.name, headerX, pad + 1);
  ctx.font = `600 ${Math.max(9, Math.round(width * 0.019))}px "SFMono-Regular", Menlo, monospace`;
  ctx.fillStyle = `${brand.ink}CC`;
  ctx.fillText(
    `${String(position.index + 1).padStart(2, "0")} / ${String(snapshot.scenes.length).padStart(2, "0")} · ${SCENE_ROLE_EN[scene.role]}`,
    headerX,
    pad + Math.max(15, Math.round(width * 0.036)),
  );

  const headerRight = `${formatVideoTime(position.startSeconds)}–${formatVideoTime(position.endSeconds)}`;
  ctx.textAlign = "right";
  ctx.textBaseline = "top";
  ctx.font = `600 ${Math.max(9, Math.round(width * 0.019))}px "SFMono-Regular", Menlo, monospace`;
  ctx.fillStyle = brand.ink;
  ctx.fillText(headerRight, width - pad, pad + 2);
  ctx.textAlign = "left";

  const topBar = Math.max(72, Math.round(height * 0.16));
  const captionReserve = snapshot.captionsEnabled ? Math.round(height * 0.16) : 0;
  const footerReserve = Math.max(26, Math.round(height * 0.075));
  const bodyBottom = height - pad - captionReserve - footerReserve;

  const kickerY = topBar;
  ctx.fillStyle = brand.accent;
  ctx.fillRect(
    pad,
    kickerY,
    Math.max(28, Math.round(width * 0.06)),
    Math.max(3, Math.round(height * 0.008)),
  );
  ctx.fillStyle = brand.ink;
  ctx.font = `700 ${Math.max(10, Math.round(width * 0.021))}px "SFMono-Regular", Menlo, monospace`;
  ctx.fillText(
    `${channel.toUpperCase()} · ${format} · ${copy.title}`,
    pad,
    kickerY + Math.max(8, Math.round(height * 0.018)),
    innerWidth,
  );

  const titleStart = kickerY + Math.max(38, Math.round(height * 0.075));
  const titleSize = Math.max(19, Math.round(Math.min(width * 0.068, height * 0.105)));
  ctx.font = `800 ${titleSize}px Inter, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif`;
  ctx.fillStyle = brand.ink;
  const titleLineHeight = Math.round(titleSize * 1.12);
  const titleLines = wrapCanvasText(ctx, scene.title, innerWidth, titleSize >= 30 ? 3 : 2);
  let cursorY = titleStart;
  for (const line of titleLines) {
    ctx.fillText(line, pad, cursorY);
    cursorY += titleLineHeight;
  }

  const scriptSize = Math.max(12, Math.round(width * 0.032));
  ctx.font = `500 ${scriptSize}px Inter, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif`;
  ctx.fillStyle = brand.ink;
  cursorY += Math.round(height * 0.025);
  const availableScriptHeight = Math.max(scriptSize * 2, bodyBottom - cursorY);
  const scriptMaxLines = Math.max(
    2,
    Math.min(5, Math.floor(availableScriptHeight / (scriptSize * 1.38))),
  );
  const scriptLines = wrapCanvasText(ctx, scene.script, innerWidth, scriptMaxLines);
  for (const line of scriptLines) {
    if (cursorY + scriptSize > bodyBottom + 4) break;
    ctx.fillText(line, pad, cursorY);
    cursorY += Math.round(scriptSize * 1.38);
  }

  if (snapshot.captionsEnabled) {
    const captionTop = height - pad - footerReserve - Math.round(height * 0.13);
    const captionHeight = Math.round(height * 0.115);
    ctx.fillStyle = brand.ink;
    ctx.fillRect(pad, captionTop, innerWidth, Math.max(captionHeight, 24));
    ctx.fillStyle = brand.accent;
    ctx.fillRect(
      pad,
      captionTop,
      Math.max(4, Math.round(width * 0.012)),
      Math.max(captionHeight, 24),
    );
    ctx.fillStyle = brand.paper;
    const captionSize = Math.max(11, Math.round(width * 0.027));
    ctx.font = `700 ${captionSize}px Inter, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif`;
    const captionLines = wrapCanvasText(
      ctx,
      scene.caption,
      innerWidth - Math.max(16, Math.round(width * 0.045)),
      2,
    );
    let captionY = captionTop + Math.max(8, Math.round(captionHeight * 0.18));
    for (const line of captionLines) {
      ctx.fillText(line, pad + Math.max(12, Math.round(width * 0.03)), captionY);
      captionY += Math.round(captionSize * 1.32);
    }
  }

  const footerY = height - pad - Math.max(10, Math.round(height * 0.03));
  ctx.fillStyle = brand.ink;
  ctx.font = `600 ${Math.max(9, Math.round(width * 0.019))}px "SFMono-Regular", Menlo, monospace`;
  ctx.textBaseline = "bottom";
  ctx.fillText(copy.caption, pad, footerY, innerWidth * 0.7);
  ctx.textAlign = "right";
  ctx.fillText(
    `${formatVideoTime(timeSeconds)} / ${formatVideoTime(totalDuration)}`,
    width - pad,
    footerY,
  );
  ctx.textAlign = "left";
  ctx.restore();
}

export function detectMediaRecorderSupport(): MediaRecorderSupport {
  if (typeof MediaRecorder === "undefined") {
    return {
      supported: false,
      reason: "이 브라우저에는 MediaRecorder API가 없습니다.",
      recorderMimeType: null,
      uploadMimeType: null,
      extension: null,
    };
  }
  const probeCanvas = document.createElement("canvas");
  if (typeof probeCanvas.captureStream !== "function") {
    return {
      supported: false,
      reason: "이 브라우저는 canvas.captureStream을 지원하지 않습니다.",
      recorderMimeType: null,
      uploadMimeType: null,
      extension: null,
    };
  }
  const candidates: readonly {
    readonly recorderMimeType: string;
    readonly uploadMimeType: "video/webm" | "video/mp4";
    readonly extension: "webm" | "mp4";
  }[] = [
    { recorderMimeType: "video/webm;codecs=vp9", uploadMimeType: "video/webm", extension: "webm" },
    { recorderMimeType: "video/webm;codecs=vp8", uploadMimeType: "video/webm", extension: "webm" },
    { recorderMimeType: "video/webm", uploadMimeType: "video/webm", extension: "webm" },
    { recorderMimeType: "video/mp4", uploadMimeType: "video/mp4", extension: "mp4" },
  ];
  for (const candidate of candidates) {
    if (MediaRecorder.isTypeSupported(candidate.recorderMimeType)) {
      return {
        supported: true,
        reason: null,
        recorderMimeType: candidate.recorderMimeType,
        uploadMimeType: candidate.uploadMimeType,
        extension: candidate.extension,
      };
    }
  }
  return {
    supported: false,
    reason: "지원되는 MediaRecorder MIME 형식을 찾지 못했습니다.",
    recorderMimeType: null,
    uploadMimeType: null,
    extension: null,
  };
}

export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob === null) {
        reject(new Error("캔버스 프레임을 PNG로 변환하지 못했습니다."));
        return;
      }
      resolve(blob);
    }, "image/png");
  });
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") {
        reject(new Error("아티팩트 바이트를 읽지 못했습니다."));
        return;
      }
      const comma = reader.result.indexOf(",");
      if (comma < 0) {
        reject(new Error("아티팩트 바이트를 읽지 못했습니다."));
        return;
      }
      resolve(reader.result.slice(comma + 1));
    };
    reader.onerror = () => reject(new Error("아티팩트 바이트를 읽지 못했습니다."));
    reader.readAsDataURL(blob);
  });
}

export async function renderFallbackContactSheet(
  snapshot: VideoRenderSnapshot,
  format: DeliveryFormat,
  channel: StoryChannel,
): Promise<Blob> {
  const sheet = videoContactSheetDimensions(format);
  const frame = videoFormatDimensions(format);
  const canvas = document.createElement("canvas");
  canvas.width = sheet.width;
  canvas.height = sheet.height;
  const ctx = canvas.getContext("2d");
  if (ctx === null) throw new Error("2D 캔버스 컨텍스트를 만들 수 없습니다.");
  const brand = snapshot.brandSnapshot;
  ctx.fillStyle = brand.paper;
  ctx.fillRect(0, 0, sheet.width, sheet.height);
  const gap = 6;
  const cellWidth = Math.floor((sheet.width - gap * 3) / 2);
  const cellHeight = Math.floor((sheet.height - gap * 3) / 2);
  const scale = Math.min(cellWidth / frame.width, cellHeight / frame.height);
  const drawWidth = frame.width * scale;
  const drawHeight = frame.height * scale;
  let startSeconds = 0;
  for (const [index, scene] of snapshot.scenes.entries()) {
    const column = index % 2;
    const row = Math.floor(index / 2);
    const cellX = gap + column * (cellWidth + gap);
    const cellY = gap + row * (cellHeight + gap);
    ctx.save();
    ctx.beginPath();
    ctx.rect(cellX, cellY, cellWidth, cellHeight);
    ctx.clip();
    ctx.fillStyle = brand.ink;
    ctx.fillRect(cellX, cellY, cellWidth, cellHeight);
    ctx.translate(cellX + (cellWidth - drawWidth) / 2, cellY + (cellHeight - drawHeight) / 2);
    ctx.scale(scale, scale);
    drawTimelineFrame(
      ctx,
      frame.width,
      frame.height,
      snapshot,
      startSeconds + scene.durationSeconds / 2,
      format,
      channel,
    );
    ctx.restore();
    startSeconds += scene.durationSeconds;
  }
  return canvasToPngBlob(canvas);
}

export async function recordTimelineVideo(
  snapshot: VideoRenderSnapshot,
  format: DeliveryFormat,
  channel: StoryChannel,
): Promise<RecordedVideo> {
  const support = detectMediaRecorderSupport();
  if (
    !support.supported ||
    support.recorderMimeType === null ||
    support.uploadMimeType === null ||
    support.extension === null
  ) {
    throw new Error(support.reason ?? "MediaRecorder를 사용할 수 없습니다.");
  }
  const dimensions = videoFormatDimensions(format);
  const canvas = document.createElement("canvas");
  canvas.width = dimensions.width;
  canvas.height = dimensions.height;
  const ctx = canvas.getContext("2d");
  if (ctx === null) throw new Error("2D 캔버스 컨텍스트를 만들 수 없습니다.");
  const totalDuration = snapshot.scenes.reduce((sum, scene) => sum + scene.durationSeconds, 0);
  drawTimelineFrame(ctx, dimensions.width, dimensions.height, snapshot, 0, format, channel);
  const stream = canvas.captureStream(24);
  const recorder = new MediaRecorder(stream, {
    mimeType: support.recorderMimeType,
    videoBitsPerSecond: 450_000,
  });
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };
  const uploadMimeType = support.uploadMimeType;
  const extension = support.extension;
  return await new Promise<RecordedVideo>((resolve, reject) => {
    let animationFrame = 0;
    let failed = false;
    const cleanup = () => {
      cancelAnimationFrame(animationFrame);
      for (const track of stream.getTracks()) track.stop();
    };
    recorder.onerror = () => {
      failed = true;
      cleanup();
      reject(new Error("MediaRecorder 내보내기 중 오류가 발생했습니다."));
    };
    recorder.onstop = () => {
      cleanup();
      const blob = new Blob(chunks, { type: uploadMimeType });
      if (blob.size === 0) {
        reject(new Error("영상 아티팩트가 비어 있습니다."));
        return;
      }
      resolve({ blob, mimeType: uploadMimeType, extension });
    };
    const startedAt = performance.now();
    const drawFrame = (now: number) => {
      if (failed) return;
      const elapsed = Math.min((now - startedAt) / 1000, totalDuration);
      drawTimelineFrame(
        ctx,
        dimensions.width,
        dimensions.height,
        snapshot,
        elapsed,
        format,
        channel,
      );
      if (elapsed >= totalDuration) {
        if (recorder.state !== "inactive") {
          recorder.stop();
        } else {
          cleanup();
          reject(new Error("MediaRecorder가 녹화를 시작하지 못했습니다."));
        }
        return;
      }
      animationFrame = requestAnimationFrame(drawFrame);
    };
    try {
      recorder.start();
      animationFrame = requestAnimationFrame(drawFrame);
    } catch {
      cleanup();
      reject(new Error("MediaRecorder를 시작하지 못했습니다."));
    }
  });
}
