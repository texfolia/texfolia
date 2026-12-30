import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import type { ReactNode } from "react";

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "#components/ui/collapsible.tsx";
import { Icon } from "#components/ui/icon.tsx";

/** One line about what the agent did, which opens to show the rest. */
export function AgentStep({
  label,
  children,
}: {
  label: string;
  children?: ReactNode;
}) {
  return (
    <Collapsible className="my-1">
      <CollapsibleTrigger
        disabled={!children}
        className="group/step text-muted-foreground not-data-disabled:hover:text-foreground focus-visible:ring-ring flex min-h-5 max-w-full items-center gap-1 rounded-sm text-left text-xs outline-none focus-visible:ring-2"
      >
        <Icon
          icon={ArrowRight01Icon}
          className="size-3.5 shrink-0 group-aria-expanded/step:rotate-90 group-data-disabled/step:opacity-40"
        />
        <span className="min-w-0 wrap-anywhere first-letter:uppercase">
          {label}
        </span>
      </CollapsibleTrigger>
      {children && (
        <CollapsibleContent>
          <div className="bg-muted/50 text-muted-foreground mt-1 max-h-64 overflow-auto overscroll-none rounded-md border px-2.5 py-2 font-mono text-xs/normal break-all whitespace-pre-wrap">
            {children}
          </div>
        </CollapsibleContent>
      )}
    </Collapsible>
  );
}
