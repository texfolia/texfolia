import type { ComponentProps } from "@solidjs/web";
import {
  MenuContent as SdkMenuContent,
  MenuItem as SdkMenuItem,
  MenuTrigger as SdkMenuTrigger,
} from "@ui-sdk/solid/menu";

import styles from "./dropdown-menu.module.css";

export * from "@ui-sdk/solid/menu";

export function MenuTrigger(props: ComponentProps<typeof SdkMenuTrigger>) {
  return (
    <SdkMenuTrigger
      {...props}
      class={(state) => [
        styles.trigger,
        typeof props.class === "function" ? props.class(state) : props.class,
      ]}
    />
  );
}

export function MenuContent<Payload>(
  props: ComponentProps<typeof SdkMenuContent<Payload>>,
) {
  return (
    <SdkMenuContent<Payload>
      {...props}
      class={(state) => [
        styles.content,
        typeof props.class === "function" ? props.class(state) : props.class,
      ]}
    />
  );
}

export function MenuItem(props: ComponentProps<typeof SdkMenuItem>) {
  return (
    <SdkMenuItem
      {...props}
      class={(state) => [
        styles.item,
        typeof props.class === "function" ? props.class(state) : props.class,
      ]}
    />
  );
}
