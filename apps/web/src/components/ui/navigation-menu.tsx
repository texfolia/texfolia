import type { ComponentProps } from "@solidjs/web";
import { NavigationMenuTrigger as SdkNavigationMenuTrigger } from "@ui-sdk/solid/navigation-menu";

import styles from "./navigation-menu.module.css";

export * from "@ui-sdk/solid/navigation-menu";

export function NavigationMenuTrigger(
  props: ComponentProps<typeof SdkNavigationMenuTrigger>,
) {
  return (
    <SdkNavigationMenuTrigger
      {...props}
      class={(state) => [
        styles.trigger,
        typeof props.class === "function" ? props.class(state) : props.class,
      ]}
    />
  );
}
