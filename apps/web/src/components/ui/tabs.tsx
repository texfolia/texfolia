import type { ComponentProps } from "@solidjs/web";
import { tabs } from "@ui-sdk/core/tabs";
import { PartAttributesProvider } from "@ui-sdk/solid/primitive";
import {
  Tabs as Root,
  TabsIndicator,
  TabsList,
  TabsPanel,
  TabsTab,
  TabsTabIcon,
} from "@ui-sdk/solid/tabs";
import { omit } from "solid-js";

import styles from "~/styles/controls.module.css";

const pillSlots: Record<string, string | undefined> = {
  list: styles.tabsList,
  tab: styles.tabsTab,
  indicator: styles.tabsIndicator,
};

export type TabsProps = ComponentProps<typeof Root> & {
  variant?: "underline" | "pill";
};

export function Tabs(props: TabsProps) {
  const rest = omit(props, "variant");
  return (
    <PartAttributesProvider
      primitive={tabs}
      attributes={(slot, partProps) => {
        if (props.variant !== "pill") return partProps;
        const extra = pillSlots[slot];
        return extra
          ? { ...partProps, class: [extra, partProps.class] }
          : partProps;
      }}
    >
      <Root {...rest} />
    </PartAttributesProvider>
  );
}

export { TabsIndicator, TabsList, TabsPanel, TabsTab, TabsTabIcon };
