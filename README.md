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

## Branches

`dev` is the default integration branch; open pull requests against `dev`. `main` is release-only and only receives changes promoted from `dev` through a PR. Both branches are protected and require a passing `check` CI job.

## Repository layout

- `src/` — core domain types and validation helpers.
- `test/` — offline Node test runner tests.
- `scripts/check.mjs` — repository verification harness.
- `docs/architecture.md` — architecture skeleton for the four stages.
- `docs/plans/` — historical design and planning input migrated from OpenScene PR #728.
- `.github/` — CI workflow, PR/issue templates, and dependency updates.

## Local harness

Requirements: Node.js 22.18.0 or newer (native TypeScript type stripping) and npm.

```bash
npm ci
npm run check
```

Individual commands:

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # Biome lint and format check
npm test            # node:test offline tests
npm run diff-check  # whitespace check on the working diff
```

`npm run check` runs the full harness: diff whitespace, required repository files, working-tree and staged-file secret scan, typecheck, lint, and tests. It needs no network access.

## Security and approval model

- Never commit secrets, tokens, credentials, or real `.env` files.
- Paid generation calls require explicit per-call approval.
- External public media hosting is OFF by default; local files and direct uploads are preferred.
- Publishing requires an explicit approval gate for the exact content and targets.

See [SECURITY.md](SECURITY.md), [AGENTS.md](AGENTS.md), and [CONTRIBUTING.md](CONTRIBUTING.md).

## Status

Early bootstrap. The repository currently contains documentation, the verification harness, and the initial domain types; the product pipeline stages are not implemented yet. See [docs/architecture.md](docs/architecture.md) for the planned structure and `docs/plans/` for historical context from OpenScene.

## License

Licensed under the [Apache License 2.0](LICENSE).
