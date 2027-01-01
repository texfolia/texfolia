import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSelector } from "@tanstack/react-store";
import { Fragment, useCallback, useMemo } from "react";

import {
  Editor,
  EditorStatus,
  EditorToolbar,
} from "#components/editor/editor.tsx";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "#components/ui/breadcrumb.tsx";
import type { CollabSession } from "#lib/editor/collab-session.ts";
import { headingsAt } from "#lib/editor/latex/analysis/outline.ts";
import { contextAt } from "#lib/projects/agent-context.ts";
import {
  compileWhenIdle,
  saveProject,
  showSourceInPdf,
} from "#lib/projects/build.ts";
import { resolveDraft } from "#lib/projects/files.functions.ts";
import {
  useMissingTexts,
  useProject,
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";
import type {
  ProjectWorkspaceState,
  WorkspaceNode,
} from "#lib/projects/workspace-state.ts";
import type { ProjectWorkspace } from "#lib/projects/workspace.functions.ts";
import { requestErrorMessage } from "#lib/request-error.ts";
import { reviewAnnotations } from "#lib/review/editor-annotations.ts";
import { projectReviewsQuery } from "#lib/review/reviews.functions.ts";
import { changeDictionary } from "#lib/settings/settings.functions.ts";
import { showSettings, useSettings } from "#lib/settings/viewer.functions.ts";

import { FilePreview } from "./file-preview.tsx";

export function ProjectEditor({ nodeId }: { nodeId: string }) {
  const { projectId, texts } = useWorkspace();
  const nodes = useProject(({ nodes }) =>
    nodes.filter(({ id }) => id === nodeId),
  );
  const [node] = nodes;
  const canWrite = useProject((project) => project.canWrite);
  // While the file is open its editor shows the text, so typing stays out of here.
  const content = useSelector(texts, (known) => {
    const source = known[nodeId];
    return source?.open ? "" : source?.text;
  });
  useMissingTexts(nodes);

  if (!node) return null;
  const toolbar = (
    <EditorToolbar
      breadcrumbs={<EditorBreadcrumbs nodeId={nodeId} path={node.path} />}
    />
  );
  if (node.kind !== "text")
    return (
      <div className="flex h-full min-h-0 flex-col">
        {toolbar}
        <div className="min-h-0 flex-1">
          <FilePreview
            path={node.path}
            url={`/api/sources/${projectId}/${nodeId}`}
          />
        </div>
      </div>
    );
  if (content === undefined)
    return (
      <div className="relative h-full min-h-0">
        {toolbar}
        <EditorStatus>Loading {node.name}…</EditorStatus>
      </div>
    );
  return (
    <section aria-label={`File ${node.path}`} className="h-full min-h-0">
      {/* Losing write access drops local edits the server no longer accepts. */}
      <FileEditor
        key={String(canWrite)}
        node={node}
        content={content}
        readOnly={!canWrite}
      />
    </section>
  );
}

function FileEditor({
  node,
  content,
  readOnly,
}: {
  node: WorkspaceNode;
  content: string;
  readOnly: boolean;
}) {
  const workspace = useWorkspace();
  const queryClient = useQueryClient();
  const { projectId, clientId, userId, userName } = workspace;
  const { id: nodeId, path } = node;
  const settings = useSettings();
  const config = useWorkspaceState((state) => state.config);
  const reveal = useWorkspaceState((state) =>
    state.reveal?.nodeId === nodeId ? state.reveal : null,
  );
  const selectedId = useWorkspaceState((state) => state.selectedAnnotationId);
  const followingId = useWorkspaceState((state) => state.followingId);
  const { data: reviews } = useQuery(projectReviewsQuery(projectId));
  const projectPaths = useProject(filePaths);
  const problems = useSelector(
    workspace.analysis,
    ({ analysis }) => analysis.problems.filter((found) => found.path === path),
    { compare: (a, b) => a === b || (!a.length && !b.length) },
  );

  const resolveAnnotations = useMemo(
    () => reviewAnnotations(reviews ?? [], nodeId, selectedId),
    [reviews, nodeId, selectedId],
  );
  const { language, grammar, words } = settings.spelling;
  // The project's spelling settings win over this person's.
  const spelling = useMemo(
    () => config && { language, grammar, ...config.spelling },
    [config, language, grammar],
  );

  const open = useCallback(
    (session: CollabSession) => void workspace.sessions.add(session),
    [workspace],
  );
  const close = useCallback(
    (session: CollabSession) => void workspace.release(nodeId, session),
    [workspace, nodeId],
  );

  async function addWord(word: string) {
    try {
      showSettings(
        queryClient,
        await changeDictionary({ data: { word, known: true } }),
      );
    } catch (cause) {
      const statusText = requestErrorMessage(
        cause,
        `Could not add “${word}” to your dictionary`,
      );
      workspace.update({ statusText });
    }
  }

  async function settleDraft(keep: "draft" | "saved") {
    try {
      await resolveDraft({ data: { projectId, nodeId, keep } });
      await saveProject(workspace);
    } catch (cause) {
      const statusText = requestErrorMessage(
        cause,
        "Could not resolve the draft",
      );
      workspace.update({ statusText });
    }
  }

  return (
    <Editor
      projectId={projectId}
      nodeId={nodeId}
      filename={path}
      content={content}
      readOnly={readOnly}
      clientId={clientId}
      userId={userId}
      userName={userName}
      settings={settings.editor}
      lintRules={config?.lint?.rules}
      spelling={spelling ?? null}
      dictionary={words}
      projectPaths={projectPaths}
      getAnalysis={() => workspace.analysis.state.analysis}
      problems={problems}
      resolveImage={(image) => imageUrl(workspace, path, image)}
      resolveAnnotations={resolveAnnotations}
      reveal={reveal}
      onOpen={open}
      onClose={close}
      onChange={(text, isLocal, changes) => {
        workspace.edit(nodeId, text, isLocal, changes);
        if (!isLocal) return;
        workspace.stopFollowing();
        compileWhenIdle(workspace);
      }}
      onPendingChange={(pending) => workspace.setUnsaved(nodeId, pending)}
      followingId={followingId}
      onTakeOver={() => workspace.stopFollowing()}
      onResolveDraft={(keep) => void settleDraft(keep)}
      onAddWord={(word) => void addWord(word)}
      onNotice={(statusText) => workspace.update({ statusText })}
      onDiagnostics={(found) => workspace.setDiagnostics(path, found)}
      onCursorChange={(cursor) => workspace.setCursor(nodeId, cursor)}
      breadcrumbs={<EditorBreadcrumbs nodeId={nodeId} path={path} />}
      onSelectAnnotation={(selectedAnnotationId) => {
        workspace.update({ selectedAnnotationId });
        workspace.openToolPanel("review");
      }}
      onLocate={(line) => void showSourceInPdf(workspace, path, line)}
      onReview={(kind, range) => workspace.startReviewDraft(kind, node, range)}
      onAskAgent={(range, problem) =>
        workspace.askAgent(contextAt(path, range, problem))
      }
      onRegisterActions={(actions) =>
        workspace.registerEditorActions(nodeId, actions)
      }
    />
  );
}

const filePaths = ({ nodes }: ProjectWorkspace) =>
  nodes.flatMap(({ kind, path }) => (kind === "folder" ? [] : [path]));

/** Finds an image as LaTeX does: from this file or the root, extension optional. */
function imageUrl(
  { project, projectId }: ProjectWorkspaceState,
  from: string,
  image: string,
) {
  const relative = image.replace(/^\.\//, "");
  const folder = from.slice(0, from.lastIndexOf("/") + 1);
  const wanted = new Set([relative, folder + relative]);
  const images = project.nodes.filter(({ path }) =>
    /\.(?:png|jpe?g|webp|gif|avif)$/i.test(path),
  );
  const found =
    images.find(({ path }) => wanted.has(path)) ??
    images.find(({ path }) => wanted.has(path.replace(/\.[^.]+$/, "")));
  return found && `/api/sources/${projectId}/${found.id}`;
}

/** Where the cursor is: the file's folders, the file and the section. */
export function EditorBreadcrumbs({
  nodeId,
  path,
}: {
  nodeId: string;
  path: string;
}) {
  const workspace = useWorkspace();
  const line = useWorkspaceState(
    ({ cursorByFile }) => cursorByFile[nodeId]?.line ?? 1,
  );
  const outline = useSelector(workspace.analysis, (state) => state.outline);
  const headings = headingsAt(outline, path, line);
  const parts = path.split("/");
  return (
    <Breadcrumb className="@container min-w-0 flex-1 overflow-hidden">
      <BreadcrumbList className="flex-nowrap gap-1 text-xs whitespace-nowrap">
        {parts.map((part, index) => (
          <Fragment key={parts.slice(0, index + 1).join("/")}>
            {index > 0 && <BreadcrumbSeparator />}
            <BreadcrumbItem className="shrink-0">
              {index === parts.length - 1 ? (
                <BreadcrumbPage>{part}</BreadcrumbPage>
              ) : (
                part
              )}
            </BreadcrumbItem>
          </Fragment>
        ))}
        {headings.map((heading) => (
          <Fragment key={heading.line}>
            <BreadcrumbSeparator className="@max-3xs:hidden" />
            <BreadcrumbItem className="min-w-0 @max-3xs:hidden">
              <BreadcrumbLink
                className="truncate"
                render={<button type="button" />}
                onClick={() => workspace.revealSource(path, heading.line)}
              >
                {heading.title}
              </BreadcrumbLink>
            </BreadcrumbItem>
          </Fragment>
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  );
}
