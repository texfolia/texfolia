import type { ComponentProps } from "@solidjs/web";
import { Switch as Root, SwitchThumb } from "@ui-sdk/solid/switch";
import { omit } from "solid-js";

import styles from "~/styles/controls.module.css";

export type SwitchProps = Omit<ComponentProps<typeof Root>, "children"> & {
  size?: "sm" | "default";
};

export function Switch(props: SwitchProps) {
  const rest = omit(props, "size");
  return (
    <Root
      {...rest}
      data-size={props.size ?? "default"}
      class={(state) => [
        styles.switch,
        typeof props.class === "function" ? props.class(state) : props.class,
      ]}
    >
      <SwitchThumb />
    </Root>
  );
}
