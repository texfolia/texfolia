import {
  File02Icon,
  Files01Icon,
  GridViewIcon,
  PanelBottomIcon,
  PlayIcon,
  SparklesIcon,
  ViewIcon,
} from "@hugeicons/core-free-icons";

import { Button } from "#components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "#components/ui/dropdown-menu.tsx";
import { Icon, type IconSvgElement } from "#components/ui/icon.tsx";
import { compileProject } from "#lib/projects/build.ts";
import {
  useActiveFile,
  useProject,
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";
import {
  mainNodeOf,
  type MobilePage,
  pdfPathOf,
  problemsOf,
} from "#lib/projects/workspace-state.ts";

import { ProjectDockCreateEntry } from "./create-entry-dialog.tsx";
import { ProjectEditor } from "./file-editor.tsx";
import { LiveStatus } from "./footer.tsx";
import { ProjectPdfPanel } from "./pdf-panel.tsx";
import { ProjectBottomPanel } from "./problems-panel.tsx";
import { toolIcons } from "./tool-menu.tsx";
import { ProjectDiffPanel, ProjectToolPanel } from "./tool-panel.tsx";

const primaryPages: { id: MobilePage; label: string; icon: IconSvgElement }[] =
  [
    { id: "files", label: "Files", icon: Files01Icon },
    { id: "editor", label: "Editor", icon: File02Icon },
    { id: "pdf", label: "PDF", icon: ViewIcon },
    { id: "agent", label: "Agent", icon: SparklesIcon },
  ];

const secondaryPages = [
  { id: "search", label: "Search" },
  { id: "outline", label: "Outline" },
  { id: "symbols", label: "Symbols" },
  { id: "git", label: "Git" },
  { id: "review", label: "Review" },
  { id: "chats", label: "Chats" },
  { id: "problems", label: "Problems & Output" },
] as const;

export function ProjectMobileWorkspace() {
  const workspace = useWorkspace();
  const page = useWorkspaceState((state) => state.mobilePage);
  const main = useProject(mainNodeOf);
  const file = useActiveFile() ?? main;
  const secondary = secondaryPages.find(({ id }) => id === page);
  const open = (next: MobilePage) => workspace.update({ mobilePage: next });

  return (
    <>
      <div className="bg-background relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {page === "diff" && (
          <div className="bg-sidebar flex h-10 shrink-0 items-center justify-between gap-2 border-b px-3">
            <span className="truncate text-[0.8125rem] font-semibold">
              Changes
            </span>
            <Button variant="ghost" size="xs" onClick={() => open("git")}>
              Git
            </Button>
          </div>
        )}

        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden pb-[calc(4.75rem+env(safe-area-inset-bottom,0px))]">
          {/* The editor stays mounted so other pages can act on it. */}
          <div className="min-h-0 flex-1" hidden={page !== "editor"}>
            {file ? (
              <ProjectEditor key={file.id} nodeId={file.id} />
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
                <p className="text-muted-foreground text-sm">
                  No file selected
                </p>
                <Button variant="outline" onClick={() => open("files")}>
                  Browse files
                </Button>
              </div>
            )}
          </div>
          <Page page={page} />
          <div className="text-muted-foreground flex h-6 shrink-0 items-center border-t px-1.5 text-xs">
            <LiveStatus />
          </div>
        </div>

        <div className="pointer-events-none fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom,0px))] z-40 flex justify-center">
          <nav
            aria-label="Workspace panels"
            className="bg-popover/92 pointer-events-auto flex w-full max-w-sm items-center gap-1 rounded-2xl border p-1 shadow-lg backdrop-blur-lg"
          >
            {primaryPages.map(({ id, label, icon }) => (
              <button
                key={id}
                type="button"
                className="text-muted-foreground focus-visible:ring-ring data-active:bg-accent data-active:text-foreground flex h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[0.6875rem] font-medium transition-colors outline-none focus-visible:ring-2 [&_svg]:size-4.5 [&_svg]:shrink-0"
                data-active={page === id ? "" : undefined}
                aria-current={page === id ? "page" : undefined}
                onClick={() => open(id)}
              >
                <Icon icon={icon} />
                <span className="max-w-full truncate">{label}</span>
              </button>
            ))}
            <DropdownMenu>
              <DropdownMenuTrigger
                className="text-muted-foreground focus-visible:ring-ring data-active:bg-accent data-active:text-foreground flex h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[0.6875rem] font-medium transition-colors outline-none focus-visible:ring-2 [&_svg]:size-4.5 [&_svg]:shrink-0"
                data-active={secondary ? "" : undefined}
                aria-label="More panels"
              >
                <Icon icon={GridViewIcon} />
                <span className="max-w-full truncate">
                  {secondary?.label ?? "More"}
                </span>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="end">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Panels</DropdownMenuLabel>
                  {secondaryPages.map(({ id, label }) => {
                    const icon =
                      id === "problems" ? PanelBottomIcon : toolIcons[id];
                    return (
                      <DropdownMenuItem
                        key={id}
                        value={id}
                        onSelect={() => open(id)}
                      >
                        <Icon icon={icon} className="size-3.5 opacity-75" />
                        <span>
                          {label}
                          {id === "problems" && <ProblemCount />}
                        </span>
                      </DropdownMenuItem>
                    );
                  })}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </nav>
        </div>
      </div>
      <ProjectDockCreateEntry />
    </>
  );
}

function ProblemCount() {
  const byPath = useWorkspaceState((state) => state.diagnosticsByPath);
  const count = problemsOf(byPath).filter(
    ({ severity }) => severity !== "info",
  ).length;
  return count > 0 && ` (${count})`;
}

function Page({ page }: { page: MobilePage }) {
  if (page === "editor") return null;
  if (page === "files") return <ProjectToolPanel id="project" />;
  if (page === "problems") return <ProjectBottomPanel />;
  if (page === "pdf") return <PdfPage />;
  if (page === "diff") return <DiffPage />;
  return <ProjectToolPanel id={page} />;
}

function DiffPage() {
  const panel = useWorkspaceState(
    ({ layout }) => layout.panels[layout.activePanelId ?? ""],
  );
  const path = panel?.component === "diff" ? panel.params?.path : "";
  return <ProjectDiffPanel path={String(path ?? "")} />;
}

function PdfPage() {
  const workspace = useWorkspace();
  const path = useProject(pdfPathOf);
  const hasPdf = useProject((project) => Boolean(project.builds.preview));
  const canWrite = useProject((project) => project.canWrite);
  const compiling = useWorkspaceState((state) => state.compiling);
  if (hasPdf) return <ProjectPdfPanel path={path} />;
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="text-muted-foreground text-sm">No PDF yet</p>
      <Button
        loading={compiling}
        disabled={!canWrite}
        onClick={() => void compileProject(workspace)}
      >
        <Icon icon={PlayIcon} fill="currentColor" />
        <span>Compile</span>
      </Button>
    </div>
  );
}
