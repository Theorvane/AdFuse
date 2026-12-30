#!/usr/bin/env node
/**
 * Repository verification harness for AdFuse.
 *
 * Default mode:
 *   1. Diff whitespace check
 *   2. Required repository files check
 *   3. Tracked-file secret scan
 *   4. Typecheck, lint, and tests (via npm scripts)
 *
 * `--diff-only` runs only the diff whitespace check.
 *
 * Uses only Node.js built-ins so it works offline after `npm ci`.
 */

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DIFF_ONLY = process.argv.includes("--diff-only");

const REQUIRED_FILES = [
  "README.md",
  "LICENSE",
  "AGENTS.md",
  "CLAUDE.md",
  "CONTRIBUTING.md",
  "SECURITY.md",
  ".editorconfig",
  ".gitignore",
  ".gitattributes",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "biome.json",
  "src/index.ts",
  "test/smoke.test.ts",
  "scripts/check.mjs",
  "docs/architecture.md",
  "docs/plans/2026-12-29-legacy-content-studio-design.md",
  "docs/plans/2026-12-29-legacy-content-studio-plan.md",
  ".github/PULL_REQUEST_TEMPLATE.md",
  ".github/ISSUE_TEMPLATE/bug_report.yml",
  ".github/ISSUE_TEMPLATE/feature_request.yml",
  ".github/dependabot.yml",
  ".github/workflows/ci.yml",
];

const failures = [];

function reportFailure(section, message) {
  failures.push(`${section}: ${message}`);
}

function git(args, { allowFailure = false, input = undefined } = {}) {
  const result = spawnSync("git", args, {
    cwd: ROOT,
    encoding: "utf8",
    input,
    maxBuffer: 20 * 1024 * 1024,
  });
  if (result.error) {
    if (allowFailure) return null;
    throw result.error;
  }
  if (result.status !== 0 && !allowFailure) {
    throw new Error(`git ${args.join(" ")} failed: ${result.stderr || result.stdout}`);
  }
  return result;
}

function isGitRepo() {
  const result = git(["rev-parse", "--is-inside-work-tree"], { allowFailure: true });
  return result !== null && result.status === 0 && result.stdout.trim() === "true";
}

function resolveBaseRef() {
  for (const candidate of ["refs/remotes/origin/dev", "refs/remotes/origin/main", "dev", "main"]) {
    const probe = git(["rev-parse", "--verify", "--quiet", `${candidate}^{commit}`], {
      allowFailure: true,
    });
    if (probe !== null && probe.status === 0) {
      return candidate;
    }
  }
  return null;
}

function checkDiffWhitespace() {
  if (!isGitRepo()) {
    console.log("[diff-check] skipped: not a git repository");
    return;
  }

  const targets = [];
  const baseRef = resolveBaseRef();
  if (baseRef !== null) {
    const mergeBase = git(["merge-base", baseRef, "HEAD"], { allowFailure: true });
    if (mergeBase !== null && mergeBase.status === 0) {
      targets.push([`branch diff vs ${baseRef}`, ["diff", "--check", mergeBase.stdout.trim()]]);
    }
  }
  targets.push(["working tree diff", ["diff", "--check"]]);
  targets.push(["staged diff", ["diff", "--cached", "--check"]]);

  for (const [label, args] of targets) {
    const result = git(args, { allowFailure: true });
    if (result === null || result.status !== 0) {
      const detail =
        result === null
          ? "git failed"
          : result.stdout.trim() || result.stderr.trim() || "whitespace errors";
      reportFailure("diff-check", `${label}: ${detail}`);
    }
  }

  // Also catch trailing whitespace in untracked, non-ignored files before they are staged.
  const untracked = git(["ls-files", "--others", "--exclude-standard", "-z"], {
    allowFailure: true,
  });
  if (untracked !== null && untracked.status === 0) {
    for (const file of untracked.stdout.split("\0").filter(Boolean)) {
      const fullPath = join(ROOT, file);
      if (!existsSync(fullPath) || statSync(fullPath).size > 1024 * 1024) continue;
      const buffer = readFileSync(fullPath);
      if (buffer.includes(0)) continue;
      const lines = buffer.toString("utf8").split("\n");
      lines.forEach((line, index) => {
        if (/[ \t]+$/.test(line.replace(/\r$/, ""))) {
          reportFailure(
            "diff-check",
            `${file}:${index + 1}: trailing whitespace in untracked file`,
          );
        }
      });
    }
  }

  if (failures.length === 0) {
    console.log("[diff-check] ok");
  }
}

function checkRequiredFiles() {
  let ok = true;
  for (const file of REQUIRED_FILES) {
    const fullPath = join(ROOT, file);
    if (!existsSync(fullPath)) {
      reportFailure("required-files", `missing ${file}`);
      ok = false;
      continue;
    }
    const stat = statSync(fullPath);
    if (!stat.isFile() || stat.size === 0) {
      reportFailure("required-files", `${file} must be a non-empty file`);
      ok = false;
    }
  }
  if (ok) {
    console.log(`[required-files] ok (${REQUIRED_FILES.length} files)`);
  }
}

function listScannableFiles() {
  const files = new Set();
  const tracked = git(["ls-files", "-z"], { allowFailure: true });
  if (tracked !== null && tracked.status === 0) {
    for (const file of tracked.stdout.split("\0").filter(Boolean)) files.add(file);
  }
  const untracked = git(["ls-files", "--others", "--exclude-standard", "-z"], {
    allowFailure: true,
  });
  if (untracked !== null && untracked.status === 0) {
    for (const file of untracked.stdout.split("\0").filter(Boolean)) files.add(file);
  }
  return [...files].sort();
}

function checkSecrets() {
  if (!isGitRepo()) {
    console.log("[secret-scan] skipped: not a git repository");
    return;
  }

  // Patterns are constructed so this file never matches its own rules.
  const secretPatterns = [
    ["GitHub token", new RegExp("gh" + "[pousr]_[A-Za-z0-9]{36,}")],
    ["GitHub fine-grained token", new RegExp("github" + "_pat_[A-Za-z0-9_]{22,}")],
    ["OpenAI-style secret key", new RegExp("sk" + "-[A-Za-z0-9_-]{20,}")],
    ["AWS access key id", new RegExp("AK" + "IA[0-9A-Z]{16}")],
    ["Slack token", new RegExp("xo" + "x[baprs]-[A-Za-z0-9-]{10,}")],
    ["Google API key", new RegExp("AI" + "za[0-9A-Za-z_-]{35}")],
    ["GitLab token", new RegExp("gl" + "pat-[A-Za-z0-9_-]{20,}")],
    ["npm token", new RegExp("npm" + "_[A-Za-z0-9]{36,}")],
    ["private key block", new RegExp("-----BEGIN " + "(?:[A-Z ]+)?PRIVATE KEY-----")],
  ];

  let hits = 0;
  let scanned = 0;

  for (const file of listScannableFiles()) {
    const name = basename(file);
    if (name === ".env" || (name.startsWith(".env.") && name !== ".env.example")) {
      reportFailure("secret-scan", `${file}: environment file must not be tracked`);
      hits += 1;
      continue;
    }
    const fullPath = join(ROOT, file);
    if (!existsSync(fullPath) || !statSync(fullPath).isFile()) continue;
    const stat = statSync(fullPath);
    if (stat.size === 0 || stat.size > 1024 * 1024) continue;

    const buffer = readFileSync(fullPath);
    if (buffer.includes(0)) continue; // binary file
    const text = buffer.toString("utf8");
    scanned += 1;

    const lines = text.split("\n");
    for (const [label, pattern] of secretPatterns) {
      const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`;
      const globalPattern = new RegExp(pattern.source, flags);
      lines.forEach((line, index) => {
        if (globalPattern.test(line)) {
          reportFailure(
            "secret-scan",
            `${relative(".", file)}:${index + 1}: looks like a ${label}`,
          );
          hits += 1;
        }
      });
    }
  }

  if (hits === 0) {
    console.log(`[secret-scan] ok (${scanned} text files scanned)`);
  }
}

function runNpmScript(script) {
  const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
  console.log(`[run] npm run ${script}`);
  const result = spawnSync(npmCommand, ["run", "--silent", script], {
    cwd: ROOT,
    stdio: "inherit",
  });
  if (result.error) {
    reportFailure("npm", `npm run ${script} failed to start: ${result.error.message}`);
    return;
  }
  if (result.status !== 0) {
    reportFailure("npm", `npm run ${script} exited with status ${result.status}`);
  }
}

checkDiffWhitespace();

if (!DIFF_ONLY) {
  checkRequiredFiles();
  checkSecrets();
  for (const script of ["typecheck", "lint", "test"]) {
    runNpmScript(script);
  }
}

if (failures.length > 0) {
  console.error("\nRepository check failed:");
  for (const failure of failures) {
    console.error(`- ${failure}`);
  }
  process.exit(1);
}

if (DIFF_ONLY) {
  console.log("Diff check passed.");
} else {
  console.log("\nAll repository checks passed.");
}
