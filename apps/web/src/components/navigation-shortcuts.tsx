import { useNavigate } from "@tanstack/react-router";
import { useSyncExternalStore } from "react";

import { useAccountSettings } from "#/hooks/use-account-settings";
import {
  ShortcutsProvider,
  useAppShortcut,
} from "#/providers/shortcuts-provider";

export function NavigationShortcuts({ userId }: { userId: string }) {
  const { store } = useAccountSettings(userId);
  const settings = useSyncExternalStore(store.subscribe, store.get, store.get);
  return (
    <ShortcutsProvider overrides={settings.shortcuts}>
      <NavigationActions />
    </ShortcutsProvider>
  );
}
function NavigationActions() {
  const navigate = useNavigate();
  useAppShortcut(
    "settings",
    () => void navigate({ to: "/settings/preferences" }),
  );
  useAppShortcut(
    "shortcuts",
    () =>
      void navigate({
        to: "/settings/preferences",
        search: { section: "shortcuts" },
      }),
  );
  return null;
}
