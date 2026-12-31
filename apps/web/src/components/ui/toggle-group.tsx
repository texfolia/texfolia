import { ToggleGroup as ToggleGroupPrimitive } from "@ui-sdk/react/toggle";
import { cn } from "cn";
import * as React from "react";

function ToggleGroup({
  className,
  ...props
}: React.ComponentProps<typeof ToggleGroupPrimitive>) {
  return (
    <ToggleGroupPrimitive
      className={cn(
        "flex w-fit gap-0.5 *:focus-visible:z-10 *:pointer-coarse:after:min-w-auto",
        className,
      )}
      {...props}
    />
  );
}

export { ToggleGroup };
