import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const CHECK_SCRIPT = fileURLToPath(new URL("../scripts/check.mjs", import.meta.url));
const SENTINEL_MARKER = "S3CR3T";
const SYNTHETIC_TOKEN = ["gh", "p_", SENTINEL_MARKER, "A".repeat(40)].join("");

function git(cwd: string, args: string[]): void {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  }
}

function createTempRepo(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "adfuse-check-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  git(dir, ["init", "-q"]);
  mkdirSync(join(dir, "scripts"), { recursive: true });
  copyFileSync(CHECK_SCRIPT, join(dir, "scripts", "check.mjs"));
  writeFileSync(join(dir, "README.md"), "# Fixture\n");
  git(dir, ["add", "README.md"]);
  git(dir, [
    "-c",
    "user.name=AdFuse Test",
    "-c",
    "user.email=test@example.invalid",
    "commit",
    "-qm",
    "init",
  ]);
  return dir;
}

function runHarness(
  cwd: string,
  flag: "--diff-only" | "--secret-only",
): { status: number | null; output: string } {
  const result = spawnSync(process.execPath, ["scripts/check.mjs", flag], {
    cwd,
    encoding: "utf8",
  });
  return {
    status: result.status,
    output: `${result.stdout ?? ""}\n${result.stderr ?? ""}`,
  };
}

describe("check harness output", () => {
  it("reports secret-scan hits without echoing matched content", (t) => {
    const repo = createTempRepo(t);
    writeFileSync(join(repo, "leak.txt"), `token=${SYNTHETIC_TOKEN}\n`);

    const { status, output } = runHarness(repo, "--secret-only");

    assert.notEqual(status, 0);
    assert.match(output, /leak\.txt:1: .*GitHub token/);
    assert.ok(!output.includes(SENTINEL_MARKER));
    assert.ok(!output.includes(SYNTHETIC_TOKEN));
  });

  it("detects secrets in staged content when the working copy is clean", (t) => {
    const repo = createTempRepo(t);
    writeFileSync(join(repo, "leak.txt"), `token=${SYNTHETIC_TOKEN}\n`);
    git(repo, ["add", "leak.txt"]);
    writeFileSync(join(repo, "leak.txt"), "token=harmless\n");

    const { status, output } = runHarness(repo, "--secret-only");

    assert.notEqual(status, 0);
    assert.match(output, /leak\.txt:1: .*GitHub token \(staged\)/);
    assert.ok(!output.includes(SENTINEL_MARKER));
    assert.ok(!output.includes(SYNTHETIC_TOKEN));
  });

  it("reports staged whitespace errors without echoing source lines", (t) => {
    const repo = createTempRepo(t);
    writeFileSync(join(repo, "whitespace.txt"), `${SYNTHETIC_TOKEN}   \n`);
    git(repo, ["add", "whitespace.txt"]);
    writeFileSync(join(repo, "whitespace.txt"), "clean working copy\n");

    const { status, output } = runHarness(repo, "--diff-only");

    assert.notEqual(status, 0);
    assert.match(output, /whitespace\.txt:1: trailing whitespace\./);
    assert.ok(!output.includes(SENTINEL_MARKER));
    assert.ok(!output.includes(SYNTHETIC_TOKEN));
  });
});
