import { Menu01Icon } from "@hugeicons/core-free-icons";

import { Icon } from "#components/ui/icon.tsx";

import { Button } from "./ui/button.tsx";
import { useSidebar } from "./ui/sidebar.tsx";

/** Opens the sidebar on small screens, where it is out of sight. */
export function OpenSidebarButton({ label }: { label: string }) {
  const { toggleSidebar } = useSidebar();
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      className="md:hidden"
      onClick={toggleSidebar}
    >
      <Icon icon={Menu01Icon} />
    </Button>
  );
}
