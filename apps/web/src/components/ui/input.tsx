import type { ComponentProps } from "@solidjs/web";
import { Input as Root } from "@ui-sdk/solid/input";

import styles from "~/styles/controls.module.css";

export type InputProps = ComponentProps<typeof Root>;

export function Input(props: InputProps) {
  return (
    <Root
      {...props}
      class={(state) => [
        styles.input,
        typeof props.class === "function" ? props.class(state) : props.class,
      ]}
    />
  );
}
