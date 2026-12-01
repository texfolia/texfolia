import { IconLoader } from "@tabler/icons-react";
import { cn } from "cn";

// Sized by attribute rather than a size-* class, so a Button can still size it
// like its other icons.
function Spinner({ className, ...props }: React.ComponentProps<"svg">) {
  return (
    <IconLoader
      data-slot="spinner"
      role="status"
      aria-label="Loading"
      size={16}
      className={cn("motion-safe:animate-spin", className)}
      {...props}
    />
  );
}

export { Spinner };
