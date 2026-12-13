import { revalidate, useParams, type RouteDefinition } from "@solidjs/router";
import { useHead } from "@solidjs/web";
import { Button } from "@ui-sdk/solid/button";
import {
  createMemo,
  createSignal,
  For,
  Match,
  onHydrationEnd,
  onSettled,
  Show,
  Switch,
} from "solid-js";
import * as v from "valibot";

import { AssistantDialog } from "#/components/editor/assistant-dialog";
import { CommentsDialog } from "#/components/editor/comments-dialog";
import { GitDialog } from "#/components/editor/git-dialog";
import { GuestWorkspace } from "#/components/editor/guest-workspace";
import { PdfPreview } from "#/components/editor/pdf-preview";
import { ProjectFiles } from "#/components/editor/project-files";
import { ProjectSearchDialog } from "#/components/editor/project-search-dialog";
import { ShareDialog } from "#/components/editor/share-dialog";
import { mountWorkspaceDock } from "#/components/editor/workspace-dock";
import { CollaborationConnection } from "#/lib/collaboration/connection";
import { CollaborativeDocuments } from "#/lib/collaboration/documents";
import { scratchpadId } from "#/lib/collaboration/protocol";
import { requestCompilation } from "#/lib/compile/compile-project";
import { toToolchainDiagnostic } from "#/lib/compile/diagnostics";
import { ProjectBuildEvents } from "#/lib/compile/project-build-events";
import { buildFileUrl, isCurrentBuild } from "#/lib/compile/shared-pdf";
import type { FileDiagnostic } from "#/lib/editor/latex/analysis/analysis";
import { syncTexArtifact, type SyncTexBox } from "#/lib/editor/latex/synctex";
import { createSyncTexClient } from "#/lib/editor/latex/synctex-client";
import { createSyncTexWorker } from "#/lib/editor/latex/workers";
import { createProjectPdf } from "#/lib/editor/project-pdf";
import { loadComments, type CommentSelection } from "#/lib/projects/comments";
import {
  loadProject,
  projectDocuments,
  type WorkspaceProject,
} from "#/lib/projects/load";
import { projectMainFile } from "#/lib/projects/main-file";
import { projectMetadataSchema } from "#/lib/projects/metadata";
import { projectPaths } from "#/lib/projects/paths";
import { holdAccountSettings } from "#/lib/settings/account-settings.browser";
import type { AccountSettingsStore } from "#/lib/settings/settings.functions";
import { hasSourcePreview } from "#/lib/storage";
import { sourceUrl } from "#/lib/storage/browser";

export const route = {
  preload: ({ params }) => {
    if (params.projectId) void loadProject(params.projectId);
  },
} satisfies RouteDefinition;

function Workspace(props: { project: WorkspaceProject }) {
  const project = props.project;
  const [selected, setSelected] = createSignal<string>();
  const [status, setStatus] = createSignal("");
  const [building, setBuilding] = createSignal(false);
  const preview = createProjectPdf(
    project.id,
    project.initialBuild,
    building,
    setStatus,
  );
  const [sourceChanged, setSourceChanged] = createSignal(false);
  const [pdfTarget, setPdfTarget] = createSignal<SyncTexBox>();
  const syncTex = createSyncTexClient(createSyncTexWorker);
  const syncTexUrl = createMemo(() => {
    if (sourceChanged() || preview.build()?.stale) return;
    const file = syncTexArtifact({
      build: preview.build(),
      pdfBuildId: preview.buildId(),
    });
    return file ? buildFileUrl(project.id, file) : undefined;
  });
  const [saving, setSaving] = createSignal(false);
  const [diagnostics, setDiagnostics] = createSignal<FileDiagnostic[]>([]);
  const [nodes, setNodes] = createSignal(project.nodes);
  const [canWrite, setCanWrite] = createSignal(project.canWrite);
  const [canComment, setCanComment] = createSignal(project.canComment);
  const [commentsOpen, setCommentsOpen] = createSignal(false);
  const [commentSelection, setCommentSelection] =
    createSignal<CommentSelection>();
  const paths = createMemo(() => projectPaths(nodes()));
  const mainFile = createMemo(() =>
    projectMainFile(paths(), project.configuredMainFile),
  );
  let metadata: AbortController | undefined;
  let metadataTag: string | null = null;
  let refreshQueue = Promise.resolve();
  let connection: CollaborationConnection | undefined;
  let documents: CollaborativeDocuments | undefined;
  let events: ProjectBuildEvents | undefined;
  let dock: ReturnType<typeof mountWorkspaceDock> | undefined;
  let dockHost: HTMLDivElement | undefined;
  let build: AbortController | undefined;
  let preferences: AccountSettingsStore | undefined;
  let pendingAutoCompile: ReturnType<typeof setTimeout> | undefined;
  let lastEditAt: number | undefined;

  function refreshFiles() {
    const signal = metadata?.signal;
    refreshQueue = refreshQueue.then(async () => {
      if (!signal || signal.aborted) return;
      try {
        const response = await fetch(`/api/projects/${project.id}/metadata`, {
          headers: metadataTag ? { "If-None-Match": metadataTag } : {},
          signal,
        });
        if (response.status === 304 || signal.aborted) return;
        if (response.status === 401 || response.status === 404) {
          setCanWrite(false);
          setCanComment(false);
          documents?.update({
            textIds: new Set(),
            deleted: new Set(),
            canWrite: false,
          });
          return;
        }
        if (!response.ok) throw new Error("Project files are unavailable.");
        const data = v.parse(projectMetadataSchema, await response.json());
        if (signal.aborted) return;
        metadataTag = response.headers.get("ETag");
        const files = projectDocuments(data.nodes);
        const currentIds = new Set(data.nodes.map(({ id }) => id));
        const deleted = new Set(
          nodes()
            .filter(({ id }) => !currentIds.has(id))
            .map(({ id }) => id),
        );
        setNodes(data.nodes);
        setCanWrite(data.canWrite);
        setCanComment(data.canComment ?? false);
        documents?.update({
          canWrite: data.canWrite,
          deleted,
          textIds: new Set([
            scratchpadId,
            ...files.filter(({ kind }) => kind === "text").map(({ id }) => id),
          ]),
        });
        dock?.update(files);
      } catch {
        if (!signal.aborted) setStatus("Could not refresh project files.");
      }
    });
    return refreshQueue;
  }

  // Dockview creates client-only Solid roots that have no server hydration IDs.
  onSettled(() => {
    let disposed = false;
    let unmount: (() => void) | undefined;
    onHydrationEnd(() => {
      if (!disposed) unmount = mountWorkspace();
    });
    return () => {
      disposed = true;
      unmount?.();
    };
  });

  function mountWorkspace() {
    if (!dockHost) return;
    connection = new CollaborationConnection(project.id);
    events = new ProjectBuildEvents(connection);
    documents = new CollaborativeDocuments({
      projectId: project.id,
      userId: project.userId,
      connection,
      onChange(id, _value, local) {
        if (!local || id === scratchpadId) return;
        lastEditAt = performance.now();
        setSourceChanged(true);
        setPdfTarget(undefined);
        scheduleAutoCompile();
      },
      onSaved: () => {},
      onClose: () => {},
      onDocuments: () => {},
    });
    documents.update({
      canWrite: project.canWrite,
      deleted: new Set(),
      textIds: new Set([
        scratchpadId,
        ...project.documents
          .filter(({ kind }) => kind === "text")
          .map(({ id }) => id),
      ]),
    });
    const account = holdAccountSettings(project.userId);
    preferences = account.account.store;
    const unsubscribePreferences = preferences.subscribe(() => {
      if (pendingAutoCompile) scheduleAutoCompile();
    });
    const shortcut = (event: KeyboardEvent) => {
      const modifier = /Mac|iPhone|iPad/.test(navigator.platform)
        ? event.metaKey
        : event.ctrlKey;
      if (!modifier || event.altKey || event.repeat) return;
      if (
        event.target instanceof Element &&
        event.target.closest("[role=dialog], [role=alertdialog]")
      )
        return;
      const key = event.key.toLowerCase();
      if (key === "s" && !event.shiftKey) {
        event.preventDefault();
        void save();
      } else if (key === "b" && event.shiftKey) {
        event.preventDefault();
        void compile();
      }
    };
    window.addEventListener("keydown", shortcut);
    dock = mountWorkspaceDock({
      host: dockHost,
      preferences: account.account.store,
      project,
      documents,
      onActive: setSelected,
      onError: setStatus,
      problems: (path) =>
        diagnostics().filter((diagnostic) => diagnostic.path === path),
      locate: (path, line) => {
        void showInPdf(path, line);
      },
      outputUrl: (path) => {
        const file = preview
          .build()
          ?.artifacts?.files.find((output) => output.path === path);
        return file ? buildFileUrl(project.id, file) : undefined;
      },
      canComment,
      onComment(selection) {
        setCommentSelection(selection);
        setCommentsOpen(true);
      },
    });
    metadata = new AbortController();
    const unsubscribe = events.subscribe((event) => {
      if (event.kind === "snapshot") {
        preview.setBuild(event.snapshot);
        setDiagnostics(
          toolchainDiagnostics(event.snapshot.current?.diagnostics ?? []),
        );
      }
      if (
        commentsOpen() &&
        (event.kind === "comment" || event.kind === "reconnected")
      ) {
        revalidate(loadComments.keyFor(project.id));
      }
      if (
        (event.kind === "metadata" && !event.source) ||
        event.kind === "reconnected" ||
        event.kind === "access-revoked"
      )
        void refreshFiles();
    });
    return () => {
      clearTimeout(pendingAutoCompile);
      window.removeEventListener("keydown", shortcut);
      unsubscribePreferences();
      metadata?.abort();
      unsubscribe();
      build?.abort();
      syncTex.terminate();
      dock?.dispose();
      account.release();
      documents?.destroy();
      events?.close();
      connection?.destroy();
    };
  }

  async function showInPdf(path: string, line: number) {
    const url = syncTexUrl();
    if (!url) {
      setStatus("Compile the current sources to find this line in the PDF.");
      return;
    }
    const target = await syncTex.forward(url, paths().values(), path, line);
    if (url !== syncTexUrl()) return;
    setPdfTarget(target ?? undefined);
    if (!target) setStatus("No PDF location was found for this line.");
  }

  async function showInSource(page: number, x: number, y: number) {
    const url = syncTexUrl();
    if (!url) return;
    const target = await syncTex.inverse(url, paths().values(), page, x, y);
    if (url !== syncTexUrl() || !target) return;
    revealSource(target.path, target.line);
  }

  function revealSource(path: string, line: number) {
    const entry = [...paths()].find(([, value]) => value === path);
    if (entry) dock?.reveal(entry[0], { kind: "line", line });
  }

  async function searchSources(signal: AbortSignal) {
    const files = projectDocuments(nodes()).filter(
      (file) => file.kind === "text",
    );
    const sources: { path: string; text: string }[] = [];
    for (let i = 0; i < files.length; i += 6) {
      signal.throwIfAborted();
      sources.push(
        ...(await Promise.all(
          files.slice(i, i + 6).map(async ({ id, path }) => {
            const file = documents?.get(id);
            if (file?.getStatus().ready)
              return { path, text: file.text.toString() };
            const response = await fetch(sourceUrl(project.id, id), { signal });
            if (!response.ok) throw new Error(`Could not read ${path}.`);
            return { path, text: await response.text() };
          }),
        )),
      );
    }
    return sources;
  }

  function scheduleAutoCompile() {
    clearTimeout(pendingAutoCompile);
    pendingAutoCompile = undefined;
    const delay = preferences?.get().compile.afterIdle ?? 0;
    if (!delay || !canWrite() || !mainFile()) return;
    pendingAutoCompile = setTimeout(() => {
      pendingAutoCompile = undefined;
      if (building() || saving()) scheduleAutoCompile();
      else void compile({ auto: true });
    }, delay * 1000);
  }

  async function save() {
    if (!canWrite() || !documents || saving() || building()) return;
    const id = selected();
    if (id !== scratchpadId && mainFile() && preferences?.get().compile.onSave)
      return compile();
    setSaving(true);
    try {
      await saveSources();
      setStatus("Changes saved.");
    } catch {
      setStatus("Could not save. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  async function saveSources() {
    if (!documents) return;
    documents.flush();
    const current = await documents.synchronize();
    await Promise.all(
      [...current.values()]
        .filter((file) => file.hasPendingEdits())
        .map((file) => file.save()),
    );
  }

  async function compile(options: { auto?: boolean; clean?: boolean } = {}) {
    const path = mainFile()?.path;
    const socket = connection;
    if (!canWrite() || !path || !socket || !documents || !events || building())
      return;
    clearTimeout(pendingAutoCompile);
    pendingAutoCompile = undefined;
    const controller = new AbortController();
    build = controller;
    setBuilding(true);
    setStatus("Compiling…");
    try {
      documents.flush();
      const startedAfterEdit = lastEditAt;
      const result = await requestCompilation({
        projectId: project.id,
        events,
        mainFile: path,
        lastEditAt,
        fast: preferences?.get().compile.fastPreview,
        ...options,
        signal: controller.signal,
        submit: (message) => socket.compile(message, controller.signal),
        onPreview: ({ pdf, jobId: id, revision }) => {
          const build = { id, revision };
          if (
            isCurrentBuild(preview.build(), build) ||
            !preview.build()?.current
          ) {
            preview.apply({ type: "preview", pdf, build });
          }
        },
      });
      setDiagnostics(toolchainDiagnostics(result.diagnostics));
      if ("error" in result) {
        setStatus(result.error);
      } else {
        const build = { id: result.jobId, revision: result.revision };
        if (
          isCurrentBuild(preview.build(), build) ||
          !preview.build()?.current
        ) {
          preview.apply({ type: "compiled", pdf: result.pdf, build });
          if (lastEditAt === startedAfterEdit) {
            setSourceChanged(false);
            setPdfTarget(undefined);
          }
        }
        setStatus("Compilation complete.");
      }
    } catch {
      if (!controller.signal.aborted)
        setStatus("Could not compile. Try again.");
    } finally {
      if (!controller.signal.aborted) setBuilding(false);
    }
  }

  return (
    <main>
      <header class="border-border flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
        <div>
          <a class="text-sm underline" href="/projects">
            Projects
          </a>
          <h1 class="text-xl font-semibold">{project.name}</h1>
        </div>
        <div class="flex gap-2">
          <Button
            class="secondary"
            disabled={!canWrite() || saving() || building()}
            onClick={save}
          >
            Save
          </Button>
          <Button class="secondary" onClick={() => setCommentsOpen(true)}>
            Comments
          </Button>
          <CommentsDialog
            projectId={project.id}
            open={commentsOpen()}
            selection={commentSelection()}
            paths={paths()}
            onClose={() => {
              setCommentsOpen(false);
              setCommentSelection(undefined);
            }}
            onClearSelection={() => setCommentSelection(undefined)}
            onOpenFile={(id, anchor) => {
              setCommentsOpen(false);
              setCommentSelection(undefined);
              dock?.reveal(id, { kind: "comment", anchor });
            }}
          />
          <ShareDialog projectId={project.id} />
          <ProjectSearchDialog sources={searchSources} reveal={revealSource} />
          <GitDialog
            projectId={project.id}
            canWrite={canWrite()}
            assistantAvailable={project.assistantAvailable}
            onChanged={refreshFiles}
            beforeChange={saveSources}
          />
          <Show when={project.assistantAvailable}>
            <AssistantDialog
              projectId={project.id}
              userId={project.userId}
              canWrite={canWrite()}
              beforeSend={saveSources}
            />
          </Show>
          <Button
            class="primary"
            disabled={!canWrite() || !mainFile() || building()}
            onClick={() => compile()}
          >
            Compile
          </Button>
          <Button
            class="secondary"
            disabled={!canWrite() || !mainFile() || building()}
            onClick={() => compile({ clean: true })}
          >
            Clean build
          </Button>
        </div>
      </header>
      <p class="min-h-6 px-5 py-1 text-sm" role="status">
        {status()}
      </p>
      <div class="grid gap-3 p-4 lg:grid-cols-[12rem_minmax(0,1fr)_minmax(0,1fr)]">
        <nav class="grid content-start gap-2" aria-label="Project files">
          <ProjectFiles
            projectId={project.id}
            nodes={nodes()}
            canWrite={canWrite()}
            selected={selected()}
            onOpen={(id) => dock?.open(id)}
            onRefresh={refreshFiles}
          />
          <Button class="secondary" onClick={() => dock?.open(scratchpadId)}>
            Scratchpad
          </Button>
          <Show
            when={
              selected() === scratchpadId ||
              hasSourcePreview(paths().get(selected() ?? "") ?? "")
            }
          >
            <Button
              class="secondary"
              onClick={() => {
                const id = selected();
                if (id) dock?.previewSource(id);
              }}
            >
              Preview source
            </Button>
          </Show>
          <Show when={preview.build()?.artifacts?.files.length}>
            <details>
              <summary>Build outputs</summary>
              <ul class="grid gap-1 pt-2">
                <For each={preview.build()?.artifacts?.files}>
                  {(file) => (
                    <li>
                      <Button
                        class="secondary max-w-full break-all"
                        onClick={() => dock?.openOutput(file.path)}
                      >
                        {file.path}
                      </Button>
                    </li>
                  )}
                </For>
              </ul>
            </details>
          </Show>
        </nav>
        <div
          class="workspace-dock border-border min-w-0 rounded-lg border bg-white"
          aria-label="Source editor"
          ref={(element) => {
            dockHost = element;
          }}
        />
        <Show when={preview.pdf()}>
          {(pdf) => (
            <PdfPreview
              pdf={pdf()}
              target={syncTexUrl() ? pdfTarget() : undefined}
              onLocate={syncTexUrl() ? showInSource : undefined}
            />
          )}
        </Show>
      </div>
    </main>
  );
}

function toolchainDiagnostics(
  items: Parameters<typeof toToolchainDiagnostic>[0][],
) {
  return items.flatMap((item) => {
    const diagnostic = toToolchainDiagnostic(item);
    return diagnostic ? [diagnostic] : [];
  });
}

export default function Project() {
  const params = useParams();
  const result = createMemo(() =>
    params.projectId ? loadProject(params.projectId) : undefined,
  );
  const member = () => {
    const value = result();
    return value?.kind === "member" ? value.project : undefined;
  };
  const guest = () => {
    const value = result();
    return value?.kind === "guest" ? value.project : undefined;
  };
  useHead(() => ({
    tag: "title",
    props: {
      children: `${member()?.name ?? guest()?.name ?? "Project"} | Texfolia`,
    },
  }));
  return (
    <Switch>
      <Match when={member()} keyed>
        {(project) => <Workspace project={project} />}
      </Match>
      <Match when={guest()} keyed>
        {(project) => <GuestWorkspace project={project} />}
      </Match>
      <Match when={result()?.kind === "collaborator-limit"}>
        <p class="p-6">The project has reached its sharing limit.</p>
      </Match>
      <Match when={result()?.kind === "unavailable"}>
        <p class="p-6">The project is unavailable.</p>
      </Match>
    </Switch>
  );
}
