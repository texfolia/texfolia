import {
  Cancel01Icon,
  CheckmarkCircle02Icon,
} from "@hugeicons/core-free-icons";

import { Icon } from "#components/ui/icon.tsx";

/** Whether a plan has something, for eyes only. */
export function PlanMark({ included = true }: { included?: boolean }) {
  return included ? (
    <Icon
      icon={CheckmarkCircle02Icon}
      strokeWidth={2}
      className="[&_path:last-child]:stroke-background size-4.5 shrink-0 [&_path:first-child]:fill-current"
    />
  ) : (
    <Icon
      icon={Cancel01Icon}
      className="text-muted-foreground/70 size-4.5 shrink-0 p-px"
    />
  );
}
