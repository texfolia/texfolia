import { LoaderCircle } from "@lucide/solid";
import type { ComponentProps } from "@solidjs/web";
import { Button as Root } from "@ui-sdk/solid/button";
import { omit } from "solid-js";

import styles from "./button.module.css";

export type ButtonProps = ComponentProps<typeof Root> & {
  variant?:
    | "default"
    | "outline"
    | "secondary"
    | "ghost"
    | "destructive"
    | "link";
  size?:
    | "default"
    | "xs"
    | "sm"
    | "lg"
    | "icon"
    | "icon-xs"
    | "icon-sm"
    | "icon-lg";
};

export function Button(props: ButtonProps) {
  const rest = omit(props, "variant", "size");
  return (
    <Root
      {...rest}
      data-variant={props.variant ?? "default"}
      data-size={props.size ?? "default"}
      class={(state) => [
        styles.button,
        typeof props.class === "function" ? props.class(state) : props.class,
      ]}
    />
  );
}

export function ButtonSpinner() {
  return (
    <LoaderCircle
      data-show="pending"
      data-slot="spinner"
      class={styles.spinner}
      aria-hidden="true"
    />
  );
}
