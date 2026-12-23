import { Loader2 } from "lucide-react";

import { cn } from "./cn.ts";

import styles from "./spinner.module.css";

export function Spinner({
  size = "default",
  label,
  className,
}: {
  size?: "sm" | "default" | "lg";
  label?: string;
  className?: string;
}) {
  return (
    <Loader2
      data-slot="spinner"
      data-size={size}
      role={label ? "status" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : "true"}
      className={cn(styles.spinner, className)}
    />
  );
}
