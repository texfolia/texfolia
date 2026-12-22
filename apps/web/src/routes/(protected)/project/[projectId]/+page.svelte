<script lang="ts">
  import { invalidateAll } from "$app/navigation";
  import {
    Resizable,
    ResizableHandle,
    ResizablePanel,
  } from "@ui-sdk/svelte/resizable";
  import ReconnectingWebSocket from "partysocket/ws";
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
  import { LatexAnalyzer } from "#lib/editor/latex/analysis/analyzer.ts";
  import { createAnalysisWorker } from "#lib/editor/latex/workers.ts";
  import type {
    AgentChatSettings,
    AgentFilePolicy,
  } from "#lib/projects/agent-settings.ts";
  import { readAgentEvents } from "#lib/projects/agent-stream.ts";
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
          objectKey: n.objectKey,
        })),
        contents: initialContents,
        builds: data.jobs.map((j) => ({
          id: j.id,
          stale: j.stale,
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
  let agentConnection: AbortController | null = null;
  let activeClientRunId: string | undefined;
  let transcriptRefresh: ReturnType<typeof setTimeout> | undefined;

  type AgentTurn = {
    id: string;
    clientRunId: string;
    owned: boolean;
    prompt: string;
    reply?: {
      text?: string;
      proposals?: AgentProposal[];
      tools?: AgentMessage["tools"];
      error?: string;
    };
    status: "running" | "succeeded" | "failed" | "aborted";
  };

  let liveReviews = $state.raw<{
    initial: typeof data.threads;
    threads: typeof data.threads;
  }>();
  const reviewThreads = $derived<ReviewItem[]>(
    (liveReviews?.initial === data.threads
      ? liveReviews.threads
      : data.threads
    ).map((t) => {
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
        endLine: t.endLine,
        fromOffset: t.fromOffset,
        toOffset: t.toOffset,
        contextBefore: t.contextBefore,
        contextAfter: t.contextAfter,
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
      objectKey: n.objectKey,
    }));
  });

  $effect(() => {
    const projectId = workspace.projectId;
    if (!projectId || typeof window === "undefined") return;
    let active = true;
    let pending = false;
    async function syncMetadata() {
      if (!active || pending || workspace.compiling) return;
      const initialReviews = data.threads;
      pending = true;
      try {
        const res = await fetch(`/api/projects/${projectId}/metadata`);
        if (!res.ok || !active) return;
        const payload = (await res.json()) as {
          files?: WorkspaceNode[];
          threads?: typeof data.threads;
          builds?: {
            id: string;
            stale?: boolean;
            status: string;
            durationMs: number | null;
            log: string | null;
            createdAt: string;
          }[];
        };
        if (!active) return;
        if (payload.threads && initialReviews === data.threads) {
          liveReviews = { initial: initialReviews, threads: payload.threads };
        }
        if (payload.files) {
          const prevSig = workspace.nodes
            .map(
              (n) =>
                `${n.id}:${n.parentId ?? ""}:${n.path}:${n.objectKey ?? ""}`,
            )
            .sort()
            .join("|");
          const nextSig = payload.files
            .map(
              (n) =>
                `${n.id}:${n.parentId ?? ""}:${n.path}:${n.objectKey ?? ""}`,
            )
            .sort()
            .join("|");
          if (prevSig !== nextSig) workspace.nodes = payload.files;
        }
        if (
          !workspace.compiling &&
          payload.builds &&
          payload.builds.length > 0
        ) {
          const latest = payload.builds[0]!;
          const current = workspace.builds[0];
          if (
            current?.id !== latest.id ||
            ((current.status === "queued" || current.status === "running") &&
              current.status !== latest.status)
          ) {
            const pdfName = workspace.mainFile.replace(/\.tex$/i, ".pdf");
            const staleLocally = new Set(
              workspace.builds.filter((job) => job.stale).map((job) => job.id),
            );
            workspace.builds = payload.builds.map((j) => ({
              id: j.id,
              stale: j.stale || staleLocally.has(j.id),
              status: j.status,
              engine: workspace.engine,
              durationMs: j.durationMs,
              log: j.log,
              pdfPath: j.status === "succeeded" ? pdfName : null,
              artifacts: j.status === "succeeded" ? [{ path: pdfName }] : [],
              createdAt: j.createdAt,
            }));
            if (!workspace.activeBuildId) {
              workspace.activeBuildId =
                workspace.builds.find((job) => !job.stale)?.id ?? null;
            }
          }
        }
      } catch {
        // Retry on the next interval or when the tab returns to the foreground.
      } finally {
        pending = false;
      }
    }
    const socketUrl = new URL(
      `/api/collaboration/${projectId}/reviews`,
      window.location.href,
    );
    socketUrl.protocol = socketUrl.protocol === "https:" ? "wss:" : "ws:";
    const connection = data.collabEnabled
      ? new ReconnectingWebSocket(socketUrl.href)
      : null;
    connection?.addEventListener("open", syncMetadata);
    connection?.addEventListener("message", syncMetadata);
    const timer = window.setInterval(syncMetadata, 1500);
    document.addEventListener("visibilitychange", syncMetadata);
    return () => {
      active = false;
      window.clearInterval(timer);
      connection?.close();
      document.removeEventListener("visibilitychange", syncMetadata);
    };
  });

  $effect(() => {
    const active = workspace.activeFileNode;
    if (
      !active ||
      active.kind !== "text" ||
      workspace.saving ||
      workspace.dirtyIds[active.id]
    )
      return;
    if (
      workspace.contents[active.id] !== undefined &&
      (active.objectKey === undefined ||
        workspace.revisions[active.id] === active.objectKey)
    )
      return;
    const controller = new AbortController();
    void fetch(`/api/sources/${workspace.projectId}/${active.id}`, {
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as {
          content: string;
          objectKey: string | null;
        };
        if (
          controller.signal.aborted ||
          workspace.dirtyIds[active.id] ||
          workspace.saving
        )
          return;
        workspace.contents = {
          ...workspace.contents,
          [active.id]: data.content,
        };
        workspace.revisions = {
          ...workspace.revisions,
          [active.id]: data.objectKey,
        };
        workspace.nodes = workspace.nodes.map((node) =>
          node.id === active.id ? { ...node, objectKey: data.objectKey } : node,
        );
      })
      .catch(() => {});
    return () => controller.abort();
  });

  const analyzer = new LatexAnalyzer(createAnalysisWorker);
  const analysisNodes = $derived(
    workspace.nodes.filter((node) => node.kind !== "folder"),
  );
  let storedAnalysisFiles = $state.raw(
    new Map<string, { key: string; text: string }>(),
  );

  $effect(() => {
    const paths = analysisNodes.map(({ path }) => path);
    const mainFile = workspace.mainFile;
    untrack(() => analyzer.setProject(paths, mainFile));
  });

  $effect(() => {
    for (const node of analysisNodes) {
      if (node.kind !== "text") continue;
      const live = workspace.contents[node.id];
      const stored = storedAnalysisFiles.get(node.id);
      if (
        live !== undefined &&
        (workspace.dirtyIds[node.id] ||
          workspace.revisions[node.id] === node.objectKey)
      ) {
        analyzer.update(node.path, live);
      } else if (stored && stored.key === node.objectKey) {
        analyzer.update(node.path, stored.text);
      } else if (!node.objectKey) {
        analyzer.update(node.path, node.content ?? "");
      }
    }
  });

  $effect(() => {
    const projectId = workspace.projectId;
    const cache = untrack(() => storedAnalysisFiles);
    const queue = analysisNodes
      .filter(
        (node) =>
          node.kind === "text" &&
          /\.(?:bib|tex|ltx|sty|cls)$/i.test(node.path) &&
          node.objectKey &&
          cache.get(node.id)?.key !== node.objectKey &&
          untrack(
            () =>
              workspace.revisions[node.id] !== node.objectKey ||
              workspace.contents[node.id] === undefined,
          ),
      )
      .sort(
        (a, b) =>
          Number(b.path.endsWith(".bib")) - Number(a.path.endsWith(".bib")),
      );
    const controller = new AbortController();
    async function indexFiles() {
      for (const node of queue) {
        if (controller.signal.aborted || !node.objectKey) return;
        try {
          const response = await fetch(`/api/sources/${projectId}/${node.id}`, {
            signal: controller.signal,
          });
          if (!response.ok) continue;
          const file = (await response.json()) as {
            content: string;
            objectKey: string | null;
          };
          if (!controller.signal.aborted && file.objectKey === node.objectKey) {
            storedAnalysisFiles = new Map(storedAnalysisFiles).set(node.id, {
              key: node.objectKey,
              text: file.content,
            });
          }
        } catch {
          if (controller.signal.aborted) return;
        }
      }
    }
    void indexFiles();
    return () => controller.abort();
  });

  const controller = createProjectController(workspace, {
    getFastPreview: () => userSettings.compile.fastPreview,
  });

  let idleCompileEdit = $state(0);
  let idleCompileAttempt = 0;
  const saveAllDirty = controller.saveAllDirty;
  const compileProject = controller.compileProject;
  $effect(() => {
    const seconds = userSettings.compile.afterIdle;
    if (
      !seconds ||
      !workspace.canWrite ||
      workspace.compiling ||
      workspace.saving
    )
      return;
    if (!Object.values(workspace.dirtyIds).some(Boolean)) return;
    const edit = idleCompileEdit;
    if (edit === idleCompileAttempt) return;
    const pending = window.setTimeout(() => {
      idleCompileAttempt = edit;
      void compileProject();
    }, seconds * 1000);
    return () => window.clearTimeout(pending);
  });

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

  function handleEditorContentChange(
    nodeId: string,
    content: string,
    isLocal = true,
  ) {
    if (workspace.contents[nodeId] === content) return;
    workspace.contents = { ...workspace.contents, [nodeId]: content };
    if (!isLocal) return;
    workspace.dirtyIds = { ...workspace.dirtyIds, [nodeId]: true };
    idleCompileEdit++;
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
    try {
      const response = await fetch(
        `/api/projects/${workspace.projectId}/nodes`,
        {
          method: "POST",
          body: formData,
        },
      );
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as {
          message?: string;
        } | null;
        workspace.statusText = payload?.message ?? "Upload failed";
      } else {
        workspace.statusText = "Upload complete";
      }
      await invalidateAll();
    } catch {
      workspace.statusText = "Upload failed";
    }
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

  function agentThreadStorageKey() {
    return `texfolia:agent-thread:${workspace.userId}:${workspace.projectId}`;
  }

  function rememberAgentThread(threadId: string | null) {
    if (threadId) localStorage.setItem(agentThreadStorageKey(), threadId);
    else localStorage.removeItem(agentThreadStorageKey());
  }

  function agentUrl(threadId?: string | null) {
    const base = `/api/ai/${workspace.projectId}`;
    return threadId ? `${base}?threadId=${encodeURIComponent(threadId)}` : base;
  }

  async function loadAgentThreads(threadId: string | null) {
    clearTimeout(transcriptRefresh);
    try {
      const res = await fetch(agentUrl(threadId));
      if (!res.ok) {
        if (
          res.status === 404 &&
          threadId &&
          workspace.activeAgentThreadId === threadId
        ) {
          selectAgentThread(null);
        }
        return;
      }
      const payload = (await res.json()) as {
        threads: AgentThreadSummary[];
        activeThreadId: string | null;
        turns: AgentTurn[];
      };
      if (workspace.activeAgentThreadId !== threadId) return;
      agentThreads = payload.threads;
      if (!threadId) return;
      agentThreadTitle =
        agentThreads.find((item) => item.id === threadId)?.title ?? "Chat";
      agentMessages = payload.turns.flatMap((turn) => [
        { id: `${turn.id}:user`, role: "user" as const, content: turn.prompt },
        {
          id: turn.id,
          role: "assistant" as const,
          content:
            turn.reply?.text ||
            (turn.status === "aborted"
              ? "Run stopped."
              : (turn.reply?.error ?? "")),
          proposals: turn.reply?.proposals,
          tools: turn.reply?.tools,
        },
      ]);
      const running = payload.turns.findLast(
        (turn) => turn.status === "running",
      );
      agentStreaming = Boolean(running);
      activeClientRunId = running?.owned ? running.clientRunId : undefined;
      if (running)
        transcriptRefresh = setTimeout(
          () => void loadAgentThreads(threadId),
          1000,
        );
    } catch {
      if (threadId && workspace.activeAgentThreadId === threadId) {
        transcriptRefresh = setTimeout(
          () => void loadAgentThreads(threadId),
          2000,
        );
      }
    }
  }

  function selectAgentThread(threadId: string | null) {
    agentConnection?.abort();
    agentConnection = null;
    workspace.activeAgentThreadId = threadId;
    rememberAgentThread(threadId);
    agentThreadTitle = threadId
      ? (agentThreads.find((item) => item.id === threadId)?.title ?? "Chat")
      : "New chat";
    agentMessages = [];
    agentError = "";
    agentStreaming = false;
    activeClientRunId = undefined;
    void loadAgentThreads(threadId);
  }

  async function handleSendAgentMessage(
    prompt: string,
    editPolicy: AgentFilePolicy,
    settings: AgentChatSettings,
  ) {
    clearTimeout(transcriptRefresh);
    agentError = "";
    agentStreaming = true;
    const clientRunId = crypto.randomUUID();
    activeClientRunId = clientRunId;
    const assistantId = crypto.randomUUID();
    agentMessages = [
      ...agentMessages,
      { id: clientRunId, role: "user", content: prompt },
      { id: assistantId, role: "assistant", content: "" },
    ];
    const connection = new AbortController();
    agentConnection = connection;
    try {
      const res = await fetch(agentUrl(), {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: connection.signal,
        body: JSON.stringify({
          ...settings,
          threadId: workspace.activeAgentThreadId,
          prompt,
          clientRunId,
          editPolicy,
          activePath: workspace.activeFileNode?.path,
        }),
      });
      if (!res.ok || !res.body) {
        agentError =
          ((await res.json().catch(() => null)) as { message?: string } | null)
            ?.message ?? "Agent request failed.";
        return;
      }
      for await (const evt of readAgentEvents<{
        type: string;
        threadId?: string;
        text?: string;
        proposal?: AgentProposal;
        tools?: AgentMessage["tools"];
        message?: string;
      }>(res.body)) {
        if (agentConnection !== connection) break;
        if (evt.threadId) {
          workspace.activeAgentThreadId = evt.threadId;
          rememberAgentThread(evt.threadId);
          agentThreadTitle = settings.title ?? prompt.slice(0, 60);
        }
        if (evt.type === "error")
          agentError = evt.message ?? "Agent request failed.";
        agentMessages = agentMessages.map((message) => {
          if (message.id !== assistantId) return message;
          if (evt.type === "delta")
            return {
              ...message,
              content: message.content + (evt.text ?? ""),
            };
          if (evt.type === "proposal" && evt.proposal)
            return {
              ...message,
              proposals: [...(message.proposals ?? []), evt.proposal],
            };
          if (evt.type === "progress") return { ...message, tools: evt.tools };
          return message;
        });
      }
    } catch {
      if (!connection.signal.aborted)
        agentError = "Connection interrupted. Reconnecting to the transcript.";
    } finally {
      if (agentConnection === connection) {
        agentConnection = null;
        agentStreaming = false;
        await loadAgentThreads(workspace.activeAgentThreadId);
      }
    }
  }

  async function updateAgent(body: Record<string, unknown>) {
    const threadId = workspace.activeAgentThreadId;
    if (!threadId) return;
    try {
      const res = await fetch(agentUrl(), {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...body, threadId }),
      });
      if (!res.ok) {
        agentError =
          ((await res.json().catch(() => null)) as { message?: string } | null)
            ?.message ?? "Agent update failed.";
        return;
      }
      if (body.action === "cancel") agentConnection?.abort();
      await loadAgentThreads(threadId);
    } catch {
      agentError = "Agent update failed.";
    }
  }

  function handleApproveProposal(proposal: AgentProposal) {
    const node = workspace.nodes.find((item) => item.path === proposal.path);
    if (node && workspace.dirtyIds[node.id]) {
      agentError = "Save your changes before approving this proposal.";
      return;
    }
    void updateAgent({
      action: "proposal",
      proposalId: proposal.id,
      accept: true,
    });
  }

  function handleRejectProposal(proposal: AgentProposal) {
    void updateAgent({
      action: "proposal",
      proposalId: proposal.id,
      accept: false,
    });
  }

  function stopAgent() {
    if (activeClientRunId)
      void updateAgent({ action: "cancel", clientRunId: activeClientRunId });
  }

  async function deleteAgentThread() {
    const threadId = workspace.activeAgentThreadId;
    if (!threadId) return;
    const res = await fetch(agentUrl(threadId), { method: "DELETE" });
    if (res.ok) selectAgentThread(null);
    else
      agentError =
        ((await res.json().catch(() => null)) as { message?: string } | null)
          ?.message ?? "Could not delete the chat.";
  }

  onMount(() => {
    analyzer.open(({ analysis, outline }) => {
      workspace.analysis = analysis;
      workspace.outline = outline;
    });
    analyzer.setProject(
      analysisNodes.map(({ path }) => path),
      workspace.mainFile,
    );
    const cleanupDock = workspace.hydrateBrowser();
    selectAgentThread(localStorage.getItem(agentThreadStorageKey()));
    return () => {
      agentConnection?.abort();
      agentConnection = null;
      clearTimeout(transcriptRefresh);
      cleanupDock();
      analyzer.close();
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
          onNewChat={() => selectAgentThread(null)}
          onSelectThread={selectAgentThread}
          onSendMessage={handleSendAgentMessage}
          onUpdateAgentSettings={(settings) =>
            void updateAgent({ action: "settings", ...settings })}
          onStopReply={stopAgent}
          onDeleteAgentThread={deleteAgentThread}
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
              onNewChat={() => selectAgentThread(null)}
              onSelectThread={selectAgentThread}
              onSendMessage={handleSendAgentMessage}
              onUpdateAgentSettings={(settings) =>
                void updateAgent({ action: "settings", ...settings })}
              onStopReply={stopAgent}
              onDeleteAgentThread={deleteAgentThread}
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
