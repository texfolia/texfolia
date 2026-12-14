import type { JSX } from "@solidjs/web";
import {
  constructTable,
  type RowData,
  type Table,
  type TableFeatures,
  type TableOptions,
} from "@tanstack/table-core";
import { createMemo } from "solid-js";

/**
 * A TanStack Table for Solid 2. `@tanstack/solid-table` targets Solid 1's
 * APIs, so this builds the table from `@tanstack/table-core` instead: the
 * options read signals, and the memo constructs a fresh table whenever one of
 * them changes. Keep every state slice in a signal (`state.<slice>` with its
 * `on<Slice>Change`) so the table never owns state a rebuild would lose.
 *
 * Rebuilding is cheap for a page of rows; a large or virtualized table wants
 * an adapter that patches options in place.
 */
export function createTable<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(
  options: () => TableOptions<TFeatures, TData>,
): () => Table<TFeatures, TData> {
  return createMemo(() => constructTable(options()));
}

/**
 * Renders a column's `header` or `cell`, which is either plain content or a
 * function of its context.
 */
export function renderTemplate<TContext>(
  template: string | ((context: TContext) => unknown) | undefined,
  context: TContext,
): JSX.Element {
  return (
    typeof template === "function" ? template(context) : template
  ) as JSX.Element;
}
