import { X } from "@lucide/solid";
import { render } from "@solidjs/web";
import { Button } from "@ui-sdk/solid/button";
import {
  createDockview,
  themeLight,
  type GroupPanelPartInitParameters,
  type ITabRenderer,
} from "dockview";
import { createSignal, lazy, Loading, Show } from "solid-js";

import { ProjectDocument } from "#/components/editor/document";
import type { SourceReveal } from "#/components/editor/source-editor";
import type { CollaborativeDocuments } from "#/lib/collaboration/documents";
import { scratchpadId } from "#/lib/collaboration/protocol";
import type { FileDiagnostic } from "#/lib/editor/latex/analysis/analysis";
import type { CommentSelection } from "#/lib/projects/comments";
import type { WorkspaceProject } from "#/lib/projects/load";
import type { AccountSettingsStore } from "#/lib/settings/settings.functions";
import { imageType } from "#/lib/storage";
import { debounce } from "#/lib/workspace/debounce";
import {
  readWorkspaceLayout,
  restoreWorkspaceDock,
  workspaceLayoutKey,
  writeWorkspaceLayout,
} from "#/lib/workspace/workspace-layout";

import "dockview/dist/styles/dockview.css";

const ArtifactPreview = lazy(() =>
  import("#/components/editor/artifact-preview").then(
    ({ ArtifactPreview }) => ({
      default: ArtifactPreview,
    }),
  ),
);

function createTab(): ITabRenderer {
  const element = document.createElement("div");
  element.className = "workspace-tab";
  let stop: (() => void) | undefined;
  let titleChange: { dispose(): void } | undefined;
  return {
    element,
    init({ api, title }) {
      const [label, setLabel] = createSignal(title);
      titleChange = api.onDidTitleChange(({ title }) => setLabel(title));
      stop = render(
        () => (
          <>
            <span>{label()}</span>
            <Button
              class="workspace-tab-close"
              aria-label={`Close ${label()}`}
              onClick={(event) => {
                event.stopPropagation();
                api.close();
              }}
            >
              <X size={14} strokeWidth={1} aria-hidden="true" />
            </Button>
          </>
        ),
        element,
      );
    },
    dispose() {
      titleChange?.dispose();
      stop?.();
    },
  };
}

export function mountWorkspaceDock({
  host,
  project,
  documents,
  preferences,
  onActive,
  onError,
  onComment,
  canComment,
  problems,
  locate,
  outputUrl,
}: {
  host: HTMLElement;
  project: WorkspaceProject;
  documents: CollaborativeDocuments;
  preferences: AccountSettingsStore;
  onActive: (id: string | undefined) => void;
  onError: (message: string) => void;
  onComment: (selection: CommentSelection) => void;
  canComment: () => boolean;
  problems: (path: string) => readonly FileDiagnostic[];
  locate: (path: string, line: number) => void;
  outputUrl: (path: string) => string | undefined;
}) {
  const scratchpad = {
    id: scratchpadId,
    kind: "text" as const,
    path: "Scratchpad",
  };
  const byId = new Map(
    [...project.documents, scratchpad].map((item) => [item.id, item]),
  );
  const updatePath = new Map<string, (path: string) => void>();
  const [reveal, setReveal] = createSignal<{
    id: string;
    target: SourceReveal;
  }>();
  const legacyKey = workspaceLayoutKey(project.userId, project.id);
  const key = `${legacyKey}:solid`;
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(key) ?? localStorage.getItem(legacyKey);
  } catch {
    // Local storage can be disabled by the browser.
  }
  const { chrome, dock } = readWorkspaceLayout(saved);
  const api = createDockview(host, {
    theme: themeLight,
    defaultTabComponent: "file",
    createTabComponent: createTab,
    createComponent: ({ id, name }) => {
      if (name === "unavailable")
        return { element: document.createElement("div"), init() {} };
      if (name === "generated" || name === "markdown") {
        const element = document.createElement("section");
        element.className = "workspace-document";
        const sourceId =
          name === "markdown" ? id.slice("markdown:".length) : undefined;
        const path = sourceId
          ? (byId.get(sourceId)?.path ?? id)
          : id.slice("out:".length);
        let cleanup: (() => void) | undefined;
        let release: (() => void) | undefined;
        return {
          element,
          init() {
            if (sourceId) release = documents.hold(sourceId);
            const file = sourceId ? documents.get(sourceId) : undefined;
            cleanup = render(
              () => (
                <Loading fallback={<p class="p-4">Loading preview…</p>}>
                  <ArtifactPreview
                    path={path}
                    file={file}
                    url={sourceId ? undefined : outputUrl(path)}
                  />
                </Loading>
              ),
              element,
            );
          },
          dispose() {
            cleanup?.();
            release?.();
          },
        };
      }
      const file = byId.get(id);
      if (!file || (name !== "editor" && name !== "scratchpad"))
        throw new Error("This panel cannot be opened");
      const element = document.createElement("section");
      element.className = "workspace-document";
      element.setAttribute("aria-label", `File ${file.path}`);
      let release: (() => void) | undefined;
      let stop: (() => void) | undefined;
      const [path, setPath] = createSignal(file.path);
      return {
        element,
        init(_params: GroupPanelPartInitParameters) {
          updatePath.set(id, (value) => {
            element.setAttribute("aria-label", `File ${value}`);
            setPath(value);
          });
          if (file.kind === "binary") {
            const source = `/api/sources/${project.id}/${file.id}`;
            stop = render(
              () => (
                <div class="grid gap-3 p-4">
                  <a
                    class="underline"
                    href={source}
                    download={path().split("/").at(-1)}
                  >
                    Download {path()}
                  </a>
                  {imageType(path()) && (
                    <img class="max-w-full" src={source} alt={path()} />
                  )}
                </div>
              ),
              element,
            );
          } else {
            release = documents.hold(id);
            const document = documents.get(id);
            if (document) {
              stop = render(
                () => (
                  <Show when={path()} keyed>
                    {(currentPath) => (
                      <ProjectDocument
                        file={document}
                        preferences={preferences}
                        toolchain={project.toolchain}
                        problems={problems(currentPath)}
                        onLocate={(line) => locate(currentPath, line)}
                        path={currentPath}
                        markdown={
                          id === scratchpadId ||
                          /\.(?:md|markdown)$/i.test(currentPath)
                        }
                        onError={onError}
                        reveal={
                          reveal()?.id === id ? reveal()?.target : undefined
                        }
                        onComment={
                          id !== scratchpadId && canComment()
                            ? (selection) =>
                                onComment({ ...selection, nodeId: id })
                            : undefined
                        }
                      />
                    )}
                  </Show>
                ),
                element,
              );
            }
          }
        },
        dispose() {
          updatePath.delete(id);
          stop?.();
          release?.();
        },
      };
    },
  });

  function open(id: string) {
    const item = byId.get(id);
    if (!item) return;
    const existing = api.getPanel(id);
    if (existing) existing.api.setActive();
    else
      api.addPanel({
        id,
        title: item.path,
        component: id === scratchpadId ? "scratchpad" : "editor",
        params: { node: { id, name: item.path, kind: item.kind } },
      });
  }

  function openPreview(
    id: string,
    path: string,
    component: "markdown" | "generated",
  ) {
    const panel = api.getPanel(id);
    if (panel) panel.api.setActive();
    else api.addPanel({ id, component, title: path, params: { path } });
  }

  const nodes = project.documents.map(({ id, path, kind }) => ({
    id,
    name: path,
    kind,
  }));
  const restored = restoreWorkspaceDock(api, dock, nodes, (id, component) => {
    if (component === "generated") return false;
    if (component === "markdown")
      return !byId.has(id.slice("markdown:".length));
    return !byId.has(id);
  });
  if (!restored || api.panels.length === 0) {
    const first = project.mainFile?.id ?? project.documents[0]?.id;
    if (first) open(first);
  }
  onActive(api.activePanel?.id);
  const active = api.onDidActivePanelChange(({ panel }) => onActive(panel?.id));
  const save = debounce(
    () => writeWorkspaceLayout(key, chrome, api.toJSON()),
    200,
  );
  const layout = api.onDidLayoutChange(() => save.schedule());
  if (restored) save.schedule();
  const flush = () => save.flush();
  window.addEventListener("pagehide", flush);

  return {
    open,
    openOutput(path: string) {
      openPreview(`out:${path}`, path, "generated");
    },
    previewSource(id: string) {
      const file = byId.get(id);
      if (file)
        openPreview(`markdown:${id}`, `Preview ${file.path}`, "markdown");
    },
    reveal(id: string, target: SourceReveal) {
      setReveal({ id, target });
      open(id);
    },
    update(files: WorkspaceProject["documents"]) {
      byId.clear();
      byId.set(scratchpadId, scratchpad);
      for (const file of files) {
        byId.set(file.id, file);
        const panel = api.getPanel(file.id);
        if (panel && panel.api.title !== file.path) {
          panel.api.setTitle(file.path);
          updatePath.get(file.id)?.(file.path);
        }
      }
    },
    dispose() {
      window.removeEventListener("pagehide", flush);
      flush();
      active.dispose();
      layout.dispose();
      api.dispose();
    },
  };
}
