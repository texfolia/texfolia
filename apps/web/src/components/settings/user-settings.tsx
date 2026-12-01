import {
  IconBraces,
  IconCode,
  IconKeyboard,
  IconPalette,
  IconTextSpellcheck,
} from "@tabler/icons-react";

import { AppearanceSettings } from "#/components/appearance-settings";
import { Button } from "#/components/ui/button";
import { Item, ItemContent } from "#/components/ui/item";
import {
  type UserSettingsSection,
  useSettings,
} from "#/providers/settings-provider";

import { EditorSettings } from "./editor-settings";
import { PersonalDictionary } from "./personal-dictionary";
import { SettingsJson } from "./settings-json";
import { ShortcutSettings } from "./shortcut-settings";

export const userSettingsSections = [
  { title: "Appearance", icon: IconPalette },
  { title: "Editor", icon: IconCode },
  { title: "Spelling", icon: IconTextSpellcheck },
  { title: "Keyboard shortcuts", icon: IconKeyboard },
  { title: "JSON", icon: IconBraces },
] satisfies { title: UserSettingsSection; icon: typeof IconCode }[];

export function UserSettings() {
  const { section, setSection } = useSettings(({ section, setSection }) => ({
    section,
    setSection,
  }));
  const active = section === "Project" ? "Appearance" : section;
  return (
    <div className="flex h-[min(34rem,calc(100dvh-19rem))] min-h-32 flex-col gap-5 lg:flex-row">
      <nav
        aria-label="User settings sections"
        className="flex shrink-0 flex-wrap gap-1 lg:w-44 lg:flex-col"
      >
        {userSettingsSections.map(({ title, icon: Icon }) => (
          <Button
            key={title}
            variant={active === title ? "secondary" : "ghost"}
            className="justify-start"
            aria-current={active === title ? "page" : undefined}
            onClick={() => setSection(title)}
          >
            <Icon aria-hidden="true" />
            {title}
          </Button>
        ))}
      </nav>
      <section
        aria-label={active}
        className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-1 pb-1"
      >
        <UserSettingsPanel section={active} />
      </section>
    </div>
  );
}

export function UserSettingsPanel({
  section,
}: {
  section: UserSettingsSection;
}) {
  if (section === "Appearance")
    return (
      <Item variant="outline">
        <ItemContent>
          <AppearanceSettings />
        </ItemContent>
      </Item>
    );
  return (
    <>
      {section === "Editor" && <EditorSettings />}
      {section === "Spelling" && <PersonalDictionary />}
      {section === "Keyboard shortcuts" && <ShortcutSettings />}
      {section === "JSON" && <SettingsJson />}
    </>
  );
}
