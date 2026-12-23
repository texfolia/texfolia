<script lang="ts">
  import {
    Eye,
    Files,
    FileText,
    LayoutGrid,
    Play,
    Sparkles,
  } from "@lucide/svelte";
  import { MenuItem, MenuSeparator } from "@ui-sdk/svelte/menu";

  import Editor from "#lib/components/editor/editor.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import Dock from "#lib/components/ui/dock/dock.svelte";
  import type { DockPanel } from "#lib/components/ui/dock/index.ts";
  import * as Menu from "#lib/components/ui/menu/index.ts";
  import type {
    AgentChatSettings,
    AgentFilePolicy,
  } from "#lib/projects/agent-settings.ts";
  import {
    isToolPanelId,
    type ToolPanelId,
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
  import ProjectBottomPanel from "./project-bottom-panel.svelte";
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

  import mobileStyles from "./project-mobile-workspace.module.css";

  type MobilePageId =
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

  let {
    workspace,
    collaborative,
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
  }: {
    workspace: ProjectWorkspaceState;
    collaborative: boolean;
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
    }) => Promise<boolean>;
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
  let activePage = $state<MobilePageId>("editor");
  let lastActiveFileId = $state<string | null>(null);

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

  const currentFileNode = $derived(workspace.activeFileNode ?? mainNode);

  $effect(() => {
    const nextId = workspace.activeFileNode?.id ?? null;
    if (workspace.compact && nextId && nextId !== lastActiveFileId) {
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

  const mobilePdfUrl = $derived(pdfUrlForOutput(pdfPath));
  const issueCount = $derived(workspace.errorCount + workspace.warningCount);
  const activeThread = $derived(
    agentThreads.find((thread) => thread.id === workspace.activeAgentThreadId),
  );

  function openTool(id: "review" | "agent") {
    if (workspace.compact) activePage = id;
    else workspace.openToolPanel(id);
  }
</script>

{#snippet renderTool(component: ToolPanelId)}
  {#if component === "project"}
    <ProjectFilesPanel
      {workspace}
      onCreateNode={(kind, name, parentId) =>
        onCreateNode(kind, name, parentId)}
      {onRenameNode}
      {onDeleteNode}
      {onUploadFiles}
      {onDuplicateNode}
    />
  {:else if component === "search"}
    <ProjectSearchPanel {workspace} />
  {:else if component === "outline"}
    <ProjectOutlinePanel {workspace} />
  {:else if component === "symbols"}
    <ProjectSymbolsPanel
      onInsertSymbol={(command, pkg) => {
        onInsertSymbol(command, pkg);
        if (workspace.compact) activePage = "editor";
      }}
    />
  {:else if component === "chats"}
    <ProjectThreadsPanel
      {workspace}
      threads={agentThreads}
      onNewChat={() => {
        onNewChat();
        openTool("agent");
      }}
      onSelectThread={(threadId) => {
        onSelectThread(threadId);
        openTool("agent");
      }}
    />
  {:else if component === "agent"}
    <AgentPanel
      {workspace}
      threadTitle={agentThreadTitle}
      threadModel={activeThread?.model}
      mode={activeThread?.mode}
      visibility={activeThread?.visibility}
      owned={activeThread?.owned}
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
  {:else if component === "review"}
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
  {:else if component === "git"}
    <GitPanel {workspace} />
  {/if}
{/snippet}

{#snippet renderFile(node: WorkspaceNode)}
  {#if node.kind === "text"}
    {#key node.id}
      <section
        aria-label="File {node.path}"
        class={["h-full min-h-0", workspace.compact && "flex-1"]}
      >
        <Editor
          {collaborative}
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
          onDiagnostics={(diags) => workspace.setDiagnostics(node.path, diags)}
          onCollaboratorsChange={(cols) => {
            workspace.collaborators = cols;
          }}
          onSelectAnnotation={(id) => {
            workspace.selectedAnnotationId = id;
            openTool("review");
          }}
          onLocate={(line) => {
            onForwardSync(node.path, line);
            if (workspace.compact) activePage = "pdf";
          }}
          onReview={(kind, range) => {
            workspace.startReviewDraft(kind, node, range);
            if (workspace.compact) activePage = "review";
          }}
          onRegisterActions={(actions) => {
            if (
              workspace.compact ||
              workspace.layout.activePanelId === node.id ||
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
{/snippet}

{#snippet renderPdf(path: string, url: string | null)}
  <FilePreview
    {path}
    {url}
    target={workspace.synctexTarget}
    onLocate={(page, x, y) => {
      onInverseSync(page, x, y);
      if (workspace.compact) activePage = "editor";
    }}
  />
{/snippet}

{#if workspace.compact}
  <div class={mobileStyles.root}>
    {#if activePage === "editor" && currentFileNode}
      <div class={mobileStyles.pageHeader}>
        <span class={mobileStyles.pageTitle} title={currentFileNode.path}>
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
      <div class={mobileStyles.pageHeader}>
        <span class={mobileStyles.pageTitle}>{activeSecondaryLabel}</span>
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

    <div class={mobileStyles.pageBody}>
      {#if activePage === "files"}
        {@render renderTool("project")}
      {:else if activePage === "editor"}
        {#if currentFileNode}
          {@render renderFile(currentFileNode)}
        {:else}
          <div class={mobileStyles.emptyState}>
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
        {#if mobilePdfUrl}
          {@render renderPdf(pdfPath, mobilePdfUrl)}
        {:else}
          <div class={mobileStyles.emptyState}>
            <p class="text-muted-foreground text-sm">No compiled PDF yet</p>
            <Button size="sm" loading={workspace.compiling} onclick={onCompile}>
              <Play aria-hidden="true" fill="currentColor" />
              <span>Compile project</span>
            </Button>
          </div>
        {/if}
      {:else if activePage === "problems"}
        <ProjectBottomPanel {workspace} />
      {:else}
        {@render renderTool(activePage)}
      {/if}
    </div>

    <div class={mobileStyles.floatingBarWrap}>
      <nav aria-label="Workspace panels" class={mobileStyles.floatingBar}>
        <button
          type="button"
          class={mobileStyles.tabBtn}
          data-active={activePage === "files" ? "" : undefined}
          aria-current={activePage === "files" ? "page" : undefined}
          onclick={() => {
            activePage = "files";
          }}
        >
          <Files aria-hidden="true" />
          <span class={mobileStyles.tabLabel}>Files</span>
        </button>

        <button
          type="button"
          class={mobileStyles.tabBtn}
          data-active={activePage === "editor" ? "" : undefined}
          aria-current={activePage === "editor" ? "page" : undefined}
          onclick={() => {
            activePage = "editor";
          }}
        >
          <FileText aria-hidden="true" />
          <span class={mobileStyles.tabLabel}>Editor</span>
        </button>

        <button
          type="button"
          class={mobileStyles.tabBtn}
          data-active={activePage === "pdf" ? "" : undefined}
          aria-current={activePage === "pdf" ? "page" : undefined}
          onclick={() => {
            activePage = "pdf";
          }}
        >
          <Eye aria-hidden="true" />
          <span class={mobileStyles.tabLabel}>PDF</span>
        </button>

        <button
          type="button"
          class={mobileStyles.tabBtn}
          data-active={activePage === "agent" ? "" : undefined}
          aria-current={activePage === "agent" ? "page" : undefined}
          onclick={() => {
            activePage = "agent";
          }}
        >
          <Sparkles aria-hidden="true" />
          <span class={mobileStyles.tabLabel}>Agent</span>
        </button>

        <Menu.Root>
          <Menu.Trigger>
            {#snippet render({ props })}
              <button
                {...props}
                type="button"
                class={mobileStyles.tabBtn}
                data-active={isSecondaryActive ? "" : undefined}
                aria-label="More panels"
              >
                <LayoutGrid aria-hidden="true" />
                <span class={mobileStyles.tabLabel}>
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
{:else}
  <Dock
    aria-label="Workspace dock"
    layout={workspace.layout}
    onLayoutChange={(next) => workspace.setLayout(next)}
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
      {#if isToolPanelId(panel.component)}
        {@render renderTool(panel.component)}
      {:else if panel.component === "generated"}
        {const path = $derived(String(panel.params?.path ?? panel.title))}
        {@render renderPdf(path, pdfUrlForOutput(path))}
      {:else if panel.component === "preview"}
        {const node = $derived(
          workspace.filesById.get(panel.id.replace(/^preview:/, "")),
        )}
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
          {@render renderFile(node)}
        {/if}
      {/if}
    {/snippet}
  </Dock>

  <ProjectDockCreateEntry
    {workspace}
    onCreate={(kind, name, groupId) => onCreateNode(kind, name, null, groupId)}
  />
{/if}
