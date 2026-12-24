import { Button as ButtonPrimitive } from "@ui-sdk/react/button";
import type { ReactNode } from "react";

import { cn, type StyledProps } from "./cn.ts";
import { Spinner } from "./spinner.tsx";

import styles from "./button.module.css";

export type ButtonProps = Omit<
  StyledProps<typeof ButtonPrimitive>,
  "children"
> & {
  variant?:
    | "default"
    | "outline"
    | "secondary"
    | "ghost"
    | "destructive"
    | "destructive-outline"
    | "link";
  size?:
    | "xs"
    | "sm"
    | "default"
    | "lg"
    | "xl"
    | "icon-xs"
    | "icon-sm"
    | "icon"
    | "icon-lg"
    | "icon-xl";
  loading?: boolean;
  children?: ReactNode;
};

/** To make a link, pass one to `render`: `<Button render={<Link to="/" />}>`. */
export function Button({
  variant = "default",
  size = "default",
  loading = false,
  disabled = false,
  className,
  children,
  ...props
}: ButtonProps) {
  return (
    <ButtonPrimitive
      data-variant={variant}
      data-size={size}
      data-loading={loading ? "" : undefined}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(styles.button, className)}
      {...props}
    >
      {children}
      {loading && (
        <span className={styles.loader} aria-hidden="true">
          <Spinner size="sm" />
        </span>
      )}
    </ButtonPrimitive>
  );
}
