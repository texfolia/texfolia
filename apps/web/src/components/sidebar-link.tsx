import type { ReactElement, ReactNode } from "react";

import {
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "./ui/sidebar.tsx";

/** A link in a sidebar, which it closes where the sidebar covers the page. */
export function SidebarLink({
  link,
  isActive,
  children,
}: {
  link: ReactElement;
  isActive?: boolean;
  children: ReactNode;
}) {
  const { setOpenMobile } = useSidebar();
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        render={link}
        isActive={isActive}
        onClick={() => setOpenMobile(false)}
      >
        {children}
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
