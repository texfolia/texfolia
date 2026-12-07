import { IconFolder, IconSearch, IconUser } from "@tabler/icons-react";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@texfolia/ui/components/input-group";
import { cn } from "cn";
import { Fragment, useDeferredValue, useId, useState } from "react";

import { useSettings } from "#/lib/settings/settings-provider";
import type { SettingsSection } from "#/lib/settings/settings-store";

import { userEntries } from "./editor-settings";
import { ProjectConfigStatus, projectEntries } from "./project-config-settings";
import {
  matchesQuery,
  projectSections,
  scopeOf,
  type SettingEntry,
  type SettingsScope,
  userSections,
} from "./settings-catalog";
import { settingsNavItem, SettingsSidebar } from "./settings-sidebar";

const scopes = {
  user: {
    label: "User",
    icon: IconUser,
    sections: userSections,
    entries: userEntries,
  },
  project: {
    label: "Project",
    icon: IconFolder,
    sections: projectSections,
    entries: projectEntries,
  },
} as const;

/**
 * Settings as VS Code lays them out: a search over every setting, your own
 * preferences and the open project's texfolia.toml as two scopes, and their
 * categories. Searching lists matches from every category of the scope.
 */
export function SettingsEditor({
  hasProject,
  onOpenConfig,
  className,
}: {
  /** Whether a project is open, so its settings can be shown. */
  hasProject: boolean;
  /** Called after texfolia.toml opens in an editor tab. */
  onOpenConfig?: () => void;
  className?: string;
}) {
  const { section, setSection } = useSettings(({ section, setSection }) => ({
    section,
    setSection,
  }));
  const [typed, setTyped] = useState("");
  const query = useDeferredValue(typed.trim());
  const searchId = useId();
  const scope: SettingsScope =
    hasProject && scopeOf(section) === "project" ? "project" : "user";
  const current = scopes[scope];
  const active = (current.sections as readonly SettingsSection[]).includes(
    section,
  )
    ? section
    : current.sections[0];
  const matches = (entries: readonly SettingEntry[]) =>
    entries.filter((entry) => matchesQuery(entry, query));
  const shown = query
    ? matches(current.entries)
    : current.entries.filter((entry) => entry.section === active);
  const otherScope: SettingsScope = scope === "user" ? "project" : "user";
  const otherMatches =
    query && hasProject ? matches(scopes[otherScope].entries).length : 0;

  return (
    <div
      className={cn(
        "grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] md:grid-cols-[13rem_minmax(0,1fr)] md:grid-rows-1",
        className,
      )}
    >
      <SettingsSidebar className="flex flex-col gap-3 p-2 md:p-3">
        {hasProject && (
          <div
            role="group"
            aria-label="Settings scope"
            className="bg-sidebar-accent/60 grid grid-cols-2 gap-1 rounded-md p-0.5"
          >
            {(["user", "project"] as const).map((key) => {
              const { label, icon: Icon, sections } = scopes[key];
              const count = query ? matches(scopes[key].entries).length : null;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={scope === key}
                  className={cn(
                    "flex min-h-8 items-center justify-center gap-1.5 rounded px-2 text-sm",
                    "focus-visible:outline-sidebar-ring focus-visible:outline-2",
                    "aria-pressed:bg-background aria-pressed:font-medium aria-pressed:shadow-xs",
                  )}
                  onClick={() => setSection(sections[0])}
                >
                  <Icon aria-hidden="true" className="size-4 shrink-0" />
                  {label}
                  {count !== null && (
                    <span className="text-muted-foreground text-xs tabular-nums">
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
        <nav
          aria-label={`${current.label} settings`}
          className="grid grid-cols-2 gap-1 sm:flex sm:flex-wrap md:flex-col"
        >
          {current.sections.map((title) => {
            const count = query
              ? current.entries.filter(
                  (entry) =>
                    entry.section === title && matchesQuery(entry, query),
                ).length
              : null;
            return (
              <button
                key={title}
                type="button"
                className={cn(settingsNavItem, "disabled:opacity-50")}
                aria-current={!query && active === title ? "true" : undefined}
                disabled={count === 0}
                onClick={() => {
                  setTyped("");
                  setSection(title);
                }}
              >
                <span className="min-w-0 flex-1 truncate">{title}</span>
                {count !== null && count > 0 && (
                  <span className="text-muted-foreground text-xs tabular-nums">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </SettingsSidebar>
      <section
        aria-label={query ? "Search results" : active}
        className="flex min-h-0 min-w-0 flex-col"
      >
        <div className="shrink-0 border-b p-3 md:px-5">
          <label htmlFor={searchId} className="sr-only">
            Search settings
          </label>
          <InputGroup>
            <InputGroupAddon>
              <IconSearch aria-hidden="true" />
            </InputGroupAddon>
            <InputGroupInput
              id={searchId}
              type="search"
              placeholder="Search settings"
              autoComplete="off"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              onKeyDown={(event) => {
                // Clear the search first; a second Escape closes Settings.
                if (event.key === "Escape" && typed) {
                  event.stopPropagation();
                  setTyped("");
                }
              }}
            />
          </InputGroup>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 md:px-5">
          {scope === "project" && <ProjectConfigStatus onOpen={onOpenConfig} />}
          {shown.length === 0 ? (
            <div className="text-muted-foreground py-10 text-center text-sm">
              <p>
                No {current.label.toLowerCase()} settings match “{query}”.
              </p>
              {otherMatches > 0 && (
                <button
                  type="button"
                  className="text-foreground mt-2 underline underline-offset-4"
                  onClick={() => setSection(scopes[otherScope].sections[0])}
                >
                  Show {otherMatches} in {scopes[otherScope].label}
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-col">
              {shown.map((entry, index) => (
                <Fragment key={entry.id}>
                  {query && shown[index - 1]?.section !== entry.section && (
                    <h3 className="text-muted-foreground mt-3 mb-1 px-4 text-xs font-medium tracking-wide uppercase first:mt-0">
                      {entry.section}
                    </h3>
                  )}
                  <entry.Row />
                </Fragment>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
