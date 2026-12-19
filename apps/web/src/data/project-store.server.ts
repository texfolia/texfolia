import type { CompilerCookieStore } from "~/server/builds/compiler";
import {
  parseCoordinatorBuild,
  type RecentJobStore,
} from "~/server/builds/coordinator";

export class ProjectBuildStore {
  private cachedMetadataVersion: number | null = null;

  constructor(private readonly storage: DurableObjectStorage) {
    storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS identity (projectId TEXT PRIMARY KEY)",
    );
    storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS state_chunks (part INTEGER PRIMARY KEY, value TEXT NOT NULL)",
    );
    storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS recent_jobs (id TEXT PRIMARY KEY, seq INTEGER NOT NULL, data TEXT NOT NULL)",
    );
    storage.sql.exec(
      "CREATE INDEX IF NOT EXISTS recent_jobs_by_seq ON recent_jobs (seq)",
    );
    storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS metadata (id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL)",
    );
    // Cloud Run's session-affinity cookie, so a build after hibernation still
    // reaches the instance that holds the project warm.
    storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS compiler_cookies (id INTEGER PRIMARY KEY CHECK (id = 1), value TEXT NOT NULL)",
    );
  }

  metadataVersion(): number {
    if (this.cachedMetadataVersion !== null) return this.cachedMetadataVersion;
    const version =
      this.storage.sql
        .exec<{ version: number }>("SELECT version FROM metadata WHERE id = 1")
        .toArray()[0]?.version ?? 0;
    this.cachedMetadataVersion = version;
    return version;
  }

  bumpMetadataVersion(): number {
    const next = this.metadataVersion() + 1;
    this.storage.sql.exec(
      "INSERT OR REPLACE INTO metadata (id, version) VALUES (1, ?)",
      next,
    );
    this.cachedMetadataVersion = next;
    return next;
  }

  projectId() {
    const [identity] = this.storage.sql
      .exec<{ projectId: string }>("SELECT projectId FROM identity LIMIT 1")
      .toArray();
    return identity?.projectId ?? null;
  }

  cookies(): CompilerCookieStore {
    const { sql } = this.storage;
    return {
      load: () =>
        sql
          .exec<{ value: string }>(
            "SELECT value FROM compiler_cookies WHERE id = 1",
          )
          .toArray()[0]?.value ?? null,
      save: (value) => {
        sql.exec(
          "INSERT OR REPLACE INTO compiler_cookies (id, value) VALUES (1, ?)",
          value,
        );
      },
    };
  }

  coordinatorState(projectId: string): {
    saved: string | null;
    recentJobs: RecentJobStore;
    save(value: string): void;
  } {
    const { sql } = this.storage;
    const rows = sql
      .exec<{ part: number; value: string }>(
        "SELECT part, value FROM state_chunks ORDER BY part",
      )
      .toArray();
    const savedChunks = new Map<number, string>(
      rows.map((row) => [row.part, row.value]),
    );
    let lastSaved = rows.map((row) => row.value).join("");
    let identitySaved = rows.length > 0;
    let recentJobSeq =
      sql
        .exec<{ maxSeq: number }>(
          "SELECT coalesce(max(seq), 0) AS maxSeq FROM recent_jobs",
        )
        .toArray()[0]?.maxSeq ?? 0;
    return {
      saved: lastSaved || null,
      recentJobs: {
        get: (id) => {
          const row = sql
            .exec<{ data: string }>(
              "SELECT data FROM recent_jobs WHERE id = ?",
              id,
            )
            .toArray()[0];
          return row ? parseCoordinatorBuild(row.data) : null;
        },
        put: (job, maxCount) => {
          const seq = ++recentJobSeq;
          this.storage.transactionSync(() => {
            sql.exec(
              "INSERT OR REPLACE INTO recent_jobs (id, seq, data) VALUES (?, ?, ?)",
              job.id,
              seq,
              JSON.stringify(job),
            );
            sql.exec(
              "DELETE FROM recent_jobs WHERE id NOT IN (SELECT id FROM recent_jobs ORDER BY seq DESC LIMIT ?)",
              maxCount,
            );
          });
        },
        clear: () => {
          sql.exec("DELETE FROM recent_jobs");
        },
      },
      save: (value) => {
        if (value === lastSaved) return;
        const nextChunks = new Map<number, string>();
        for (let offset = 0; offset < value.length;) {
          let end = Math.min(offset + 64_000, value.length);
          const last = value.charCodeAt(end - 1);
          if (last >= 0xd800 && last <= 0xdbff) end--;
          nextChunks.set(offset, value.slice(offset, end));
          offset = end;
        }
        // Chunk snapshots below SQLite's per-row limit, writing only changed chunks.
        this.storage.transactionSync(() => {
          for (const part of savedChunks.keys()) {
            if (!nextChunks.has(part))
              sql.exec("DELETE FROM state_chunks WHERE part = ?", part);
          }
          for (const [part, chunk] of nextChunks) {
            if (savedChunks.get(part) !== chunk)
              sql.exec(
                "INSERT OR REPLACE INTO state_chunks VALUES (?, ?)",
                part,
                chunk,
              );
          }
          if (!identitySaved) {
            sql.exec("INSERT OR IGNORE INTO identity VALUES (?)", projectId);
            identitySaved = true;
          }
        });
        savedChunks.clear();
        for (const [part, chunk] of nextChunks) savedChunks.set(part, chunk);
        lastSaved = value;
      },
    };
  }
}
