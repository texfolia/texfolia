import type { ComponentProps } from "react";

import { cn } from "./cn.ts";

import styles from "./badge.module.css";

export function Badge({
  variant = "default",
  size = "default",
  className,
  ...props
}: ComponentProps<"span"> & {
  variant?:
    | "default"
    | "secondary"
    | "outline"
    | "info"
    | "success"
    | "warning"
    | "error";
  size?: "sm" | "default" | "lg";
}) {
  return (
    <span
      data-slot="badge"
      data-variant={variant}
      data-size={size}
      className={cn(styles.badge, className)}
      {...props}
    />
  );
}

/** Keeps its place while there is nothing to count, so its neighbours stay put. */
export function CountBadge({ count }: { count: number }) {
  return (
    <Badge
      variant="secondary"
      size="sm"
      className={cn("min-w-6 tabular-nums", count === 0 && "invisible")}
    >
      {count}
    </Badge>
  );
}
