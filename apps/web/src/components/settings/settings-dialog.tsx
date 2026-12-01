import { IconFolder } from "@tabler/icons-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "#/components/ui/dialog";
import {
  type SettingsSection,
  useSettings,
} from "#/providers/settings-provider";

import { ProjectSettings } from "./project-settings";
import { SettingsCloseGuard, SettingsFooter } from "./settings-footer";
import { settingsNavItem, SettingsSidebar } from "./settings-sidebar";
import { UserSettingsPanel, userSettingsSections } from "./user-settings";

const sections = [
  ...userSettingsSections,
  { title: "Project", icon: IconFolder },
] satisfies { title: SettingsSection; icon: typeof IconFolder }[];

export function SettingsDialog() {
  const settings = useSettings(
    ({ open, setOpen, saving, section, setSection }) => ({
      open,
      setOpen,
      saving,
      section,
      setSection,
    }),
  );
  const { section, setSection } = settings;
  return (
    <>
      <Dialog open={settings.open} onOpenChange={settings.setOpen}>
        <DialogContent className="flex h-[min(43rem,calc(100dvh-2rem))] w-[calc(100vw-2rem)] flex-col gap-0 p-0 sm:max-w-4xl">
          <DialogHeader className="shrink-0 border-b px-5 py-4 pr-12 text-left">
            <DialogTitle>Settings</DialogTitle>
            <DialogDescription className="sr-only">
              User preferences are saved to your account. Project settings are
              shared with collaborators.
            </DialogDescription>
          </DialogHeader>
          <div className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] md:grid-cols-[12rem_minmax(0,1fr)] md:grid-rows-1">
            <SettingsSidebar className="p-2 md:p-3">
              <nav
                aria-label="Settings sections"
                className="grid grid-cols-2 gap-1 sm:flex sm:flex-wrap md:flex-col"
              >
                {sections.map(({ title, icon: Icon }) => (
                  <button
                    key={title}
                    type="button"
                    className={settingsNavItem}
                    aria-current={section === title ? "true" : undefined}
                    onClick={() => setSection(title)}
                  >
                    <Icon aria-hidden="true" />
                    {title}
                  </button>
                ))}
              </nav>
            </SettingsSidebar>
            <section
              aria-label={section}
              className="min-h-0 min-w-0 overflow-y-auto overscroll-contain p-4 md:p-5"
            >
              <fieldset disabled={settings.saving} className="min-w-0">
                {section === "Project" ? (
                  <ProjectSettings />
                ) : (
                  <UserSettingsPanel section={section} />
                )}
              </fieldset>
            </section>
          </div>
          <div className="[&>footer]:m-0 [&>footer]:px-5 [&>footer]:py-3">
            <SettingsFooter />
          </div>
        </DialogContent>
      </Dialog>
      <SettingsCloseGuard />
    </>
  );
}
