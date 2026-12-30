# Contributing to AdFuse

Thanks for your interest in AdFuse. This project is in early bootstrap, so documentation, tests, and small focused changes are especially welcome.

## Ground rules

- All commits, pull requests, issues, and new documentation must be written in English.
- Be respectful and constructive in reviews and discussions.
- Do not open a PR that contains secrets, credentials, or real environment values.
- Do not add paid generation calls or public media hosting without an explicit design discussion and approval.

## Development setup

Requirements: Node.js 22.18.0 or newer (native TypeScript type stripping) and npm.

```bash
npm ci
npm run check
```

Useful commands:

```bash
npm run typecheck
npm run lint
npm test
npm run diff-check
```

`npm run check` is the same command CI runs in the required `check` job.

## Pull requests

1. Fork the repository or create a branch off `dev`, for example `feat/short-description` or `docs/short-description`.
2. Make a focused change with tests or documentation updates.
3. Run `npm run check` and make sure it exits 0.
4. Open a pull request against `dev` using the PR template. Keep the title in Conventional Commits style (for example `feat: add ...` or `docs: clarify ...`).
5. Address review feedback and resolve all threads. `dev` requires one approval, resolved threads, a passing `check` CI job, and squash merge.

`dev` is the default integration branch. `main` is release-only and receives changes only through PR promotion from `dev`. Do not push directly to `dev` or `main`.

## Reporting issues

- Use the bug report or feature request templates.
- Report security vulnerabilities privately as described in [SECURITY.md](SECURITY.md), not in a public issue.
- Security fixes follow the normal branch flow: they merge into `dev` through a PR and reach release-only `main` through a promotion PR from `dev`.

## Code conventions

- TypeScript is strict ES2022 with NodeNext modules. Tests use the built-in `node:test` runner and `node:assert/strict`.
- Lint and formatting are enforced by Biome (`biome.json`). Run `npm run lint` or apply fixes locally.
- Keep runtime dependencies minimal; prefer Node.js built-ins.
- Do not rewrite historical documents in `docs/plans/`; add notes or new documents instead.
