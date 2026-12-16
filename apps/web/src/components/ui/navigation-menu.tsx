import type { ComponentProps } from "@solidjs/web";
import { navigationMenu } from "@ui-sdk/core/navigation-menu";
import {
  NavigationMenu as Root,
  NavigationMenuContent,
  NavigationMenuIndicator,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuLinkIcon,
  NavigationMenuList,
  NavigationMenuTrigger,
  NavigationMenuViewport,
} from "@ui-sdk/solid/navigation-menu";
import { PartAttributesProvider } from "@ui-sdk/solid/primitive";

import styles from "~/styles/controls.module.css";

const slotClasses: Record<string, string | undefined> = {
  root: styles.navigationMenu,
};

export type NavigationMenuProps = ComponentProps<typeof Root>;

export function NavigationMenu(props: NavigationMenuProps) {
  return (
    <PartAttributesProvider
      primitive={navigationMenu}
      attributes={(slot, partProps) => {
        const extra = slotClasses[slot];
        return extra
          ? { ...partProps, class: [extra, partProps.class] }
          : partProps;
      }}
    >
      <Root {...props} />
    </PartAttributesProvider>
  );
}

export {
  NavigationMenuContent,
  NavigationMenuIndicator,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuLinkIcon,
  NavigationMenuList,
  NavigationMenuTrigger,
  NavigationMenuViewport,
};
