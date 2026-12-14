import type { ComponentProps } from "@solidjs/web";
import { Checkbox as Root, CheckboxIndicator } from "@ui-sdk/solid/checkbox";

import styles from "~/styles/controls.module.css";

export type CheckboxProps = Omit<ComponentProps<typeof Root>, "children">;

export function Checkbox(props: CheckboxProps) {
  return (
    <Root
      {...props}
      class={(state) => [
        styles.checkbox,
        typeof props.class === "function" ? props.class(state) : props.class,
      ]}
    >
      <CheckboxIndicator />
    </Root>
  );
}
