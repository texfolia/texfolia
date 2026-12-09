import {
  type Icon,
  IconBooks,
  IconFile,
  IconFileCode,
  IconFileSettings,
  IconFileSpreadsheet,
  IconFileText,
  IconFileTypeCsv,
  IconFileTypeJpg,
  IconFileTypePdf,
  IconFileTypePng,
  IconFileTypeSvg,
  IconFileTypeZip,
  IconFileVector,
  IconFolder,
  IconFolderOpen,
  IconMarkdown,
  IconPhoto,
  IconStarFilled,
  IconTex,
} from "@tabler/icons-react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@texfolia/ui/components/collapsible";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "@texfolia/ui/components/context-menu";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@texfolia/ui/components/sidebar";
import { toast } from "@texfolia/ui/components/toast";
import {
  type DragEvent,
  type KeyboardEvent,
  type SyntheticEvent,
  useMemo,
  useRef,
  useState,
} from "react";

import { isMainFileCandidate } from "#/lib/projects/main-file";
import { projectNodePaths, renamedProjectNodes } from "#/lib/projects/paths";
import type { ProjectNode } from "#/lib/projects/project.functions";
import { useSettings } from "#/lib/settings/settings-provider";
import { droppedEntries } from "#/lib/storage/browser";
import { useProjectFiles } from "#/lib/workspace/project-files-provider";

import {
  type ProjectNodeDialog,
  ProjectNodeDialogs,
  ProjectNodeMenuItems,
} from "./project-node-actions";

const fileIcons = new Map<string, Icon>(
  [
    { extensions: ["tex", "ltx", "latex"], icon: IconTex },
    { extensions: ["bib"], icon: IconBooks },
    {
      extensions: [
        "sty",
        "cls",
        "clo",
        "bst",
        "bbx",
        "cbx",
        "lbx",
        "cfg",
        "def",
        "json",
        "yaml",
        "yml",
        "toml",
        "ini",
      ],
      icon: IconFileSettings,
    },
    { extensions: ["pdf"], icon: IconFileTypePdf },
    { extensions: ["png"], icon: IconFileTypePng },
    { extensions: ["jpg", "jpeg"], icon: IconFileTypeJpg },
    { extensions: ["svg"], icon: IconFileTypeSvg },
    { extensions: ["eps", "ps", "ai"], icon: IconFileVector },
    {
      extensions: ["gif", "webp", "avif", "bmp", "tif", "tiff", "ico"],
      icon: IconPhoto,
    },
    { extensions: ["csv"], icon: IconFileTypeCsv },
    {
      extensions: ["tsv", "dat", "xls", "xlsx", "ods"],
      icon: IconFileSpreadsheet,
    },
    { extensions: ["md", "markdown"], icon: IconMarkdown },
    {
      extensions: [
        "py",
        "r",
        "jl",
        "lua",
        "sh",
        "js",
        "jsx",
        "ts",
        "tsx",
        "html",
        "css",
        "xml",
      ],
      icon: IconFileCode,
    },
    {
      extensions: ["zip", "gz", "tar", "tgz", "bz2", "xz", "7z", "rar"],
      icon: IconFileTypeZip,
    },
    {
      extensions: [
        "txt",
        "log",
        "aux",
        "bbl",
        "blg",
        "toc",
        "lof",
        "lot",
        "out",
      ],
      icon: IconFileText,
    },
  ].flatMap(({ extensions, icon }) =>
    extensions.map((extension): [string, Icon] => [extension, icon]),
  ),
);

const nodeDragType = "application/x-texfolia-node";

/** The rows that show, in order. Rows in collapsed folders are not rendered. */
function visibleRows(tree: HTMLElement) {
  return [...tree.querySelectorAll<HTMLElement>('[role="treeitem"]')].filter(
    (row) => row.getClientRects().length > 0,
  );
}

/**
 * Moves through the tree as the ARIA tree pattern describes: Up and Down,
 * Home and End, Left to collapse or go to the parent folder, Right to expand
 * or go to the first child, and a letter to jump to the next matching name.
 * Enter and clicks keep opening files.
 */
function navigateTree(event: KeyboardEvent<HTMLElement>) {
  const row = (event.target as HTMLElement).closest<HTMLElement>(
    '[role="treeitem"]',
  );
  if (!row || event.altKey || event.ctrlKey || event.metaKey) return;
  const rows = visibleRows(event.currentTarget);
  const index = rows.indexOf(row);
  const level = Number(row.getAttribute("aria-level"));
  const expanded = row.getAttribute("aria-expanded");
  let next: HTMLElement | undefined;
  switch (event.key) {
    case "ArrowDown":
      next = rows[index + 1];
      break;
    case "ArrowUp":
      next = rows[index - 1];
      break;
    case "Home":
      next = rows[0];
      break;
    case "End":
      next = rows.at(-1);
      break;
    case "ArrowRight":
      // Files handle Right themselves: it opens them.
      if (expanded === null) {
        if (row.dataset.folder === "root") next = rows[index + 1];
        else return;
        break;
      }
      if (expanded === "false") row.click();
      else next = rows[index + 1];
      break;
    case "ArrowLeft":
      if (expanded === "true") row.click();
      else
        next = rows
          .slice(0, index)
          .reverse()
          .find((item) => Number(item.getAttribute("aria-level")) < level);
      break;
    default: {
      if (event.key.length !== 1 || event.key === " ") return;
      const letter = event.key.toLocaleLowerCase();
      next = [...rows.slice(index + 1), ...rows.slice(0, index)].find((item) =>
        item.textContent?.trim().toLocaleLowerCase().startsWith(letter),
      );
    }
  }
  event.preventDefault();
  next?.focus();
}

function ProjectFileIcon({ name, kind }: Pick<ProjectNode, "name" | "kind">) {
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  const FileIcon =
    fileIcons.get(extension) ?? (kind === "text" ? IconFileText : IconFile);
  // oxlint-disable-next-line react/static-components -- Looked up, not created.
  return <FileIcon aria-hidden="true" />;
}

export function ProjectFileTree({
  nodes,
  activeId,
  mainId,
  isPending,
  onOpen,
  canManage = false,
  onCreate,
  onUpload,
  onDropFiles,
  onDownload,
}: {
  onCreate: (kind: "text" | "folder", parentId: string) => void;
  onUpload: (parentId: string) => void;
  onDropFiles: (
    parentId: string,
    entries: Array<FileSystemEntry | File>,
  ) => void;
  onDownload: (node: ProjectNode) => void;
  canManage?: boolean;
  nodes: ProjectNode[];
  activeId: string | undefined;
  /** The main document, which is marked. */
  mainId?: string;
  isPending: (id: string) => boolean;
  onOpen: (node: ProjectNode, permanent: boolean) => void;
}) {
  const children = useMemo(() => {
    const result = new Map<string | null, ProjectNode[]>();
    for (const node of nodes) {
      const siblings = result.get(node.parentId) ?? [];
      siblings.push(node);
      result.set(node.parentId, siblings);
    }
    for (const siblings of result.values()) {
      siblings.sort(
        (a, b) =>
          Number(b.kind === "folder") - Number(a.kind === "folder") ||
          a.name.localeCompare(b.name, undefined, { numeric: true }),
      );
    }
    return result;
  }, [nodes]);
  const files = useProjectFiles();
  const setProjectConfig = useSettings((state) => state.setProjectConfig);
  const dragged = useRef<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  // The row that takes Tab: the last one focused, else the open file.
  const [focusedId, setFocusedId] = useState<string>();
  // Every node's path, folders included, once per tree change.
  const paths = useMemo(() => projectNodePaths(nodes), [nodes]);
  const byId = useMemo(
    () => new Map(nodes.map((node) => [node.id, node])),
    [nodes],
  );
  // One context menu and one dialog serve every row.
  const [menuId, setMenuId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<ProjectNodeDialog | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const menuNode = menuId === null ? undefined : byId.get(menuId);
  const root = children.get(null)?.find((node) => node.kind === "folder");

  function showDialog(next: ProjectNodeDialog) {
    setDialog(next);
    setDialogOpen(true);
  }

  function manageable(node: ProjectNode) {
    return (
      canManage &&
      node.projectId !== "out" &&
      !isPending(node.id) &&
      moving !== node.id
    );
  }

  // The row under a right-click or long press gets the menu. Below the last
  // row, as with drops, the project root does.
  function pickMenuNode(
    event: SyntheticEvent<HTMLElement> & { preventBaseUIHandler?: () => void },
  ) {
    const row = (event.target as HTMLElement).closest<HTMLElement>(
      "[data-node-id]",
    )?.dataset.nodeId;
    const id = row && byId.has(row) ? row : root?.id;
    if (id) setMenuId(id);
    else event.preventBaseUIHandler?.();
  }

  function movable(node: ProjectNode) {
    return (
      canManage &&
      node.parentId !== null &&
      node.projectId !== "out" &&
      !isPending(node.id) &&
      moving === null
    );
  }

  function mainAction(node: ProjectNode) {
    const path = paths.get(node.id);
    return node.kind === "text" &&
      node.id !== mainId &&
      node.projectId !== "out" &&
      path &&
      isMainFileCandidate(path)
      ? () => setProjectConfig(["compile", "main"], path)
      : undefined;
  }

  // Folders accept drops on themselves; files forward drops to their folder.
  function dropFolder(event: DragEvent, node: ProjectNode | undefined) {
    const folder =
      node?.kind === "folder" ? node : byId.get(node?.parentId ?? "");
    if (!canManage || !folder || folder.projectId === "out" || moving) return;
    const types = event.dataTransfer.types;
    if (types.includes(nodeDragType)) {
      // Reject the item's own subtree; the server repeats this check.
      for (
        let id: string | null = folder.id;
        id;
        id = byId.get(id)?.parentId ?? null
      )
        if (id === dragged.current) return;
      return folder;
    }
    if (types.includes("Files")) return folder;
  }

  function dragOver(event: DragEvent, node: ProjectNode | undefined) {
    const folder = dropFolder(event, node);
    if (!folder) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = event.dataTransfer.types.includes(
      nodeDragType,
    )
      ? "move"
      : "copy";
    setDropTarget(folder.id);
  }

  function drop(event: DragEvent, node: ProjectNode | undefined) {
    const folder = dropFolder(event, node);
    setDropTarget(null);
    if (!folder) return;
    event.preventDefault();
    event.stopPropagation();
    const id = event.dataTransfer.getData(nodeDragType);
    if (!id) {
      onDropFiles(folder.id, droppedEntries(event.dataTransfer));
      return;
    }
    const item = byId.get(id);
    if (item && item.parentId !== folder.id) void move(item, folder.id);
  }

  async function move(node: ProjectNode, parentId: string) {
    setMoving(node.id);
    try {
      renamedProjectNodes(
        nodes.filter((item) => item.projectId !== "out"),
        node.id,
        node.name,
        parentId,
      );
      await files.rename(node.id, node.name, parentId);
    } catch (failure) {
      toast.add({
        title: `Could not move “${node.name}”`,
        description:
          failure instanceof Error
            ? failure.message
            : "The file could not be moved. Try again.",
        type: "error",
      });
    } finally {
      setMoving(null);
    }
  }

  function dragProps(node: ProjectNode) {
    return {
      draggable: movable(node),
      onDragStart: (event: DragEvent) => {
        event.dataTransfer.setData(nodeDragType, node.id);
        event.dataTransfer.effectAllowed = "move";
        dragged.current = node.id;
      },
      onDragEnd: () => {
        dragged.current = null;
        setDropTarget(null);
      },
    };
  }

  const tabStop =
    (focusedId && byId.has(focusedId) ? focusedId : undefined) ??
    (activeId && byId.has(activeId) ? activeId : undefined) ??
    root?.id;
  function rowProps(node: ProjectNode, depth: number) {
    return {
      role: "treeitem",
      "aria-level": depth + 1,
      tabIndex: node.id === tabStop ? 0 : -1,
      onFocus: () => setFocusedId(node.id),
    } as const;
  }

  function branch(parentId: string | null, depth = 0) {
    return (
      <SidebarMenu
        className="m-0 gap-0 p-0"
        role={parentId === null ? "tree" : "group"}
        aria-label={parentId === null ? "Project files" : undefined}
        onKeyDown={parentId === null ? navigateTree : undefined}
      >
        {children.get(parentId)?.map((node) => (
          <SidebarMenuItem
            key={node.id}
            role="none"
            data-node-id={node.id}
            className="group/node data-drop-target:bg-sidebar-accent/60 relative"
            data-drop-target={dropTarget === node.id ? "" : undefined}
            onDragOver={(event) => dragOver(event, node)}
            onDrop={(event) => drop(event, node)}
          >
            {node.kind === "folder" && depth === 0 ? (
              <div>
                <SidebarMenuButton
                  size="sm"
                  data-folder="root"
                  className="h-6 rounded-none p-0 pr-2"
                  disabled={isPending(node.id) || moving === node.id}
                  {...rowProps(node, depth)}
                  style={{ paddingLeft: 8 }}
                >
                  <IconFolderOpen
                    aria-hidden="true"
                    className="text-muted-foreground"
                  />
                  <span className="min-w-0 truncate font-medium">
                    {node.name}
                  </span>
                </SidebarMenuButton>
                <div className="relative">
                  <span
                    aria-hidden="true"
                    className="bg-sidebar-border pointer-events-none absolute top-0 bottom-0 w-px"
                    style={{ left: 15 }}
                  />
                  {branch(node.id, depth + 1)}
                </div>
              </div>
            ) : node.kind === "folder" ? (
              <Collapsible
                defaultOpen={node.id !== "out:"}
                className="group/folder"
              >
                <CollapsibleTrigger
                  disabled={isPending(node.id) || moving === node.id}
                  {...dragProps(node)}
                  {...rowProps(node, depth)}
                  render={
                    <SidebarMenuButton
                      size="sm"
                      className="h-6 rounded-none p-0 pr-2"
                    />
                  }
                  style={{ paddingLeft: 8 + depth * 16 }}
                >
                  <IconFolder
                    aria-hidden="true"
                    className="text-muted-foreground in-aria-expanded:hidden"
                  />
                  <IconFolderOpen
                    aria-hidden="true"
                    className="text-muted-foreground hidden in-aria-expanded:block"
                  />
                  <span className="min-w-0 truncate">{node.name}</span>
                </CollapsibleTrigger>
                <CollapsibleContent className="relative">
                  <span
                    aria-hidden="true"
                    className="bg-sidebar-border pointer-events-none absolute top-0 bottom-0 w-px"
                    style={{ left: 15 + depth * 16 }}
                  />
                  {branch(node.id, depth + 1)}
                </CollapsibleContent>
              </Collapsible>
            ) : (
              <SidebarMenuButton
                size="sm"
                className="h-6 rounded-none p-0 pr-2"
                disabled={isPending(node.id) || moving === node.id}
                {...dragProps(node)}
                {...rowProps(node, depth)}
                aria-selected={activeId === node.id}
                style={{ paddingLeft: 8 + depth * 16 }}
                isActive={activeId === node.id}
                aria-current={activeId === node.id ? "true" : undefined}
                title={
                  node.id === mainId
                    ? `${node.name} (main document)`
                    : node.name
                }
                onClick={(event) => onOpen(node, event.detail === 0)}
                onDoubleClick={() => onOpen(node, true)}
                onKeyDown={(event) => {
                  if (event.key === "ArrowRight") {
                    event.preventDefault();
                    onOpen(node, true);
                  }
                }}
              >
                <ProjectFileIcon name={node.name} kind={node.kind} />
                <span className="min-w-0 truncate">{node.name}</span>
                {node.id === mainId && (
                  <IconStarFilled
                    aria-hidden="true"
                    className="text-muted-foreground ml-auto size-3!"
                  />
                )}
              </SidebarMenuButton>
            )}
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
    );
  }

  return nodes.length ? (
    <>
      <ContextMenu>
        <ContextMenuTrigger
          // Drops below the last item land in the project root.
          className="min-h-full"
          onContextMenu={pickMenuNode}
          onTouchStart={pickMenuNode}
          onDragOver={(event) => dragOver(event, root)}
          onDrop={(event) => drop(event, root)}
          onDragLeave={(event) => {
            if (
              !event.currentTarget.contains(event.relatedTarget as Node | null)
            )
              setDropTarget(null);
          }}
        >
          {branch(null)}
        </ContextMenuTrigger>
        <ContextMenuContent>
          {menuNode && (
            <ProjectNodeMenuItems
              node={menuNode}
              path={paths.get(menuNode.id)}
              canManage={manageable(menuNode)}
              onOpen={() => onOpen(menuNode, true)}
              onDownload={() => onDownload(menuNode)}
              onCreate={(kind) => onCreate(kind, menuNode.id)}
              onUpload={() => onUpload(menuNode.id)}
              onSetMain={mainAction(menuNode)}
              onDialog={showDialog}
            />
          )}
        </ContextMenuContent>
      </ContextMenu>
      <ProjectNodeDialogs
        dialog={dialog}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        onDialog={showDialog}
        nodes={nodes}
        paths={paths}
      />
    </>
  ) : (
    <p className="text-muted-foreground p-3 text-xs">
      No files in this project.
    </p>
  );
}
