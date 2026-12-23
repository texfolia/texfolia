import type { ComponentProps } from "react";

import { cn } from "./cn.ts";

import styles from "./table.module.css";

export function Root({
  flush = false,
  className,
  ...props
}: ComponentProps<"table"> & { flush?: boolean }) {
  return (
    <div
      data-slot="table-container"
      className={cn(
        styles.container,
        flush && styles.containerFlush,
        className,
      )}
    >
      <table data-slot="table" className={styles.table} {...props} />
    </div>
  );
}

export function Header({ className, ...props }: ComponentProps<"thead">) {
  return (
    <thead
      data-slot="table-header"
      className={cn(styles.header, className)}
      {...props}
    />
  );
}

export function Body({ className, ...props }: ComponentProps<"tbody">) {
  return (
    <tbody
      data-slot="table-body"
      className={cn(styles.body, className)}
      {...props}
    />
  );
}

export function Row({ className, ...props }: ComponentProps<"tr">) {
  return (
    <tr
      data-slot="table-row"
      className={cn(styles.row, className)}
      {...props}
    />
  );
}

export function Head({ className, ...props }: ComponentProps<"th">) {
  return (
    <th
      data-slot="table-head"
      className={cn(styles.head, className)}
      {...props}
    />
  );
}

export function Cell({ className, ...props }: ComponentProps<"td">) {
  return (
    <td
      data-slot="table-cell"
      className={cn(styles.cell, className)}
      {...props}
    />
  );
}
