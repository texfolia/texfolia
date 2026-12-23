import type { ComponentProps } from "react";

import { cn } from "./cn.ts";

import styles from "./frame.module.css";

export function Root({ className, ...props }: ComponentProps<"section">) {
  return (
    <section
      data-slot="frame"
      className={cn(styles.frame, className)}
      {...props}
    />
  );
}

export function Header({ className, ...props }: ComponentProps<"header">) {
  return (
    <header
      data-slot="frame-header"
      className={cn(styles.header, className)}
      {...props}
    />
  );
}

export function Title({ className, ...props }: ComponentProps<"h2">) {
  return (
    <h2
      data-slot="frame-title"
      className={cn(styles.title, className)}
      {...props}
    />
  );
}

export function Description({ className, ...props }: ComponentProps<"p">) {
  return (
    <p
      data-slot="frame-description"
      className={cn(styles.description, className)}
      {...props}
    />
  );
}

export function Panel({
  flush = false,
  className,
  ...props
}: ComponentProps<"div"> & { flush?: boolean }) {
  return (
    <div
      data-slot="frame-panel"
      className={cn(styles.panel, flush && styles.panelFlush, className)}
      {...props}
    />
  );
}
