import { IconFileTypePdf, IconPlayerPlay } from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import { Button } from "@texfolia/ui/components/button";
import {
  Menubar,
  MenubarCheckboxItem,
  MenubarContent,
  MenubarGroup,
  MenubarItem,
  MenubarMenu,
  MenubarSeparator,
  MenubarTrigger,
} from "@texfolia/ui/components/menubar";
import { Separator } from "@texfolia/ui/components/separator";
import { Spinner } from "@texfolia/ui/components/spinner";
import { memo, useRef, useState } from "react";

import type { EditorCommand } from "#/lib/editor/position";
import { NotificationsMenu } from "#/lib/notifications/notifications-menu";
import { useSettings } from "#/lib/settings/settings-provider";
import {
  bindingLabel,
  isMac,
  type ShortcutAction,
} from "#/lib/shortcuts/shortcuts";
import { useShortcuts } from "#/lib/shortcuts/shortcuts-provider";
import type {
  PanelView,
  SidebarView,
  WorkspaceChrome,
} from "#/lib/workspace/workspace-layout";

import { ShortcutMenuItem, useMenuShortcut } from "./menu-shortcut";
import { ProjectSwitcher } from "./project-switcher";

/** Keys of the editor itself, which settings do not change. */
const editorKeys = { undo: "Mod+Z", redo: "Mod+Shift+Z", find: "Mod+F" };

// The stock trigger hides its outline without a replacement, so the menus
// add the same keyboard focus ring as buttons.
const triggerFocus = "focus-visible:ring-3 focus-visible:ring-ring/50";

export const WorkspaceMenu = memo(function WorkspaceMenu({
  projectId,
  userId,
  name,
  switchingProject,
  onSwitchProject,
  canWrite,
  saving,
  compiling,
  compileAvailable,
  pdfAvailable,
  pdfOpen,
  onTogglePdf,
  editorAvailable,
  insertAvailable,
  scratchpadDisabled,
  compileOnSave,
  onSave,
  onSaveOnly,
  onCompile,
  onCompileFull,
  onClean,
  onCreate,
  onUpload,
  onExport,
  onSettings,
  onEditor,
  onSearch,
  onQuickOpen,
  onCommandPalette,
  onAddReference,
  onScratchpad,
  chrome,
  onChrome,
  onPanel,
}: {
  projectId: string;
  userId: string;
  name: string;
  switchingProject: boolean;
  onSwitchProject: (projectId: string) => void;
  canWrite: boolean;
  saving: boolean;
  compiling: boolean;
  compileAvailable: boolean;
  pdfAvailable: boolean;
  pdfOpen: boolean;
  onTogglePdf: () => void;
  editorAvailable: boolean;
  /** What the active editor can insert: figures and tables, or symbols. */
  insertAvailable: { floats: boolean; symbols: boolean };
  scratchpadDisabled: boolean;
  compileOnSave: boolean;
  onSave: () => void;
  onSaveOnly: () => void;
  onCompile: () => void;
  onCompileFull: () => void;
  onClean: () => void;
  onCreate: (kind: "text" | "folder") => void;
  onUpload: () => void;
  onExport: () => void;
  onSettings: () => void;
  onEditor: (command: EditorCommand) => void;
  onSearch: () => void;
  onQuickOpen: () => void;
  onCommandPalette: () => void;
  onAddReference: () => void;
  onScratchpad: () => void;
  chrome: WorkspaceChrome;
  onChrome: (patch: Partial<WorkspaceChrome>) => void;
  onPanel: (view: PanelView) => void;
}) {
  const keymap = useSettings(({ preferences }) => preferences.editor.keymap);
  const shortcuts = useShortcuts();
  const [mac] = useState(isMac);
  // Vim and Emacs have their own keys for these.
  const standardKeys = keymap === "default" ? editorKeys : undefined;
  const sidebarKeys = useMenuShortcut({ action: "sidebar" });
  const panelKeys = useMenuShortcut({ action: "panel" });
  const compileShortcut = compileOnSave ? shortcuts.save : shortcuts.compile;
  const compileTitle = compileShortcut
    ? `Compile (${bindingLabel(compileShortcut, mac)})`
    : "Compile";
  // An inserted form or dialog takes focus; the menu must not take it back.
  const inserting = useRef(false);
  const insert = (run: () => void) => () => {
    inserting.current = true;
    run();
  };
  return (
    <header className="flex h-10 shrink-0 items-center gap-2 border-b bg-(--activity-background) px-2 text-(--activity-foreground)">
      <a
        href="#main-content"
        className="bg-background text-foreground sr-only z-50 p-3 focus:not-sr-only focus:absolute"
      >
        Skip to editor
      </a>
      <ProjectSwitcher
        projectId={projectId}
        name={name}
        userId={userId}
        switching={switchingProject}
        onSelectProject={onSwitchProject}
      />
      <Separator orientation="vertical" className="my-2.5 shrink-0" />
      <Menubar
        aria-label="Workspace menu"
        className="h-8 shrink-0 border-0 bg-transparent p-0"
      >
        <MenubarMenu>
          <MenubarTrigger className={triggerFocus}>File</MenubarTrigger>
          <MenubarContent className="w-auto min-w-40 whitespace-nowrap">
            <MenubarGroup>
              <MenubarItem render={<Link to="/projects" />}>
                Back to Projects
              </MenubarItem>
              <MenubarSeparator />
              <MenubarItem
                disabled={!canWrite}
                onClick={() => onCreate("text")}
              >
                New file
              </MenubarItem>
              <MenubarItem
                disabled={!canWrite}
                onClick={() => onCreate("folder")}
              >
                New folder
              </MenubarItem>
              <MenubarItem disabled={!canWrite} onClick={onUpload}>
                Upload
              </MenubarItem>
              <MenubarSeparator />
              <ShortcutMenuItem
                action="save"
                disabled={!canWrite || saving}
                onClick={onSave}
              >
                {compileAvailable && compileOnSave ? "Save & compile" : "Save"}
              </ShortcutMenuItem>
              {compileAvailable && (
                <ShortcutMenuItem
                  action={compileOnSave ? "saveWithoutCompiling" : "compile"}
                  disabled={!canWrite || saving}
                  onClick={compileOnSave ? onSaveOnly : onCompile}
                >
                  {compileOnSave ? "Save without compiling" : "Save & compile"}
                </ShortcutMenuItem>
              )}
              {compileAvailable && (
                <MenubarItem
                  disabled={!canWrite || saving || compiling}
                  onClick={onCompileFull}
                >
                  Save & compile (full)
                </MenubarItem>
              )}
              <ShortcutMenuItem
                action="cleanBuild"
                disabled={!canWrite || !compileAvailable || saving || compiling}
                onClick={onClean}
              >
                Clean build
              </ShortcutMenuItem>
              <MenubarSeparator />
              <MenubarItem onClick={onExport}>Export project</MenubarItem>
              <ShortcutMenuItem action="settings" onClick={onSettings}>
                Settings
              </ShortcutMenuItem>
            </MenubarGroup>
          </MenubarContent>
        </MenubarMenu>
        <MenubarMenu>
          <MenubarTrigger className={triggerFocus}>Edit</MenubarTrigger>
          <MenubarContent className="w-auto min-w-40 whitespace-nowrap">
            <MenubarGroup>
              {(
                [
                  ["undo", "Undo", { binding: standardKeys?.undo }],
                  ["redo", "Redo", { binding: standardKeys?.redo }],
                  ["find", "Find", { binding: standardKeys?.find }],
                  ["format", "Format document", { action: "format" }],
                  ["wrap", "Wrap lines", {}],
                ] satisfies [
                  EditorCommand,
                  string,
                  { action?: ShortcutAction; binding?: string },
                ][]
              ).map(([command, title, keys]) => (
                <ShortcutMenuItem
                  {...keys}
                  key={command}
                  disabled={
                    !editorAvailable ||
                    (!canWrite && ["undo", "redo", "format"].includes(command))
                  }
                  onClick={() => onEditor(command)}
                >
                  {title}
                </ShortcutMenuItem>
              ))}
              <MenubarSeparator />
              <ShortcutMenuItem action="projectSearch" onClick={onSearch}>
                Search in project
              </ShortcutMenuItem>
            </MenubarGroup>
          </MenubarContent>
        </MenubarMenu>
        <MenubarMenu
          onOpenChange={(open) => {
            if (open) inserting.current = false;
          }}
        >
          <MenubarTrigger className={triggerFocus}>Insert</MenubarTrigger>
          <MenubarContent
            className="w-auto min-w-40 whitespace-nowrap"
            finalFocus={() => !inserting.current}
          >
            <MenubarGroup>
              <MenubarItem
                disabled={!canWrite || !insertAvailable.floats}
                onClick={insert(() => onEditor("figure"))}
              >
                Figure…
              </MenubarItem>
              <MenubarItem
                disabled={!canWrite || !insertAvailable.floats}
                onClick={insert(() => onEditor("table"))}
              >
                Table…
              </MenubarItem>
              <MenubarSeparator />
              <MenubarItem
                disabled={!canWrite || !insertAvailable.symbols}
                onClick={insert(() => onEditor("symbols"))}
              >
                Symbol…
              </MenubarItem>
              <MenubarItem
                disabled={!canWrite}
                onClick={insert(onAddReference)}
              >
                Reference…
              </MenubarItem>
            </MenubarGroup>
          </MenubarContent>
        </MenubarMenu>
        <MenubarMenu>
          <MenubarTrigger className={triggerFocus}>View</MenubarTrigger>
          <MenubarContent className="w-auto min-w-40 whitespace-nowrap">
            <MenubarGroup>
              <ShortcutMenuItem
                action="commandPalette"
                onClick={onCommandPalette}
              >
                Command palette…
              </ShortcutMenuItem>
              <ShortcutMenuItem action="quickOpen" onClick={onQuickOpen}>
                Go to file…
              </ShortcutMenuItem>
              <MenubarSeparator />
              <MenubarCheckboxItem
                checked={chrome.agentsOpen}
                onCheckedChange={(agentsOpen) => onChrome({ agentsOpen })}
              >
                Agents sidebar
              </MenubarCheckboxItem>
              <MenubarCheckboxItem
                checked={chrome.rightOpen}
                onCheckedChange={(rightOpen) => onChrome({ rightOpen })}
                aria-keyshortcuts={sidebarKeys.keys}
              >
                Right sidebar
                {sidebarKeys.hint}
              </MenubarCheckboxItem>
              <MenubarSeparator />
              <MenubarItem disabled={scratchpadDisabled} onClick={onScratchpad}>
                Scratchpad
              </MenubarItem>
              <MenubarSeparator />
              <MenubarCheckboxItem
                checked={chrome.panelOpen}
                onCheckedChange={(panelOpen) => onChrome({ panelOpen })}
                aria-keyshortcuts={panelKeys.keys}
              >
                Panel
                {panelKeys.hint}
              </MenubarCheckboxItem>
              <MenubarItem onClick={() => onPanel("problems")}>
                Problems
              </MenubarItem>
              <MenubarItem onClick={() => onPanel("logs")}>Logs</MenubarItem>
              <MenubarItem onClick={() => onPanel("terminal")}>
                Terminal
              </MenubarItem>
              <MenubarSeparator />
              {(
                [
                  ["files", "Files"],
                  ["outline", "Outline"],
                  ["search", "Search"],
                  ["git", "Git"],
                  ["comments", "Comments"],
                  ["collaboration", "Collaboration"],
                ] satisfies [SidebarView, string][]
              ).map(([rightView, title]) => (
                <MenubarCheckboxItem
                  key={rightView}
                  checked={chrome.rightOpen && chrome.rightView === rightView}
                  onCheckedChange={() =>
                    onChrome({ rightOpen: true, rightView })
                  }
                >
                  {title}
                </MenubarCheckboxItem>
              ))}
            </MenubarGroup>
          </MenubarContent>
        </MenubarMenu>
      </Menubar>
      <div className="min-w-0 flex-1" aria-hidden="true" />
      <div className="flex shrink-0 items-center justify-end gap-1">
        {compileAvailable && (
          <Button
            variant="ghost"
            size="xs"
            disabled={!canWrite || saving || compiling}
            aria-label={compiling ? "Compiling…" : compileTitle}
            title={compileTitle}
            onClick={onCompile}
          >
            {compiling ? (
              <Spinner data-icon="inline-start" aria-hidden="true" />
            ) : (
              <IconPlayerPlay data-icon="inline-start" aria-hidden="true" />
            )}
            <span className="max-sm:hidden">
              {compiling ? "Compiling…" : "Compile"}
            </span>
          </Button>
        )}
        {pdfAvailable && (
          <Button
            variant="ghost"
            size="xs"
            className="aria-pressed:bg-muted"
            aria-pressed={pdfOpen}
            aria-label={pdfOpen ? "Hide PDF" : "Open PDF"}
            title={pdfOpen ? "Hide PDF" : "Open PDF"}
            onClick={onTogglePdf}
          >
            <IconFileTypePdf data-icon="inline-start" aria-hidden="true" />
            <span className="max-sm:hidden">PDF</span>
          </Button>
        )}
        <NotificationsMenu size="icon-xs" />
      </div>
    </header>
  );
});
