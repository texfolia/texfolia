import { AlertCircle, AlertTriangle, CheckCircle2, Info } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

import { cn } from "./cn.ts";

import styles from "./alert.module.css";

const icons = {
  default: Info,
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  error: AlertCircle,
};

type AlertVariant = keyof typeof icons;

export function Root({
  variant = "default",
  role = variant === "error" || variant === "warning" ? "alert" : "status",
  className,
  children,
  ...props
}: ComponentProps<"div"> & { variant?: AlertVariant }) {
  const Icon = icons[variant];
  return (
    <div
      data-slot="alert"
      data-variant={variant}
      role={role}
      className={cn(styles.alert, className)}
      {...props}
    >
      <span className={styles.icon} aria-hidden="true">
        <Icon />
      </span>
      <div className={styles.body}>{children}</div>
    </div>
  );
}

export function Title({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-title"
      className={cn(styles.title, className)}
      {...props}
    />
  );
}

export function Description({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-description"
      className={cn(styles.description, className)}
      {...props}
    />
  );
}

/**
 * Feedback in the same row as the button it answers, after it. The row is as
 * tall as the button already, so this moves nothing when it shows.
 */
export function Message({
  variant,
  className,
  children,
}: {
  variant: "info" | "success" | "error";
  className?: string;
  children: ReactNode;
}) {
  if (!children) return null;
  const Icon = icons[variant];
  return (
    <p
      data-slot="alert-message"
      data-variant={variant}
      role={variant === "error" ? "alert" : "status"}
      className={cn(styles.message, className)}
    >
      <Icon aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

/**
 * Room for an error above full-width buttons, which have nothing beside them.
 * It holds two lines whether or not there is something to say.
 */
export function ErrorSlot({ children }: { children: ReactNode }) {
  return (
    <div className={styles.errorSlot}>
      <Message variant="error">{children}</Message>
    </div>
  );
}

/** One line of feedback, or nothing when there is nothing to say. */
export function Notice({
  variant,
  children,
}: {
  variant?: AlertVariant;
  children: ReactNode;
}) {
  if (!children) return null;
  return (
    <Root variant={variant}>
      <Description>{children}</Description>
    </Root>
  );
}
