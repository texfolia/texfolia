import type { ComponentProps } from "@solidjs/web";

import styles from "./item.module.css";

export function Item(props: ComponentProps<"div">) {
  return <div {...props} class={[styles.item, props.class]} />;
}

export function ItemContent(props: ComponentProps<"div">) {
  return <div {...props} class={[styles.content, props.class]} />;
}
