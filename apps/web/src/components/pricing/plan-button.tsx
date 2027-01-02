import { Link } from "@tanstack/react-router";
import type { ComponentProps } from "react";

import { Button } from "#components/ui/button.tsx";
import type { BillingInterval, PlanId } from "#lib/billing/pricing.ts";

/** Starts a plan, and takes the chosen interval along to checkout. */
export function PlanButton({
  plan,
  interval,
  ...props
}: {
  plan: PlanId;
  interval: BillingInterval;
} & Pick<ComponentProps<typeof Button>, "size" | "className">) {
  const variant = plan === "pro" ? "default" : "outline";
  if (plan === "free")
    return (
      <Button variant={variant} render={<Link to="/projects" />} {...props}>
        Get started
      </Button>
    );
  if (plan === "pro")
    return (
      <Button
        variant={variant}
        render={<Link to="/settings/billing" search={{ interval }} />}
        {...props}
      >
        Upgrade to Pro
      </Button>
    );
  return (
    <Button
      variant={variant}
      render={<Link to="/settings/organizations" search={{ interval }} />}
      {...props}
    >
      Create team
    </Button>
  );
}
