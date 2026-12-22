<script lang="ts">
  import { FileText } from "@lucide/svelte";
  import { MenuItem, MenuSeparator } from "@ui-sdk/svelte/menu";

  import Editor from "#lib/components/editor/editor.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import Dock from "#lib/components/ui/dock/dock.svelte";
  import type { DockPanel } from "#lib/components/ui/dock/index.ts";
  import type {
    AgentChatSettings,
    AgentFilePolicy,
  } from "#lib/projects/agent-settings.ts";
  import {
    isToolPanelId,
    toolPanelIds,
    toolPanels,
  } from "#lib/projects/dock-layout.ts";
  import type {
    ProjectWorkspaceState,
    WorkspaceNode,
  } from "#lib/projects/workspace-state.svelte.ts";
  import { reviewAnnotations } from "#lib/review/editor-annotations.ts";

  import AgentPanel, {
    type AgentMessage,
    type AgentProposal,
  } from "./agent-panel.svelte";
  import FilePreview from "./file-preview.svelte";
  import GitPanel from "./git-panel.svelte";
  import ProjectDockCreateEntry from "./project-dock-create-entry.svelte";
  import ProjectFilesPanel from "./project-files-panel.svelte";
  import ProjectOutlinePanel from "./project-outline-panel.svelte";
  import ProjectSearchPanel from "./project-search-panel.svelte";
  import ProjectSymbolsPanel from "./project-symbols-panel.svelte";
  import ProjectThreadsPanel, {
    type AgentThreadSummary,
  } from "./project-threads-panel.svelte";
  import ReviewPanel, { type ReviewItem } from "./review-panel.svelte";
  import { toolIcons } from "./tool-icons";

  let {
    workspace,
    userName = "Collaborator",
    vimMode = $bindable(false),
    wrapLines = $bindable(true),
    fontSize = $bindable(13.5),
    reviewThreads = [] as ReviewItem[],
    agentThreads = [] as AgentThreadSummary[],
    agentThreadTitle = "New chat",
    agentMessages = [] as AgentMessage[],
    agentStreaming = false,
    agentError = "",
    onEditorContentChange,
    onCreateNode,
    onRenameNode,
    onDeleteNode,
    onUploadFiles,
    onDuplicateNode,
    onInsertSymbol,
    onForwardSync,
    onInverseSync,
    onCreateReview,
    onResolveThread,
    onReopenThread,
    onAcceptSuggestion,
    onRejectSuggestion,
    onDeleteThread,
    onReplyThread,
    onNewChat,
    onSelectThread,
    onSendMessage,
    onUpdateAgentSettings,
    onStopReply,
    onDeleteAgentThread,
    onApproveProposal,
    onRejectProposal,
  }: {
    workspace: ProjectWorkspaceState;
    userName?: string;
    vimMode?: boolean;
    wrapLines?: boolean;
    fontSize?: number;
    reviewThreads?: ReviewItem[];
    agentThreads?: AgentThreadSummary[];
    agentThreadTitle?: string;
    agentMessages?: AgentMessage[];
    agentStreaming?: boolean;
    agentError?: string;
    onEditorContentChange: (
      nodeId: string,
      content: string,
      isLocal?: boolean,
    ) => void;
    onCreateNode: (
      kind: "text" | "folder",
      name: string,
      parentId: string | null,
      groupId?: string,
    ) => Promise<void>;
    onRenameNode: (nodeId: string, name: string) => Promise<void>;
    onDeleteNode: (nodeId: string) => Promise<void>;
    onUploadFiles: (files: FileList, parentId: string | null) => Promise<void>;
    onDuplicateNode: (node: WorkspaceNode) => Promise<void>;
    onInsertSymbol: (command: string, pkg?: string) => void;
    onForwardSync: (path: string, line: number) => void;
    onInverseSync: (page: number, x: number, y: number) => void;
    onCreateReview: (payload: {
      nodeId: string;
      kind: "comment" | "suggestion";
      startLine: number;
      endLine: number;
      quote: string;
      fromOffset: number;
      toOffset: number;
      replacement?: string;
      body: string;
    }) => Promise<void>;
    onResolveThread: (id: string) => Promise<void>;
    onReopenThread: (id: string) => Promise<void>;
    onAcceptSuggestion: (item: ReviewItem) => Promise<void>;
    onRejectSuggestion: (id: string) => Promise<void>;
    onDeleteThread: (id: string) => Promise<void>;
    onReplyThread?: (id: string, body: string) => Promise<void>;
    onNewChat: () => void;
    onSelectThread: (threadId: string) => void;
    onSendMessage: (
      message: string,
      policy: AgentFilePolicy,
      settings: AgentChatSettings,
    ) => Promise<void>;
    onUpdateAgentSettings: (settings: AgentChatSettings) => void;
    onStopReply: () => void;
    onDeleteAgentThread: () => Promise<void>;
    onApproveProposal: (proposal: AgentProposal) => void;
    onRejectProposal: (proposal: AgentProposal) => void;
  } = $props();

  const projectPaths = $derived(
    workspace.nodes
      .filter((node) => node.kind !== "folder")
      .map((node) => node.path),
  );
  const imageUrls = $derived(
    new Map(
      workspace.nodes
        .filter(
          (node) =>
            node.kind === "binary" &&
            /\.(?:png|jpe?g|webp|gif|avif)$/i.test(node.path),
        )
        .map((node) => [
          node.path,
          `/api/sources/${workspace.projectId}/${node.id}`,
        ]),
    ),
  );

  const mainNode = $derived(
    workspace.nodes.find((n) => n.path === workspace.mainFile) ??
      workspace.nodes.find((n) => n.kind === "text") ??
      null,
  );

  function pdfUrlForOutput(path: string): string | null {
    const build = workspace.previewBuild;
    if (!build) return null;
    return `/api/pdf/${workspace.projectId}/${build.id}?path=${encodeURIComponent(path)}`;
  }
</script>

<Dock
  aria-label="Workspace dock"
  layout={workspace.layout}
  onLayoutChange={(next) => workspace.setLayout(next)}
  stacked={workspace.compact}
>
  {#snippet renderTabIcon(panel: DockPanel)}
    {#if isToolPanelId(panel.component)}
      {const Icon = $derived(toolIcons[panel.component])}
      <Icon
        class="size-3.5 shrink-0 stroke-[1.75] opacity-70"
        aria-hidden="true"
      />
    {:else}
      <FileText
        class="size-3.5 shrink-0 stroke-[1.75] opacity-70"
        aria-hidden="true"
      />
    {/if}
  {/snippet}

  {#snippet renderNewMenu(groupId: string | undefined)}
    {#if workspace.canWrite}
      <MenuItem
        value="new-file"
        onSelect={() => {
          workspace.createEntryRequest = { kind: "text", groupId };
        }}
      >
        New file…
      </MenuItem>
      <MenuItem
        value="new-folder"
        onSelect={() => {
          workspace.createEntryRequest = { kind: "folder", groupId };
        }}
      >
        New folder…
      </MenuItem>
      <MenuSeparator />
    {/if}
    {#each toolPanelIds.filter((id) => id !== "settings") as id (id)}
      <MenuItem
        value="tool:{id}"
        onSelect={() => workspace.openToolPanel(id, groupId)}
      >
        {toolPanels[id].title}
      </MenuItem>
    {/each}
  {/snippet}

  {#snippet empty()}
    <div class="flex flex-col items-center gap-2 text-center">
      <p class="text-muted-foreground text-xs">No open tabs</p>
      <div class="flex flex-wrap items-center justify-center gap-2">
        {#if mainNode}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onclick={() => workspace.openFile(mainNode.id, true)}
          >
            Open {mainNode.path}
          </Button>
        {/if}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onclick={() => workspace.openToolPanel("project")}
        >
          Browse project files
        </Button>
      </div>
    </div>
  {/snippet}

  {#snippet renderPanel(panel: DockPanel)}
    {#if panel.component === "project"}
      <ProjectFilesPanel
        {workspace}
        onCreateNode={(kind, name, parentId) =>
          onCreateNode(kind, name, parentId)}
        {onRenameNode}
        {onDeleteNode}
        {onUploadFiles}
        {onDuplicateNode}
      />
    {:else if panel.component === "search"}
      <ProjectSearchPanel {workspace} />
    {:else if panel.component === "outline"}
      <ProjectOutlinePanel {workspace} />
    {:else if panel.component === "symbols"}
      <ProjectSymbolsPanel {onInsertSymbol} />
    {:else if panel.component === "chats"}
      <ProjectThreadsPanel
        {workspace}
        threads={agentThreads}
        onNewChat={() => {
          onNewChat();
          workspace.openToolPanel("agent");
        }}
        onSelectThread={(threadId) => {
          onSelectThread(threadId);
          workspace.openToolPanel("agent");
        }}
      />
    {:else if panel.component === "agent"}
      <AgentPanel
        {workspace}
        threadTitle={agentThreadTitle}
        mode={agentThreads.find(
          (thread) => thread.id === workspace.activeAgentThreadId,
        )?.mode}
        visibility={agentThreads.find(
          (thread) => thread.id === workspace.activeAgentThreadId,
        )?.visibility}
        owned={agentThreads.find(
          (thread) => thread.id === workspace.activeAgentThreadId,
        )?.owned}
        onUpdateSettings={onUpdateAgentSettings}
        messages={agentMessages}
        streaming={agentStreaming}
        error={agentError}
        {onNewChat}
        {onSendMessage}
        {onStopReply}
        onDeleteThread={onDeleteAgentThread}
        {onApproveProposal}
        {onRejectProposal}
      />
    {:else if panel.component === "review"}
      <ReviewPanel
        {workspace}
        threads={reviewThreads}
        {onCreateReview}
        {onResolveThread}
        {onReopenThread}
        {onAcceptSuggestion}
        {onRejectSuggestion}
        {onDeleteThread}
        {onReplyThread}
      />
    {:else if panel.component === "git"}
      <GitPanel {workspace} />
    {:else if panel.component === "generated"}
      {const path = $derived(String(panel.params?.path ?? panel.title))}
      <FilePreview
        {path}
        url={pdfUrlForOutput(path)}
        target={workspace.synctexTarget}
        onLocate={onInverseSync}
      />
    {:else if panel.component === "preview"}
      {const nodeId = $derived(panel.id.replace(/^preview:/, ""))}
      {const node = $derived(workspace.filesById.get(nodeId))}
      {#if node}
        <FilePreview
          path={node.path}
          content={workspace.contents[node.id] ?? node.content ?? ""}
          url="/api/sources/{workspace.projectId}/{node.id}"
        />
      {/if}
    {:else if panel.component === "editor"}
      {const node = $derived(workspace.filesById.get(panel.id))}
      {#if node}
        {#if node.kind === "text"}
          {#key node.id}
            <section aria-label="File {node.path}" class="h-full min-h-0">
              <Editor
                projectId={workspace.projectId}
                nodeId={node.id}
                filename={node.path}
                content={workspace.contents[node.id] ?? node.content ?? ""}
                readOnly={!workspace.canWrite}
                {vimMode}
                {fontSize}
                {wrapLines}
                {userName}
                resolveAnnotations={reviewAnnotations(
                  reviewThreads,
                  node.id,
                  workspace.selectedAnnotationId,
                )}
                {projectPaths}
                {imageUrls}
                projectAnalysis={workspace.analysis}
                projectDiagnostics={workspace.analysis.problems.filter(
                  (d) => d.path === node.path,
                )}
                reveal={workspace.reveal?.nodeId === node.id
                  ? workspace.reveal
                  : null}
                onChange={(next, isLocal) =>
                  onEditorContentChange(node.id, next, isLocal)}
                onCursorChange={(line, col) => workspace.setCursor(line, col)}
                onDiagnostics={(diags) =>
                  workspace.setDiagnostics(node.path, diags)}
                onCollaboratorsChange={(cols) => {
                  workspace.collaborators = cols;
                }}
                onSelectAnnotation={(id) => {
                  workspace.selectedAnnotationId = id;
                  workspace.openToolPanel("review");
                }}
                onLocate={(line) => onForwardSync(node.path, line)}
                onReview={(kind, range) =>
                  workspace.startReviewDraft(kind, node, range)}
                onRegisterActions={(actions) => {
                  if (
                    workspace.layout.activePanelId === panel.id ||
                    actions === null
                  ) {
                    workspace.editorActions = actions;
                  }
                }}
              />
            </section>
          {/key}
        {:else}
          <FilePreview
            path={node.path}
            url="/api/sources/{workspace.projectId}/{node.id}"
          />
        {/if}
      {/if}
    {/if}
  {/snippet}
</Dock>

<ProjectDockCreateEntry
  {workspace}
  onCreate={(kind, name, groupId) => onCreateNode(kind, name, null, groupId)}
/>
