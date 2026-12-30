import * as TreePrimitive from "@ui-sdk/react/tree";
import { cn } from "cn";
import type { ComponentProps } from "react";

import styles from "./tree.module.css";

export { TreeGroup, TreeItem } from "@ui-sdk/react/tree";

export function Tree({
  className,
  ...props
}: ComponentProps<typeof TreePrimitive.Tree>) {
  return (
    <TreePrimitive.Tree className={cn(styles.tree, className)} {...props} />
  );
}

export function TreeItemLabel({
  className,
  ...props
}: ComponentProps<typeof TreePrimitive.TreeItemLabel>) {
  return (
    <TreePrimitive.TreeItemLabel
      className={cn(styles.row, className)}
      {...props}
    />
  );
}

export function TreeItemIndicator({
  className,
  ...props
}: ComponentProps<typeof TreePrimitive.TreeItemIndicator>) {
  return (
    <TreePrimitive.TreeItemIndicator
      className={cn(styles.indicator, className)}
      {...props}
    />
  );
}
