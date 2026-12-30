import { MinusSignIcon, Tick02Icon } from "@hugeicons/core-free-icons";
import {
  Checkbox as CheckboxPrimitive,
  CheckboxIndicator,
} from "@ui-sdk/react/checkbox";
import { cn } from "cn";
import * as React from "react";

import { Icon } from "#components/ui/icon.tsx";

function Checkbox({
  className,
  ...props
}: React.ComponentProps<typeof CheckboxPrimitive>) {
  return (
    <CheckboxPrimitive
      className={cn(
        "group/checkbox border-input bg-background ring-ring focus-visible:ring-offset-background aria-invalid:border-destructive/36 focus-visible:aria-invalid:border-destructive/64 focus-visible:aria-invalid:ring-destructive/48 dark:not-data-checked:bg-input/32 dark:aria-invalid:ring-destructive/24 relative inline-flex size-4.5 shrink-0 items-center justify-center rounded-[.25rem] border shadow-xs/5 transition-shadow outline-none not-dark:bg-clip-padding before:pointer-events-none before:absolute before:inset-0 before:rounded-[3px] not-data-disabled:not-data-checked:not-aria-invalid:before:shadow-[0_1px_--theme(--color-black/4%)] focus-visible:ring-2 focus-visible:ring-offset-1 data-disabled:cursor-not-allowed data-disabled:opacity-64 sm:size-4 dark:not-data-disabled:not-data-checked:not-aria-invalid:before:shadow-[0_-1px_--theme(--color-white/6%)] [[data-disabled],[data-checked],[aria-invalid]]:shadow-none",
        className,
      )}
      {...props}
    >
      <CheckboxIndicator className="text-primary-foreground group-data-checked/checkbox:bg-primary group-data-indeterminate/checkbox:text-foreground absolute -inset-px flex items-center justify-center rounded-[.25rem] [&_svg]:size-3.5 sm:[&_svg]:size-3">
        <Icon
          icon={Tick02Icon}
          className="group-data-indeterminate/checkbox:hidden"
          strokeWidth={3}
        />
        <Icon
          icon={MinusSignIcon}
          className="hidden group-data-indeterminate/checkbox:block"
          strokeWidth={3}
        />
      </CheckboxIndicator>
    </CheckboxPrimitive>
  );
}

export { Checkbox };
