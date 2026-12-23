import type { ComponentProps } from "react";

import { cn } from "./cn.ts";

import styles from "./card.module.css";

export function Root({ className, ...props }: ComponentProps<"section">) {
  return (
    <section
      data-slot="card"
      className={cn(styles.card, className)}
      {...props}
    />
  );
}

export function Header({ className, ...props }: ComponentProps<"header">) {
  return (
    <header
      data-slot="card-header"
      className={cn(styles.header, className)}
      {...props}
    />
  );
}

export function Title({ className, ...props }: ComponentProps<"h3">) {
  return (
    <h3
      data-slot="card-title"
      className={cn(styles.title, className)}
      {...props}
    />
  );
}

export function Description({ className, ...props }: ComponentProps<"p">) {
  return (
    <p
      data-slot="card-description"
      className={cn(styles.description, className)}
      {...props}
    />
  );
}

export function Action({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="card-action"
      className={cn(styles.action, className)}
      {...props}
    />
  );
}

export function Content({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="card-panel"
      className={cn(styles.panel, className)}
      {...props}
    />
  );
}

export function Footer({ className, ...props }: ComponentProps<"footer">) {
  return (
    <footer
      data-slot="card-footer"
      className={cn(styles.footer, className)}
      {...props}
    />
  );
}
