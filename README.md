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

## Studio shell (Phase 1 / PR 1)

`frontend/` contains the offline React 19 + Vite 8 + TypeScript Studio shell. It is a local-only renderer built on the exact public `@theorvane/design-system` v2.4.0 tarball and its accessible Radix-based controls. The shell provides:

- A flat Postiz-style left rail with workspace switching between isolated `Theorvane Growth` and `Theorvane Launch` fixture sets, six destinations in demo order, sticky KST date/queue status, platform filters, a new-campaign route link, and a persisted light/dark theme with system preference as the initial default.
- Launch calendar week (Monday-start) and month grids with today/previous/next navigation, an unscheduled tray, clickable read-only fixture details, and status/platform-filtered launch queue counts.
- Meaningful offline empty states for Composer, Sources, Media / Brand Kit, Analytics, and Settings; no pretend submit actions and no future feature implementations.
- localStorage persistence only for the theme override. Fixtures are fixed KST day offsets from today and reset on reload; there is no backend, credentials, paid generation, external publishing, or runtime network request.

The shell uses `html[data-theme="theorvane"]` with `data-theme-mode="light|dark"`, relative asset output by default, and hash navigation (`#/calendar`, `#/composer`, ...). `VITE_ASSET_BASE` overrides the Vite asset base (default `./`). `VITE_API_BASE` keeps its documented `./api/` default for the first typed client in PR 2. Phase 1 has no backend, so Vite installs no API proxy and no renderer transport exists; stage 2 adds the loopback-only service/client, and any dev/preview proxy added then must reject non-loopback targets. No speculative client exists in PR 1.

## Branches

`dev` is the default integration branch; open pull requests against `dev`. `main` is release-only and only receives changes promoted from `dev` through a PR. Both branches are protected and require a passing `check` CI job.

## Repository layout

- `src/` — core domain types and validation helpers.
- `frontend/` — React Studio shell (`index.html`, `vite.config.ts`, `tsconfig.json`, `src/`).
  - `src/calendar/` — pure KST calendar helpers, isolated workspace fixtures, and calendar/queue UI.
- `test/` — offline Node test runner tests, including calendar/filter fixture tests.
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

`npm run check` runs diff whitespace, required repository files, working-tree and staged-file secret scan, typecheck for both the root and frontend TypeScript projects, Biome lint/format, offline Node tests, and the Vite production build. It needs no network access after `npm ci`. Development/preview servers are for loopback use only; never expose them publicly.

Individual commands:

```bash
npm run dev          # Vite dev server for frontend/ (use -- --host 127.0.0.1)
npm run build        # production build to frontend/dist (relative base by default)
npm run preview      # preview frontend/dist (use -- --host 127.0.0.1)
npm run typecheck    # root + frontend tsc --noEmit
npm run lint         # Biome lint and format check
npm test             # node:test offline tests
npm run diff-check   # whitespace check on the working diff
```

Build and preview a subpath deployment locally with `npm run build -- --base=/studio/` and `npm run preview -- --base=/studio/ --host 127.0.0.1`.

## Implementation sequence

The cohesive nine-stage sequence is documented in [`docs/architecture.md`](docs/architecture.md). In order:

1. **Studio shell** — offline React/Vite shell, KST calendar/queue fixtures, theme, workspace/channel filters (this PR). No backend, transport, or Electron packaging.
2. **Local workspace and ingest** — loopback-only Node service, SQLite migrations, workspace-scoped sources/revisions, server validation.
3. **Brand and settings** — workspace presets/colors, local media, formats, KST schedule, mock channel status, KRW budget, hosted mode off.
4. **Composer and storyboard** — source to value proposition, tone, editable four-scene script, channel copy and previews, revisioned drafts.
5. **Local video studio** — timeline play/seek, local canvas render and supported `MediaRecorder` export with explicit fallback, hashed output bound to draft/brand revisions.
6. **Cost approval and ledger** — free path, itemized simulated estimate, explicit one-use approvals, atomic budget reservation/consume/release, simulated versus real charges.
7. **Target review and scheduling** — saved targets replace fixtures, KST slot/conflict validation, exact approval binding, revocation on change/disconnect.
8. **Offline queue and analytics** — transactional claims, idempotent attempts/receipts, bounded retries, unknown reconciliation, local queue/events/analytics.
9. **Desktop host contract** — narrow preload contract exercised through a local host harness when desktop work begins; no packaging, updater, distribution, or speculative adapters.

## Minimal Electron-ready contract (not implemented in PR 1)

The renderer stays browser-only and never reads Node, Electron, `process`, `require`, or filesystem globals. The Vite base is relative/configurable (`./` by default) and all navigation is hash-based, so the build can be served from a loopback path (including subpaths such as `/studio/`) and loaded by a future desktop host through its own supported local asset protocol. Loopback preview (`npm run preview -- --host 127.0.0.1`) is the supported Phase 1 browser path; opening `frontend/dist/index.html` directly via `file://` in Chrome/Chromium is not supported because it blocks the module and stylesheet under file CORS and leaves a blank page.

When desktop work begins, the preload exposes only named operations through `contextBridge` using allowlisted `studio:listSources` and `studio:saveSource` IPC channels; no arbitrary `invoke`, URLs, SQL, paths, or secrets is exposed. The host keeps `sandbox` and `contextIsolation` on and `nodeIntegration` off, and the main process validates sender, payload, and workspace before calling the same local use cases as the loopback service. A desktop host must supply a supported local asset loading policy rather than relying on Chromium `file://`. Renderer builds remain independent of Electron; packaging, updater, distribution, and speculative platform adapters are out of scope for Phase 1.

## Security and approval model

- Never commit secrets, tokens, credentials, or real `.env` files.
- Paid generation calls require explicit per-call approval.
- External public media hosting is OFF by default; local files and direct uploads are preferred.
- Publishing requires an explicit approval gate for the exact content and targets.

See [SECURITY.md](SECURITY.md), [AGENTS.md](AGENTS.md), and [CONTRIBUTING.md](CONTRIBUTING.md).

## Status

Phase 1 delivers the offline Studio shell and its pure fixture tests; local ingest, generation, review, scheduling, publishing, analytics, and the desktop host are not implemented yet. See [docs/architecture.md](docs/architecture.md) for the planned structure and `docs/plans/` for historical context from OpenScene.

## License

Licensed under the [Apache License 2.0](LICENSE).
