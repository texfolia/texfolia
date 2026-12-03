import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { EditorView } from "@uiw/react-codemirror";
import { Profiler } from "react";
import { createRoot } from "react-dom/client";

import type { ProjectDetails } from "../../src/lib/projects/project.functions";
import {
  createProjectFilesStore,
  ProjectFilesProvider,
} from "../../src/providers/project-files-provider";
import { SettingsProvider } from "../../src/providers/settings-provider";
import { ThemeProvider } from "../../src/providers/theme-provider";
import { ProjectWorkspace } from "../../src/routes/project/$projectId/-components/project-workspace";
import { WorkspaceQueries } from "../../src/routes/project/$projectId/-components/workspace-queries";

import "../../src/styles.css";

const project: ProjectDetails = await (await fetch("/fixture/project")).json();
const userId = project.ownerId ?? "runtime-test";
const files = createProjectFilesStore({
  initial: project.nodes,
  projectId: project.id,
  initialSourceVersions: project.sourceVersions,
});
await files.nodes.preload();

const rendered = { commits: 0, ms: 0 };
const settings = {
  id: project.id,
  canWrite: project.canWrite,
  formatting: {
    indent: project.formatIndent,
    wrap: project.formatWrap,
    width: project.formatWidth,
  },
  spelling: { language: "off" as const, grammar: true },
  engine: "pdflatex" as const,
  setMainFile: files.setMainFile,
};
const route = createRootRoute({
  component: () => (
    <WorkspaceQueries>
      <ThemeProvider userId={userId}>
        <SettingsProvider userId={userId} project={settings}>
          <ProjectFilesProvider store={files}>
            <Profiler
              id="workspace"
              onRender={(_id, _phase, actualDuration) => {
                rendered.commits++;
                rendered.ms += actualDuration;
              }}
            >
              <ProjectWorkspace project={project} userId={userId} />
            </Profiler>
          </ProjectFilesProvider>
        </SettingsProvider>
      </ThemeProvider>
    </WorkspaceQueries>
  ),
});
const router = createRouter({
  routeTree: route,
  history: createMemoryHistory({ initialEntries: ["/"] }),
});
const root = document.getElementById("root");
if (!root) throw new Error("Missing root");
createRoot(root).render(<RouterProvider router={router} />);

function view() {
  const element = document.querySelector<HTMLElement>(".cm-editor");
  const found = element && EditorView.findFromDOM(element);
  if (!found) throw new Error("No editor is shown");
  return found;
}

const api = {
  create: files.create,
  refresh: () => files.refresh(),
  nodes: () => files.nodes.toArray,
  versions: () => files.sourceVersions,
  snapshotVersions: () => project.sourceVersions,
  textSources: () => Object.fromEntries(files.createdTextSources),
  remove: async (id: string) => files.nodes.delete(id).when("settled"),
  takeRendered: () => {
    const taken = { ...rendered };
    Object.assign(rendered, { commits: 0, ms: 0 });
    return taken;
  },
  text: () => view().state.doc.toString(),
  replace: (text: string) => {
    const { state, dispatch } = view();
    const current = state.doc.toString();
    let from = 0;
    while (
      from < Math.min(current.length, text.length) &&
      current[from] === text[from]
    )
      from++;
    let end = 0;
    while (
      end < Math.min(current.length, text.length) - from &&
      current.at(-1 - end) === text.at(-1 - end)
    )
      end++;
    dispatch({
      changes: {
        from,
        to: current.length - end,
        insert: text.slice(from, text.length - end),
      },
    });
  },
  select: (anchor: number, head = anchor) => {
    view().focus();
    view().dispatch({ selection: { anchor, head } });
  },
};
Object.assign(window, { runtimeTest: api, uploadTest: api });
export type RuntimeTest = typeof api;
export type UploadTest = typeof api;
