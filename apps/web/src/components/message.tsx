import { cn } from "cn";
import {
  CircleAlertIcon,
  CircleCheckIcon,
  InfoIcon,
  TriangleAlertIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { Alert, AlertDescription } from "./ui/alert.tsx";

const kinds = {
  info: { Icon: InfoIcon, className: "text-muted-foreground" },
  success: { Icon: CircleCheckIcon, className: "text-success" },
  warning: { Icon: TriangleAlertIcon, className: "text-warning" },
  error: { Icon: CircleAlertIcon, className: "text-destructive" },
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
  const { Icon, className: tone } = kinds[variant];
  return (
    <p
      role={isUrgent(variant) ? "alert" : "status"}
      className={cn("flex min-w-0 gap-1.5 text-xs/relaxed", tone, className)}
    >
      <Icon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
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
  const { Icon, className } = kinds[variant];
  return (
    <Alert
      role={isUrgent(variant) ? "alert" : "status"}
      variant={variant === "error" ? "destructive" : "default"}
    >
      <Icon className={className} aria-hidden="true" />
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}
