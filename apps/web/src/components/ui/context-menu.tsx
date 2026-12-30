import { Menu as ContextMenu, MenuContextTrigger } from "@ui-sdk/react/menu";
import { cn } from "cn";
import * as React from "react";

import { DropdownMenuContent } from "./dropdown-menu.tsx";

function ContextMenuTrigger({
  className,
  ...props
}: React.ComponentProps<typeof MenuContextTrigger>) {
  return (
    <MenuContextTrigger className={cn("select-none", className)} {...props} />
  );
}

function ContextMenuContent(
  props: React.ComponentProps<typeof DropdownMenuContent>,
) {
  return (
    <DropdownMenuContent
      side="end"
      sideOffset={0}
      alignOffset={4}
      // It renders in place, so choosing an item would press the row around it.
      onClick={(event) => event.stopPropagation()}
      {...props}
    />
  );
}

export { ContextMenu, ContextMenuTrigger, ContextMenuContent };
export {
  DropdownMenuGroup as ContextMenuGroup,
  DropdownMenuItem as ContextMenuItem,
  DropdownMenuCheckboxItem as ContextMenuCheckboxItem,
  DropdownMenuLabel as ContextMenuLabel,
  DropdownMenuRadioGroup as ContextMenuRadioGroup,
  DropdownMenuRadioItem as ContextMenuRadioItem,
  DropdownMenuSeparator as ContextMenuSeparator,
  DropdownMenuShortcut as ContextMenuShortcut,
  DropdownMenuSub as ContextMenuSub,
  DropdownMenuSubContent as ContextMenuSubContent,
  DropdownMenuSubTrigger as ContextMenuSubTrigger,
} from "./dropdown-menu.tsx";
