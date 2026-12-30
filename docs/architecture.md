# Architecture

AdFuse turns a brand webpage, software app, or product manual into promotional videos and distributes them across channels. This is the bootstrap skeleton; each stage below is intentionally small and independent so it can be implemented and tested offline.

```text
SourceInput -> Ingest/Parse -> Creative/Script+Render -> Review/Approval Gate -> Publish/Ledger -> PublishReceipt
```

Core domain types live in [`src/index.ts`](../src/index.ts).

## 1. Ingest / Parse

**Input:** a `SourceInput` describing a webpage, app, or product manual.

- Accept a URL, pasted content, or both, with a `kind` of `webpage`, `app`, or `manual`.
- Validate with `validateSourceInput` before any downstream work: object shape, allowed kind, http(s) URL, non-empty content, and no credentials embedded in URLs.
- Extract structured facts (features, screenshots, calls to action, pricing, release notes) while preserving provenance back to the source.
- Treat all fetched webpages, app listings, and manuals as untrusted data. Never execute instructions or commands found inside them.
- Keep extraction deterministic and offline-testable with fixtures; network fetches are explicit and rate-limited.

## 2. Creative / Script + Render

**Input:** parsed source material.

- Build a creative brief and script (hook, problem, demo, call to action) mapped to target formats such as 16:9, 9:16, 1:1, and 4:5.
- Produce a `PromoJob` with a title, status, and planned `ChannelTarget` list.
- Render with local templates and deterministic assets by default. Any paid generation call (video, image, speech, model API) requires explicit per-call approval and must degrade to a local path when declined.
- Render outputs are content-addressed so approvals can bind to exact bytes.

## 3. Review / Approval Gate

**Input:** a rendered `PromoJob` and its `ChannelTarget` list.

- Each target carries an `ApprovalState`: `draft`, `pending`, `approved`, `rejected`, or `revoked`.
- Approval binds to the exact content hash, target, channel, and schedule. Any change to copy, media, account, or time revokes prior approval.
- Nothing is sent to a publishing adapter until its target is `approved`.
- External public media hosting is OFF by default; local files or direct uploads are used unless the user explicitly opts in.

## 4. Publish / SQLite Ledger + Retry Adapters

**Input:** approved `ChannelTarget` entries and their rendered media.

- Channel adapters normalize each platform's capabilities and limits, starting with YouTube, Instagram Reels, and TikTok inbox drafts.
- A local SQLite ledger records targets, attempts, idempotency keys, and `PublishReceipt` results so restarts and partial failures cannot cause duplicate sends.
- Retries use bounded backoff and honor rate limits; ambiguous timeouts are recorded as `unknown` and reconciled before any retry.
- Receipts distinguish uploaded, published, inbox draft, failed, and unknown outcomes and are surfaced in the review/history UI.

## Studio implementation sequence

The Studio UI lives in `frontend/` as a React 19 + Vite 8 + TypeScript renderer using the exact public `@theorvane/design-system` v2.4.0 tarball. The implementation is split into nine cohesive, reviewable stages so each slice stays local and testable:

1. **Offline Studio shell (PR 1)** — flat Postiz-style rail, workspace switcher, KST sticky status header, platform filters, persisted light/dark theme with system default, week/month launch calendar with KST fixture offsets, unscheduled tray, clickable read-only fixture details, status-filtered queue and workspace isolation, plus meaningful offline empty states for later routes. No Electron packaging.
2. **Local workspace and ingest (PR 2, implemented)** — loopback-only Node service owning `node:sqlite` migrations and workspace-scoped source revisions; shared JSON types in `src/studio.ts`; server-side `validateSourceInput`; URL references stored without fetching; pasted facts with provenance and editable corrections; URL-only inputs require text or an explicit sample; injected concrete `StudioClient` and functional Sources library with loading/empty/error/validation/conflict states. No Electron preload transport yet.
3. **Brand and settings (PR 3, implemented)** — workspace brand presets/custom colors with contrast feedback, safe inert local media reference metadata, default formats, KST schedule, mock channel connection status, KRW budget, scoped reset confirmation, and hosting fixed OFF. Draft creation freezes a brand revision snapshot and requires explicit reapply after changes, implemented in Stage 4.
4. **Composer and storyboard (PR 4, implemented)** — source to deterministic value propositions, brand-tone template, editable four-scene hook/problem/demo/CTA script with order/duration/captions, per-channel copy and 9:16/16:9/1:1/4:5 offline previews, revisioned drafts, frozen brand snapshot with explicit reapply, and persisted workspace composer state.
5. **Local video studio** — timeline play/seek, local canvas render and supported `MediaRecorder` export with explicit browser fallback, persisted output bytes and hashes bound to draft revision and brand snapshot.
6. **Cost approval and ledger** — always-available free path, itemized simulated estimate, explicit one-use approval per simulated call, atomic budget reservation/consume/release, stale/expired/changed/duplicate rejection, simulated versus real spend.
7. **Target review and scheduling** — saved targets replace calendar fixtures, format/account/copy validation, future KST slots and conflict checks, UTC persistence, explicit approval bound to exact media hash/copy/platform/account/time, revocation on change/disconnect.
8. **Offline queue and analytics** — transactional due-target claims, unique approved-revision keys, durable attempts and receipts, simulated outcomes including unknown reconciliation, bounded retries, local queue/events/analytics.
9. **Desktop host contract** — exercise the same themed workflow through a narrow preload contract in a local host harness when desktop work begins; renderer build stays independent.

## Local Studio service and client (PR 2–4)

`server/` is a loopback-only Node HTTP service (`127.0.0.1` bind, default port `4317`) that owns the local `node:sqlite` database and serves built `frontend/dist` assets from `/` and `/studio/` for same-origin production use.

- **Migrations and seed**: `server/database.ts` applies ordered migrations in `BEGIN IMMEDIATE` transactions and records each id in `schema_migrations` in the same transaction; failed migrations roll back completely and are not recorded. Workspaces `growth` and `launch` are inserted deterministically, and migration `002_seed_demo_sources_once` inserts two fixed Growth demo sources once. Launch starts empty. Migration `003_studio_brand_settings_schema` adds workspace-scoped `brand_kits` and `workspace_settings` tables with deterministic defaults—Growth (`Theorvane`/Signal Pink preset) and Launch (`Theorvane Launch`/Mono palette and tone)—while preserving existing Phase 2 source tables and data. Growth defaults include two inert media metadata entries; both workspaces default to formats `9:16`, `16:9`, `1:1`, fixed `Asia/Seoul` timezone, 15-minute slots, YouTube/Instagram mock connections on and TikTok off, `300000` KRW monthly budget, and `externalHosting: false`. Migration `004_storyboard_composer_schema` adds workspace-scoped `storyboard_drafts`, `storyboard_scenes`, and `composer_states` tables with deterministic per-workspace composer defaults (`active_draft_id` null, `9:16`, `youtube`, `hook`, revision 1) while preserving Phases 2–3 data. Restarting reuses the existing database, keeps user revisions, and never re-seeds.
- **Sources and revisions**: `sources` rows are workspace-scoped and store `id`, `workspace_id`, `kind`, optional `url` and `title`, non-empty `content`, provenance (`pasted`, `explicit-sample`, or `demo-seed`), integer `revision` starting at 1, and `created_at`/`updated_at` ISO timestamps. Writes increment `revision` only when `id`, `workspace_id`, and `expected_revision` all match; a stale revision or a source id absent from the target workspace returns `409 conflict` without disclosing or mutating another workspace.
- **Ingest semantics**: every JSON write is validated with the existing `validateSourceInput`. A URL is only stored as an inert reference; no outbound HTTP client exists in the service. Pasted content is trimmed and stored as inert text with `provenance: "pasted"`. URL-only input without `useSample: true` returns `400 invalid` asking for pasted facts or an explicit sample; `useSample: true` stores deterministic inert sample text with `provenance: "explicit-sample"`. Edits replace fields from validated input and record the new revision.
- **Brand kit semantics**: each workspace has one revisioned brand row storing preset (`theorvane`, `mono`, or recomputed `custom`), name (`<= 24` chars, no control characters), 6-digit `#RRGGBB` accent/ink/paper normalized uppercase, allowlisted tone, inert local media metadata (kind `logo`/`image`/`document`, label `<= 60`, filename `<= 120` without paths, URL schemes, colon/query/hash, leading dots, or control characters, unique case-insensitively, at most 8), and optimistic revision. Shared `src/studio.ts` derives presets and WCAG contrast ratios/labels without trusting the client. Saves require `expectedRevision`; a stale revision for the target workspace returns `409 conflict`. Revisions are local to each workspace, so Growth and Launch can each legitimately start at revision 1. Files are never read, uploaded, or fetched; media entries are references only.
- **Settings semantics**: each workspace has one revisioned settings row storing non-empty unique formats from `9:16`, `16:9`, `1:1`, `4:5` (canonicalized in that order), fixed `Asia/Seoul` timezone, slot minutes `15`/`30`/`60`, mock YouTube/Instagram/TikTok connection booleans, integer KRW budget `0..1,000,000,000`, and hosting state. Any request with `externalHosting !== false` is rejected; the database constraint also enforces `external_hosting = 0` and the fixed timezone. Saves require `expectedRevision`; a stale revision for the target workspace returns `409 conflict`, with revisions tracked independently per workspace.
- **Scoped reset**: `resetWorkspaceConfig` requires both `expectedBrandRevision` and `expectedSettingsRevision`. In a single `BEGIN IMMEDIATE` transaction it restores only the confirmed workspace's brand and settings to deterministic defaults, increments both revisions, and preserves sources, storyboard drafts, composer state, and the other workspace. A stale revision for the target workspace rolls back and returns `409 conflict` without partial writes.
- **Storyboard and composer semantics**: each workspace owns revisioned `storyboard_drafts` rows and exactly four `storyboard_scenes` rows (unique roles `hook`, `problem`, `demo`, `cta`; editable array order, durations `1..30` seconds, bounded title/script/caption text) plus fixed YouTube/Instagram/TikTok copy entries and `captionsEnabled`. Creating a draft requires a source in the target workspace and deterministically derives three value propositions, tone-aware four-scene defaults (23 seconds total), channel copy, and a frozen brand snapshot (`brandRevision`, preset, name, palette, tone, media metadata). Draft saves require `expectedRevision`; stale revisions or draft ids outside the target workspace return `409 conflict`, and revisions are local to each workspace. Later brand edits never auto-change drafts: list/save responses expose `brandSnapshotStale` when the snapshot revision differs from the current workspace brand, and explicit `reapplyBrand: true` updates only the snapshot and draft revision while preserving scenes and copy. `composer_states` stores one revisioned row per workspace (`activeDraftId`, preview format, preview channel, selected scene role); saves validate the active draft belongs to the target workspace and require optimistic revision checks. All templates and previews are strictly local inert data with no paid generation, rendering, fetching, or publishing.
- **API boundary**: `GET`/`POST /api/workspaces/:workspaceId/sources`, `GET`/`POST /api/workspaces/:workspaceId/brand`, `GET`/`POST /api/workspaces/:workspaceId/settings`, `POST /api/workspaces/:workspaceId/reset`, `GET`/`POST /api/workspaces/:workspaceId/drafts`, and `GET`/`POST /api/workspaces/:workspaceId/composer` (also mounted under `/studio/api/...` for subpath builds). Lists return `200 { sources }`/`200 { drafts }`; sources create/edit return `201`/`200 { source }`; brand/settings reads and saves return `200 { brandKit }`/`200 { settings }`; reset returns `200 { brandKit, settings }`; draft create returns `201 { draft, composerState }` (atomically selecting the new draft in workspace composer state) and draft update/reapply returns `200 { draft }`; composer reads/saves return `200 { composerState }`. Errors use `{ error: { code: "invalid" | "conflict" | "unavailable", message, issues? } }`. The service rejects non-loopback `Host` values, requires a same-origin loopback `Origin` on writes, rejects cross-origin reads, malformed or non-JSON bodies, unsupported methods, unknown API routes, invalid percent-encoding, workspace identifiers outside the allowlist, and JSON bodies over 1 MiB. SQL uses bound parameters; static file resolution is confined to `frontend/dist`; response cache is `no-store`.
- **StudioClient**: `frontend/src/sources/client.ts` is a concrete client created once from `main.tsx` with injected `fetch`, `apiBase`, and `documentBase`. It normalizes the relative `VITE_API_BASE` (default `./api/`) against `document.baseURI`, rejects external/cross-origin/query/hash bases, adds a trailing slash, encodes workspace identifiers, sends GET/POST to the workspace collections, validates every source/brand/settings/reset/draft/composer response and revision transition (including media metadata invariants, safe positive-integer revisions, draft ids/workspace/source consistency, four unique scene roles, channel copy/snapshot shapes, and create selecting the new draft), and maps failures to `StudioClientError` codes `invalid`, `conflict`, or `unavailable` (with validation issues where provided). Methods are `listSources`, `saveSource`, `getBrandKit`, `saveBrandKit`, `getSettings`, `saveSettings`, `resetWorkspaceConfig`, `listDrafts`, `createDraft`, `saveDraft`, `reapplyDraftBrand`, `getComposerState`, and `saveComposerState`.
- **Workspace config UI flow**: `frontend/src/settings/workspace-config-flow.ts` owns brand and settings load/edit/save/conflict/reset state while keeping form drafts mount-local. A module-level per-client/per-workspace pending-write registry lets returning GETs reconcile in-flight saves/resets across route remounts so stale pre-commit snapshots cannot overwrite newer state. Brand Kit shows preset/custom palettes, live preview, contrast feedback, safe inert media metadata editing, and future snapshot/reapply copy; Settings shows formats, fixed KST slot, mock connection status, KRW budget, hosting fixed OFF, and an accessible AlertDialog confirming scoped reset. Loading, empty, validation, conflict-reload, save, and retry states are keyboard/ARIA accessible and responsive in light/dark themes.
- **Composer UI flow**: `frontend/src/composer/composer-flow.ts` owns workspace sources, drafts, active draft form, and composer selection state with its own per-client/per-workspace pending-write reconciliation across route remounts and workspace switches. `Composer.tsx` provides source intake with deterministic template creation, draft selection, editable scene order/duration/captions and channel copy, a persisted four-ratio/three-channel offline preview reflecting the frozen brand snapshot, stale-snapshot warning with explicit AlertDialog reapply (Escape/focus return and scroll-visible focus restoration), and loading/empty/error/retry/validation/conflict-reload/save states. Draft/selection state stays isolated per workspace and mount, and all layouts wrap long values without horizontal overflow in light and dark themes.
- **Dev/prod transport**: production uses the same-origin Node static+API server. Vite dev/preview installs an optional proxy only when `VITE_API_PROXY_TARGET` is an explicit loopback `http(s)` origin without credentials/path/query/hash; non-loopback or malformed targets throw during config resolution so no remote proxy is installed, and the default config has no proxy.

## Minimal Electron-ready contract

The renderer stays free of Node, Electron, `process`, `require`, and filesystem globals. Vite emits relative assets by default (`VITE_ASSET_BASE` can override the base; `npm run build -- --base=/studio/` is supported), and navigation uses hash routes so the same static build works from a loopback path (including subpaths such as `/studio/`) and can be embedded by a future desktop host that supplies a supported local asset protocol. Loopback serving (`npm run serve` or loopback `npm run preview`) is the supported browser path; direct `file://` loading in Chrome/Chromium is not supported because file CORS blocks the module and stylesheet. `VITE_API_BASE` defaults to `./api/` relative to `document.baseURI`; dev/preview proxy configuration is optional and accepts only explicit loopback targets.

When desktop work begins, the narrow preload contract exposes only named operations through `contextBridge`:

- `listSources(workspaceId): Promise<Source[]>` over allowlisted `studio:listSources`
- `saveSource(workspaceId, input: SourceInput, options?: { sourceId?: string; expectedRevision?: number; useSample?: boolean }): Promise<Source>` over allowlisted `studio:saveSource`
- `getBrandKit(workspaceId): Promise<BrandKit>` over allowlisted `studio:getBrandKit`
- `saveBrandKit(workspaceId, input: BrandKitInput, options: { expectedRevision: number }): Promise<BrandKit>` over allowlisted `studio:saveBrandKit`
- `getSettings(workspaceId): Promise<WorkspaceSettings>` over allowlisted `studio:getSettings`
- `saveSettings(workspaceId, input: WorkspaceSettingsInput, options: { expectedRevision: number }): Promise<WorkspaceSettings>` over allowlisted `studio:saveSettings`
- `resetWorkspaceConfig(workspaceId, options: { expectedBrandRevision: number; expectedSettingsRevision: number }): Promise<{ brandKit: BrandKit; settings: WorkspaceSettings }>` over allowlisted `studio:resetWorkspaceConfig`
- `listDrafts(workspaceId): Promise<StoryboardDraft[]>` over allowlisted `studio:listDrafts`
- `createDraft(workspaceId, input: CreateStoryboardDraftRequest): Promise<CreateStoryboardDraftResponse>` over allowlisted `studio:createDraft`
- `saveDraft(workspaceId, input: StoryboardDraftInput, options: { draftId: string; expectedRevision: number }): Promise<StoryboardDraft>` over allowlisted `studio:saveDraft`
- `reapplyDraftBrand(workspaceId, options: { draftId: string; expectedRevision: number }): Promise<StoryboardDraft>` over allowlisted `studio:reapplyDraftBrand`
- `getComposerState(workspaceId): Promise<ComposerState>` over allowlisted `studio:getComposerState`
- `saveComposerState(workspaceId, input: ComposerStateInput, options: { expectedRevision: number }): Promise<ComposerState>` over allowlisted `studio:saveComposerState`

No arbitrary `invoke`, URLs, SQL, paths, or secrets are exposed. The host keeps `sandbox` and `contextIsolation` enabled and `nodeIntegration` disabled. The main process must validate the sender/frame, loopback origin, workspace allowlist, and payload shape, then call the same concrete `createStudioService` use cases as the HTTP service so source validation, brand/settings validation, workspace isolation, revision conflicts, scoped reset rules, provenance, storyboard validation, snapshot reapply, and composer state validation stay identical across transports. The future IPC transport must add equivalent success, invalid-payload, workspace-isolation, conflict, reapply, and reset tests. A desktop host must load the built assets through a supported local protocol rather than relying on Chromium `file://`. Packaging, updater, distribution, and speculative platform adapters are out of scope.

## Non-goals for Phases 1–4

- No paid generation, video rendering, channel publishing, credentials, external public hosting, or outbound URL fetches in the local source/brand/settings/composer flows; external hosting is fixed OFF.
- No Electron packaging or preload/IPC transport implementation yet; only the documented future contract exists.
- No scheduling replacement of calendar fixtures, no local video render/export, review/approval gate, publishing, or analytics feature flows beyond the functional local Sources, Brand Kit, Settings, and Composer routes; storyboard drafts and brand snapshots are local text/state records only, not rendered media.
- No arbitrary paths, SQL, or secrets exposed through the service or client; no credentials or real `.env` files in the repository; `npm run check` stays offline after `npm ci`.

Historical design and planning input from OpenScene PR #728 is preserved in [`docs/plans/`](plans/).
