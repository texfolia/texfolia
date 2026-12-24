import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import type { ReactNode } from "react";

import { cn, type StyledProps } from "./cn.ts";

import styles from "./segmented-control.module.css";

export function Root({
  size = "default",
  className,
  children,
  ...props
}: Omit<StyledProps<typeof SegmentedControl>, "children"> & {
  size?: "sm" | "default";
  children?: ReactNode;
}) {
  return (
    <SegmentedControl
      data-size={size}
      className={cn(styles.control, className)}
      {...props}
    >
      <SegmentedControlIndicator className={styles.indicator} />
      {children}
    </SegmentedControl>
  );
}

export function Item({
  className,
  ...props
}: StyledProps<typeof SegmentedControlItem>) {
  return (
    <SegmentedControlItem className={cn(styles.item, className)} {...props} />
  );
}
