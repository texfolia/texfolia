import {
  Eye,
  Files,
  FileText,
  LayoutGrid,
  type LucideIcon,
  Play,
  Sparkles,
} from "lucide-react";

import { Button } from "#lib/components/ui/button.tsx";
import * as Menu from "#lib/components/ui/menu.tsx";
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

import { ProjectBottomPanel } from "./project-bottom-panel.tsx";
import { ProjectDockCreateEntry } from "./project-dock-create-entry.tsx";
import { ProjectEditor } from "./project-editor.tsx";
import { LiveStatus } from "./project-footer.tsx";
import { ProjectPdfPanel } from "./project-pdf-panel.tsx";
import { ProjectToolPanel } from "./project-tool-panel.tsx";
import { toolIcons } from "./tool-icons.ts";

import styles from "./project-mobile-workspace.module.css";

const primaryPages: { id: MobilePage; label: string; Icon: LucideIcon }[] = [
  { id: "files", label: "Files", Icon: Files },
  { id: "editor", label: "Editor", Icon: FileText },
  { id: "pdf", label: "PDF", Icon: Eye },
  { id: "agent", label: "Agent", Icon: Sparkles },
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
      <div className={styles.root}>
        {page === "editor" && file && (
          <div className={styles.pageHeader}>
            <span className={styles.pageTitle} title={file.path}>
              {file.path}
            </span>
            <Button variant="ghost" size="xs" onClick={() => open("files")}>
              <Files aria-hidden="true" />
              <span>Files</span>
            </Button>
          </div>
        )}
        {secondary && (
          <div className={styles.pageHeader}>
            <span className={styles.pageTitle}>{secondary.label}</span>
            <Button variant="ghost" size="xs" onClick={() => open("editor")}>
              Editor
            </Button>
          </div>
        )}

        <div className={styles.pageBody}>
          {/* The editor stays mounted so other pages can act on it. */}
          <div className="min-h-0 flex-1" hidden={page !== "editor"}>
            {file ? (
              <ProjectEditor key={file.id} nodeId={file.id} />
            ) : (
              <div className={styles.emptyState}>
                <p className="text-muted-foreground text-sm">
                  No file selected
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => open("files")}
                >
                  Browse project files
                </Button>
              </div>
            )}
          </div>
          <Page page={page} />
          <div className={styles.status}>
            <LiveStatus />
          </div>
        </div>

        <div className={styles.floatingBarWrap}>
          <nav aria-label="Workspace panels" className={styles.floatingBar}>
            {primaryPages.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                className={styles.tabBtn}
                data-active={page === id ? "" : undefined}
                aria-current={page === id ? "page" : undefined}
                onClick={() => open(id)}
              >
                <Icon aria-hidden="true" />
                <span className={styles.tabLabel}>{label}</span>
              </button>
            ))}
            <Menu.Root>
              <Menu.Trigger
                className={styles.tabBtn}
                data-active={secondary ? "" : undefined}
                aria-label="More panels"
              >
                <LayoutGrid aria-hidden="true" />
                <span className={styles.tabLabel}>
                  {secondary?.label ?? "More"}
                </span>
              </Menu.Trigger>
              <Menu.Content side="top" align="end">
                <Menu.Group>
                  <Menu.GroupLabel>Panels</Menu.GroupLabel>
                  {secondaryPages.map(({ id, label }) => {
                    const Icon = id === "problems" ? null : toolIcons[id];
                    return (
                      <Menu.Item key={id} value={id} onSelect={() => open(id)}>
                        {Icon && (
                          <Icon
                            aria-hidden="true"
                            className="size-3.5 opacity-75"
                          />
                        )}
                        <span>
                          {label}
                          {id === "problems" && <ProblemCount />}
                        </span>
                      </Menu.Item>
                    );
                  })}
                </Menu.Group>
              </Menu.Content>
            </Menu.Root>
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
  return <ProjectToolPanel id={page} />;
}

function PdfPage() {
  const workspace = useWorkspace();
  const path = useProject(pdfPathOf);
  const hasPdf = useProject((project) => Boolean(project.builds.preview));
  const canWrite = useProject((project) => project.canWrite);
  const compiling = useWorkspaceState((state) => state.compiling);
  if (hasPdf) return <ProjectPdfPanel path={path} />;
  return (
    <div className={styles.emptyState}>
      <p className="text-muted-foreground text-sm">No compiled PDF yet</p>
      <Button
        size="sm"
        loading={compiling}
        disabled={!canWrite}
        onClick={() => void compileProject(workspace)}
      >
        <Play aria-hidden="true" fill="currentColor" />
        <span>Compile project</span>
      </Button>
    </div>
  );
}
