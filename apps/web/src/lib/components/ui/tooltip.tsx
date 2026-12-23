import { Tooltip, TooltipContent } from "@ui-sdk/react/tooltip";
import type { ComponentProps } from "react";

import { cn, type StyledProps } from "./cn.ts";

import styles from "./tooltip.module.css";

export { TooltipTrigger as Trigger } from "@ui-sdk/react/tooltip";

export function Root(props: ComponentProps<typeof Tooltip>) {
  return <Tooltip delay={350} {...props} />;
}

export function Content({
  className,
  ...props
}: StyledProps<typeof TooltipContent>) {
  return (
    <TooltipContent className={cn(styles.content, className)} {...props} />
  );
}
