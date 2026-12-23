import type { ComponentProps } from "react";

import { cn } from "./cn.ts";

import styles from "./empty.module.css";

export function Root({ className, ...props }: ComponentProps<"div">) {
  return (
    <div data-slot="empty" className={cn(styles.empty, className)} {...props} />
  );
}

export function Media({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="empty-media"
      aria-hidden="true"
      className={cn(styles.media, className)}
      {...props}
    />
  );
}

export function Header({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="empty-header"
      className={cn(styles.header, className)}
      {...props}
    />
  );
}

export function Title({ className, ...props }: ComponentProps<"h3">) {
  return (
    <h3
      data-slot="empty-title"
      className={cn(styles.title, className)}
      {...props}
    />
  );
}

export function Description({ className, ...props }: ComponentProps<"p">) {
  return (
    <p
      data-slot="empty-description"
      className={cn(styles.description, className)}
      {...props}
    />
  );
}

export function Content({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="empty-content"
      className={cn(styles.content, className)}
      {...props}
    />
  );
}
