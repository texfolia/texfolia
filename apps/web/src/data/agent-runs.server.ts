import type { TurnOutcome } from "./agent-turns.server";

const replayPageSize = 100;

type RunKey = { threadId: string; runId: string };
export type RunRecord = RunKey & {
  clientRunId: string;
  startedBy: string;
  startedAt: number;
};
export type ReplayChunk = { seq: number; payload: string };

export class AgentRuns {
  constructor(private readonly sql: SqlStorage) {
    sql.exec(`CREATE TABLE IF NOT EXISTS agent_runs (
      thread_id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      client_run_id TEXT NOT NULL,
      started_by TEXT NOT NULL,
      started_at INTEGER NOT NULL,
      status TEXT NOT NULL,
      finished_at INTEGER
    )`);
    sql.exec(`CREATE TABLE IF NOT EXISTS agent_chunks (
      thread_id TEXT NOT NULL,
      run_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      payload TEXT NOT NULL,
      PRIMARY KEY (thread_id, run_id, seq)
    )`);
  }

  start(run: RunRecord) {
    this.sql.exec("DELETE FROM agent_chunks WHERE thread_id = ?", run.threadId);
    this.sql.exec(
      "INSERT OR REPLACE INTO agent_runs (thread_id, run_id, client_run_id, started_by, started_at, status, finished_at) VALUES (?, ?, ?, ?, ?, 'running', NULL)",
      run.threadId,
      run.runId,
      run.clientRunId,
      run.startedBy,
      run.startedAt,
    );
  }

  find(threadId: string) {
    return this.sql
      .exec<{ run_id: string; status: string }>(
        "SELECT run_id, status FROM agent_runs WHERE thread_id = ?",
        threadId,
      )
      .toArray()[0];
  }

  saveChunks(run: RunKey, start: number, batch: string[]) {
    this.sql.exec(
      "INSERT OR REPLACE INTO agent_chunks (thread_id, run_id, seq, payload) SELECT ?, ?, ? + key, value FROM json_each(?)",
      run.threadId,
      run.runId,
      start,
      `[${batch.join(",")}]`,
    );
  }

  readChunks(threadId: string, runId: string, index: number) {
    return this.sql
      .exec<ReplayChunk>(
        "SELECT seq, payload FROM agent_chunks WHERE thread_id = ? AND run_id = ? AND seq >= ? ORDER BY seq ASC LIMIT ?",
        threadId,
        runId,
        index,
        replayPageSize,
      )
      .toArray();
  }

  finish(run: RunKey, outcome: TurnOutcome) {
    this.sql.exec(
      "UPDATE agent_runs SET status = ?, finished_at = ? WHERE thread_id = ? AND run_id = ?",
      outcome,
      Date.now(),
      run.threadId,
      run.runId,
    );
  }

  expired(cutoff: number) {
    return this.sql
      .exec<{ thread_id: string; run_id: string }>(
        "SELECT thread_id, run_id FROM agent_runs WHERE finished_at IS NOT NULL AND finished_at <= ?",
        cutoff,
      )
      .toArray();
  }

  remove(threadId: string, runId: string) {
    this.sql.exec(
      "DELETE FROM agent_chunks WHERE thread_id = ? AND run_id = ?",
      threadId,
      runId,
    );
    this.sql.exec(
      "DELETE FROM agent_runs WHERE thread_id = ? AND run_id = ?",
      threadId,
      runId,
    );
  }

  oldestFinishedAt() {
    return this.sql
      .exec<{ next_at: number | null }>(
        "SELECT MIN(finished_at) AS next_at FROM agent_runs WHERE finished_at IS NOT NULL",
      )
      .toArray()[0]?.next_at;
  }
}
