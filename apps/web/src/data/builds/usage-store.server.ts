import type { CompileSettlement } from "~/data/billing/prepaid-compile.server";

export class CompileUsageStore {
  constructor(private readonly sql: SqlStorage) {
    sql.exec(
      "CREATE TABLE IF NOT EXISTS usage (id INTEGER PRIMARY KEY CHECK (id = 1), value TEXT NOT NULL)",
    );
  }

  read() {
    return (
      this.sql
        .exec<{ value: string }>("SELECT value FROM usage WHERE id = 1")
        .toArray()[0]?.value ?? null
    );
  }

  write(value: string) {
    this.sql.exec("INSERT OR REPLACE INTO usage VALUES (1, ?)", value);
  }

  recordSettlement({ id, units, cost }: CompileSettlement) {
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS compile_settlement (id TEXT PRIMARY KEY, units TEXT NOT NULL, cost TEXT NOT NULL)",
    );
    this.sql.exec(
      "INSERT OR IGNORE INTO compile_settlement VALUES (?, ?, ?)",
      id,
      String(units),
      String(cost),
    );
  }

  pendingSettlements() {
    return this.sql
      .exec<{ id: string; units: string; cost: string }>(
        "SELECT id, units, cost FROM compile_settlement",
      )
      .toArray();
  }

  removeSettlement(id: string) {
    this.sql.exec("DELETE FROM compile_settlement WHERE id = ?", id);
  }

  hasPendingSettlements() {
    return (
      this.sql.exec("SELECT 1 FROM compile_settlement LIMIT 1").toArray()
        .length > 0
    );
  }
}
