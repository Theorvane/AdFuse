/**
 * Core domain types for AdFuse.
 *
 * A promo job turns one source input (webpage, app, or product manual) into
 * promotional video assets that are approved and published to one or more
 * channel targets.
 */

export const SOURCE_KINDS = ["webpage", "app", "manual"] as const;

export type SourceKind = (typeof SOURCE_KINDS)[number];

export const CHANNEL_KINDS = ["youtube", "instagram_reels", "tiktok_inbox"] as const;

export type ChannelKind = (typeof CHANNEL_KINDS)[number];

export const APPROVAL_STATES = ["draft", "pending", "approved", "rejected", "revoked"] as const;

export type ApprovalState = (typeof APPROVAL_STATES)[number];

export const PROMO_JOB_STATUSES = [
  "queued",
  "scripting",
  "rendering",
  "review",
  "ready",
  "failed",
] as const;

export type PromoJobStatus = (typeof PROMO_JOB_STATUSES)[number];

export const PUBLISH_RECEIPT_STATUSES = [
  "pending",
  "uploaded",
  "published",
  "draft_inbox",
  "failed",
  "unknown",
] as const;

export type PublishReceiptStatus = (typeof PUBLISH_RECEIPT_STATUSES)[number];

export interface SourceInput {
  kind: SourceKind;
  url?: string;
  title?: string;
  content?: string;
}

export interface ChannelTarget {
  id: string;
  channel: ChannelKind;
  approval: ApprovalState;
  scheduledAt?: string;
  accountRef?: string;
}

export interface PromoJob {
  id: string;
  source: SourceInput;
  title: string;
  status: PromoJobStatus;
  targets: readonly ChannelTarget[];
  createdAt: string;
  renderedVideoPath?: string;
}

export interface PublishReceipt {
  id: string;
  jobId: string;
  targetId: string;
  channel: ChannelKind;
  status: PublishReceiptStatus;
  attemptedAt: string;
  remoteId?: string;
  remoteUrl?: string;
  error?: string;
}

export type SourceInputValidation =
  { ok: true; value: SourceInput } | { ok: false; errors: readonly string[] };

const MAX_URL_LENGTH = 2048;
const MAX_TITLE_LENGTH = 200;
const MAX_CONTENT_LENGTH = 200_000;

function isSourceKind(value: unknown): value is SourceKind {
  return typeof value === "string" && (SOURCE_KINDS as readonly string[]).includes(value);
}

function parseHttpUrl(raw: string): URL | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    if (parsed.hostname.length === 0) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Validate and normalize untrusted source input.
 *
 * Rules:
 * - `kind` must be `webpage`, `app`, or `manual`.
 * - At least one of `url` or `content` is required.
 * - `url`, when present, must be an http(s) URL without embedded credentials.
 * - `title`, `url`, and `content` are trimmed; empty optional values are rejected.
 * - Unknown fields are dropped so they cannot leak into the domain model.
 */
export function validateSourceInput(input: unknown): SourceInputValidation {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, errors: ["source input must be an object"] };
  }

  const record = input as Record<string, unknown>;
  const errors: string[] = [];
  const kind = isSourceKind(record.kind) ? record.kind : undefined;

  if (record.kind === undefined) {
    errors.push(`kind is required and must be one of: ${SOURCE_KINDS.join(", ")}`);
  } else if (kind === undefined) {
    errors.push(`kind must be one of: ${SOURCE_KINDS.join(", ")}`);
  }

  let url: string | undefined;
  if (record.url !== undefined) {
    if (typeof record.url !== "string") {
      errors.push("url must be a string");
    } else {
      const trimmed = record.url.trim();
      if (trimmed.length === 0) {
        errors.push("url must not be empty");
      } else if (trimmed.length > MAX_URL_LENGTH) {
        errors.push(`url must be at most ${MAX_URL_LENGTH} characters`);
      } else {
        const parsed = parseHttpUrl(trimmed);
        if (parsed === null) {
          errors.push("url must be a valid http(s) URL");
        } else if (parsed.username.length > 0 || parsed.password.length > 0) {
          errors.push("url must not contain embedded credentials");
        } else {
          url = trimmed;
        }
      }
    }
  }

  let title: string | undefined;
  if (record.title !== undefined) {
    if (typeof record.title !== "string") {
      errors.push("title must be a string");
    } else {
      const trimmed = record.title.trim();
      if (trimmed.length === 0) {
        errors.push("title must not be empty");
      } else if (trimmed.length > MAX_TITLE_LENGTH) {
        errors.push(`title must be at most ${MAX_TITLE_LENGTH} characters`);
      } else {
        title = trimmed;
      }
    }
  }

  let content: string | undefined;
  if (record.content !== undefined) {
    if (typeof record.content !== "string") {
      errors.push("content must be a string");
    } else {
      const trimmed = record.content.trim();
      if (trimmed.length === 0) {
        errors.push("content must not be empty");
      } else if (trimmed.length > MAX_CONTENT_LENGTH) {
        errors.push(`content must be at most ${MAX_CONTENT_LENGTH} characters`);
      } else {
        content = trimmed;
      }
    }
  }

  if (record.url === undefined && record.content === undefined) {
    errors.push("either url or content is required");
  }

  if (errors.length > 0 || kind === undefined) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      kind,
      ...(url === undefined ? {} : { url }),
      ...(title === undefined ? {} : { title }),
      ...(content === undefined ? {} : { content }),
    },
  };
}
