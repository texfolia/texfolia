import {
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import { Check, ChevronsUpDown } from "lucide-react";
import type { ReactNode } from "react";

import { cn, type StyledProps } from "./cn.ts";

import styles from "./select.module.css";

export { Select as Root } from "@ui-sdk/react/select";

export function Trigger({
  size = "default",
  className,
  children,
  ...props
}: Omit<StyledProps<typeof SelectTrigger>, "children"> & {
  size?: "sm" | "default";
  children?: ReactNode;
}) {
  return (
    <SelectTrigger
      data-size={size}
      className={cn(styles.trigger, className)}
      {...props}
    >
      {children}
      <ChevronsUpDown className={styles.chevron} aria-hidden="true" />
    </SelectTrigger>
  );
}

export function Value({
  className,
  ...props
}: StyledProps<typeof SelectValue>) {
  return <SelectValue className={cn(styles.value, className)} {...props} />;
}

/** A value that takes the width of the longest of `labels`. */
export function SizedValue({
  labels,
  ...props
}: StyledProps<typeof SelectValue> & { labels: readonly string[] }) {
  return (
    <span className={styles.sized} data-labels={labels.join("\n")}>
      <Value {...props} />
    </span>
  );
}

export function Content({
  className,
  ...props
}: StyledProps<typeof SelectContent>) {
  return <SelectContent className={cn(styles.content, className)} {...props} />;
}

export function Item({
  className,
  children,
  ...props
}: Omit<StyledProps<typeof SelectItem>, "children"> & {
  children?: ReactNode;
}) {
  return (
    <SelectItem className={cn(styles.item, className)} {...props}>
      <span className={styles.itemCheck} aria-hidden="true">
        <Check />
      </span>
      <span className={styles.itemLabel}>{children}</span>
    </SelectItem>
  );
}
