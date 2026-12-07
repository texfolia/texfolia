import { SettingsEditor } from "./settings-editor";

/** Your preferences, outside a project, on the Preferences page. */
export function UserSettings() {
  return (
    <div className="flex h-[min(40rem,calc(100dvh-16rem))] min-h-80 flex-col overflow-hidden rounded-lg border">
      <SettingsEditor hasProject={false} />
    </div>
  );
}
