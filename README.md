# AdFuse

[![CI](https://github.com/Theorvane/AdFuse/actions/workflows/ci.yml/badge.svg?branch=dev)](https://github.com/Theorvane/AdFuse/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)

AdFuse turns a brand webpage, software app, or product manual into polished promotional and commercial videos, then distributes those videos across channels such as YouTube, Instagram Reels, and TikTok inbox drafts.

## Product flow

```text
Input (webpage / app / manual)
  -> Promo video (script + creative + render)
  -> Review and approval gate
  -> Multi-channel publish (YouTube, Instagram Reels, TikTok inbox, ...)
```

1. **Input:** Drop in a brand webpage, an app listing, or a product manual.
2. **Promo video:** Generate a script, creative direction, and polished video assets.
3. **Review:** Approve the exact content, targets, and schedule before anything is published.
4. **Publish:** Send approved output to connected channels with a local ledger and safe retries.

## Studio shell, local sources, brand settings, composer, local video, cost approval ledger, target review, and offline queue/analytics (Phase 1–8)

`frontend/` contains the local-first React 19 + Vite 8 + TypeScript Studio renderer built on the exact public `@theorvane/design-system` v2.5.0 tarball and its accessible Radix-based controls. The shell provides:

- A flat Postiz-style left rail with workspace switching between isolated `Theorvane Growth` and `Theorvane Launch` workspaces, five destinations (캘린더, 제작 with 소스/스토리보드/비디오/비용 steps, 브랜드, 분석, 설정), account email/role with logout in the rail footer, a theme toggle in the top bar, a new-campaign action inside the workspace menu, and a persisted light/dark theme with system preference as the initial default.
- Self-hosted local accounts gate the studio: first-run registration creates an admin, passwords are stored as salted scrypt hashes, sessions use HttpOnly SameSite=Lax cookies, every workspace API (sources, brand, settings, drafts, composer, video, cost, targets, queue, analytics) requires authentication (`401 unauthorized`), and admins can toggle new signups (`403 forbidden` when disabled).
- Launch calendar week (Monday-start) and month grids with today/previous/next navigation, saved targets and SQLite-backed simulation queue/attempts/receipts replacing fixture jobs/events, channel/platform filters, target form validation with visible KST timezone and inline errors, and status-filtered target review counts.
- A functional Sources library backed by the local SQLite service: loading, empty, unavailable/error, validation, and conflict states; workspace-isolated lists; create and edit flows with revisioned saves and stale-revision conflict handling; pasted facts with provenance and editable corrections; URL references stored as inert text without fetching; URL-only input requires pasted text or an explicit sample.
- Functional Media / Brand Kit and Settings routes backed by workspace-scoped SQLite: workspace brand presets/custom hex palettes with live preview and WCAG contrast feedback, safe inert local media reference metadata, default output formats, KST schedule slot, mock channel connection toggles, KRW budget, deterministic scoped reset confirmation, and external hosting fixed OFF server-side; Settings uses 워크스페이스/계정 DS Tabs with admin signup guard and user list, plus loading, empty, validation, conflict-reload, save, and retry states with cross-remount write coordination.
- `Composer.tsx` owns the functional Composer / Storyboard UI with source-driven deterministic value propositions and four-scene hook/problem/demo/CTA storyboards, editable scene order/duration/captions, tone and per-channel YouTube/Instagram/TikTok copy, live 9:16/16:9/1:1/4:5 offline previews, revisioned saves with conflict reload, persisted brand revision snapshots with explicit reapply, and persisted composer selection state; loading, empty, error/retry, validation, and cross-remount/cross-navigation write coordination keep form values paired with their base revision, while selection-conflict reloads refresh same-revision read-only metadata such as brand snapshot staleness without replacing dirty edits.
- `frontend/src/video/VideoStudio.tsx` provides the functional Local Video Studio on the calm flat design-system v2.5 shell: RadioGroup draft/job/format/channel/scene controls, a local canvas timeline with accessible localized elapsed/total Slider value text, play/seek, persisted frame capture, MediaRecorder local video export with an explicit unsupported-browser PNG contact-sheet fallback, immutable artifact preview/download with client-side size and SHA-256 verification, and loading/empty/error/retry/validation/conflict/render/export states. Video flows reconcile pending Sources, Brand Kit, reset, and Composer draft/state writes across route navigation and video remounts, keep checked radios focusable while pending, roll rejected selections back only if focus remains on the rejected radio, and return Escape/Cancel focus to the render-job dialog trigger with nearest-edge scroll visibility.
- `frontend/src/cost/CostStudio.tsx` provides the functional Cost Approval and Budget Ledger route on the calm flat DS v2.5 shell: always-available free path link to `#/video`, job picker bound to render-job/draft/brand snapshots, deterministic itemized simulated KRW estimate (video 18,000 + speech 6,000 + keyframes 5,000 = 29,000 KRW, free path 0 KRW), explicit one-use approval AlertDialog with atomic budget reservation, one-time simulated consumption and release actions, semantic captioned native estimate/history/ledger tables and `<dl>` budget summary with a labeled native `<meter>`, simulated versus real spend, and loading/empty/error/conflict-reload/focus-restoration states with cross-remount/cross-navigation write reconciliation.
- `frontend/src/calendar/Calendar.tsx` and `frontend/src/targets/target-flow.ts` provide the functional Target Review and Scheduling route on the calm flat DS v2.5 shell: saved targets replace fixtures with channel ToggleGroup filters and week/month Tabs, DS `Field`/`Input type="date"`/`Select` of available KST slots with visible Asia/Seoul timezone and inline `aria-invalid` errors, a job/artifact-bound target draft form, semantic target cards, DS Dialog review details (`<dl>`), DS AlertDialog approve/revoke confirmation (`<dl>`), meaningful status Badges, Escape/Cancel/confirm focus return with nearest-edge scroll visibility, Tab-away focus guard, Enter/Space trigger preservation, and cross-remount/cross-navigation owner-token pending-write reconciliation that waits on other flows without deadlocks.
- `frontend/src/calendar/Calendar.tsx` and `frontend/src/queue/queue-flow.ts` wire the local publish queue/receipts: KST-due approved target claims with simulated outcome selection, bounded retry confirmations, unknown receipt reconciliation dialogs, receipt detail dialogs with `<dl>`, and ordered KST simulation event logs with status Badges, EmptyState loading/error recovery, ETag-free idempotency keys, owner-token async write reconciliation across all flows, and Enter/Space/Escape/Cancel/confirm focus restoration with scroll visibility and Tab-away guard.
- `frontend/src/analytics/Analytics.tsx` replaces the placeholder with DS v2.5.0 local analytics: EmptyState when no local receipts exist, multiple ToggleGroup series/channel filters, live text summary and `<dl>` explicitly labeling receipt-creation-day vs event-occurrence-day semantics, decorative KST receipt-day bars, an accessible sortable `<table>` with DS Buttons inside `<th>` and `aria-sort`, Expandable Accordion receipt/retry details, receipt detail Dialog, unknown reconciliation Dialog, and failed retry AlertDialog with `<dl>` focus restoration and keyboard coverage.
- localStorage persistence only for the theme override; sources, brand kits, workspace settings, storyboard drafts, composer state, video studio state, render jobs, content-addressed video artifact bytes/hashes, cost estimates, one-use approvals, immutable budget ledger entries, review targets, scheduling approval/revocation records, simulated publish attempts, idempotent receipts, and publish events persist in the local SQLite database.

The renderer uses `html[data-theme="theorvane"]` with `data-theme-mode="light|dark"`, relative asset output by default, and hash navigation (`#/calendar`, `#/composer`, `#/video`, `#/cost`, `#/sources`, ...). `VITE_ASSET_BASE` overrides the Vite asset base (default `./`). `VITE_API_BASE` defaults to `./api/` and is normalized against `document.baseURI`, so a build served at `/studio/` calls `/studio/api/` by default (the local server accepts both `/api/` and `/studio/api/`). `VITE_API_PROXY_TARGET` is optional and only installed for an explicit loopback target such as `http://127.0.0.1:4317`; non-loopback, credentialed, or malformed targets throw before any dev/preview proxy is installed.

### Local Studio service (Phase 2–8)

`server/` owns the loopback-only Node HTTP service and `node:sqlite` database. It binds only `127.0.0.1`, serves the built frontend from `frontend/dist` at `/` and `/studio/` for same-origin production use, and exposes workspace-scoped operations at:

- `GET /api/auth/status`, `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET`/`POST /api/admin/settings` (admin-only)
- `GET`/`POST /api/workspaces/:workspaceId/sources`
- `GET`/`POST /api/workspaces/:workspaceId/brand`
- `GET`/`POST /api/workspaces/:workspaceId/settings`
- `POST /api/workspaces/:workspaceId/reset`
- `GET`/`POST /api/workspaces/:workspaceId/drafts`
- `GET`/`POST /api/workspaces/:workspaceId/composer`
- `GET`/`POST /api/workspaces/:workspaceId/video`
- `POST /api/workspaces/:workspaceId/video/jobs`
- `POST /api/workspaces/:workspaceId/video/artifacts`
- `GET /api/workspaces/:workspaceId/video/artifacts/:artifactId/content`
- `GET /api/workspaces/:workspaceId/cost`
- `POST /api/workspaces/:workspaceId/cost/estimates`
- `POST /api/workspaces/:workspaceId/cost/approvals`
- `POST /api/workspaces/:workspaceId/cost/consumptions`
- `POST /api/workspaces/:workspaceId/cost/releases`
- `GET`/`POST /api/workspaces/:workspaceId/targets`
- `POST /api/workspaces/:workspaceId/targets/approvals`
- `POST /api/workspaces/:workspaceId/targets/revocations`
- `GET /api/workspaces/:workspaceId/queue`
- `POST /api/workspaces/:workspaceId/queue/claims`
- `POST /api/workspaces/:workspaceId/queue/retries`
- `POST /api/workspaces/:workspaceId/queue/reconciliations`
- `GET /api/workspaces/:workspaceId/analytics`

(also mounted under `/studio/api/...` for subpath builds).

- Migrations in `server/database.ts` run atomically with `schema_migrations` tracking; the deterministic Growth demo sources are seeded once by migration `002_seed_demo_sources_once`, so restarts preserve edits and never duplicate demo data. Launch starts empty to demonstrate workspace isolation and the empty state.
- Every write validates the body shape and `SourceInput` server-side with the existing `validateSourceInput`; URLs are stored as references without any outbound fetch; pasted content is provenance-marked and editable; URL-only writes return `400` asking for pasted text or `useSample: true` explicit sample content; edits require `sourceId` and `expectedRevision`, and a stale revision or a source id absent from the target workspace returns `409 conflict`.
- Migration `003_studio_brand_settings_schema` adds workspace-scoped `brand_kits` and `workspace_settings` rows with deterministic Growth (Theorvane/Signal Pink) and Launch (Mono) defaults while preserving existing Phase 2 source tables/data. Brand saves validate name (`<= 24` chars), `#RRGGBB` accent/ink/paper, tone allowlist, and safe inert media metadata (kind, label, local filename without paths/URLs/control chars, unique filenames, max 8) and recompute preset (`theorvane`/`mono`/`custom`) with optimistic revision checks. Settings saves validate non-empty unique default formats (`9:16`, `16:9`, `1:1`, `4:5`), fixed `Asia/Seoul` timezone, slot minutes (`15`/`30`/`60`), mock connection booleans, integer KRW budget (`0..1,000,000,000`), and reject anything except `externalHosting: false`. A stale revision for the target workspace returns `409 conflict`; revisions are local to each workspace. Scoped reset restores only the confirmed workspace's brand and settings defaults, increments revisions, preserves sources, drafts, composer state, and other workspaces, and rolls back atomically when a brand or settings revision is stale for that workspace.
- Migration `004_storyboard_composer_schema` adds workspace-scoped `storyboard_drafts`, `storyboard_scenes`, and `composer_states` rows with deterministic per-workspace composer defaults while preserving Phases 2–3 data. Draft creation from a target-workspace source generates deterministic value propositions, four scenes (hook/problem/demo/CTA), durations, captions, per-channel copies, and a frozen brand revision snapshot. Draft saves validate name (`<= 60`), tone, exactly four unique-role scenes in editable order, duration (`1..30` sec), bounded title/script/caption text measured in UTF-16 units, per-channel YouTube/Instagram/TikTok titles/captions, and `captionsEnabled`, with optimistic revision checks; generated template fields are validated before insert and legacy out-of-range stored text is normalized on read so one legacy row cannot break a workspace list. Brand changes never auto-update existing drafts: they surface a stale snapshot state and require explicit `reapplyBrand: true` to snapshot the current target-workspace brand while preserving scenes/copy. Composer state validates `activeDraftId` in the target workspace plus preview format/channel/scene selection with optimistic revision checks. All values are inert local data with no paid generation, rendering, or external requests.
- Migration `005_local_video_studio_schema` adds workspace-scoped `video_studio_states`, `video_render_jobs`, `video_artifacts`, and content-addressed `video_artifact_blobs` with deterministic per-workspace defaults while preserving Phases 2–4 data. Migration `006_cost_approval_ledger_schema` adds workspace-scoped `cost_estimates`, one-use `cost_approvals`, and immutable `budget_ledger_entries` while preserving Phases 2–5 tables/data; both workspaces start with empty cost history and available budget equal to their saved monthly KRW budget, and restarts preserve revisions, approvals, and ledger rows. Render job creation validates draft revision and frozen brand snapshot revision with optimistic conflicts, snapshots four scenes/channel copy/captions and brand snapshot, and atomically selects the job in video studio state. Video studio state saves validate active draft/job ownership in the target workspace and optimistic revisions. Artifact uploads require `expectedJobRevision`, strict kind/MIME/extension consistency, safe local filenames without paths/URLs, strict base64, PNG/WebM/MP4 byte signatures, and a raw 4 MiB byte cap; bytes are content-addressed per workspace with server-computed SHA-256/size, content reads are confined to valid workspace-scoped artifact ids (never arbitrary filesystem paths), and artifact responses use allowlisted MIME types, inline safe filenames, `no-store`, and `nosniff`. Video artifact upload JSON bodies use a dedicated 8 MiB transport cap while other JSON writes stay capped at 1 MiB. No paid generation, external fetch, hosting, or publishing exists in these flows.
- Migration `009_auth_accounts_schema` adds local self-hosted account tables `users`, `auth_sessions`, and `auth_settings` after Phase 7 (`007_target_review_scheduling_schema`) and Phase 8 (`008_publish_queue_receipts_analytics_schema`): the first registered account becomes admin, passwords are salted scrypt hashes never returned to clients, sessions use HttpOnly SameSite=Lax cookies, and all `/api/workspaces/*` endpoints including Video Studio, artifact content, Cost Studio, Targets, Queue, and Analytics require a valid session (`401 unauthorized` otherwise); the migration is idempotent for legacy local DBs. Admins manage `allow_signup` through `/api/admin/settings`; turning signup off makes registration return `403 forbidden` and hides the signup tab on the login screen. Workspace access failures (`401 unauthorized` / `403 forbidden`) are surfaced separately from service outages across flows with manual retry guidance and no automatic mutation replay.
- Phase 6 cost approval and ledger semantics: each estimate binds to the exact render job id/revision, draft id/revision, brand revision, and SHA-256 of the canonical job snapshot; the deterministic itemized mock estimate has three simulated-only line items totaling 29,000 KRW with `freePathKrw: 0` and a 15-minute TTL. Approvals require `executionMode: "simulated"`, matching `confirmedTotalKrw`, and a fresh pending estimate revision; in one SQLite transaction the service checks available budget (`monthlyBudget - spent - reserved`), marks the estimate approved, creates one `reserved` approval, and appends an immutable `reserve` ledger row. Consumption requires `executionMode: "simulated"` and consumes a reserved approval exactly once (`consume` row); release with `declined`/`released` returns the reservation (`release` row). Duplicate approvals/consumptions/releases, stale revisions, budget exhaustion, expired estimates, and changed snapshot bindings return `409 conflict` without partial writes; request-time sweeps atomically expire or invalidate active estimates and release reservations when TTL passes or draft/brand/job revisions change. Budget summaries scope spent from `consume` rows and reserved from `reserve - release - consume` strictly to the current KST month (`Asia/Seoul` boundary, exposing the `month` key), attribute each approval lifecycle to its reserve month so December spend/reservations never block the January monthly budget, compute available as `max(0, monthlyBudget - spent - reserved)`, and split simulated versus real spend (all API writes are simulated-only; no real paid calls, uploads, secrets, or external hosting exist). Approval consumption validates the exact approval/estimate ids, reserve ledger row integrity/fields, snapshot binding, revision, unused/unexpired state, and current job/draft/brand rows atomically inside the SQLite transaction, and enforces the current KST month cap (`spent + active reserves + prior-month consume amount <= monthlyBudgetKrw`) so consuming a prior-month reservation in a new month cannot bypass that month's budget limit or push combined monthly consumption and active reserves over the cap; concurrent edits, parallel consumes, and damaged reserve rows return `409 conflict` without double-consumption; automatic expiry and invalidation sweeps validate reserve row integrity before inserting release entries so damaged rows reject cleanly with `409 conflict` and leave the ledger unchanged. StudioClient enforces the exact 15-minute estimate TTL and matching approval lifetime in addition to aliased-id, settlement-time, and monthly-budget checks.
- Phase 7 target review and scheduling semantics: migration `007_target_review_scheduling_schema` adds workspace-scoped `review_targets` and `target_approvals` tables while preserving Phases 2–6 tables/data; targets start empty per workspace and restarts preserve revisions, approvals, and revocation history. Each target binds a render job id/revision, draft id/revision, brand revision, exact media artifact id plus SHA-256/byte size/kind/MIME/filename, format, channel, mock account handle, title/caption, and KST scheduling state (`scheduledDate`/`scheduledTime` in `Asia/Seoul` plus UTC `scheduledAt`). Creation validates the current job/draft/brand revisions, artifact ownership, format/channel match, account/copy bounds, slot alignment/future KST slot, and per-workspace/channel/slot conflict before mutating with `409 conflict`; stale draft targets from snapshot changes are auto-released (`changed`) and can be edited/rescheduled with the current job revision to a future KST slot, released without an approval, or replaced in their slot, with Calendar slot availability matching the same rule. Approval requires `confirmedBindingSha256` equal to the exact snapshot binding, rechecks the current workspace slot interval alignment and future slot inside the transaction, and records a target-revision-bound approval row; manual revocation records reason `manual` or releases a draft target; revoked approvals must strictly predate the target revision and consecutive approvals per target require an intervening revocation/edit revision. Editing copy/media/account/time revokes prior approval (`changed`), channel disconnect in settings revokes atomically in the same settings transaction (`channel-disconnected`), and brand/draft/job/artifact changes or scoped resets revoke stale approvals and release stale drafts. Every target read/mutation validates the strict Migration 007 schema/column/constraint/foreign-key/index definition, all stored target and approval rows, artifact metadata, and actual stored blob byte length plus SHA-256 inside `BEGIN IMMEDIATE` transactions before writing, rolling back atomically on stale/damaged/incomplete-schema/concurrent/locked SQLite state with `409 conflict` (never partial writes or HTTP 503); settings saves and scoped resets distinguish genuine pre-007 schema from incomplete migrated schema and fail closed before mutating. StudioClient recomputes the shared pure SHA-256 snapshot binding digest for every returned target on reads and mutations, rejects mismatched digest vs copy, and rejects consecutive approval revisions per target. All target flows are strictly offline/mock with no social uploads, paid calls, external fetches, secrets, or hosting.
- Phase 8 offline publish queue, receipts, and analytics semantics: migration `008_publish_queue_receipts_analytics_schema` adds workspace-scoped `publish_attempts`, one-receipt-per-attempt `publish_receipts`, and ordered `publish_events` tables with strict schema, column, check-constraint, foreign-key, unique-key, and index validation while preserving Phases 2–7 data across upgrades/restarts. Every queue read/mutation validates the Migration 008 schema and all stored attempts/receipts/events plus target snapshot, approval, and artifact-byte integrity before writing inside `BEGIN IMMEDIATE` transactions, failing closed with `409 conflict` (never partial writes or HTTP 503). Claims require an approved, non-revoked, current-snapshot target whose KST slot is due, exact target revision/binding confirmation, and a unique idempotency key; one approved target revision can have at most one initial claim, and replaying the same key returns the durable attempt/receipt without duplicate rows. Simulated outcomes (`uploaded`, `published`, `inbox-draft`, `failed`, `unknown`) are strictly offline/mock (channel defaults YouTube published, Instagram uploaded, TikTok inbox draft); receipts distinguish all five outcomes, answer idempotently, and reject unknown→retry until reconciliation. Bounded retries allow at most 3 attempts per approved revision with parent links and failed-receipt preconditions; reconciliation updates only unknown receipts exactly once with a unique reconciliation idempotency key, revision increment, and event. Local analytics are derived exclusively from validated local attempts/receipts/events (totals, retries, reconciliations, pending unknown, outcome counts, fixed channel analytics, and KST daily/channel series explicitly marked `seriesBasis: "receipt-created-at-kst-date"`). All daily series buckets, final outcomes, and reconciliation counts are attributed to the KST receipt-creation day (`receipt.createdAt`, with each attempt/retry sharing its receipt creation time), never to the later reconciliation event day; ordered event logs separately show actual event occurrence timestamps. No external metrics, uploads, paid calls, fetches, secrets, or hosting exist.
- HTTP boundaries reject non-loopback `Host` values, require same-origin loopback `Origin` for writes, reject cross-origin reads/writes, malformed or non-JSON bodies, wrong content types, wrong methods, oversized bodies over 1 MiB on normal routes or over 8 MiB on video artifact uploads, and invalid workspace identifiers; SQL is parameterized, static paths stay confined to `frontend/dist`, artifact bytes are served only through workspace-scoped artifact ids, and cost routes reject non-simulated execution modes; no external URL fetching, real paid calls, social publishing, credentials, or hosting exist in these flows.

Run the same-origin production service after building:

```bash
npm run build
ADFUSE_DB_PATH=.adfuse/studio.sqlite npm run serve
# http://127.0.0.1:4317/ and http://127.0.0.1:4317/studio/
```

`ADFUSE_PORT` defaults to `4317`, `ADFUSE_DB_PATH` defaults to `.adfuse/studio.sqlite` (ignored by git), and `ADFUSE_STATIC_DIR` defaults to `frontend/dist` (set it to an empty string for an API-only service). For Vite dev with the API, start the loopback service with `ADFUSE_STATIC_DIR=` and set the optional loopback proxy explicitly:

```bash
ADFUSE_DB_PATH=.adfuse/studio.sqlite ADFUSE_STATIC_DIR= npm run serve
VITE_API_PROXY_TARGET=http://127.0.0.1:4317 npm run dev -- --host 127.0.0.1
```

Never expose the service or dev server publicly.

## Branches

`dev` is the default integration branch; open pull requests against `dev`. `main` is release-only and only receives changes promoted from `dev` through a PR. Both branches are protected and require a passing `check` CI job.

## Repository layout

- `src/` — core domain types and validation helpers.
  - `studio.ts` — shared JSON source/workspace/brand-kit/settings/storyboard/composer/video-studio/cost-approval/ledger/auth/error types, mock cost line items, presets, contrast/preset helpers, artifact/cost guards, and duration totals.
- `server/` — loopback-only Node Studio service: `database.ts` (SQLite migrations and seeds), `studio-service.ts` (validation/use cases), `auth.ts` (local accounts, scrypt password hashing, sessions, admin signup settings), `http.ts` (host/origin/body boundaries, auth/video/cost/workspace API, static serving), and `index.ts` (entrypoint).
- `frontend/` — React Studio renderer (`index.html`, `vite.config.ts`, `tsconfig.json`, `src/`).
  - `src/calendar/` — pure KST calendar helpers, workspace definitions, and calendar/queue UI.
  - `src/sources/` — injected concrete `StudioClient` and the functional sources library UI.
  - `src/settings/` — concrete workspace config flow and functional Brand Kit & Settings UI (presets, contrast feedback, inert media metadata, connection toggles, KST slots, formats, KRW budget, scoped reset, 워크스페이스/계정 tabs with admin signup guard and user list).
  - `src/auth/` — auth API client and local login/admin-registration UI.
  - `src/composer/` — concrete composer flow, focus restoration helper, and functional Composer / Storyboard UI (source intake, value propositions, editable scenes/order/duration/captions, brand snapshot reapply dialog, channel copy, format/channel previews).
  - `src/video/` — local video studio flow with focus restoration, pure timeline helpers, local canvas/MediaRecorder renderer and PNG fallback, and functional Local Video Studio UI (draft/job selection, timeline play/seek, frame save, video export, artifact preview/download).
  - `src/cost/` — cost approval and budget ledger flow with pending-write reconciliation/focus restoration, and functional Cost Approval UI (free path, job-bound simulated estimates, one-use approval dialog, consumption/release, budget summary and ledger tables).
  - `src/targets/` — target review/scheduling pending-write tracking, flow with owner-token reconciliation/focus restoration, and target review UI integration in `src/calendar/Calendar.tsx`.
  - `src/queue/` — queue pending-write tracking, queue/receipt/analytics flow with owner-token reconciliation, and queue UI integration in `Calendar.tsx`.
  - `src/analytics/` — DS v2.5.0 local analytics route with empty state, series/channel ToggleGroups, sortable table, receipt Accordion, and Dialog/AlertDialog details.
- `test/` — offline Node test runner tests, including calendar/filter fixtures, SQLite/service migrations and revisions, HTTP boundaries, and client contract tests.
- `scripts/check.mjs` — repository verification harness.
- `docs/architecture.md` — architecture, the nine-stage implementation sequence, and the minimal Electron-ready contract.
- `docs/plans/` — historical design and planning input migrated from OpenScene PR #728.
- `.github/` — CI workflow, PR/issue templates, and dependency updates.

## Local harness

Requirements: Node.js 22.18.0 or newer (native TypeScript type stripping) and npm.

```bash
npm ci
npm run check
```

`npm run check` runs diff whitespace, required repository files, working-tree and staged-file secret scan, typecheck for both the root (including `server/`) and frontend TypeScript projects, Biome lint/format, offline Node tests, and the Vite production build. It needs no network access after `npm ci`. Development/preview/server processes are for loopback use only; never expose them publicly.

Individual commands:

```bash
npm run serve        # loopback local Studio server (API + frontend/dist; 127.0.0.1:4317)
npm run dev          # Vite dev server for frontend/ (use -- --host 127.0.0.1)
npm run build        # production build to frontend/dist (relative base by default)
npm run preview      # preview frontend/dist (use -- --host 127.0.0.1)
npm run typecheck    # root (src, server, test, Vite config) + frontend tsc --noEmit
npm run lint         # Biome lint and format check
npm test             # node:test offline tests
npm run diff-check   # whitespace check on the working diff
```

Build and preview a subpath deployment locally with `npm run build -- --base=/studio/` and `npm run preview -- --base=/studio/ --host 127.0.0.1`.

## Implementation sequence

The cohesive nine-stage sequence is documented in [`docs/architecture.md`](docs/architecture.md). In order:

1. **Studio shell (PR 1)** — React/Vite shell, KST calendar/queue fixtures, theme, workspace/channel filters, responsive empty states. No Electron packaging.
2. **Local workspace and ingest (PR 2)** — loopback-only Node service, SQLite migrations, seeded demo data once, workspace-scoped source revisions, server validation, inert URL references, provenance/explicit sample, stale-revision conflicts, injected StudioClient, and functional Sources UI.
3. **Brand and settings (PR 3)** — workspace brand presets/custom colors with contrast feedback, safe local media reference metadata, default formats, KST schedule slots, mock channel connection status, KRW budget, scoped reset confirmation, hosting fixed OFF, and tests for persistence/isolation/validation/conflicts/UI races.
4. **Composer and storyboard (PR 4)** — source to deterministic value propositions, brand-tone template, editable four-scene hook/problem/demo/CTA script and order/duration/captions, per-channel copy, 9:16/16:9/1:1/4:5 offline previews, revisioned drafts with frozen brand snapshot and explicit reapply, persisted composer state, and conflict/remount/accessibility tests.
5. **Local video studio (PR 5, implemented)** — timeline play/seek, local canvas render and supported `MediaRecorder` export with explicit PNG fallback, persisted content-addressed output bytes and SHA-256 hashes bound to draft/brand revisions, revisioned jobs and video studio state.
6. **Cost approval and ledger (PR 6, implemented)** — free path, job-bound itemized simulated estimate, explicit one-use approvals, atomic budget reservation/consume/release, stale/expired/changed/duplicate/budget-exhaustion rejection, simulated versus real spend, and a responsive semantic DS v2.5 cost UI.
7. **Target review and scheduling (PR 7, implemented)** — saved targets replace fixtures, KST slot/conflict validation, UTC persistence, exact snapshot-bound approval, revocation on change/disconnect, and a responsive semantic DS v2.5 target review UI.
8. **Offline queue and analytics (PR 8, implemented)** — transactional due-target claims, unique approved-revision keys, durable idempotent attempts/receipts, bounded retries, unknown reconciliation, ordered KST events, local analytics, and DS v2.5 Queue/Analytics UI with Chromium coverage.
9. **Desktop host contract** — narrow preload contract exercised through a local host harness when desktop work begins; no packaging, updater, distribution, or speculative adapters.

## Minimal Electron-ready contract (not implemented in PR 8)

The renderer stays browser-only and never reads Node, Electron, `process`, `require`, or filesystem globals. The Vite base is relative/configurable (`./` by default) and all navigation is hash-based, so the build can be served from a loopback path (including subpaths such as `/studio/`) and loaded by a future desktop host through its own supported local asset protocol. Loopback serving (`npm run serve` or `npm run preview -- --host 127.0.0.1`) is the supported browser path; opening `frontend/dist/index.html` directly via `file://` in Chrome/Chromium is not supported because it blocks the module and stylesheet under file CORS and leaves a blank page.

The renderer uses an injected concrete `StudioClient` (`frontend/src/sources/client.ts`) created once in `main.tsx` with `fetch` and a same-origin relative API base. When desktop work begins, the preload exposes only named operations through `contextBridge` using allowlisted `studio:listSources`, `studio:saveSource`, `studio:getBrandKit`, `studio:saveBrandKit`, `studio:getSettings`, `studio:saveSettings`, `studio:resetWorkspaceConfig`, `studio:listDrafts`, `studio:createDraft`, `studio:saveDraft`, `studio:reapplyDraftBrand`, `studio:getComposerState`, `studio:saveComposerState`, `studio:getVideoStudio`, `studio:saveVideoStudioState`, `studio:createVideoJob`, `studio:saveVideoArtifact`, `studio:getVideoArtifactContent`, `studio:getCostStudio`, `studio:createCostEstimate`, `studio:approveCostEstimate`, `studio:consumeCostApproval`, `studio:releaseCostApproval`, `studio:getTargetStudio`, `studio:createTarget`, `studio:saveTarget`, `studio:approveTarget`, and `studio:revokeTarget`, `studio:getQueueStudio`, `studio:claimPublishTarget`, `studio:retryPublishAttempt`, `studio:reconcilePublishAttempt`, and `studio:getAnalyticsStudio` IPC channels:

- `listSources(workspaceId): Promise<Source[]>`
- `saveSource(workspaceId, input: SourceInput, options?: { sourceId?: string; expectedRevision?: number; useSample?: boolean }): Promise<Source>`
- `getBrandKit(workspaceId): Promise<BrandKit>`
- `saveBrandKit(workspaceId, input: BrandKitInput, options: { expectedRevision: number }): Promise<BrandKit>`
- `getSettings(workspaceId): Promise<WorkspaceSettings>`
- `saveSettings(workspaceId, input: WorkspaceSettingsInput, options: { expectedRevision: number }): Promise<WorkspaceSettings>`
- `resetWorkspaceConfig(workspaceId, options: { expectedBrandRevision: number; expectedSettingsRevision: number }): Promise<{ brandKit: BrandKit; settings: WorkspaceSettings }>`
- `listDrafts(workspaceId): Promise<StoryboardDraft[]>`
- `createDraft(workspaceId, input: CreateStoryboardDraftRequest): Promise<CreateStoryboardDraftResponse>`
- `saveDraft(workspaceId, input: StoryboardDraftInput, options: { draftId: string; expectedRevision: number }): Promise<StoryboardDraft>`
- `reapplyDraftBrand(workspaceId, options: { draftId: string; expectedRevision: number }): Promise<StoryboardDraft>`
- `getComposerState(workspaceId): Promise<ComposerState>`
- `saveComposerState(workspaceId, input: ComposerStateInput, options: { expectedRevision: number }): Promise<ComposerState>`
- `getVideoStudio(workspaceId): Promise<VideoStudioData>`
- `saveVideoStudioState(workspaceId, input: VideoStudioStateInput, options: { expectedRevision: number }): Promise<VideoStudioState>`
- `createVideoJob(workspaceId, input: CreateVideoRenderJobRequest): Promise<CreateVideoRenderJobResponse>`
- `saveVideoArtifact(workspaceId, input: VideoArtifactInput, options: { jobId: string; expectedJobRevision: number }): Promise<SaveVideoArtifactResponse>`
- `getVideoArtifactContent(workspaceId, artifactId: string, expected?: { byteSize: number; sha256: string }): Promise<Uint8Array>`
- `getCostStudio(workspaceId: string): Promise<CostStudioData>`
- `createCostEstimate(workspaceId, input: CreateCostEstimateRequest): Promise<CostEstimateResponse>`
- `approveCostEstimate(workspaceId, input: ApproveCostEstimateRequest): Promise<CostApprovalActionResponse>`
- `consumeCostApproval(workspaceId, input: ConsumeCostApprovalRequest): Promise<CostApprovalActionResponse>`
- `releaseCostApproval(workspaceId, input: ReleaseCostApprovalRequest): Promise<CostApprovalActionResponse>`
- `getTargetStudio(workspaceId): Promise<TargetStudioData>`
- `createTarget(workspaceId, input: CreateTargetRequest): Promise<TargetMutationResponse>`
- `saveTarget(workspaceId, input: SaveTargetRequest): Promise<TargetMutationResponse>`
- `approveTarget(workspaceId, input: TargetApprovalRequest): Promise<TargetMutationResponse>`
- `revokeTarget(workspaceId, input: TargetRevocationRequest): Promise<TargetMutationResponse>`
- `getQueueStudio(workspaceId): Promise<QueueStudioData>`
- `claimPublishTarget(workspaceId, input: ClaimPublishRequest): Promise<QueueMutationResponse>`
- `retryPublishAttempt(workspaceId, input: RetryPublishRequest): Promise<QueueMutationResponse>`
- `reconcilePublishAttempt(workspaceId, input: ReconcilePublishRequest): Promise<QueueMutationResponse>`
- `getAnalyticsStudio(workspaceId): Promise<AnalyticsStudioData>`

No arbitrary `invoke`, URLs, SQL, paths, or secrets are exposed. The host keeps `sandbox` and `contextIsolation` on and `nodeIntegration` off. The main process validates the sender, workspace allowlist, and payload shape, then calls the same concrete `createStudioService` use cases as the HTTP service; source validation, brand/settings validation, workspace isolation, revision conflict checks, scoped reset rules, provenance, storyboard validation, snapshot reapply, composer state checks, video studio state/job/artifact validation, cost estimate/approval/ledger validation and simulated-only enforcement, target snapshot/approval/revocation validation, publish queue schema/target/idempotency/receipt/reconciliation validation, path containment, and hash/size checks remain identical across transports. HTTP boundary tests (`Host`, same-origin `Origin`, body size/type, method) are transport-specific; any future IPC transport must add equivalent sender/payload/isolation, video job/artifact, cost approval/ledger/expiry, target review/scheduling, publish queue/receipt/reconciliation, body-limit, and content-fetch tests. A desktop host must supply a supported local asset loading policy rather than relying on Chromium `file://`. Renderer builds remain independent of Electron; packaging, updater, distribution, and speculative platform adapters are out of scope.

## Security and approval model

- Never commit secrets, tokens, credentials, or real `.env` files.
- Paid generation calls require explicit per-call approval; no URL autofetches, external hosting, real paid/social calls, or secrets occur in the local source/brand/settings/composer/video/cost/target/queue/analytics flows. Local video rendering uses browser canvas and MediaRecorder only, the Phase 6 cost approval/ledger flow is strictly mock/simulated with local KRW ledger rows, and the Phase 8 queue/receipt/analytics flow is an offline simulator with zero real social uploads, external fetches, or paid calls.
- External public media hosting is OFF by default; local files and direct uploads are preferred.
- Publishing requires an explicit approval gate for the exact content and targets.

See [SECURITY.md](SECURITY.md), [AGENTS.md](AGENTS.md), and [CONTRIBUTING.md](CONTRIBUTING.md).

## Status

Phase 1 delivers the Studio shell and its pure fixture tests. Phase 2 delivers the local SQLite workspace/source ingest service, injected `StudioClient`, and functional Sources library. Phase 3 delivers workspace-scoped Brand Kit and Settings persistence/UI with contrast feedback, safe media metadata, defaults, scoped reset, and conflict/isolation handling. Phase 4 delivers workspace-scoped storyboard drafts, deterministic source-to-storyboard templates, editable four-scene composer state, frozen brand snapshots with explicit reapply, channel copies/previews, and persistence/conflict/UI race coverage. Phase 5 delivers the local video studio with timeline play/seek, local canvas rendering, MediaRecorder export and explicit PNG fallback, content-addressed output bytes/hashes bound to draft and brand snapshot revisions, revisioned jobs/state, cross-navigation write coordination, and focus/accessibility coverage. Phase 6 delivers workspace-scoped mock cost estimates bound to exact job/draft/brand snapshots, one-use approval gates, atomic KRW budget reserve/consume/release with immutable ledger rows, expiry/invalidation sweeps, budget exhaustion/stale/duplicate conflicts, simulated versus real spend summaries, the `#/cost` DS v2.5 UI and strict `StudioClient` contract (including exact lifetime TTL, aliased/mismatched approval-id, snapshot, settlement/expiry and monthly budget validation plus Enter/Space history focus preservation), with strictly offline/mock execution; Phase 7 delivers workspace-scoped target review and scheduling persistence/UI: migration 007 with strict pre-mutation validation inside `BEGIN IMMEDIATE` transactions, KST/UTC slots and conflict checks, exact snapshot-bound approvals with confirm binding, manual/edit/disconnect/change revocation, atomic `409 conflict` error handling, owner-token async reconciliation across flows, and the `#/calendar` DS v2.5 review UI with Dialog/AlertDialog focus restoration and Chromium keyboard coverage. Phase 8 delivers the offline simulated publish queue/receipts/analytics: migration 008 with strict schema/trigger-free invariant validation, transactional due-target claims, unique approved-revision keys and idempotency keys, durable attempts and idempotent receipts, bounded retries, unknown reconciliation, ordered KST event logs, local derived analytics, strict `StudioClient` validation, owner-token async reconciliation across all flows, and the DS v2.5 Queue/Analytics UI with Chromium keyboard/screenshot coverage; the desktop host harness (Stage 9) remains unimplemented. Calendar fixtures are no longer rendered; saved targets and SQLite-backed queue attempts/receipts replace them. See [docs/architecture.md](docs/architecture.md) for the planned structure and `docs/plans/` for historical context from OpenScene.

## License

Licensed under the [Apache License 2.0](LICENSE).
