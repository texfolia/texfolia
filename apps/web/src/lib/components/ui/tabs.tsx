import {
  Tabs,
  TabsIndicator,
  TabsList,
  TabsPanel,
  TabsTab,
} from "@ui-sdk/react/tabs";
import type { ReactNode } from "react";

import { cn, type StyledProps } from "./cn.ts";

import styles from "./tabs.module.css";

export function Root({ className, ...props }: StyledProps<typeof Tabs>) {
  return <Tabs className={cn(styles.tabs, className)} {...props} />;
}

export function List({
  variant = "default",
  size = "default",
  className,
  children,
  ...props
}: Omit<StyledProps<typeof TabsList>, "children"> & {
  variant?: "default" | "underline";
  size?: "sm" | "default";
  children?: ReactNode;
}) {
  return (
    <TabsList
      data-variant={variant}
      data-size={size}
      className={cn(styles.list, className)}
      {...props}
    >
      <TabsIndicator className={styles.indicator} />
      {children}
    </TabsList>
  );
}

export function Tab({ className, ...props }: StyledProps<typeof TabsTab>) {
  return <TabsTab className={cn(styles.tab, className)} {...props} />;
}

export function Panel({ className, ...props }: StyledProps<typeof TabsPanel>) {
  return <TabsPanel className={cn(styles.panel, className)} {...props} />;
}
