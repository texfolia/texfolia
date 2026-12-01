import { getRouteApi, useBlocker, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

import {
  SettingsCloseGuard,
  SettingsFooter,
} from "#/components/settings/settings-footer";
import { UserSettings } from "#/components/settings/user-settings";
import { useSettingsEditing } from "#/providers/settings-provider";

const route = getRouteApi("/settings/preferences");

export function PreferencesPage() {
  const settings = useSettingsEditing();
  const { section } = route.useSearch();
  const navigate = useNavigate();
  const leaving = useRef(false);
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) =>
      !leaving.current && settings.dirty && current.routeId !== next.routeId,
    enableBeforeUnload: () => settings.dirty && !leaving.current,
    withResolver: true,
  });
  const { ready, begin, discard, setSection } = settings;
  useEffect(() => {
    if (ready) begin();
  }, [ready, begin]);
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
          Make Texfolia yours. These preferences are saved for your account in
          this browser.
        </p>
      </div>
      <fieldset disabled={!settings.ready || settings.saving}>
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
