import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@texfolia/ui/components/dialog";

import { useSettings } from "#/lib/settings/settings-provider";

import { SettingsEditor } from "./settings-editor";
import { SettingsCloseGuard, SettingsFooter } from "./settings-footer";

export function SettingsDialog() {
  const settings = useSettings(({ open, setOpen, saving }) => ({
    open,
    setOpen,
    saving,
  }));
  return (
    <>
      <Dialog open={settings.open} onOpenChange={settings.setOpen}>
        <DialogContent className="flex h-[min(43rem,calc(100dvh-2rem))] w-[calc(100vw-2rem)] flex-col gap-0 p-0 sm:max-w-4xl">
          <DialogHeader className="shrink-0 border-b px-5 py-4 pr-12 text-left">
            <DialogTitle>Settings</DialogTitle>
            <DialogDescription className="sr-only">
              User preferences are saved to your account. Project settings are
              saved in the project's texfolia.toml and shared with
              collaborators.
            </DialogDescription>
          </DialogHeader>
          <fieldset
            disabled={settings.saving}
            className="flex min-h-0 min-w-0 flex-1 flex-col"
          >
            <SettingsEditor
              hasProject
              onOpenConfig={() => settings.setOpen(false)}
            />
          </fieldset>
          <div className="[&>footer]:m-0 [&>footer]:px-5 [&>footer]:py-3">
            <SettingsFooter />
          </div>
        </DialogContent>
      </Dialog>
      <SettingsCloseGuard />
    </>
  );
}
