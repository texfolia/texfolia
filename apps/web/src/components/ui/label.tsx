import { cn } from "cn";
import * as React from "react";

function Label({ className, ...props }: React.ComponentProps<"label">) {
  return (
    <label
      data-slot="label"
      className={cn(
        "text-foreground inline-flex items-center gap-2 text-base/4.5 font-medium sm:text-sm/4",
        className,
      )}
      {...props}
    />
  );
}

export { Label };
