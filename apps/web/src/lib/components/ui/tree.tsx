import { Tree, TreeItemIndicator, TreeItemLabel } from "@ui-sdk/react/tree";

import { cn, type StyledProps } from "./cn.ts";

import styles from "./tree.module.css";

export { TreeGroup as Group, TreeItem as Item } from "@ui-sdk/react/tree";

export function Root({ className, ...props }: StyledProps<typeof Tree>) {
  return <Tree className={cn(styles.tree, className)} {...props} />;
}

export function Label({
  className,
  ...props
}: StyledProps<typeof TreeItemLabel>) {
  return <TreeItemLabel className={cn(styles.row, className)} {...props} />;
}

export function Indicator({
  className,
  ...props
}: StyledProps<typeof TreeItemIndicator>) {
  return (
    <TreeItemIndicator className={cn(styles.indicator, className)} {...props} />
  );
}
