import type { ComponentProps } from "@solidjs/web";
import {
  SelectContent as SdkSelectContent,
  SelectItem as SdkSelectItem,
  SelectTrigger as SdkSelectTrigger,
} from "@ui-sdk/solid/select";

import styles from "./select.module.css";

export * from "@ui-sdk/solid/select";

export function SelectTrigger(props: ComponentProps<typeof SdkSelectTrigger>) {
  return (
    <SdkSelectTrigger
      {...props}
      class={(state) => [
        styles.trigger,
        typeof props.class === "function" ? props.class(state) : props.class,
      ]}
    />
  );
}

export function SelectContent(props: ComponentProps<typeof SdkSelectContent>) {
  return (
    <SdkSelectContent
      {...props}
      class={(state) => [
        styles.content,
        typeof props.class === "function" ? props.class(state) : props.class,
      ]}
    />
  );
}

export function SelectItem(props: ComponentProps<typeof SdkSelectItem>) {
  return (
    <SdkSelectItem
      {...props}
      class={(state) => [
        styles.item,
        typeof props.class === "function" ? props.class(state) : props.class,
      ]}
    />
  );
}
