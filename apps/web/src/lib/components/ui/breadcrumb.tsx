import { ChevronRight } from "lucide-react";
import type { ComponentProps } from "react";

import { cn } from "./cn.ts";

import styles from "./breadcrumb.module.css";

export const linkClass = styles.link;

export function Root({ className, ...props }: ComponentProps<"nav">) {
  return (
    <nav
      aria-label="Breadcrumb"
      data-slot="breadcrumb"
      className={cn(styles.breadcrumb, className)}
      {...props}
    />
  );
}

export function List({ className, ...props }: ComponentProps<"ol">) {
  return (
    <ol
      data-slot="breadcrumb-list"
      className={cn(styles.list, className)}
      {...props}
    />
  );
}

export function Item({ className, ...props }: ComponentProps<"li">) {
  return (
    <li
      data-slot="breadcrumb-item"
      className={cn(styles.item, className)}
      {...props}
    />
  );
}

export function Page({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      data-slot="breadcrumb-page"
      aria-current="page"
      className={cn(styles.page, className)}
      {...props}
    />
  );
}

export function Separator({ className }: { className?: string }) {
  return (
    <li
      data-slot="breadcrumb-separator"
      role="presentation"
      aria-hidden="true"
      className={cn(styles.sep, className)}
    >
      <ChevronRight />
    </li>
  );
}
