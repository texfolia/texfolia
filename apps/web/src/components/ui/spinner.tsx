import { Loading03Icon } from "@hugeicons/core-free-icons";
import { cn } from "cn";

import { Icon } from "#components/ui/icon.tsx";

function Spinner({
  className,
  ...props
}: Omit<React.ComponentProps<typeof Icon>, "icon">) {
  return (
    <Icon
      icon={Loading03Icon}
      data-slot="spinner"
      role="status"
      aria-label="Loading"
      className={cn("animate-spin", className)}
      {...props}
    />
  );
}

export { Spinner };
