import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { validateSourceInput } from "../src/index.ts";
import {
  BRAND_TONES,
  type BrandKit,
  type BrandKitInput,
  type BrandTone,
  brandPresetFor,
  DELIVERY_FORMATS,
  type DeliveryFormat,
  isBrandTone,
  isDeliveryFormat,
  isHexColor,
  isMediaAssetKind,
  isScheduleSlotMinutes,
  isWorkspaceId,
  MEDIA_ASSET_KINDS,
  type MediaAsset,
  type MediaAssetKind,
  type Source,
  type SourceInput,
  type SourceProvenance,
  type WorkspaceSettings,
  type WorkspaceSettingsInput,
} from "../src/studio.ts";
import {
  getStudioBrandKit,
  getStudioWorkspaceSettings,
  insertStudioSource,
  listStudioSources,
  resetStudioWorkspaceConfig,
  updateStudioBrandKit,
  updateStudioSource,
  updateStudioWorkspaceSettings,
} from "./database.ts";

export type ListSourcesResult =
  | { readonly ok: true; readonly sources: Source[] }
  | { readonly ok: false; readonly code: "invalid"; readonly message: string };

export type SaveSourceResult =
  | { readonly ok: true; readonly source: Source; readonly created: boolean }
  | {
      readonly ok: false;
      readonly code: "invalid" | "conflict";
      readonly message: string;
      readonly issues?: readonly string[];
    };

export interface ServiceFailure {
  readonly ok: false;
  readonly code: "invalid" | "conflict";
  readonly message: string;
  readonly issues?: readonly string[];
}

export type BrandKitServiceResult =
  { readonly ok: true; readonly brandKit: BrandKit } | ServiceFailure;

export type WorkspaceSettingsServiceResult =
  { readonly ok: true; readonly settings: WorkspaceSettings } | ServiceFailure;

export type ResetWorkspaceConfigServiceResult =
  | { readonly ok: true; readonly brandKit: BrandKit; readonly settings: WorkspaceSettings }
  | ServiceFailure;

export interface StudioService {
  listSources(workspaceId: string): ListSourcesResult;
  saveSource(workspaceId: string, payload: unknown): SaveSourceResult;
  getBrandKit(workspaceId: string): BrandKitServiceResult;
  saveBrandKit(workspaceId: string, payload: unknown): BrandKitServiceResult;
  getSettings(workspaceId: string): WorkspaceSettingsServiceResult;
  saveSettings(workspaceId: string, payload: unknown): WorkspaceSettingsServiceResult;
  resetWorkspaceConfig(workspaceId: string, payload: unknown): ResetWorkspaceConfigServiceResult;
}

function invalid(message: string, issues?: readonly string[]): ServiceFailure {
  return issues === undefined
    ? { ok: false, code: "invalid", message }
    : { ok: false, code: "invalid", message, issues };
}

function conflict(message: string): ServiceFailure {
  return { ok: false, code: "conflict", message };
}

function explicitSampleContent(input: SourceInput): string {
  const subject = input.title ?? input.url ?? `${input.kind} source`;
  return [
    `Explicit sample for ${input.kind}: ${subject}.`,
    "Stored locally as inert sample text from an explicit sample; no page or document was fetched.",
    "Edit these facts before reuse.",
  ].join("\n");
}

function validateBrandKitInput(
  input: unknown,
):
  | { readonly ok: true; readonly value: BrandKitInput }
  | { readonly ok: false; readonly issues: readonly string[] } {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, issues: ["brand kit input must be an object"] };
  }
  const record = input as Record<string, unknown>;
  const issues: string[] = [];

  let name = "";
  if (typeof record.name !== "string") {
    issues.push("name must be a string");
  } else {
    const trimmed = record.name.trim();
    if (trimmed.length === 0) issues.push("name must not be empty");
    else if (trimmed.length > 24) issues.push("name must be at most 24 characters");
    else if (
      Array.from(trimmed).some((character) => {
        const code = character.charCodeAt(0);
        return code < 32 || code === 127;
      })
    )
      issues.push("name must not contain control characters");
    else name = trimmed;
  }

  const colors: { accent: string; ink: string; paper: string } = { accent: "", ink: "", paper: "" };
  for (const colorKey of ["accent", "ink", "paper"] as const) {
    const raw = record[colorKey];
    if (typeof raw !== "string") {
      issues.push(`${colorKey} must be a string`);
      continue;
    }
    const trimmed = raw.trim();
    if (!isHexColor(trimmed)) {
      issues.push(`${colorKey} must be a 6-digit hex color like #RRGGBB`);
      continue;
    }
    colors[colorKey] = trimmed.toUpperCase();
  }

  let tone: BrandTone = BRAND_TONES[0];
  if (!isBrandTone(record.tone)) {
    issues.push(`tone must be one of: ${BRAND_TONES.join(", ")}`);
  } else {
    tone = record.tone;
  }

  const mediaAssets: MediaAsset[] = [];
  if (!Array.isArray(record.mediaAssets)) {
    issues.push("mediaAssets must be an array");
  } else {
    if (record.mediaAssets.length > 8) {
      issues.push("mediaAssets must contain at most 8 items");
    }
    const seenFilenames = new Set<string>();
    for (let index = 0; index < record.mediaAssets.length; index += 1) {
      const rawAsset = record.mediaAssets[index];
      if (typeof rawAsset !== "object" || rawAsset === null || Array.isArray(rawAsset)) {
        issues.push(`mediaAssets[${index}] must be an object`);
        continue;
      }
      const asset = rawAsset as Record<string, unknown>;
      let kind: MediaAssetKind | null = null;
      if (!isMediaAssetKind(asset.kind)) {
        issues.push(`mediaAssets[${index}].kind must be one of: ${MEDIA_ASSET_KINDS.join(", ")}`);
      } else {
        kind = asset.kind;
      }

      let label = "";
      if (typeof asset.label !== "string") {
        issues.push(`mediaAssets[${index}].label must be a string`);
      } else {
        const trimmed = asset.label.trim();
        if (trimmed.length === 0) issues.push(`mediaAssets[${index}].label must not be empty`);
        else if (trimmed.length > 60)
          issues.push(`mediaAssets[${index}].label must be at most 60 characters`);
        else if (
          Array.from(trimmed).some((character) => {
            const code = character.charCodeAt(0);
            return code < 32 || code === 127;
          })
        )
          issues.push(`mediaAssets[${index}].label must not contain control characters`);
        else label = trimmed;
      }

      let filename = "";
      if (typeof asset.filename !== "string") {
        issues.push(`mediaAssets[${index}].filename must be a string`);
      } else {
        const trimmed = asset.filename.trim();
        if (trimmed.length === 0) issues.push(`mediaAssets[${index}].filename must not be empty`);
        else if (trimmed.length > 120)
          issues.push(`mediaAssets[${index}].filename must be at most 120 characters`);
        else if (
          Array.from(trimmed).some((character) => {
            const code = character.charCodeAt(0);
            return code < 32 || code === 127;
          })
        )
          issues.push(`mediaAssets[${index}].filename must not contain control characters`);
        else if (
          trimmed.includes("/") ||
          trimmed.includes("\\") ||
          trimmed.includes(":") ||
          trimmed.includes("?") ||
          trimmed.includes("#")
        ) {
          issues.push(
            `mediaAssets[${index}].filename must be a safe local filename without paths or URLs`,
          );
        } else if (trimmed === "." || trimmed === ".." || trimmed.startsWith(".")) {
          issues.push(
            `mediaAssets[${index}].filename must not be a relative path or start with a dot`,
          );
        } else {
          const key = trimmed.toLowerCase();
          if (seenFilenames.has(key)) {
            issues.push(`mediaAssets[${index}].filename must be unique`);
          } else {
            seenFilenames.add(key);
            filename = trimmed;
          }
        }
      }

      if (kind !== null && label !== "" && filename !== "") {
        mediaAssets.push({ kind, label, filename });
      }
    }
  }

  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: { name, accent: colors.accent, ink: colors.ink, paper: colors.paper, tone, mediaAssets },
  };
}

function validateWorkspaceSettingsInput(
  input: unknown,
):
  | { readonly ok: true; readonly value: WorkspaceSettingsInput }
  | { readonly ok: false; readonly issues: readonly string[] } {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, issues: ["settings input must be an object"] };
  }
  const record = input as Record<string, unknown>;
  const issues: string[] = [];

  let defaultFormats: DeliveryFormat[] = [];
  if (!Array.isArray(record.defaultFormats)) {
    issues.push("defaultFormats must be an array");
  } else {
    const seenFormats = new Set<string>();
    let formatsValid = true;
    for (const rawFormat of record.defaultFormats) {
      if (!isDeliveryFormat(rawFormat)) {
        issues.push(`defaultFormats must contain only: ${DELIVERY_FORMATS.join(", ")}`);
        formatsValid = false;
        break;
      }
      if (seenFormats.has(rawFormat)) {
        issues.push("defaultFormats must not contain duplicates");
        formatsValid = false;
        break;
      }
      seenFormats.add(rawFormat);
    }
    if (formatsValid) {
      if (seenFormats.size === 0) {
        issues.push("defaultFormats must contain at least one format");
      } else {
        defaultFormats = DELIVERY_FORMATS.filter((format) => seenFormats.has(format));
      }
    }
  }

  if (record.scheduleTimezone !== "Asia/Seoul") {
    issues.push("scheduleTimezone must be Asia/Seoul");
  }

  let scheduleSlotMinutes: WorkspaceSettingsInput["scheduleSlotMinutes"] = 15;
  if (!isScheduleSlotMinutes(record.scheduleSlotMinutes)) {
    issues.push("scheduleSlotMinutes must be one of: 15, 30, 60");
  } else {
    scheduleSlotMinutes = record.scheduleSlotMinutes;
  }

  const connections: { youtube: boolean; instagram: boolean; tiktok: boolean } = {
    youtube: false,
    instagram: false,
    tiktok: false,
  };
  if (
    typeof record.connections !== "object" ||
    record.connections === null ||
    Array.isArray(record.connections)
  ) {
    issues.push("connections must be an object");
  } else {
    const rawConnections = record.connections as Record<string, unknown>;
    const parsedConnections: {
      youtube?: boolean;
      instagram?: boolean;
      tiktok?: boolean;
    } = {};
    for (const service of ["youtube", "instagram", "tiktok"] as const) {
      if (typeof rawConnections[service] !== "boolean") {
        issues.push(`connections.${service} must be a boolean`);
      } else {
        parsedConnections[service] = rawConnections[service];
      }
    }
    if (
      parsedConnections.youtube !== undefined &&
      parsedConnections.instagram !== undefined &&
      parsedConnections.tiktok !== undefined
    ) {
      connections.youtube = parsedConnections.youtube;
      connections.instagram = parsedConnections.instagram;
      connections.tiktok = parsedConnections.tiktok;
    }
  }

  let monthlyBudgetKrw = 0;
  if (
    typeof record.monthlyBudgetKrw !== "number" ||
    !Number.isInteger(record.monthlyBudgetKrw) ||
    record.monthlyBudgetKrw < 0 ||
    record.monthlyBudgetKrw > 1_000_000_000
  ) {
    issues.push("monthlyBudgetKrw must be an integer between 0 and 1000000000");
  } else {
    monthlyBudgetKrw = record.monthlyBudgetKrw;
  }

  if (record.externalHosting !== false) {
    issues.push("externalHosting must remain disabled (false)");
  }

  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: {
      defaultFormats,
      scheduleTimezone: "Asia/Seoul",
      scheduleSlotMinutes,
      connections,
      monthlyBudgetKrw,
      externalHosting: false,
    },
  };
}

export function createStudioService(db: DatabaseSync): StudioService {
  return {
    listSources(workspaceId) {
      if (!isWorkspaceId(workspaceId)) {
        return { ok: false, code: "invalid", message: "Unknown workspace." };
      }
      return { ok: true, sources: listStudioSources(db, workspaceId) };
    },

    saveSource(workspaceId, payload) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
        return invalid("Request body must be a JSON object.");
      }

      const record = payload as Record<string, unknown>;
      const inputResult = validateSourceInput(record.input);
      if (!inputResult.ok) {
        return invalid("Source input is invalid.", inputResult.errors);
      }

      if (record.sourceId !== undefined) {
        if (
          typeof record.sourceId !== "string" ||
          record.sourceId.trim().length === 0 ||
          record.sourceId.length > 128
        ) {
          return invalid("sourceId must be a non-empty string of at most 128 characters.");
        }
      }
      if (record.expectedRevision !== undefined) {
        if (
          typeof record.expectedRevision !== "number" ||
          !Number.isInteger(record.expectedRevision) ||
          record.expectedRevision < 1
        ) {
          return invalid("expectedRevision must be a positive integer.");
        }
      }
      if (record.useSample !== undefined && typeof record.useSample !== "boolean") {
        return invalid("useSample must be a boolean.");
      }

      const sourceId = typeof record.sourceId === "string" ? record.sourceId : undefined;
      const expectedRevision =
        typeof record.expectedRevision === "number" ? record.expectedRevision : undefined;
      const useSample = record.useSample === true;

      if (sourceId === undefined && expectedRevision !== undefined) {
        return invalid("expectedRevision requires sourceId.");
      }
      if (sourceId !== undefined && expectedRevision === undefined) {
        return invalid("expectedRevision is required when editing a source.");
      }

      const input = inputResult.value;
      let content: string;
      let provenance: SourceProvenance;
      if (input.content !== undefined) {
        content = input.content;
        provenance = "pasted";
      } else if (input.url !== undefined && useSample) {
        content = explicitSampleContent(input);
        provenance = "explicit-sample";
      } else {
        return invalid("URL-only input needs pasted text or an explicit sample.", [
          "Paste facts into the content field or enable the explicit sample option.",
        ]);
      }

      const values = {
        kind: input.kind,
        url: input.url === undefined ? null : input.url,
        title: input.title === undefined ? null : input.title,
        content,
        provenance,
      };

      if (sourceId === undefined) {
        const createdAt = new Date().toISOString();
        const source: Source = {
          id: `src_${randomUUID()}`,
          workspaceId,
          ...values,
          revision: 1,
          createdAt,
          updatedAt: createdAt,
        };
        insertStudioSource(db, source);
        return { ok: true, source, created: true };
      }

      const updatedAt = new Date().toISOString();
      const source = updateStudioSource(db, {
        sourceId,
        workspaceId,
        expectedRevision: expectedRevision ?? 0,
        ...values,
        updatedAt,
      });
      if (source === null) {
        return {
          ok: false,
          code: "conflict",
          message:
            "Source was not found in this workspace or was changed by another revision. Reload and try again.",
        };
      }
      return { ok: true, source, created: false };
    },

    getBrandKit(workspaceId) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      return { ok: true, brandKit: getStudioBrandKit(db, workspaceId) };
    },

    saveBrandKit(workspaceId, payload) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
        return invalid("Request body must be a JSON object.");
      }
      const record = payload as Record<string, unknown>;
      const issues: string[] = [];
      let expectedRevision = 0;
      if (
        typeof record.expectedRevision !== "number" ||
        !Number.isInteger(record.expectedRevision) ||
        record.expectedRevision < 1
      ) {
        issues.push("expectedRevision must be a positive integer.");
      } else {
        expectedRevision = record.expectedRevision;
      }
      const inputResult = validateBrandKitInput(record.input);
      if (!inputResult.ok) {
        issues.push(...inputResult.issues);
      } else if (issues.length === 0) {
        const input = inputResult.value;
        const updated = updateStudioBrandKit(db, {
          workspaceId,
          expectedRevision,
          input,
          preset: brandPresetFor(input.accent, input.ink, input.paper, input.tone),
          updatedAt: new Date().toISOString(),
        });
        if (updated === null) {
          return conflict("Brand kit was changed by another revision. Reload and try again.");
        }
        return { ok: true, brandKit: updated };
      }
      return invalid("Brand kit input is invalid.", issues);
    },

    getSettings(workspaceId) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      return { ok: true, settings: getStudioWorkspaceSettings(db, workspaceId) };
    },

    saveSettings(workspaceId, payload) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
        return invalid("Request body must be a JSON object.");
      }
      const record = payload as Record<string, unknown>;
      const issues: string[] = [];
      let expectedRevision = 0;
      if (
        typeof record.expectedRevision !== "number" ||
        !Number.isInteger(record.expectedRevision) ||
        record.expectedRevision < 1
      ) {
        issues.push("expectedRevision must be a positive integer.");
      } else {
        expectedRevision = record.expectedRevision;
      }
      const inputResult = validateWorkspaceSettingsInput(record.input);
      if (!inputResult.ok) {
        issues.push(...inputResult.issues);
      } else if (issues.length === 0) {
        const updated = updateStudioWorkspaceSettings(db, {
          workspaceId,
          expectedRevision,
          input: inputResult.value,
          updatedAt: new Date().toISOString(),
        });
        if (updated === null) {
          return conflict("Settings were changed by another revision. Reload and try again.");
        }
        return { ok: true, settings: updated };
      }
      return invalid("Workspace settings input is invalid.", issues);
    },

    resetWorkspaceConfig(workspaceId, payload) {
      if (!isWorkspaceId(workspaceId)) return invalid("Unknown workspace.");
      if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
        return invalid("Request body must be a JSON object.");
      }
      const record = payload as Record<string, unknown>;
      const issues: string[] = [];
      let expectedBrandRevision = 0;
      let expectedSettingsRevision = 0;
      if (
        typeof record.expectedBrandRevision !== "number" ||
        !Number.isInteger(record.expectedBrandRevision) ||
        record.expectedBrandRevision < 1
      ) {
        issues.push("expectedBrandRevision must be a positive integer.");
      } else {
        expectedBrandRevision = record.expectedBrandRevision;
      }
      if (
        typeof record.expectedSettingsRevision !== "number" ||
        !Number.isInteger(record.expectedSettingsRevision) ||
        record.expectedSettingsRevision < 1
      ) {
        issues.push("expectedSettingsRevision must be a positive integer.");
      } else {
        expectedSettingsRevision = record.expectedSettingsRevision;
      }
      if (issues.length > 0) return invalid("Reset request is invalid.", issues);

      const reset = resetStudioWorkspaceConfig(db, {
        workspaceId,
        expectedBrandRevision,
        expectedSettingsRevision,
        updatedAt: new Date().toISOString(),
      });
      if (reset === null) {
        return conflict(
          "Brand kit or settings was changed by another revision. Reload and try again.",
        );
      }
      return { ok: true, brandKit: reset.brandKit, settings: reset.settings };
    },
  };
}
