import { For } from "solid-js";

import styles from "./skeleton.module.css";

export function Skeleton(props: { class?: string }) {
  return <span aria-hidden="true" class={[styles.skeleton, props.class]} />;
}

export function SkeletonLines(props: { rows?: number; visual?: boolean }) {
  return (
    <span
      aria-busy="true"
      class={[styles.lines, props.visual && styles.visualLines]}
    >
      <For each={Array.from({ length: props.rows ?? 9 }, (_, i) => i)}>
        {() => (
          <span class={styles.line}>
            <Skeleton class={styles.lineFill} />
          </span>
        )}
      </For>
    </span>
  );
}

export function SkeletonRows(props: {
  rows?: number;
  detail?: boolean;
  compact?: boolean;
  outline?: boolean;
  icon?: boolean;
}) {
  return (
    <span aria-busy="true" class={styles.rows}>
      <For each={Array.from({ length: props.rows ?? 3 }, (_, i) => i)}>
        {() => (
          <span
            class={[
              styles.row,
              props.detail
                ? styles.detailRow
                : props.outline
                  ? styles.outlineRow
                  : props.compact
                    ? styles.compactRow
                    : undefined,
            ]}
          >
            {props.icon && <Skeleton class={styles.icon} />}
            <span class={styles.rowText}>
              <Skeleton class={styles.rowTitle} />
              {props.detail && <Skeleton class={styles.rowDetail} />}
            </span>
          </span>
        )}
      </For>
    </span>
  );
}
