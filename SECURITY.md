# Security Policy

## Supported versions

AdFuse is in early bootstrap. Security fixes are integrated through the default integration branch `dev` via pull request, and reach release-only `main` through a promotion PR from `dev`. Security fixes are applied until versioned releases begin.

## Reporting a vulnerability

Please report security issues privately through GitHub's private vulnerability reporting:

<https://github.com/Theorvane/AdFuse/security/advisories/new>

Do not open a public issue for a vulnerability, and do not include secrets, tokens, or personal data in public issues or pull requests.

Include as much detail as you can:

- A description of the issue and its impact.
- Steps to reproduce or a proof of concept.
- Affected files, versions, or commit hashes.
- Any suggested mitigation.

## Areas of concern

Reports are especially valuable for:

- Secret or credential leakage in tracked files, logs, or CI output.
- Bypassing the review/approval gate before publishing or before paid generation calls.
- Accidental public exposure of generated media when external hosting should be OFF by default.
- Unsafe handling of untrusted webpage, app, or manual input.
- Publishing adapter flaws such as duplicate sends, missing retries, or incorrect receipts.
