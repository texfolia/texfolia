import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";

import { cn, type StyledProps } from "./cn.ts";

import styles from "./tabs.module.css";

export function Root({ className, ...props }: StyledProps<typeof Tabs>) {
  return <Tabs className={cn(styles.tabs, className)} {...props} />;
}

export function List({
  variant = "default",
  className,
  ...props
}: StyledProps<typeof TabsList> & { variant?: "default" | "underline" }) {
  return (
    <TabsList
      data-variant={variant}
      className={cn(styles.list, className)}
      {...props}
    />
  );
}

export function Tab({ className, ...props }: StyledProps<typeof TabsTab>) {
  return <TabsTab className={cn(styles.tab, className)} {...props} />;
}

export function Panel({ className, ...props }: StyledProps<typeof TabsPanel>) {
  return <TabsPanel className={cn(styles.panel, className)} {...props} />;
}
