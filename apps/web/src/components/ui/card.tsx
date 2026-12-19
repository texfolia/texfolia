import type { ParentProps } from "solid-js";

import styles from "./card.module.css";

export function Card(props: ParentProps<{ class?: string }>) {
  return <div class={[styles.card, props.class]}>{props.children}</div>;
}
