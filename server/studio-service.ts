import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { validateSourceInput } from "../src/index.ts";
import {
  isWorkspaceId,
  type Source,
  type SourceInput,
  type SourceProvenance,
} from "../src/studio.ts";
import { insertStudioSource, listStudioSources, updateStudioSource } from "./database.ts";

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

export interface StudioService {
  listSources(workspaceId: string): ListSourcesResult;
  saveSource(workspaceId: string, payload: unknown): SaveSourceResult;
}

function invalid(message: string, issues?: readonly string[]): SaveSourceResult {
  return issues === undefined
    ? { ok: false, code: "invalid", message }
    : { ok: false, code: "invalid", message, issues };
}

function explicitSampleContent(input: SourceInput): string {
  const subject = input.title ?? input.url ?? `${input.kind} source`;
  return [
    `Explicit sample for ${input.kind}: ${subject}.`,
    "Stored locally as inert sample text from an explicit sample; no page or document was fetched.",
    "Edit these facts before reuse.",
  ].join("\n");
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
  };
}
