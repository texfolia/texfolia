import * as SegmentedControlPrimitive from "@ui-sdk/react/segmented-control";
import { cn } from "cn";
import type { ComponentProps, ReactNode } from "react";

import styles from "./segmented-control.module.css";

export function SegmentedControl({
  size = "default",
  className,
  children,
  ...props
}: Omit<
  ComponentProps<typeof SegmentedControlPrimitive.SegmentedControl>,
  "children"
> & {
  size?: "sm" | "default";
  children?: ReactNode;
}) {
  return (
    <SegmentedControlPrimitive.SegmentedControl
      data-size={size}
      className={cn(styles.control, className)}
      {...props}
    >
      <SegmentedControlPrimitive.SegmentedControlIndicator
        className={styles.indicator}
      />
      {children}
    </SegmentedControlPrimitive.SegmentedControl>
  );
}

export function SegmentedControlItem({
  className,
  ...props
}: ComponentProps<typeof SegmentedControlPrimitive.SegmentedControlItem>) {
  return (
    <SegmentedControlPrimitive.SegmentedControlItem
      className={cn(styles.item, className)}
      {...props}
    />
  );
}
