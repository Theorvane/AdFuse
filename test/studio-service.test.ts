import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { TestContext } from "node:test";
import { describe, it } from "node:test";
import { applyMigrations, openStudioDatabase, STUDIO_MIGRATIONS } from "../server/database.ts";
import { createStudioService } from "../server/studio-service.ts";

function createTempDbPath(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "adfuse-studio-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, "nested", "studio.sqlite");
}

function createTempDatabasePath(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "adfuse-studio-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, "studio.sqlite");
}

describe("studio database migrations and persistence", () => {
  it("seeds deterministic demo sources once and survives restart", (t) => {
    const dbPath = createTempDbPath(t);

    const firstDb = openStudioDatabase(dbPath);
    const firstService = createStudioService(firstDb);
    const firstGrowth = firstService.listSources("growth");
    assert.equal(firstGrowth.ok, true);
    if (!firstGrowth.ok) return;
    assert.deepEqual(
      firstGrowth.sources.map((source) => [source.id, source.provenance, source.revision]),
      [
        ["seed-growth-manual", "demo-seed", 1],
        ["seed-growth-product-page", "demo-seed", 1],
      ],
    );
    assert.equal(firstGrowth.sources[1]?.url, "https://example.com/theorvane-product");

    const launch = firstService.listSources("launch");
    assert.equal(launch.ok, true);
    if (launch.ok) assert.deepEqual(launch.sources, []);

    applyMigrations(firstDb);
    const created = firstService.saveSource("growth", {
      input: {
        kind: "app",
        url: "https://example.com/app",
        title: "Example App",
        content: "Pasted app facts that must be stored as inert text.",
      },
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    assert.equal(created.created, true);
    assert.equal(created.source.revision, 1);
    assert.equal(created.source.provenance, "pasted");
    assert.equal(created.source.url, "https://example.com/app");
    firstDb.close();

    const secondDb = openStudioDatabase(dbPath);
    const secondService = createStudioService(secondDb);
    const persisted = secondService.listSources("growth");
    assert.equal(persisted.ok, true);
    if (!persisted.ok) return;
    assert.equal(persisted.sources.length, 3);
    assert.equal(new Set(persisted.sources.map((source) => source.id)).size, 3);
    assert.ok(persisted.sources.some((source) => source.id === created.source.id));
    const migrated = secondDb
      .prepare("SELECT id FROM schema_migrations ORDER BY id")
      .all() as unknown as { id: string }[];
    assert.deepEqual(
      migrated.map((row) => row.id),
      STUDIO_MIGRATIONS.map((migration) => migration.id),
    );
    secondDb.close();
  });

  it("rolls back a failed migration atomically and does not record it", (t) => {
    const dir = mkdtempSync(join(tmpdir(), "adfuse-studio-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const db = new DatabaseSync(join(dir, "atomic.sqlite"));
    t.after(() => db.close());

    assert.throws(() =>
      applyMigrations(db, [
        {
          id: "900_atomic_probe",
          sql: `
            CREATE TABLE atomic_probe (id INTEGER PRIMARY KEY, value TEXT NOT NULL);
            INSERT INTO atomic_probe (value) VALUES ('partial state');
            INSERT INTO missing_table (value) VALUES ('must fail');
          `,
        },
      ]),
    );

    const probeTable = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'atomic_probe'")
      .get();
    assert.equal(probeTable, undefined);
    const recorded = db
      .prepare("SELECT id FROM schema_migrations WHERE id = '900_atomic_probe'")
      .get();
    assert.equal(recorded, undefined);
  });
});

describe("studio source service", () => {
  it("validates invalid URLs and inputs server-side without writing", (t) => {
    const db = openStudioDatabase(createTempDatabasePath(t));
    t.after(() => db.close());
    const service = createStudioService(db);

    const badUrl = service.saveSource("growth", {
      input: { kind: "webpage", url: "javascript:alert(1)", content: "facts" },
    });
    assert.equal(badUrl.ok, false);
    if (!badUrl.ok) {
      assert.equal(badUrl.code, "invalid");
      assert.ok(badUrl.issues?.some((issue) => issue.includes("valid http(s) URL")));
    }

    const noSource = service.saveSource("growth", {
      input: { kind: "app", title: "Neither URL nor content" },
    });
    assert.equal(noSource.ok, false);

    const unknownWorkspace = service.saveSource("other", {
      input: { kind: "manual", content: "facts" },
    });
    assert.equal(unknownWorkspace.ok, false);

    const list = service.listSources("growth");
    assert.equal(list.ok, true);
    if (list.ok) assert.equal(list.sources.length, 2);
  });

  it("asks for text or an explicit sample for URL-only input", (t) => {
    const db = openStudioDatabase(createTempDatabasePath(t));
    t.after(() => db.close());
    const service = createStudioService(db);

    const urlOnly = service.saveSource("growth", {
      input: { kind: "webpage", url: "https://example.com/only" },
    });
    assert.equal(urlOnly.ok, false);
    if (!urlOnly.ok) {
      assert.equal(urlOnly.code, "invalid");
      assert.match(urlOnly.message, /URL-only input needs pasted text or an explicit sample/);
      assert.match(urlOnly.issues?.[0] ?? "", /explicit sample option/);
    }

    const sample = service.saveSource("growth", {
      input: { kind: "app", url: "https://example.com/only", title: "Explicit Sample" },
      useSample: true,
    });
    assert.equal(sample.ok, true);
    if (!sample.ok) return;
    assert.equal(sample.source.provenance, "explicit-sample");
    assert.equal(sample.source.url, "https://example.com/only");
    assert.match(sample.source.content, /Explicit sample for app: Explicit Sample/);
    assert.match(sample.source.content, /no page or document was fetched/);
  });

  it("stores pasted facts with provenance and allows corrected edits with revisions", (t) => {
    const db = openStudioDatabase(createTempDatabasePath(t));
    t.after(() => db.close());
    const service = createStudioService(db);

    const created = service.saveSource("growth", {
      input: {
        kind: "manual",
        title: "  Product Manual  ",
        content: "  Step 1: paste facts.\n<img src=x onerror=alert(1)> inert text.  ",
      },
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    assert.equal(created.source.title, "Product Manual");
    assert.equal(created.source.provenance, "pasted");
    assert.equal(created.source.revision, 1);
    assert.equal(created.source.url, null);
    assert.match(created.source.content, /<img src=x onerror=alert\(1\)>/);

    const edited = service.saveSource("growth", {
      sourceId: created.source.id,
      expectedRevision: 1,
      input: {
        kind: "manual",
        title: "Product Manual · Corrected",
        url: "https://example.com/manual",
        content: "Corrected facts supplied by the user.",
      },
    });
    assert.equal(edited.ok, true);
    if (!edited.ok) return;
    assert.equal(edited.created, false);
    assert.equal(edited.source.id, created.source.id);
    assert.equal(edited.source.revision, 2);
    assert.equal(edited.source.createdAt, created.source.createdAt);
    assert.equal(edited.source.url, "https://example.com/manual");
    assert.equal(edited.source.title, "Product Manual · Corrected");
    assert.equal(edited.source.content, "Corrected facts supplied by the user.");
    assert.equal(edited.source.provenance, "pasted");

    const stale = service.saveSource("growth", {
      sourceId: created.source.id,
      expectedRevision: 1,
      input: { kind: "manual", content: "Stale overwrite attempt" },
    });
    assert.equal(stale.ok, false);
    if (!stale.ok) assert.equal(stale.code, "conflict");

    const listed = service.listSources("growth");
    assert.equal(listed.ok, true);
    if (listed.ok) {
      const stored = listed.sources.find((source) => source.id === created.source.id);
      assert.equal(stored?.revision, 2);
      assert.equal(stored?.content, "Corrected facts supplied by the user.");
    }
  });

  it("preserves sample and demo provenance on metadata edits and updates it for content replacement", (t) => {
    const db = openStudioDatabase(createTempDatabasePath(t));
    t.after(() => db.close());
    const service = createStudioService(db);

    const sample = service.saveSource("launch", {
      input: {
        kind: "webpage",
        url: "https://example.com/sample",
        title: "Sample Start",
      },
      useSample: true,
    });
    assert.equal(sample.ok, true);
    if (!sample.ok) return;
    assert.equal(sample.source.provenance, "explicit-sample");
    assert.match(sample.source.content, /Explicit sample for webpage: Sample Start/);

    const renamedSample = service.saveSource("launch", {
      sourceId: sample.source.id,
      expectedRevision: 1,
      input: {
        kind: "webpage",
        url: sample.source.url,
        title: "Sample Renamed",
        content: `  ${sample.source.content}  `,
      },
    });
    assert.equal(renamedSample.ok, true);
    if (!renamedSample.ok) return;
    assert.equal(renamedSample.source.revision, 2);
    assert.equal(renamedSample.source.title, "Sample Renamed");
    assert.equal(renamedSample.source.content, sample.source.content);
    assert.equal(renamedSample.source.provenance, "explicit-sample");

    const staleSample = service.saveSource("launch", {
      sourceId: sample.source.id,
      expectedRevision: 1,
      input: {
        kind: "webpage",
        url: sample.source.url,
        title: "Stale Rename",
        content: "Stale overwrite must be rejected",
      },
    });
    assert.equal(staleSample.ok, false);
    if (!staleSample.ok) assert.equal(staleSample.code, "conflict");
    const launchAfterStale = service.listSources("launch");
    assert.equal(launchAfterStale.ok, true);
    if (launchAfterStale.ok) {
      const stored = launchAfterStale.sources.find((item) => item.id === sample.source.id);
      assert.equal(stored?.revision, 2);
      assert.equal(stored?.title, "Sample Renamed");
      assert.equal(stored?.content, sample.source.content);
      assert.equal(stored?.provenance, "explicit-sample");
    }

    const replacedSample = service.saveSource("launch", {
      sourceId: sample.source.id,
      expectedRevision: 2,
      input: {
        kind: "webpage",
        url: sample.source.url,
        title: "Sample Flattened",
        content: "User replaced the sample facts",
      },
    });
    assert.equal(replacedSample.ok, true);
    if (!replacedSample.ok) return;
    assert.equal(replacedSample.source.revision, 3);
    assert.equal(replacedSample.source.provenance, "pasted");
    assert.equal(replacedSample.source.content, "User replaced the sample facts");

    const growthList = service.listSources("growth");
    assert.equal(growthList.ok, true);
    if (!growthList.ok) return;
    const seed = growthList.sources.find((item) => item.id === "seed-growth-manual");
    assert.ok(seed);
    if (seed === undefined) return;
    assert.equal(seed.provenance, "demo-seed");

    const renamedSeed = service.saveSource("growth", {
      sourceId: seed.id,
      expectedRevision: 1,
      input: { kind: "manual", title: "Renamed Demo Seed", content: seed.content },
    });
    assert.equal(renamedSeed.ok, true);
    if (!renamedSeed.ok) return;
    assert.equal(renamedSeed.source.revision, 2);
    assert.equal(renamedSeed.source.title, "Renamed Demo Seed");
    assert.equal(renamedSeed.source.content, seed.content);
    assert.equal(renamedSeed.source.provenance, "demo-seed");

    const replacedSeed = service.saveSource("growth", {
      sourceId: seed.id,
      expectedRevision: 2,
      input: {
        kind: "manual",
        title: "Renamed Demo Seed",
        content: "Replaced demo facts supplied by the user",
      },
    });
    assert.equal(replacedSeed.ok, true);
    if (!replacedSeed.ok) return;
    assert.equal(replacedSeed.source.revision, 3);
    assert.equal(replacedSeed.source.provenance, "pasted");
    assert.equal(replacedSeed.source.content, "Replaced demo facts supplied by the user");

    const staleSeed = service.saveSource("growth", {
      sourceId: seed.id,
      expectedRevision: 2,
      input: { kind: "manual", title: "Stale Seed Edit", content: "Stale text" },
    });
    assert.equal(staleSeed.ok, false);
    if (!staleSeed.ok) assert.equal(staleSeed.code, "conflict");
  });

  it("isolates workspaces for reads, creates, and cross-workspace edits", (t) => {
    const db = openStudioDatabase(createTempDatabasePath(t));
    t.after(() => db.close());
    const service = createStudioService(db);

    const growthCreated = service.saveSource("growth", {
      input: { kind: "webpage", url: "https://example.com/growth", content: "Growth facts" },
    });
    assert.equal(growthCreated.ok, true);
    if (!growthCreated.ok) return;

    const launchCreated = service.saveSource("launch", {
      input: { kind: "app", url: "https://example.com/launch", content: "Launch facts" },
    });
    assert.equal(launchCreated.ok, true);
    if (!launchCreated.ok) return;

    const growthList = service.listSources("growth");
    const launchList = service.listSources("launch");
    assert.equal(growthList.ok, true);
    assert.equal(launchList.ok, true);
    if (!growthList.ok || !launchList.ok) return;
    assert.equal(
      growthList.sources.some((source) => source.id === launchCreated.source.id),
      false,
    );
    assert.equal(
      launchList.sources.some((source) => source.id === growthCreated.source.id),
      false,
    );
    assert.deepEqual(
      launchList.sources.map((source) => source.id),
      [launchCreated.source.id],
    );

    const crossWorkspaceEdit = service.saveSource("launch", {
      sourceId: growthCreated.source.id,
      expectedRevision: 1,
      input: { kind: "webpage", content: "Cross-workspace overwrite" },
    });
    assert.equal(crossWorkspaceEdit.ok, false);
    if (!crossWorkspaceEdit.ok) assert.equal(crossWorkspaceEdit.code, "conflict");

    const growthAfter = service.listSources("growth");
    assert.equal(growthAfter.ok, true);
    if (growthAfter.ok) {
      const stored = growthAfter.sources.find((source) => source.id === growthCreated.source.id);
      assert.equal(stored?.content, "Growth facts");
      assert.equal(stored?.revision, 1);
    }
  });

  it("stores URL references without fetching them", async (t) => {
    let hits = 0;
    const target = createServer((_req, res) => {
      hits += 1;
      res.writeHead(200, { "Content-Type": "text/plain" }).end("should never be fetched");
    });
    await new Promise<void>((resolvePromise) => target.listen(0, "127.0.0.1", resolvePromise));
    t.after(
      () =>
        new Promise<void>((resolvePromise) => {
          target.close(() => resolvePromise());
        }),
    );
    const address = target.address();
    if (typeof address !== "object" || address === null) throw new Error("probe address missing");
    const url = `http://127.0.0.1:${address.port}/never-fetch`;

    const db = openStudioDatabase(createTempDatabasePath(t));
    t.after(() => db.close());
    const service = createStudioService(db);
    const pasted = service.saveSource("growth", {
      input: { kind: "webpage", url, title: "Inert Reference", content: "Pasted facts only." },
    });
    assert.equal(pasted.ok, true);
    if (pasted.ok) assert.equal(pasted.source.url, url);

    const sampled = service.saveSource("growth", {
      input: { kind: "webpage", url },
      useSample: true,
    });
    assert.equal(sampled.ok, true);
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 30));
    assert.equal(hits, 0);
  });
});
