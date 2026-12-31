import {
  Alert02Icon,
  AlertCircleIcon,
  CheckmarkCircle02Icon,
  InformationCircleIcon,
} from "@hugeicons/core-free-icons";
import { cn } from "cn";
import type { ReactNode } from "react";

import { Icon } from "#components/ui/icon.tsx";

import { Alert, AlertDescription } from "./ui/alert.tsx";

const kinds = {
  info: { icon: InformationCircleIcon, className: "text-muted-foreground" },
  success: { icon: CheckmarkCircle02Icon, className: "text-success" },
  warning: { icon: Alert02Icon, className: "text-warning" },
  error: { icon: AlertCircleIcon, className: "text-destructive" },
};

const isUrgent = (variant: keyof typeof kinds) =>
  variant === "error" || variant === "warning";

/** Feedback in the same row as the button it answers, so it moves nothing. */
export function Message({
  variant,
  className,
  children,
}: {
  variant: keyof typeof kinds;
  className?: string;
  children: ReactNode;
}) {
  if (!children) return null;
  const { icon, className: tone } = kinds[variant];
  return (
    <p
      role={isUrgent(variant) ? "alert" : "status"}
      className={cn("flex min-w-0 gap-1.5 text-xs/relaxed", tone, className)}
    >
      <Icon icon={icon} className="mt-0.5 size-3.5 shrink-0" />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

/** Room for an error above full-width buttons, which have nothing beside them. */
export function ErrorSlot({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-9 items-center">
      <Message variant="error">{children}</Message>
    </div>
  );
}

/** An alert, or nothing when there is nothing to say. */
export function Notice({
  variant = "info",
  children,
}: {
  variant?: keyof typeof kinds;
  children: ReactNode;
}) {
  if (!children) return null;
  const { icon } = kinds[variant];
  return (
    <Alert role={isUrgent(variant) ? "alert" : "status"} variant={variant}>
      <Icon icon={icon} />
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}
