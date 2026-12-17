import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";

import styles from "~/styles/settings.module.css";

export function usageUrl(
  path: string,
  search: string,
  patch: Record<string, string | null | undefined> = {},
) {
  const query = new URLSearchParams(search);
  for (const [name, value] of Object.entries(patch)) {
    if (value) query.set(name, value);
    else query.delete(name);
  }
  return query.size ? `${path}?${query}` : path;
}

export function UsageTable(props: {
  title: string;
  columns: readonly string[];
  rows: readonly JSX.Element[][];
  empty?: string;
}) {
  return (
    <section class={styles.group}>
      <h2>{props.title}</h2>
      <Show
        when={props.rows.length}
        fallback={
          <p class={[styles.panel, "text-muted-foreground"]}>
            {props.empty ?? "No activity in this period."}
          </p>
        }
      >
        <div class={[styles.items, "overflow-auto"]}>
          <table class="w-full text-start text-sm" aria-label={props.title}>
            <thead class="bg-muted">
              <tr>
                <For each={props.columns}>
                  {(column) => (
                    <th scope="col" class="px-3 py-2">
                      {column}
                    </th>
                  )}
                </For>
              </tr>
            </thead>
            <tbody class="divide-divider divide-y tabular-nums">
              <For each={props.rows}>
                {(row) => (
                  <tr>
                    <For each={row}>
                      {(cell) => <td class="px-3 py-2">{cell}</td>}
                    </For>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </div>
      </Show>
    </section>
  );
}
