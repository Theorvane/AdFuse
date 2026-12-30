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

## Non-goals for the bootstrap

- No runtime dependencies, network calls, or paid API calls in `npm run check`.
- No credentials or real `.env` files in the repository.
- No channel publishing implementation yet; only the domain types, validation, docs, and CI harness exist at this stage.

Historical design and planning input from OpenScene PR #728 is preserved in [`docs/plans/`](plans/).
