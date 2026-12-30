import * as TriggerMenuPrimitive from "@ui-sdk/react/trigger-menu";
import { cn } from "cn";
import type { ComponentProps, ReactNode } from "react";

import styles from "./trigger-menu.module.css";

export {
  TriggerMenu,
  type TriggerDefinition,
  type TriggerMenuDataItem,
  TriggerMenuInput,
  TriggerMenuItemIcon,
} from "@ui-sdk/react/trigger-menu";

export function TriggerMenuStatus() {
  return (
    <div className="sr-only">
      <TriggerMenuPrimitive.TriggerMenuStatus />
    </div>
  );
}

export function TriggerMenuContent({
  className,
  ...props
}: ComponentProps<typeof TriggerMenuPrimitive.TriggerMenuContent>) {
  return (
    <TriggerMenuPrimitive.TriggerMenuContent
      className={cn(styles.content, className)}
      {...props}
    />
  );
}

export const TriggerMenuList = TriggerMenuPrimitive.TriggerMenuList;

export function TriggerMenuItem({
  className,
  children,
  ...props
}: Omit<
  ComponentProps<typeof TriggerMenuPrimitive.TriggerMenuItem>,
  "children"
> & {
  children?: ReactNode;
}) {
  return (
    <TriggerMenuPrimitive.TriggerMenuItem
      className={cn(styles.item, className)}
      {...props}
    >
      {children}
    </TriggerMenuPrimitive.TriggerMenuItem>
  );
}
