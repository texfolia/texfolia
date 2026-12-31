import { Menubar as MenubarPrimitive } from "@ui-sdk/react/menubar";
import { cn } from "cn";
import * as React from "react";

import { DropdownMenuTrigger } from "./dropdown-menu.tsx";

function Menubar({
  className,
  ...props
}: React.ComponentProps<typeof MenubarPrimitive>) {
  return (
    <MenubarPrimitive
      className={cn("flex items-center", className)}
      {...props}
    />
  );
}

function MenubarTrigger({
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuTrigger>) {
  return (
    <DropdownMenuTrigger
      className={cn(
        "hover:bg-accent focus-visible:ring-ring aria-expanded:bg-accent flex h-7 items-center rounded-md px-2 text-sm outline-none select-none focus-visible:ring-2",
        className,
      )}
      {...props}
    />
  );
}

export { Menubar, MenubarTrigger };
export {
  DropdownMenu as MenubarMenu,
  DropdownMenuCheckboxItem as MenubarCheckboxItem,
  DropdownMenuContent as MenubarContent,
  DropdownMenuGroup as MenubarGroup,
  DropdownMenuItem as MenubarItem,
  DropdownMenuLabel as MenubarLabel,
  DropdownMenuRadioGroup as MenubarRadioGroup,
  DropdownMenuRadioItem as MenubarRadioItem,
  DropdownMenuSeparator as MenubarSeparator,
  DropdownMenuShortcut as MenubarShortcut,
  DropdownMenuSub as MenubarSub,
  DropdownMenuSubContent as MenubarSubContent,
  DropdownMenuSubTrigger as MenubarSubTrigger,
} from "./dropdown-menu.tsx";
