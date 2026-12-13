import { Button } from "@ui-sdk/solid/button";
import { Show } from "solid-js";

import { AssistantDialog } from "#/components/editor/assistant-dialog";
import { CommentsDialog } from "#/components/editor/comments-dialog";
import { GitDialog } from "#/components/editor/git-dialog";
import { ProjectSearchDialog } from "#/components/editor/project-search-dialog";
import { ShareDialog } from "#/components/editor/share-dialog";
import type { WorkspaceController } from "#/lib/workspace/create-workspace";

export function WorkspaceHeader(props: { workspace: WorkspaceController }) {
  const ws = props.workspace;

  return (
    <header class="border-border bg-background flex shrink-0 flex-wrap items-center justify-between gap-3 border-b px-4 py-2">
      <div class="flex min-w-0 items-baseline gap-3">
        <a
          class="text-muted-foreground hover:text-foreground text-xs underline"
          href="/projects"
        >
          Projects
        </a>
        <h1 class="truncate text-sm font-semibold">{ws.project.name}</h1>
        <p
          class="text-muted-foreground truncate text-xs"
          role="status"
          aria-live="polite"
        >
          {ws.status()}
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-1.5">
        <Button
          class="secondary"
          disabled={!ws.canWrite() || ws.saving() || ws.building()}
          onClick={() => void ws.save()}
        >
          Save
        </Button>
        <Button class="secondary" onClick={() => ws.setCommentsOpen(true)}>
          Comments
        </Button>
        <CommentsDialog
          projectId={ws.project.id}
          open={ws.commentsOpen()}
          selection={ws.commentSelection()}
          paths={ws.paths()}
          onClose={() => {
            ws.setCommentsOpen(false);
            ws.setCommentSelection(undefined);
          }}
          onClearSelection={() => ws.setCommentSelection(undefined)}
          onOpenFile={(id, anchor) => {
            ws.setCommentsOpen(false);
            ws.setCommentSelection(undefined);
            ws.revealFile(id, { kind: "comment", anchor });
          }}
        />
        <ShareDialog projectId={ws.project.id} />
        <ProjectSearchDialog
          sources={ws.searchSources}
          reveal={ws.revealSource}
        />
        <GitDialog
          projectId={ws.project.id}
          canWrite={ws.canWrite()}
          assistantAvailable={ws.project.assistantAvailable}
          onChanged={ws.refreshFiles}
          beforeChange={ws.saveSources}
        />
        <Show when={ws.project.assistantAvailable}>
          <AssistantDialog
            projectId={ws.project.id}
            userId={ws.project.userId}
            canWrite={ws.canWrite()}
            beforeSend={ws.saveSources}
          />
        </Show>
        <Button
          class="primary"
          disabled={!ws.canWrite() || !ws.mainFile() || ws.building()}
          onClick={() => void ws.compile()}
        >
          Compile
        </Button>
        <Button
          class="secondary"
          disabled={!ws.canWrite() || !ws.mainFile() || ws.building()}
          onClick={() => void ws.compile({ clean: true })}
        >
          Clean build
        </Button>
      </div>
    </header>
  );
}
