import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@ui-sdk/react/collapsible";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

import { cn, type StyledProps } from "./cn.ts";

import styles from "./collapsible.module.css";

export function Root({ className, ...props }: StyledProps<typeof Collapsible>) {
  return (
    <Collapsible className={cn(styles.collapsible, className)} {...props} />
  );
}

export function Trigger({
  showChevron = true,
  className,
  children,
  ...props
}: Omit<StyledProps<typeof CollapsibleTrigger>, "children"> & {
  showChevron?: boolean;
  children?: ReactNode;
}) {
  return (
    <CollapsibleTrigger className={cn(styles.trigger, className)} {...props}>
      <span>{children}</span>
      {showChevron && (
        <ChevronRight className={styles.chevron} aria-hidden="true" />
      )}
    </CollapsibleTrigger>
  );
}

export function Panel({
  className,
  ...props
}: StyledProps<typeof CollapsiblePanel>) {
  return (
    <CollapsiblePanel className={cn(styles.panel, className)} {...props} />
  );
}
