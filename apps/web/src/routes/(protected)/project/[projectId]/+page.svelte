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
    loadSyncTex,
    pdfToSource,
    sourceToPdf,
  } from "#lib/editor/latex/synctex.ts";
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
          const latestId = payload.builds[0]!.id;
          if (workspace.builds[0]?.id !== latestId) {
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
            if (!workspace.activeBuildId) workspace.activeBuildId = latestId;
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

  async function saveAllDirty() {
    if (!workspace.canWrite || workspace.saving) return;
    const dirtyIds = Object.entries(workspace.dirtyIds)
      .filter(([, dirty]) => dirty)
      .map(([id]) => id);
    if (dirtyIds.length === 0) return;

    workspace.saving = true;
    workspace.statusText = "Saving…";
    try {
      for (const nodeId of dirtyIds) {
        const text = workspace.contents[nodeId] ?? "";
        const res = await fetch(
          `/api/sources/${workspace.projectId}/${nodeId}`,
          {
            method: "PUT",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ content: text }),
          },
        );
        if (res.ok) {
          workspace.dirtyIds = { ...workspace.dirtyIds, [nodeId]: false };
        }
      }
      workspace.statusText = "Saved";
    } catch {
      workspace.statusText = "Save failed";
    } finally {
      workspace.saving = false;
    }
  }

  async function compileProject() {
    if (workspace.compiling) return;
    await saveAllDirty();
    workspace.compiling = true;
    workspace.statusText = "Compiling…";
    try {
      const res = await fetch(`/api/compile/${workspace.projectId}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          engine: workspace.engine,
          mainFile: workspace.mainFile,
          fast: userSettings.compile.fastPreview,
        }),
      });
      const result = (await res.json()) as {
        error?: string;
        jobId?: string;
        status?: string;
        durationMs?: number | null;
        log?: string | null;
        job?: {
          id: string;
          status: string;
          engine?: string;
          exitCode?: number | null;
          durationMs?: number | null;
          log?: string | null;
          createdAt?: string;
        };
      };
      const job =
        result.job ??
        (result.jobId
          ? {
              id: result.jobId,
              status: result.status ?? "failed",
              engine: workspace.engine,
              durationMs: result.durationMs ?? null,
              log: result.log ?? null,
              createdAt: new Date().toISOString(),
            }
          : null);
      if (res.ok && job) {
        const pdfName = workspace.mainFile.replace(/\.tex$/i, ".pdf");
        const build = {
          id: job.id,
          status: job.status,
          engine: job.engine ?? workspace.engine,
          exitCode: job.exitCode,
          durationMs: job.durationMs,
          log: job.log,
          pdfPath: job.status === "succeeded" ? pdfName : null,
          artifacts: job.status === "succeeded" ? [{ path: pdfName }] : [],
          createdAt: job.createdAt ?? new Date().toISOString(),
        };
        workspace.builds = [build, ...workspace.builds];
        workspace.activeBuildId = build.id;
        if (job.status === "succeeded") {
          workspace.statusText = "Compilation complete.";
          workspace.openOutput(pdfName, false);
        } else {
          workspace.statusText = result.error || "Compile failed";
          workspace.toggleBottomPanel("output");
        }
      } else {
        workspace.statusText = result.error || "Compile failed";
        workspace.toggleBottomPanel("output");
      }
    } catch {
      workspace.statusText = "Compile failed";
    } finally {
      workspace.compiling = false;
    }
  }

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

  async function handleForwardSync(path: string, line: number) {
    const build = workspace.activeBuild;
    if (!build) return;
    try {
      const res = await fetch(
        `/api/synctex/${workspace.projectId}/${build.id}`,
      );
      if (!res.ok) return;
      const projectPaths = workspace.nodes
        .filter((n) => n.kind !== "folder")
        .map((n) => n.path);
      const st = await loadSyncTex(res, projectPaths);
      const box = sourceToPdf(st, path, line);
      if (box) {
        workspace.synctexTarget = {
          page: box.page,
          x: box.x,
          y: box.y,
          width: box.width,
          height: box.height,
        };
        workspace.openOutput(
          workspace.mainFile.replace(/\.tex$/i, ".pdf"),
          false,
        );
      }
    } catch {}
  }

  async function handleInverseSync(page: number, x: number, y: number) {
    const build = workspace.activeBuild;
    if (!build) return;
    try {
      const res = await fetch(
        `/api/synctex/${workspace.projectId}/${build.id}`,
      );
      if (!res.ok) return;
      const projectPaths = workspace.nodes
        .filter((n) => n.kind !== "folder")
        .map((n) => n.path);
      const st = await loadSyncTex(res, projectPaths);
      const hit = pdfToSource(st, page, x, y);
      if (hit?.path && hit.line) {
        const match = workspace.nodes.find(
          (n) => n.path === hit.path || hit.path.endsWith(`/${n.path}`),
        );
        if (match) workspace.revealSource(match.path, hit.line);
      }
    } catch {}
  }

  async function postFormAction(
    action: string,
    fields: Record<string, string>,
  ) {
    const body = new FormData();
    for (const [k, v] of Object.entries(fields)) body.append(k, v);
    await fetch(`?/${action}`, { method: "POST", body });
    await invalidateAll();
  }

  async function handleCreateReview(payload: {
    nodeId: string;
    kind: "comment" | "suggestion";
    startLine: number;
    endLine: number;
    quote: string;
    replacement?: string;
    body: string;
  }) {
    await postFormAction("addComment", {
      nodeId: payload.nodeId,
      kind: payload.kind,
      startLine: String(payload.startLine),
      quote: payload.quote,
      body: payload.replacement
        ? `${payload.body}\n\nSuggested replacement:\n${payload.replacement}`
        : payload.body,
    });
  }

  async function handleAcceptSuggestion(item: ReviewItem) {
    const node = workspace.filesById.get(item.nodeId);
    if (
      node &&
      item.quote &&
      item.replacement !== undefined &&
      item.replacement !== null
    ) {
      const cur = workspace.contents[node.id] ?? "";
      if (cur.includes(item.quote)) {
        handleEditorContentChange(
          node.id,
          cur.replace(item.quote, item.replacement),
        );
      }
    }
    await postFormAction("resolveComment", { threadId: item.id });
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

    function onKeyDown(e: KeyboardEvent) {
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (e.key === "Escape" && workspace.followingName) {
        workspace.stopFollowing();
        return;
      }
      if (mod && !e.shiftKey && !e.altKey && key === "k") {
        e.preventDefault();
        e.stopImmediatePropagation();
        workspace.commandPaletteOpen = !workspace.commandPaletteOpen;
        return;
      }
      if (workspace.commandPaletteOpen) return;
      if (mod && !e.shiftKey && !e.altKey && key === "s") {
        e.preventDefault();
        void saveAllDirty().then(() => {
          if (userSettings.compile.onSave) void compileProject();
        });
      } else if (mod && e.shiftKey && !e.altKey && key === "b") {
        e.preventDefault();
        compileProject();
      } else if (mod && !e.shiftKey && !e.altKey && key === "j") {
        e.preventDefault();
        workspace.toggleBottomPanel();
      } else if (mod && e.shiftKey && !e.altKey && key === "m") {
        e.preventDefault();
        workspace.toggleBottomPanel("problems");
      } else if (mod && !e.shiftKey && !e.altKey && key === ",") {
        e.preventDefault();
        workspace.settingsDialogOpen = !workspace.settingsDialogOpen;
      } else if (mod && e.shiftKey && !e.altKey) {
        const panelMap: Record<
          string,
          Parameters<typeof workspace.toggleToolPanel>[0]
        > = {
          h: "chats",
          a: "agent",
          f: "search",
          o: "outline",
          y: "symbols",
          g: "git",
          r: "review",
          e: "project",
        };
        const panel = panelMap[key];
        if (panel) {
          e.preventDefault();
          workspace.toggleToolPanel(panel);
        }
      }
    }

    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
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
      recentProjects={data.recentProjects}
      onSave={saveAllDirty}
      onCompile={compileProject}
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

      <ProjectFooter {workspace} />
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
