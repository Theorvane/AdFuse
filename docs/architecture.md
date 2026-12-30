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

1. **Offline Studio shell (PR 1)** — flat Postiz-style rail, workspace switcher, KST sticky status header, platform filters, persisted light/dark theme with system default, week/month launch calendar with KST fixture offsets, unscheduled tray, clickable read-only fixture details, status-filtered queue and workspace isolation, plus meaningful offline empty states for later routes. No backend, client transport, or Electron packaging.
2. **Local workspace and ingest** — loopback-only Node service owning `node:sqlite` migrations and workspace-scoped sources/revisions; shared JSON types and server-side validation; URL references stored without fetching; inert text handling.
3. **Brand and settings** — workspace brand presets/custom colors with contrast feedback, local media assets, default formats, KST schedule, mock channel connection status, KRW budget, scoped reset confirmation, hosting OFF; snapshots on draft creation.
4. **Composer and storyboard** — source to value proposition, tone and editable four-scene hook/problem/demo/CTA script, order/duration/captions, per-channel copy and 9:16/16:9/1:1/4:5 previews, revisioned drafts.
5. **Local video studio** — timeline play/seek, local canvas render and supported `MediaRecorder` export with explicit browser fallback, persisted output bytes and hashes bound to draft revision and brand snapshot.
6. **Cost approval and ledger** — always-available free path, itemized simulated estimate, explicit one-use approval per simulated call, atomic budget reservation/consume/release, stale/expired/changed/duplicate rejection, simulated versus real spend.
7. **Target review and scheduling** — saved targets replace calendar fixtures, format/account/copy validation, future KST slots and conflict checks, UTC persistence, explicit approval bound to exact media hash/copy/platform/account/time, revocation on change/disconnect.
8. **Offline queue and analytics** — transactional due-target claims, unique approved-revision keys, durable attempts and receipts, simulated outcomes including unknown reconciliation, bounded retries, local queue/events/analytics.
9. **Desktop host contract** — exercise the same themed workflow through a narrow preload contract in a local host harness when desktop work begins; renderer build stays independent.

## Minimal Electron-ready contract

Phase 1 keeps the renderer free of Node, Electron, `process`, `require`, and filesystem globals. Vite emits relative assets by default (`VITE_ASSET_BASE` can override the base; `npm run build -- --base=/studio/` is supported), and navigation uses hash routes so the same static build works from a loopback path (including subpaths such as `/studio/`) and can be embedded by a future desktop host that supplies a supported local asset protocol. Loopback preview is the supported Phase 1 browser path; direct `file://` loading in Chrome/Chromium is not supported because file CORS blocks the module and stylesheet. `VITE_API_BASE` keeps its documented `./api/` default for the first typed client in stage 2; because Phase 1 has no backend, Vite installs no dev/preview API proxy and no speculative transport exists in stage 1. Stage 2 adds the loopback-only service and client; any dev/preview proxy added with that service must reject non-loopback targets.

When desktop work begins, the narrow preload contract exposes only named operations through `contextBridge`:

- `listSources(workspaceId): Promise<Source[]>` over allowlisted `studio:listSources`
- `saveSource(workspaceId, input: SourceInput): Promise<Source>` over allowlisted `studio:saveSource`

No arbitrary `invoke`, URLs, SQL, paths, or secrets are exposed. The host keeps `sandbox` and `contextIsolation` enabled and `nodeIntegration` disabled, and the main process validates sender, payload, and workspace before calling the same local use cases used by the loopback service. A desktop host must load the built assets through a supported local protocol rather than relying on Chromium `file://`. Packaging, updater, distribution, and speculative platform adapters are out of scope for the Phase 1 shell.

## Non-goals for the Phase 1 shell

- No backend service, database, real paid generation, channel publishing, credentials, or runtime external requests.
- No Electron packaging, preload/preload transport, or generic client/repository abstractions before real consumers exist.
- No future-route submit actions or simulated feature flows beyond isolated read-only calendar fixtures.
- No credentials or real `.env` files in the repository; `npm run check` stays offline after `npm ci`.

Historical design and planning input from OpenScene PR #728 is preserved in [`docs/plans/`](plans/).
