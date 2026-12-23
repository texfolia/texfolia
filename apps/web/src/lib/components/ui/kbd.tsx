import type { ComponentProps } from "react";

import { cn } from "./cn.ts";

import styles from "./kbd.module.css";

export function Kbd({ className, ...props }: ComponentProps<"kbd">) {
  return (
    <kbd data-slot="kbd" className={cn(styles.kbd, className)} {...props} />
  );
}
