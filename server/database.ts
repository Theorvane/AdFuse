import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  isWorkspaceId,
  type Source,
  type SourceKind,
  type SourceProvenance,
  type WorkspaceId,
} from "../src/studio.ts";

export interface Migration {
  readonly id: string;
  readonly sql: string;
}

const SEED_TIMESTAMP = "2026-12-30T00:00:00.000Z";

export const STUDIO_MIGRATIONS: readonly Migration[] = [
  {
    id: "001_studio_sources_schema",
    sql: `
      CREATE TABLE workspaces (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE sources (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK (kind IN ('webpage', 'app', 'manual')),
        url TEXT,
        title TEXT,
        content TEXT NOT NULL CHECK (length(trim(content)) > 0),
        provenance TEXT NOT NULL CHECK (provenance IN ('pasted', 'explicit-sample', 'demo-seed')),
        revision INTEGER NOT NULL CHECK (revision >= 1),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX sources_workspace_updated_idx
        ON sources (workspace_id, updated_at DESC, id ASC);

      INSERT INTO workspaces (id, name, created_at) VALUES
        ('growth', 'Theorvane Growth', '${SEED_TIMESTAMP}'),
        ('launch', 'Theorvane Launch', '${SEED_TIMESTAMP}');
    `,
  },
  {
    id: "002_seed_demo_sources_once",
    sql: `
      INSERT INTO sources (
        id, workspace_id, kind, url, title, content, provenance, revision, created_at, updated_at
      ) VALUES
        (
          'seed-growth-product-page',
          'growth',
          'webpage',
          'https://example.com/theorvane-product',
          'Theorvane Product Page',
          'Theorvane turns product facts into short promotional videos for YouTube Shorts, Instagram Reels, and TikTok inbox drafts.
Paste source facts locally; the original link is stored only as an inert reference and is never fetched.',
          'demo-seed',
          1,
          '${SEED_TIMESTAMP}',
          '${SEED_TIMESTAMP}'
        ),
        (
          'seed-growth-manual',
          'growth',
          'manual',
          NULL,
          'Theorvane Studio Manual',
          'Step 1: Add a source link or paste product facts.
Step 2: Review extracted value propositions and edit corrections.
Step 3: Approve the exact creative and schedule before publishing.',
          'demo-seed',
          1,
          '${SEED_TIMESTAMP}',
          '${SEED_TIMESTAMP}'
        );
    `,
  },
];

export function applyMigrations(
  db: DatabaseSync,
  migrations: readonly Migration[] = STUDIO_MIGRATIONS,
): void {
  db.exec(
    "CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL)",
  );
  const applied = db.prepare("SELECT 1 AS present FROM schema_migrations WHERE id = ?");
  const record = db.prepare("INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)");

  for (const migration of migrations) {
    if (applied.get(migration.id) !== undefined) continue;
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(migration.sql);
      record.run(migration.id, new Date().toISOString());
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
}

export function openStudioDatabase(dbPath: string): DatabaseSync {
  const inMemory = dbPath === ":memory:";
  if (!inMemory) {
    mkdirSync(dirname(resolve(dbPath)), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  try {
    db.exec("PRAGMA foreign_keys = ON;");
    db.exec("PRAGMA busy_timeout = 5000;");
    if (!inMemory) db.exec("PRAGMA journal_mode = WAL;");
    applyMigrations(db);
  } catch (error) {
    db.close();
    throw error;
  }
  return db;
}

interface SourceRow {
  readonly id: string;
  readonly workspace_id: string;
  readonly kind: string;
  readonly url: string | null;
  readonly title: string | null;
  readonly content: string;
  readonly provenance: string;
  readonly revision: number;
  readonly created_at: string;
  readonly updated_at: string;
}

const SOURCE_COLUMNS = `
  id, workspace_id, kind, url, title, content, provenance, revision, created_at, updated_at
`;

function rowToSource(row: SourceRow): Source {
  if (!isWorkspaceId(row.workspace_id)) {
    throw new Error(`Stored source ${row.id} has an unknown workspace`);
  }
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    kind: row.kind as SourceKind,
    url: row.url,
    title: row.title,
    content: row.content,
    provenance: row.provenance as SourceProvenance,
    revision: Number(row.revision),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listStudioSources(db: DatabaseSync, workspaceId: WorkspaceId): Source[] {
  const rows = db
    .prepare(
      `SELECT ${SOURCE_COLUMNS}
       FROM sources
       WHERE workspace_id = ?
       ORDER BY updated_at DESC, id ASC`,
    )
    .all(workspaceId) as unknown as SourceRow[];
  return rows.map(rowToSource);
}

export function insertStudioSource(db: DatabaseSync, source: Source): void {
  db.prepare(
    `INSERT INTO sources (
       id, workspace_id, kind, url, title, content, provenance, revision, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    source.id,
    source.workspaceId,
    source.kind,
    source.url,
    source.title,
    source.content,
    source.provenance,
    source.revision,
    source.createdAt,
    source.updatedAt,
  );
}

export interface StudioSourceUpdate {
  readonly sourceId: string;
  readonly workspaceId: WorkspaceId;
  readonly expectedRevision: number;
  readonly kind: SourceKind;
  readonly url: string | null;
  readonly title: string | null;
  readonly content: string;
  readonly provenance: SourceProvenance;
  readonly updatedAt: string;
}

export function updateStudioSource(db: DatabaseSync, update: StudioSourceUpdate): Source | null {
  // Revision-checked metadata edits keep the previous provenance while the
  // normalized content is unchanged; replacing content applies the new origin.
  const result = db
    .prepare(
      `UPDATE sources
       SET kind = ?, url = ?, title = ?,
           provenance = CASE WHEN content = ? THEN provenance ELSE ? END,
           content = ?,
           revision = revision + 1,
           updated_at = ?
       WHERE id = ? AND workspace_id = ? AND revision = ?`,
    )
    .run(
      update.kind,
      update.url,
      update.title,
      update.content,
      update.provenance,
      update.content,
      update.updatedAt,
      update.sourceId,
      update.workspaceId,
      update.expectedRevision,
    );
  if (Number(result.changes) !== 1) return null;

  const row = db
    .prepare(`SELECT ${SOURCE_COLUMNS} FROM sources WHERE id = ? AND workspace_id = ?`)
    .get(update.sourceId, update.workspaceId) as unknown as SourceRow | undefined;
  return row === undefined ? null : rowToSource(row);
}
