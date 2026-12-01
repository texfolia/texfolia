// Fakes for tests of the settings stores.
import type { AccountText, StorageApi } from "./settings.functions";

/** A document text held in memory, as the browser's Yjs text would be. */
export function fakeText(initial = "{}\n") {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next: string) {
      value = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    async replace(next) {
      this.set(next);
    },
  } satisfies AccountText & { set(next: string): void };
}

export function memoryStorage(): StorageApi & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
  };
}
