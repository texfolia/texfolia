import { PopoverContent } from "@ui-sdk/react/popover";

import { cn, type StyledProps } from "./cn.ts";

import styles from "./popover.module.css";

export {
  Popover as Root,
  PopoverTrigger as Trigger,
} from "@ui-sdk/react/popover";

export function Content({
  className,
  ...props
}: StyledProps<typeof PopoverContent>) {
  return (
    <PopoverContent className={cn(styles.content, className)} {...props} />
  );
}
