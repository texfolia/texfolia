/**
 * Splits a Durable Object's single alarm into duties, each with its own time. An
 * object with no duty planned has no alarm, so it can stay asleep.
 */
export class DutyAlarm<Duty extends string> {
  private cache: Map<Duty, number> | null = null;

  constructor(private storage: DurableObjectStorage) {
    storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS alarms (duty TEXT PRIMARY KEY, at INTEGER NOT NULL)",
    );
  }

  private load() {
    if (this.cache) return this.cache;
    const rows = this.storage.sql
      .exec<{ duty: Duty; at: number }>("SELECT duty, at FROM alarms")
      .toArray();
    this.cache = new Map(rows.map((entry) => [entry.duty, entry.at]));
    return this.cache;
  }

  planned(duty: Duty) {
    return this.load().get(duty) ?? null;
  }

  /** Schedules a duty, replacing its earlier time. */
  async plan(duty: Duty, at: number) {
    const scheduled = Math.ceil(at);
    const duties = this.load();
    if (duties.get(duty) !== scheduled) {
      this.storage.sql.exec(
        "INSERT OR REPLACE INTO alarms VALUES (?, ?)",
        duty,
        scheduled,
      );
      duties.set(duty, scheduled);
    }
    await this.setNext();
  }

  /** Schedules a duty unless it is already due by then. */
  async planBy(duty: Duty, at: number) {
    const planned = this.planned(duty);
    if (planned === null || planned > at) await this.plan(duty, at);
  }

  due(duty: Duty, now: number) {
    const planned = this.planned(duty);
    return planned !== null && planned <= now;
  }

  /** Forgets a duty that ran, unless it was planned again meanwhile. */
  done(duty: Duty, now: number) {
    const duties = this.load();
    const planned = duties.get(duty);
    if (planned === undefined || planned > now) return;
    this.storage.sql.exec(
      "DELETE FROM alarms WHERE duty = ? AND at <= ?",
      duty,
      now,
    );
    duties.delete(duty);
  }

  idle() {
    return this.load().size === 0;
  }

  async setNext() {
    const at = Math.min(...this.load().values());
    if (Number.isFinite(at)) await this.storage.setAlarm(at);
  }
}
