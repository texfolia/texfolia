import {
  createFileRoute,
  useBlocker,
  useNavigate,
} from "@tanstack/react-router";
import { useEffect, useRef } from "react";

import {
  SettingsCloseGuard,
  SettingsFooter,
} from "#/lib/settings/settings-footer";
import {
  useSettings,
  useSettingsDirty,
} from "#/lib/settings/settings-provider";
import { UserSettings } from "#/lib/settings/user-settings";

function PreferencesPage() {
  const { saving, begin, discard, setSection } = useSettings(
    ({ saving, begin, discard, setSection }) => ({
      saving,
      begin,
      discard,
      setSection,
    }),
  );
  const dirty = useSettingsDirty();
  const { section } = Route.useSearch();
  const navigate = useNavigate();
  const leaving = useRef(false);
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) =>
      !leaving.current && dirty && current.routeId !== next.routeId,
    enableBeforeUnload: () => dirty && !leaving.current,
    withResolver: true,
  });
  useEffect(() => {
    begin();
  }, [begin]);
  useEffect(() => {
    if (section === "shortcuts") setSection("Keyboard shortcuts");
  }, [section, setSection]);
  useEffect(
    () => () => {
      discard();
    },
    [discard],
  );
  const exit = () => {
    leaving.current = true;
    void navigate({ to: "/projects" });
  };
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-xl font-semibold">Preferences</h2>
        <p className="text-muted-foreground mt-2 text-sm">
          Make Texfolia yours. These preferences are saved to your account and
          follow you to every device.
        </p>
      </div>
      <fieldset disabled={saving}>
        <UserSettings />
      </fieldset>
      <SettingsFooter onSave={exit} onCancel={exit} />
      <SettingsCloseGuard
        open={blocker.status === "blocked"}
        onKeepEditing={() => blocker.reset?.()}
        onApply={() => blocker.reset?.()}
        onDiscard={() => {
          leaving.current = true;
          blocker.proceed?.();
        }}
      />
    </div>
  );
}

export const Route = createFileRoute("/settings/preferences")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { section?: "shortcuts" } => ({
    section: search.section === "shortcuts" ? "shortcuts" : undefined,
  }),
  component: PreferencesPage,
});
