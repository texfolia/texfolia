import data from "./starters.json";
import type { Starter } from "./types";

export type { Starter, StarterFile, StarterSummary } from "./types";

/**
 * Every built-in starter with its files, in the order the new-project dialog
 * lists them. Browsers should import `@texfolia/templates/catalog` instead.
 */
export const starters: readonly Starter[] = data as readonly Starter[];

export function findStarter(id: string): Starter | undefined {
  return starters.find((starter) => starter.id === id);
}
