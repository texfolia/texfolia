import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSelector } from "@tanstack/react-store";
import { useCallback, useMemo } from "react";

import { Editor, EditorStatus } from "#lib/components/editor/editor.tsx";
import type { CollabSession } from "#lib/editor/collab-session.ts";
import { contextAt } from "#lib/projects/agent-context.ts";
import {
  compileWhenIdle,
  saveProject,
  showSourceInPdf,
} from "#lib/projects/build.ts";
import { resolveDraft } from "#lib/projects/files.functions.ts";
import {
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
  const node = useProject(({ nodes }) => nodes.find(({ id }) => id === nodeId));
  const canWrite = useProject((project) => project.canWrite);
  // While the file is open its editor shows the text, so typing stays out of here.
  const content = useSelector(texts, (known) => {
    const source = known[nodeId];
    return source?.open ? "" : source?.text;
  });

  if (!node) return null;
  if (node.kind !== "text")
    return (
      <FilePreview
        path={node.path}
        url={`/api/sources/${projectId}/${nodeId}`}
      />
    );
  if (content === undefined)
    return (
      <div className="relative h-full min-h-0">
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
      onChange={(text, isLocal) => {
        workspace.edit(nodeId, text, isLocal);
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
      onCursorChange={(line, col) =>
        workspace.update({ cursor: { line, col } })
      }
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
