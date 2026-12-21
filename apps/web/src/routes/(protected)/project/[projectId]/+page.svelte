<script lang="ts">
  import { invalidateAll } from "$app/navigation";
  import {
    Resizable,
    ResizableHandle,
    ResizablePanel,
  } from "@ui-sdk/svelte/resizable";
  import { onMount, untrack } from "svelte";

  import type {
    AgentMessage,
    AgentProposal,
  } from "#lib/components/project/agent-panel.svelte";
  import GuestProjectView from "#lib/components/project/guest-project-view.svelte";
  import ProjectBottomPanel from "#lib/components/project/project-bottom-panel.svelte";
  import ProjectDock from "#lib/components/project/project-dock.svelte";
  import ProjectFooter from "#lib/components/project/project-footer.svelte";
  import ProjectHeader from "#lib/components/project/project-header.svelte";
  import ProjectMobileWorkspace from "#lib/components/project/project-mobile-workspace.svelte";
  import ProjectPresenceScope from "#lib/components/project/project-presence-scope.svelte";
  import ProjectSettingsDialog from "#lib/components/project/project-settings-dialog.svelte";
  import type { AgentThreadSummary } from "#lib/components/project/project-threads-panel.svelte";
  import type { ReviewItem } from "#lib/components/project/review-panel.svelte";
  import ShareDialog from "#lib/components/project/share-dialog.svelte";
  import {
    COMMAND_HOTKEYS,
    createWorkspaceCommands,
    type EditorActionId,
    panelCommandId,
    registerWorkspaceCommandHotkeys,
    type WorkspaceCommand,
  } from "#lib/projects/commands.ts";
  import { toolPanelIds, toolPanels } from "#lib/projects/dock-layout.ts";
  import { createProjectController } from "#lib/projects/project-controller.ts";
  import {
    ProjectWorkspaceState,
    type WorkspaceNode,
  } from "#lib/projects/workspace-state.svelte.ts";
  import type { Settings } from "#lib/settings/settings.schema.ts";

  import type { ActionData, PageData } from "./$types";

  import panelStyles from "#lib/components/project/project-panels.module.css";
  import dockStyles from "#lib/components/ui/dock/dock.module.css";

  let { data, form }: { data: PageData; form: ActionData } = $props();

  const initialContents = $derived.by(() => {
    const map: Record<string, string> = {};
    if (data.initialNodeId) {
      map[data.initialNodeId] = data.initialContent ?? "";
    }
    return map;
  });

  const workspace = untrack(
    () =>
      new ProjectWorkspaceState({
        projectId: data.project.id,
        userId: data.userId ?? "",
        projectName: data.project.name,
        mainFile: data.project.configMainFile,
        engine: data.project.configEngine,
        canWrite: data.canEdit,
        canReview: data.canComment,
        canManage: data.canManage,
        nodes: data.nodes.map((n) => ({
          id: n.id,
          parentId: n.parentId,
          name: n.name,
          path: n.path,
          kind: n.kind as "folder" | "text" | "binary",
          sizeBytes: n.sizeBytes ?? 0,
        })),
        contents: initialContents,
        builds: data.jobs.map((j) => ({
          id: j.id,
          status: j.status,
          engine: data.project.configEngine,
          durationMs: j.durationMs,
          log: j.log,
          pdfPath:
            j.status === "succeeded"
              ? data.project.configMainFile.replace(/\.tex$/i, ".pdf")
              : null,
          artifacts:
            j.status === "succeeded"
              ? [
                  {
                    path: data.project.configMainFile.replace(
                      /\.tex$/i,
                      ".pdf",
                    ),
                  },
                ]
              : [],
          createdAt: j.createdAt,
        })),
        gitBranch: data.project.gitBranch,
      }),
  );

  let userSettingsOverride = $state.raw<Settings | undefined>(undefined);
  const userSettings = $derived(userSettingsOverride ?? data.settings);

  $effect(() => {
    void data.settings;
    userSettingsOverride = undefined;
  });

  const vimMode = $derived(userSettings.editor.keymap === "vim");
  const wrapLines = $derived(userSettings.editor.wrapLines);
  const fontSize = $derived(userSettings.editor.fontSize);

  let agentThreads = $state<AgentThreadSummary[]>([]);
  let agentMessages = $state<AgentMessage[]>([]);
  let agentThreadTitle = $state("New chat");
  let agentStreaming = $state(false);
  let agentError = $state("");
  let agentAbort: AbortController | null = null;

  const reviewThreads = $derived<ReviewItem[]>(
    data.threads.map((t) => {
      const node = workspace.filesById.get(t.nodeId);
      return {
        id: t.id,
        nodeId: t.nodeId,
        path: node?.path ?? data.project.configMainFile,
        kind: t.kind === "suggestion" ? "suggestion" : "comment",
        status:
          t.status === "resolved" ||
          t.status === "accepted" ||
          t.status === "rejected"
            ? t.status
            : "open",
        startLine: t.startLine ?? 1,
        quote: t.quote,
        replacement: t.suggestedText ?? null,
        body: t.comments[0]?.body ?? "",
        authorName: t.authorName,
        createdAt: t.createdAt,
        replies: t.comments.slice(1),
      };
    }),
  );

  $effect(() => {
    workspace.projectId = data.project.id;
    workspace.userId = data.userId ?? "";
    workspace.projectName = data.project.name;
    workspace.mainFile = data.project.configMainFile;
    workspace.engine = data.project.configEngine;
    workspace.canWrite = data.canEdit;
    workspace.canReview = data.canComment;
    workspace.canManage = data.canManage;
    workspace.gitBranch = data.project.gitBranch;
    workspace.nodes = data.nodes.map((n) => ({
      id: n.id,
      parentId: n.parentId,
      name: n.name,
      path: n.path,
      kind: n.kind as "folder" | "text" | "binary",
      sizeBytes: n.sizeBytes ?? 0,
    }));
  });

  $effect(() => {
    const projectId = workspace.projectId;
    if (!projectId || typeof window === "undefined") return;
    let active = true;
    async function syncMetadata() {
      if (!active || document.visibilityState === "hidden") return;
      try {
        const res = await fetch(`/api/projects/${projectId}/metadata`);
        if (!res.ok || !active) return;
        const payload = (await res.json()) as {
          files?: WorkspaceNode[];
          builds?: {
            id: string;
            status: string;
            durationMs: number | null;
            log: string | null;
            createdAt: string;
          }[];
        };
        if (payload.files) {
          const prevSig = workspace.nodes
            .map((n) => `${n.id}:${n.parentId ?? ""}:${n.path}`)
            .sort()
            .join("|");
          const nextSig = payload.files
            .map((n) => `${n.id}:${n.parentId ?? ""}:${n.path}`)
            .sort()
            .join("|");
          if (prevSig !== nextSig) workspace.nodes = payload.files;
        }
        if (payload.builds && payload.builds.length > 0) {
          const latest = payload.builds[0]!;
          const current = workspace.builds[0];
          if (
            current?.id !== latest.id ||
            ((current.status === "queued" || current.status === "running") &&
              current.status !== latest.status)
          ) {
            const pdfName = workspace.mainFile.replace(/\.tex$/i, ".pdf");
            workspace.builds = payload.builds.map((j) => ({
              id: j.id,
              status: j.status,
              engine: workspace.engine,
              durationMs: j.durationMs,
              log: j.log,
              pdfPath: j.status === "succeeded" ? pdfName : null,
              artifacts: j.status === "succeeded" ? [{ path: pdfName }] : [],
              createdAt: j.createdAt,
            }));
            if (!workspace.activeBuildId) workspace.activeBuildId = latest.id;
          }
        }
      } catch {}
    }
    const timer = window.setInterval(syncMetadata, 1500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  });

  $effect(() => {
    const active = workspace.activeFileNode;
    if (!active || active.kind !== "text") return;
    if (workspace.contents[active.id] !== undefined) return;
    fetch(`/api/sources/${workspace.projectId}/${active.id}`)
      .then(async (res) => {
        if (!res.ok) return "";
        const d = (await res.json()) as { content?: string };
        return typeof d.content === "string" ? d.content : "";
      })
      .then((text) => {
        workspace.contents = { ...workspace.contents, [active.id]: text };
      })
      .catch(() => {});
  });

  const controller = createProjectController(workspace, {
    getFastPreview: () => userSettings.compile.fastPreview,
  });

  const saveAllDirty = controller.saveAllDirty;
  const compileProject = controller.compileProject;
  const handleForwardSync = controller.locateSourceInPdf;
  const handleInverseSync = controller.locatePdfInSource;
  const postFormAction = controller.postFormAction;
  const handleCreateReview = controller.createReview;
  const handleAcceptSuggestion = controller.acceptSuggestion;

  const editorActionLabels: Record<EditorActionId, string> = {
    find: "Find in file",
    format: "Format document",
    locate: "Show in PDF",
    comment: "Add review comment",
    suggest: "Propose text suggestion",
    bold: "Bold",
    italic: "Italic",
    code: "Code",
    paragraph: "Paragraph",
    section: "Section",
    subsection: "Subsection",
    bullets: "Bulleted list",
    numbering: "Numbered list",
  };

  const workspaceCommands = $derived.by(() => {
    const list: WorkspaceCommand[] = [
      {
        id: "palette.open",
        label: "Command palette",
        group: "view",
        scope: "workspace",
        hotkey: COMMAND_HOTKEYS["palette.open"],
        inPalette: false,
        run: () => {
          workspace.commandPaletteOpen = !workspace.commandPaletteOpen;
        },
      },
      {
        id: "file.save",
        label: "Save",
        group: "file",
        scope: "workspace",
        hotkey: COMMAND_HOTKEYS["file.save"],
        enabled: () => workspace.canWrite,
        run: () => {
          void saveAllDirty().then((res) => {
            if (res.ok && userSettings.compile.onSave) {
              void compileProject();
            }
          });
        },
      },
      {
        id: "file.compile",
        label: "Compile",
        group: "file",
        scope: "workspace",
        hotkey: COMMAND_HOTKEYS["file.compile"],
        enabled: () => workspace.canWrite,
        run: () => {
          void compileProject();
        },
      },
      {
        id: "panel.search",
        label: "Search in project",
        group: "file",
        scope: "workspace",
        hotkey: COMMAND_HOTKEYS["panel.search"],
        run: () => workspace.openToolPanel("search"),
      },
      ...(Object.keys(editorActionLabels) as EditorActionId[]).map(
        (actionId): WorkspaceCommand => ({
          id: `editor.${actionId}`,
          label: editorActionLabels[actionId],
          group: "editor",
          scope: "editor",
          hotkey: COMMAND_HOTKEYS[`editor.${actionId}`],
          enabled: () => Boolean(workspace.editorActions?.[actionId]),
          run: () => workspace.editorActions?.[actionId]?.run(),
        }),
      ),
      ...toolPanelIds
        .filter((id) => id !== "search" && id !== "settings")
        .map((panelId): WorkspaceCommand => ({
          id: panelCommandId(panelId),
          label: `Show ${toolPanels[panelId].title} panel`,
          group: "view",
          scope: "workspace",
          hotkey:
            COMMAND_HOTKEYS[
              panelCommandId(panelId) as keyof typeof COMMAND_HOTKEYS
            ],
          run: () => workspace.openToolPanel(panelId),
        })),
      {
        id: "panel.settings",
        label: "Open Settings",
        group: "view",
        scope: "workspace",
        hotkey: COMMAND_HOTKEYS["panel.settings"],
        run: () => {
          workspace.settingsDialogOpen = true;
        },
      },
      {
        id: "view.toggleBottom",
        label: "Toggle bottom panel",
        group: "view",
        scope: "workspace",
        hotkey: COMMAND_HOTKEYS["view.toggleBottom"],
        run: () => workspace.toggleBottomPanel(),
      },
      {
        id: "panel.problems",
        label: "Show Problems",
        group: "view",
        scope: "workspace",
        hotkey: COMMAND_HOTKEYS["panel.problems"],
        run: () => workspace.openBottomPanel("problems"),
      },
      {
        id: "panel.output",
        label: "Show Output",
        group: "view",
        scope: "workspace",
        run: () => workspace.openBottomPanel("output"),
      },
    ];
    return createWorkspaceCommands(list);
  });

  registerWorkspaceCommandHotkeys(() => workspaceCommands.list, {
    onEscape: () => workspace.stopFollowing(),
    isEscapeEnabled: () => Boolean(workspace.followingName),
  });

  function handleEditorContentChange(nodeId: string, content: string) {
    workspace.contents = { ...workspace.contents, [nodeId]: content };
    workspace.dirtyIds = { ...workspace.dirtyIds, [nodeId]: true };
  }

  async function handleCreateNode(
    kind: "text" | "folder",
    name: string,
    parentId: string | null,
    groupId?: string,
  ) {
    const res = await fetch(`/api/projects/${workspace.projectId}/nodes`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind, name, parentId }),
    });
    if (res.ok) {
      const payload = (await res.json()) as {
        nodes?: Array<{ id: string; name: string; parentId: string | null }>;
      };
      await invalidateAll();
      if (kind === "text") {
        const created = payload.nodes?.find(
          (n) => n.name === name && (n.parentId ?? null) === (parentId ?? null),
        );
        if (created?.id) {
          workspace.contents = { ...workspace.contents, [created.id]: "" };
          workspace.openFile(created.id, true, groupId);
        }
      }
    }
  }

  async function handleRenameNode(nodeId: string, name: string) {
    const res = await fetch(`/api/projects/${workspace.projectId}/nodes`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ nodeId, name }),
    });
    if (res.ok) {
      await invalidateAll();
      const updated = workspace.filesById.get(nodeId);
      if (updated) workspace.renamePanelTitle(nodeId, updated.path);
    }
  }

  async function handleDeleteNode(nodeId: string) {
    const res = await fetch(
      `/api/projects/${workspace.projectId}/nodes?nodeId=${encodeURIComponent(nodeId)}`,
      { method: "DELETE" },
    );
    if (res.ok) await invalidateAll();
  }

  async function handleUploadFiles(files: FileList, parentId: string | null) {
    const formData = new FormData();
    for (const file of Array.from(files)) formData.append("files", file);
    if (parentId) formData.append("parentId", parentId);
    await fetch(`/api/projects/${workspace.projectId}/nodes`, {
      method: "POST",
      body: formData,
    });
    await invalidateAll();
  }

  async function handleDuplicateNode(node: WorkspaceNode) {
    if (node.kind === "folder") return;
    const extIdx = node.name.lastIndexOf(".");
    const copyName =
      extIdx > 0
        ? `${node.name.slice(0, extIdx)}-copy${node.name.slice(extIdx)}`
        : `${node.name}-copy`;
    await handleCreateNode("text", copyName, node.parentId);
  }

  function handleInsertSymbol(command: string, pkg?: string) {
    if (workspace.editorActions?.insertText) {
      workspace.editorActions.insertText(command);
      return;
    }
    const active = workspace.activeFileNode;
    if (!active || active.kind !== "text") return;
    let text = workspace.contents[active.id] ?? "";
    if (pkg && !text.includes(`\\usepackage{${pkg}}`)) {
      const idx = text.indexOf("\\begin{document}");
      if (idx >= 0) {
        text = `${text.slice(0, idx)}\\usepackage{${pkg}}\n${text.slice(idx)}`;
      }
    }
    handleEditorContentChange(active.id, `${text}${command}`);
  }

  async function loadAgentThreads() {
    try {
      const res = await fetch(`/api/ai/${workspace.projectId}`);
      if (res.ok) {
        const payload = (await res.json()) as {
          threads?: AgentThreadSummary[];
        };
        if (Array.isArray(payload.threads)) agentThreads = payload.threads;
      }
    } catch {}
  }

  async function handleSendAgentMessage(message: string, model: string) {
    agentError = "";
    agentStreaming = true;
    const userMsg: AgentMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content: message,
    };
    const assistantId = crypto.randomUUID();
    agentMessages = [
      ...agentMessages,
      userMsg,
      { id: assistantId, role: "assistant", content: "", proposals: [] },
    ];

    agentAbort = new AbortController();
    try {
      const res = await fetch(`/api/ai/${workspace.projectId}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: agentAbort.signal,
        body: JSON.stringify({
          threadId: workspace.activeAgentThreadId,
          message,
          model,
          activePath: workspace.activeFileNode?.path,
        }),
      });
      if (!res.ok || !res.body) {
        agentError = "Agent request failed.";
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.startsWith("data:")) continue;
          const raw = line.slice(5).trim();
          if (!raw || raw === "[DONE]") continue;
          try {
            const evt = JSON.parse(raw);
            if (evt.threadId) workspace.activeAgentThreadId = evt.threadId;
            if (evt.type === "delta" && typeof evt.text === "string") {
              agentMessages = agentMessages.map((m) =>
                m.id === assistantId
                  ? { ...m, content: m.content + evt.text }
                  : m,
              );
            } else if (evt.type === "proposal" && evt.proposal) {
              agentMessages = agentMessages.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      proposals: [
                        ...(m.proposals ?? []),
                        {
                          id: crypto.randomUUID(),
                          path: evt.proposal.path,
                          summary: evt.proposal.summary,
                          content: evt.proposal.content,
                          status: "pending",
                        },
                      ],
                    }
                  : m,
              );
            }
          } catch {}
        }
      }
      await loadAgentThreads();
    } catch (err) {
      if ((err as Error).name !== "AbortError")
        agentError = "Streaming interrupted.";
    } finally {
      agentStreaming = false;
      agentAbort = null;
    }
  }

  function handleApproveProposal(proposal: AgentProposal) {
    const node = workspace.nodes.find((n) => n.path === proposal.path);
    if (node) {
      handleEditorContentChange(node.id, proposal.content);
      workspace.openFile(node.id, true);
    }
    agentMessages = agentMessages.map((m) => ({
      ...m,
      proposals: m.proposals?.map((p) =>
        p.id === proposal.id ? { ...p, status: "accepted" } : p,
      ),
    }));
  }

  function handleRejectProposal(proposal: AgentProposal) {
    agentMessages = agentMessages.map((m) => ({
      ...m,
      proposals: m.proposals?.map((p) =>
        p.id === proposal.id ? { ...p, status: "rejected" } : p,
      ),
    }));
  }

  onMount(() => {
    const cleanupDock = workspace.hydrateBrowser();
    loadAgentThreads();
    return () => {
      cleanupDock();
    };
  });
</script>

<svelte:head>
  <title>{workspace.projectName} | Texfolia</title>
</svelte:head>

{#if data.isGuest}
  <GuestProjectView
    projectId={workspace.projectId}
    projectName={workspace.projectName}
    nodes={workspace.nodes}
    contents={workspace.contents}
  />
{:else}
  <main class="flex min-h-0 flex-1 flex-col overflow-hidden">
    <ProjectHeader
      {workspace}
      commands={workspaceCommands}
      recentProjects={data.recentProjects}
    />

    {#if workspace.compact}
      <ProjectPresenceScope {workspace}>
        <ProjectMobileWorkspace
          {workspace}
          userName={data.userName}
          {vimMode}
          {wrapLines}
          {fontSize}
          {reviewThreads}
          {agentThreads}
          {agentThreadTitle}
          {agentMessages}
          {agentStreaming}
          {agentError}
          onCompile={compileProject}
          onEditorContentChange={handleEditorContentChange}
          onCreateNode={handleCreateNode}
          onRenameNode={handleRenameNode}
          onDeleteNode={handleDeleteNode}
          onUploadFiles={handleUploadFiles}
          onDuplicateNode={handleDuplicateNode}
          onInsertSymbol={handleInsertSymbol}
          onForwardSync={handleForwardSync}
          onInverseSync={handleInverseSync}
          onCreateReview={handleCreateReview}
          onResolveThread={(id) =>
            postFormAction("resolveComment", { threadId: id })}
          onReopenThread={(id) =>
            postFormAction("reopenComment", { threadId: id })}
          onAcceptSuggestion={handleAcceptSuggestion}
          onRejectSuggestion={(id) =>
            postFormAction("rejectComment", { threadId: id })}
          onDeleteThread={(id) =>
            postFormAction("deleteComment", { threadId: id })}
          onReplyThread={(id, body) =>
            postFormAction("replyComment", { threadId: id, body })}
          onNewChat={() => {
            workspace.activeAgentThreadId = null;
            agentThreadTitle = "New chat";
            agentMessages = [];
          }}
          onSelectThread={(threadId) => {
            workspace.activeAgentThreadId = threadId;
            const found = agentThreads.find((t) => t.id === threadId);
            agentThreadTitle = found?.title ?? "Chat";
          }}
          onSendMessage={handleSendAgentMessage}
          onStopReply={() => {
            agentAbort?.abort();
          }}
          onDeleteAgentThread={async () => {
            if (!workspace.activeAgentThreadId) return;
            await fetch(
              `/api/ai/${workspace.projectId}?threadId=${workspace.activeAgentThreadId}`,
              { method: "DELETE" },
            );
            workspace.activeAgentThreadId = null;
            agentMessages = [];
            await loadAgentThreads();
          }}
          onApproveProposal={handleApproveProposal}
          onRejectProposal={handleRejectProposal}
        />
      </ProjectPresenceScope>
    {:else}
      <Resizable
        aria-label="Workspace and bottom panel"
        orientation="vertical"
        class={panelStyles.workspaceMain}
      >
        <ResizablePanel minSize={20} class={panelStyles.workspacePane}>
          <ProjectPresenceScope {workspace}>
            <ProjectDock
              {workspace}
              userName={data.userName}
              {vimMode}
              {wrapLines}
              {fontSize}
              {reviewThreads}
              {agentThreads}
              {agentThreadTitle}
              {agentMessages}
              {agentStreaming}
              {agentError}
              onEditorContentChange={handleEditorContentChange}
              onCreateNode={handleCreateNode}
              onRenameNode={handleRenameNode}
              onDeleteNode={handleDeleteNode}
              onUploadFiles={handleUploadFiles}
              onDuplicateNode={handleDuplicateNode}
              onInsertSymbol={handleInsertSymbol}
              onForwardSync={handleForwardSync}
              onInverseSync={handleInverseSync}
              onCreateReview={handleCreateReview}
              onResolveThread={(id) =>
                postFormAction("resolveComment", { threadId: id })}
              onReopenThread={(id) =>
                postFormAction("reopenComment", { threadId: id })}
              onAcceptSuggestion={handleAcceptSuggestion}
              onRejectSuggestion={(id) =>
                postFormAction("rejectComment", { threadId: id })}
              onDeleteThread={(id) =>
                postFormAction("deleteComment", { threadId: id })}
              onReplyThread={(id, body) =>
                postFormAction("replyComment", { threadId: id, body })}
              onNewChat={() => {
                workspace.activeAgentThreadId = null;
                agentThreadTitle = "New chat";
                agentMessages = [];
                workspace.openToolPanel("agent");
              }}
              onSelectThread={(threadId) => {
                workspace.activeAgentThreadId = threadId;
                const found = agentThreads.find((t) => t.id === threadId);
                agentThreadTitle = found?.title ?? "Chat";
              }}
              onSendMessage={handleSendAgentMessage}
              onStopReply={() => {
                agentAbort?.abort();
              }}
              onDeleteAgentThread={async () => {
                if (!workspace.activeAgentThreadId) return;
                await fetch(
                  `/api/ai/${workspace.projectId}?threadId=${workspace.activeAgentThreadId}`,
                  { method: "DELETE" },
                );
                workspace.activeAgentThreadId = null;
                agentMessages = [];
                await loadAgentThreads();
              }}
              onApproveProposal={handleApproveProposal}
              onRejectProposal={handleRejectProposal}
            />
          </ProjectPresenceScope>
        </ResizablePanel>

        {#if workspace.bottomOpen}
          <ResizableHandle
            aria-label="Resize bottom panel"
            class={dockStyles.splitHandle}
          />
          <ResizablePanel
            defaultSize={30}
            minSize={12}
            class={panelStyles.workspacePane}
          >
            <ProjectBottomPanel {workspace} />
          </ResizablePanel>
        {/if}
      </Resizable>

      <ProjectFooter {workspace} commands={workspaceCommands} />
    {/if}
  </main>

  <ShareDialog
    {workspace}
    ownerName={data.userName}
    collaborators={data.collaborators.map((c) => ({
      id: c.userId,
      userId: c.userId,
      name: c.name,
      email: c.email,
      role: c.role,
    }))}
    shareLinks={data.shareLinks.map((l) => ({
      id: l.id,
      token: l.id,
      role: l.role,
      createdAt: l.createdAt,
    }))}
    createdShareUrl={form && "shareUrl" in form && form.shareUrl
      ? String(form.shareUrl)
      : null}
  />

  <ProjectSettingsDialog
    {workspace}
    settings={userSettings}
    onSettingsChange={(next) => {
      userSettingsOverride = next;
    }}
  />
{/if}
