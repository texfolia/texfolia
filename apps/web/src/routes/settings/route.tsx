import { createFileRoute, Outlet } from "@tanstack/react-router";

import { OpenSidebarButton } from "#components/open-sidebar-button.tsx";
import { SettingsSidebar } from "#components/settings/settings-sidebar.tsx";
import { SidebarInset, SidebarProvider } from "#components/ui/sidebar.tsx";
import { requireSignIn } from "#lib/require-sign-in.ts";

export const Route = createFileRoute("/settings")({
  beforeLoad: ({ context, location }) => requireSignIn({ context, location }),
  component: SettingsLayout,
});

function SettingsLayout() {
  return (
    <SidebarProvider className="h-svh">
      <SettingsSidebar />
      <SidebarInset className="min-h-0 min-w-0 overflow-hidden">
        <div className="bg-sidebar flex h-11 shrink-0 items-center gap-2 border-b px-3 md:hidden">
          <OpenSidebarButton label="Open settings navigation" />
          <span className="text-sm font-semibold">Settings</span>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-6 md:px-10 md:py-9">
          <div className="mx-auto w-full max-w-3xl">
            <Outlet />
          </div>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
