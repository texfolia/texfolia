<script lang="ts">
  import {
    Eye,
    Files,
    FileText,
    LayoutGrid,
    Play,
    Sparkles,
  } from "@lucide/svelte";

  import Editor from "#lib/components/editor/editor.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Menu from "#lib/components/ui/menu/index.ts";
  import type {
    AgentChatSettings,
    AgentFilePolicy,
  } from "#lib/projects/agent-settings.ts";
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
  import ProjectBottomPanel from "./project-bottom-panel.svelte";
  import ProjectFilesPanel from "./project-files-panel.svelte";
  import ProjectOutlinePanel from "./project-outline-panel.svelte";
  import ProjectSearchPanel from "./project-search-panel.svelte";
  import ProjectSymbolsPanel from "./project-symbols-panel.svelte";
  import ProjectThreadsPanel, {
    type AgentThreadSummary,
  } from "./project-threads-panel.svelte";
  import ReviewPanel, { type ReviewItem } from "./review-panel.svelte";
  import { toolIcons } from "./tool-icons.ts";

  import styles from "./project-mobile-workspace.module.css";

  export type MobilePageId =
    | "files"
    | "editor"
    | "pdf"
    | "agent"
    | "search"
    | "outline"
    | "symbols"
    | "git"
    | "review"
    | "chats"
    | "problems";

  interface Props {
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
    onCompile: () => void;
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
  }

  let {
    workspace,
    userName = "Collaborator",
    vimMode = false,
    wrapLines = true,
    fontSize = 13.5,
    reviewThreads = [],
    agentThreads = [],
    agentThreadTitle = "New chat",
    agentMessages = [],
    agentStreaming = false,
    agentError = "",
    onCompile,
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
  }: Props = $props();

  let activePage = $state<MobilePageId>("editor");
  let lastActiveFileId = $state<string | null>(null);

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

  const secondaryPages: readonly {
    id:
      | "search"
      | "outline"
      | "symbols"
      | "git"
      | "review"
      | "chats"
      | "problems";
    label: string;
  }[] = [
    { id: "search", label: "Search" },
    { id: "outline", label: "Outline" },
    { id: "symbols", label: "Symbols" },
    { id: "git", label: "Git" },
    { id: "review", label: "Review" },
    { id: "chats", label: "Chats" },
    { id: "problems", label: "Problems & Output" },
  ];

  const isSecondaryActive = $derived(
    secondaryPages.some((p) => p.id === activePage),
  );

  const activeSecondaryLabel = $derived(
    secondaryPages.find((p) => p.id === activePage)?.label ?? "More",
  );

  const mainNode = $derived(
    workspace.nodes.find((n) => n.path === workspace.mainFile) ??
      workspace.nodes.find((n) => n.kind === "text") ??
      null,
  );

  const currentFileNode = $derived(workspace.activeFileNode ?? mainNode);

  $effect(() => {
    const nextId = workspace.activeFileNode?.id ?? null;
    if (nextId && nextId !== lastActiveFileId) {
      lastActiveFileId = nextId;
      if (
        activePage === "files" ||
        activePage === "search" ||
        activePage === "outline"
      ) {
        activePage = "editor";
      }
    }
  });

  const pdfPath = $derived(
    workspace.outputPaths[0] ?? workspace.mainFile.replace(/\.tex$/i, ".pdf"),
  );

  const pdfUrl = $derived.by(() => {
    const build = workspace.previewBuild;
    if (!build) return null;
    return `/api/pdf/${workspace.projectId}/${build.id}?path=${encodeURIComponent(pdfPath)}`;
  });

  const issueCount = $derived(workspace.errorCount + workspace.warningCount);
</script>

<div class={styles.root}>
  {#if activePage === "editor" && currentFileNode}
    <div class={styles.pageHeader}>
      <span class={styles.pageTitle} title={currentFileNode.path}>
        {currentFileNode.path}
      </span>
      <Button
        variant="ghost"
        size="xs"
        onclick={() => {
          activePage = "files";
        }}
      >
        <Files aria-hidden="true" />
        <span>Files</span>
      </Button>
    </div>
  {:else if isSecondaryActive}
    <div class={styles.pageHeader}>
      <span class={styles.pageTitle}>{activeSecondaryLabel}</span>
      <Button
        variant="ghost"
        size="xs"
        onclick={() => {
          activePage = "editor";
        }}
      >
        Editor
      </Button>
    </div>
  {/if}

  <div class={styles.pageBody}>
    {#if activePage === "files"}
      <ProjectFilesPanel
        {workspace}
        onCreateNode={(kind, name, parentId) =>
          onCreateNode(kind, name, parentId)}
        {onRenameNode}
        {onDeleteNode}
        {onUploadFiles}
        {onDuplicateNode}
      />
    {:else if activePage === "editor"}
      {#if currentFileNode}
        {#if currentFileNode.kind === "text"}
          {#key currentFileNode.id}
            <section
              aria-label="File {currentFileNode.path}"
              class="h-full min-h-0 flex-1"
            >
              <Editor
                projectId={workspace.projectId}
                nodeId={currentFileNode.id}
                filename={currentFileNode.path}
                content={workspace.contents[currentFileNode.id] ??
                  currentFileNode.content ??
                  ""}
                readOnly={!workspace.canWrite}
                {vimMode}
                {fontSize}
                {wrapLines}
                {userName}
                resolveAnnotations={reviewAnnotations(
                  reviewThreads,
                  currentFileNode.id,
                  workspace.selectedAnnotationId,
                )}
                {projectPaths}
                {imageUrls}
                projectAnalysis={workspace.analysis}
                projectDiagnostics={workspace.analysis.problems.filter(
                  (d) => d.path === currentFileNode.path,
                )}
                reveal={workspace.reveal?.nodeId === currentFileNode.id
                  ? workspace.reveal
                  : null}
                onChange={(next, isLocal) =>
                  onEditorContentChange(currentFileNode.id, next, isLocal)}
                onCursorChange={(line, col) => workspace.setCursor(line, col)}
                onDiagnostics={(diags) =>
                  workspace.setDiagnostics(currentFileNode.path, diags)}
                onCollaboratorsChange={(cols) => {
                  workspace.collaborators = cols;
                }}
                onSelectAnnotation={(id) => {
                  workspace.selectedAnnotationId = id;
                  activePage = "review";
                }}
                onLocate={(line) => {
                  onForwardSync(currentFileNode.path, line);
                  activePage = "pdf";
                }}
                onReview={(kind, range) => {
                  workspace.startReviewDraft(kind, currentFileNode, range);
                  activePage = "review";
                }}
                onRegisterActions={(actions) => {
                  workspace.editorActions = actions;
                }}
              />
            </section>
          {/key}
        {:else}
          <FilePreview
            path={currentFileNode.path}
            url="/api/sources/{workspace.projectId}/{currentFileNode.id}"
          />
        {/if}
      {:else}
        <div class={styles.emptyState}>
          <p class="text-muted-foreground text-sm">No file selected</p>
          <Button
            size="sm"
            variant="outline"
            onclick={() => {
              activePage = "files";
            }}
          >
            Browse project files
          </Button>
        </div>
      {/if}
    {:else if activePage === "pdf"}
      {#if pdfUrl}
        <FilePreview
          path={pdfPath}
          url={pdfUrl}
          target={workspace.synctexTarget}
          onLocate={(page, x, y) => {
            onInverseSync(page, x, y);
            activePage = "editor";
          }}
        />
      {:else}
        <div class={styles.emptyState}>
          <p class="text-muted-foreground text-sm">No compiled PDF yet</p>
          <Button size="sm" loading={workspace.compiling} onclick={onCompile}>
            <Play aria-hidden="true" fill="currentColor" />
            <span>Compile project</span>
          </Button>
        </div>
      {/if}
    {:else if activePage === "agent"}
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
    {:else if activePage === "search"}
      <ProjectSearchPanel {workspace} />
    {:else if activePage === "outline"}
      <ProjectOutlinePanel {workspace} />
    {:else if activePage === "symbols"}
      <ProjectSymbolsPanel
        onInsertSymbol={(cmd, pkg) => {
          onInsertSymbol(cmd, pkg);
          activePage = "editor";
        }}
      />
    {:else if activePage === "git"}
      <GitPanel {workspace} />
    {:else if activePage === "review"}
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
    {:else if activePage === "chats"}
      <ProjectThreadsPanel
        {workspace}
        threads={agentThreads}
        onNewChat={() => {
          onNewChat();
          activePage = "agent";
        }}
        onSelectThread={(threadId) => {
          onSelectThread(threadId);
          activePage = "agent";
        }}
      />
    {:else if activePage === "problems"}
      <ProjectBottomPanel {workspace} />
    {/if}
  </div>

  <div class={styles.floatingBarWrap}>
    <nav aria-label="Workspace panels" class={styles.floatingBar}>
      <button
        type="button"
        class={styles.tabBtn}
        data-active={activePage === "files" ? "" : undefined}
        aria-current={activePage === "files" ? "page" : undefined}
        onclick={() => {
          activePage = "files";
        }}
      >
        <Files aria-hidden="true" />
        <span class={styles.tabLabel}>Files</span>
      </button>

      <button
        type="button"
        class={styles.tabBtn}
        data-active={activePage === "editor" ? "" : undefined}
        aria-current={activePage === "editor" ? "page" : undefined}
        onclick={() => {
          activePage = "editor";
        }}
      >
        <FileText aria-hidden="true" />
        <span class={styles.tabLabel}>Editor</span>
      </button>

      <button
        type="button"
        class={styles.tabBtn}
        data-active={activePage === "pdf" ? "" : undefined}
        aria-current={activePage === "pdf" ? "page" : undefined}
        onclick={() => {
          activePage = "pdf";
        }}
      >
        <Eye aria-hidden="true" />
        <span class={styles.tabLabel}>PDF</span>
      </button>

      <button
        type="button"
        class={styles.tabBtn}
        data-active={activePage === "agent" ? "" : undefined}
        aria-current={activePage === "agent" ? "page" : undefined}
        onclick={() => {
          activePage = "agent";
        }}
      >
        <Sparkles aria-hidden="true" />
        <span class={styles.tabLabel}>Agent</span>
      </button>

      <Menu.Root>
        <Menu.Trigger>
          {#snippet render({ props })}
            <button
              {...props}
              type="button"
              class={styles.tabBtn}
              data-active={isSecondaryActive ? "" : undefined}
              aria-label="More panels"
            >
              <LayoutGrid aria-hidden="true" />
              <span class={styles.tabLabel}>
                {isSecondaryActive ? activeSecondaryLabel : "More"}
              </span>
            </button>
          {/snippet}
        </Menu.Trigger>
        <Menu.Content side="top" align="end">
          <Menu.Group>
            <Menu.GroupLabel>Panels</Menu.GroupLabel>
            {#each secondaryPages as item (item.id)}
              <Menu.Item
                value={item.id}
                onSelect={() => {
                  activePage = item.id;
                }}
              >
                {#if item.id !== "problems"}
                  {const Icon = $derived(toolIcons[item.id])}
                  <Icon aria-hidden="true" class="size-3.5 opacity-75" />
                {/if}
                <span>
                  {item.label}
                  {#if item.id === "problems" && issueCount > 0}
                    ({issueCount})
                  {/if}
                </span>
              </Menu.Item>
            {/each}
          </Menu.Group>
        </Menu.Content>
      </Menu.Root>
    </nav>
  </div>
</div>
