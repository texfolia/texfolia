import {
  TriggerMenuContent,
  TriggerMenuItem,
  TriggerMenuList,
  TriggerMenuStatus,
} from "@ui-sdk/react/trigger-menu";
import type { ReactNode } from "react";

import { cn, type StyledProps } from "./cn.ts";

import styles from "./trigger-menu.module.css";

export {
  TriggerMenu as Root,
  type TriggerDefinition,
  type TriggerMenuDataItem as DataItem,
  TriggerMenuInput as Input,
  TriggerMenuItemIcon as ItemIcon,
} from "@ui-sdk/react/trigger-menu";

export function Status() {
  return (
    <div className="sr-only">
      <TriggerMenuStatus />
    </div>
  );
}

export function Content({
  className,
  ...props
}: StyledProps<typeof TriggerMenuContent>) {
  return (
    <TriggerMenuContent className={cn(styles.content, className)} {...props} />
  );
}

export const List = TriggerMenuList;

export function Item({
  className,
  children,
  ...props
}: Omit<StyledProps<typeof TriggerMenuItem>, "children"> & {
  children?: ReactNode;
}) {
  return (
    <TriggerMenuItem className={cn(styles.item, className)} {...props}>
      {children}
    </TriggerMenuItem>
  );
}
