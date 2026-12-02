import {
  type Icon,
  IconBooks,
  IconBrandJavascript,
  IconBrandPython,
  IconChevronRight,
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
  IconTex,
} from "@tabler/icons-react";
import { cn } from "cn";
import {
  type DragEvent,
  Fragment,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  useMemo,
  useRef,
  useState,
} from "react";

export type FileTreeNode = {
  id: string;
  name: string;
  /** `null` at the top level. */
  parentId: string | null;
  kind: "file" | "folder";
};

const iconGroups: [string[], Icon][] = [
  [["tex", "ltx", "latex"], IconTex],
  [["bib"], IconBooks],
  [
    [
      "sty",
      "cls",
      "clo",
      "bst",
      "cfg",
      "def",
      "json",
      "yaml",
      "yml",
      "toml",
      "ini",
    ],
    IconFileSettings,
  ],
  [["pdf"], IconFileTypePdf],
  [["png"], IconFileTypePng],
  [["jpg", "jpeg"], IconFileTypeJpg],
  [["svg"], IconFileTypeSvg],
  [["eps", "ps", "ai"], IconFileVector],
  [["gif", "webp", "avif", "bmp", "tif", "tiff", "ico"], IconPhoto],
  [["csv"], IconFileTypeCsv],
  [["tsv", "xls", "xlsx", "ods"], IconFileSpreadsheet],
  [["md", "mdx", "markdown"], IconMarkdown],
  [["py"], IconBrandPython],
  [["js", "jsx", "mjs", "cjs", "ts", "tsx"], IconBrandJavascript],
  [["r", "jl", "lua", "sh", "html", "css", "xml", "rs", "go"], IconFileCode],
  [["zip", "gz", "tar", "tgz", "bz2", "xz", "7z", "rar"], IconFileTypeZip],
  [["txt", "log", "aux", "toc", "out"], IconFileText],
];
const fileIcons = new Map(
  iconGroups.flatMap(([extensions, icon]) =>
    extensions.map((extension): [string, Icon] => [extension, icon]),
  ),
);

/** An icon for a file's extension, or a folder's open state. */
export function FileTreeIcon({
  name,
  kind,
  expanded,
}: {
  name: string;
  kind: FileTreeNode["kind"];
  expanded?: boolean;
}) {
  if (kind === "folder")
    return expanded ? (
      <IconFolderOpen aria-hidden="true" />
    ) : (
      <IconFolder aria-hidden="true" />
    );
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  const FileIcon = fileIcons.get(extension) ?? IconFile;
  // oxlint-disable-next-line react/static-components -- Looked up, not created.
  return <FileIcon aria-hidden="true" />;
}

/** Folders first, then names in natural order (`2.tex` before `10.tex`). */
export function compareFileTreeNodes(a: FileTreeNode, b: FileTreeNode) {
  return (
    Number(b.kind === "folder") - Number(a.kind === "folder") ||
    a.name.localeCompare(b.name, undefined, { numeric: true })
  );
}

export type FileTreeProps<T extends FileTreeNode> = {
  nodes: readonly T[];
  /** The open file, which shows as selected. */
  activeId?: string;
  /**
   * Called on click with `permanent: false`, as for a preview tab, and on
   * double-click or Enter with `permanent: true`.
   */
  onOpen?: (node: T, options: { permanent: boolean }) => void;
  /** Expanded folders. Uncontrolled, every folder starts expanded. */
  expanded?: ReadonlySet<string>;
  onExpandedChange?: (expanded: Set<string>) => void;
  /** Lets a node be dragged onto a folder. */
  canMove?: (node: T) => boolean;
  /** Moves a node into a folder, or to the top level for `null`. */
  onMove?: (node: T, parentId: string | null) => void;
  /** Receives files dropped from the desktop onto a folder, or `null`. */
  onDropFiles?: (
    parentId: string | null,
    entries: Array<FileSystemEntry | File>,
  ) => void;
  /** Whether a folder, or the top level for `null`, accepts drops. */
  canDrop?: (parentId: string | null) => boolean;
  isDisabled?: (node: T) => boolean;
  icon?: (node: T, expanded: boolean) => ReactNode;
  /** Shown after the name, such as a badge or status. */
  decoration?: (node: T) => ReactNode;
  title?: (node: T) => string | undefined;
  /** Wraps each row, such as in a context menu trigger. */
  wrapItem?: (node: T, item: ReactElement) => ReactNode;
  sort?: (a: T, b: T) => number;
  empty?: ReactNode;
  "aria-label"?: string;
  className?: string;
};

const dragType = "application/x-file-tree-node";

// Entries must be taken during the drop; DataTransfer empties afterwards.
function droppedEntries(data: DataTransfer) {
  return [...data.items]
    .filter((item) => item.kind === "file")
    .map((item) => item.webkitGetAsEntry?.() ?? item.getAsFile())
    .filter((entry): entry is FileSystemEntry | File => entry !== null);
}

/**
 * A file tree following the ARIA tree pattern: one tab stop, arrow keys to
 * move, expand and collapse, Home and End, and type-ahead by name. Nodes can
 * be dragged onto folders, and files dropped from the desktop.
 */
export function FileTree<T extends FileTreeNode>({
  nodes,
  activeId,
  onOpen,
  expanded: controlled,
  onExpandedChange,
  canMove = () => false,
  onMove,
  onDropFiles,
  canDrop = () => true,
  isDisabled = () => false,
  icon = (node, open) => (
    <FileTreeIcon name={node.name} kind={node.kind} expanded={open} />
  ),
  decoration,
  title = (node) => node.name,
  wrapItem = (_, item) => item,
  sort = compareFileTreeNodes,
  empty = "No files.",
  "aria-label": label = "Files",
  className,
}: FileTreeProps<T>) {
  const children = useMemo(() => {
    const result = new Map<string | null, T[]>();
    for (const node of nodes) {
      const siblings = result.get(node.parentId) ?? [];
      siblings.push(node);
      result.set(node.parentId, siblings);
    }
    for (const siblings of result.values()) siblings.sort(sort);
    return result;
  }, [nodes, sort]);
  const byId = useMemo(
    () => new Map(nodes.map((node) => [node.id, node])),
    [nodes],
  );
  // Folders the reader collapsed, so new folders start expanded.
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const isExpanded = (id: string) =>
    controlled ? controlled.has(id) : !collapsed.has(id);
  function setExpanded(id: string, open: boolean) {
    if (isExpanded(id) === open) return;
    if (controlled) {
      const next = new Set(controlled);
      if (open) next.add(id);
      else next.delete(id);
      onExpandedChange?.(next);
      return;
    }
    const next = new Set(collapsed);
    if (open) next.delete(id);
    else next.add(id);
    setCollapsed(next);
    onExpandedChange?.(
      new Set(
        nodes
          .filter((node) => node.kind === "folder" && !next.has(node.id))
          .map((node) => node.id),
      ),
    );
  }

  // The rows that show, in order, with their depth.
  const visible: { node: T; depth: number; index: number; size: number }[] = [];
  (function walk(parentId: string | null, depth: number) {
    const siblings = children.get(parentId) ?? [];
    siblings.forEach((node, index) => {
      visible.push({ node, depth, index, size: siblings.length });
      if (node.kind === "folder" && isExpanded(node.id))
        walk(node.id, depth + 1);
    });
  })(null, 0);

  const [focusedId, setFocusedId] = useState<string | null>(null);
  const tabStop =
    visible.find(({ node }) => node.id === focusedId)?.node.id ??
    visible.find(({ node }) => node.id === activeId)?.node.id ??
    visible[0]?.node.id;
  const rows = useRef(new Map<string, HTMLDivElement>());
  const focus = (id: string | undefined) => {
    if (!id) return;
    setFocusedId(id);
    rows.current.get(id)?.focus();
  };

  const dragged = useRef<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null | undefined>();
  // Folders accept drops on themselves; files pass them to their folder.
  function dropFolder(event: DragEvent, node: T | undefined) {
    const folder =
      node === undefined
        ? null
        : node.kind === "folder"
          ? node.id
          : node.parentId;
    if (!canDrop(folder)) return;
    const types = event.dataTransfer.types;
    if (types.includes(dragType) && onMove) {
      // A folder can't move into itself or below itself.
      for (let id = folder; id; id = byId.get(id)?.parentId ?? null)
        if (id === dragged.current) return;
      return { folder };
    }
    if (types.includes("Files") && onDropFiles) return { folder };
  }
  function dragOver(event: DragEvent, node: T | undefined) {
    const target = dropFolder(event, node);
    if (!target) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = event.dataTransfer.types.includes(dragType)
      ? "move"
      : "copy";
    setDropTarget(target.folder);
  }
  function drop(event: DragEvent, node: T | undefined) {
    const target = dropFolder(event, node);
    setDropTarget(undefined);
    if (!target) return;
    event.preventDefault();
    event.stopPropagation();
    const id = event.dataTransfer.getData(dragType);
    if (!id) {
      onDropFiles?.(target.folder, droppedEntries(event.dataTransfer));
      return;
    }
    const item = byId.get(id);
    if (item && item.parentId !== target.folder) onMove?.(item, target.folder);
  }

  function keyDown(event: KeyboardEvent, row: (typeof visible)[number]) {
    const { node } = row;
    const at = visible.indexOf(row);
    const open = node.kind === "folder" && isExpanded(node.id);
    switch (event.key) {
      case "ArrowDown":
        focus(visible[at + 1]?.node.id);
        break;
      case "ArrowUp":
        focus(visible[at - 1]?.node.id);
        break;
      case "Home":
        focus(visible[0]?.node.id);
        break;
      case "End":
        focus(visible.at(-1)?.node.id);
        break;
      case "ArrowRight":
        if (node.kind !== "folder") return;
        if (open) focus(children.get(node.id)?.[0]?.id);
        else setExpanded(node.id, true);
        break;
      case "ArrowLeft":
        if (open) setExpanded(node.id, false);
        else focus(node.parentId ?? undefined);
        break;
      case "Enter":
        if (node.kind === "folder") setExpanded(node.id, !open);
        else if (!isDisabled(node)) onOpen?.(node, { permanent: true });
        break;
      case " ":
        if (node.kind === "folder") setExpanded(node.id, !open);
        else if (!isDisabled(node)) onOpen?.(node, { permanent: false });
        break;
      default: {
        // Type-ahead: the next row whose name starts with the letter.
        if (event.key.length !== 1 || event.metaKey || event.ctrlKey) return;
        const letter = event.key.toLowerCase();
        const next = [...visible.slice(at + 1), ...visible.slice(0, at)].find(
          (item) => item.node.name.toLowerCase().startsWith(letter),
        );
        focus(next?.node.id);
      }
    }
    event.preventDefault();
  }

  if (!nodes.length)
    return <p className="text-muted-foreground p-2 text-xs">{empty}</p>;
  return (
    <div
      data-slot="file-tree"
      role="tree"
      aria-label={label}
      className={cn("min-h-full text-sm outline-none", className)}
      data-drop-target={dropTarget === null ? "" : undefined}
      // Drops below the last row land at the top level.
      onDragOver={(event) => dragOver(event, undefined)}
      onDrop={(event) => drop(event, undefined)}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setDropTarget(undefined);
      }}
    >
      {visible.map((row) => {
        const { node, depth } = row;
        const folder = node.kind === "folder";
        const open = folder && isExpanded(node.id);
        const disabled = isDisabled(node);
        const movable = !!onMove && !disabled && canMove(node);
        const item = (
          <div
            ref={(element) => {
              if (element) rows.current.set(node.id, element);
              else rows.current.delete(node.id);
            }}
            role="treeitem"
            aria-level={depth + 1}
            aria-setsize={row.size}
            aria-posinset={row.index + 1}
            aria-expanded={folder ? open : undefined}
            aria-selected={node.id === activeId}
            aria-current={node.id === activeId ? "true" : undefined}
            aria-disabled={disabled || undefined}
            tabIndex={node.id === tabStop ? 0 : -1}
            title={title(node)}
            draggable={movable}
            data-kind={node.kind}
            data-drop-target={dropTarget === node.id ? "" : undefined}
            className="hover:bg-accent hover:text-accent-foreground focus-visible:ring-ring aria-selected:bg-accent aria-selected:text-accent-foreground data-drop-target:bg-accent/60 flex h-6 cursor-default items-center gap-1.5 pr-2 outline-none select-none focus-visible:ring-2 focus-visible:ring-inset aria-disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0"
            style={{ paddingLeft: `${0.25 + depth * 0.875}rem` }}
            onFocus={() => setFocusedId(node.id)}
            onClick={(event) => {
              if (folder) setExpanded(node.id, !open);
              else if (!disabled)
                onOpen?.(node, { permanent: event.detail === 0 });
            }}
            onDoubleClick={() => {
              if (!folder && !disabled) onOpen?.(node, { permanent: true });
            }}
            onKeyDown={(event) => keyDown(event, row)}
            onDragStart={(event) => {
              event.dataTransfer.setData(dragType, node.id);
              event.dataTransfer.effectAllowed = "move";
              dragged.current = node.id;
            }}
            onDragEnd={() => {
              dragged.current = null;
              setDropTarget(undefined);
            }}
            onDragOver={(event) => dragOver(event, node)}
            onDrop={(event) => drop(event, node)}
          >
            {folder ? (
              <IconChevronRight
                aria-hidden="true"
                className="text-muted-foreground transition-transform in-aria-expanded:rotate-90"
              />
            ) : (
              <span aria-hidden="true" className="w-4 shrink-0" />
            )}
            {icon(node, open)}
            <span className="min-w-0 flex-1 truncate">{node.name}</span>
            {decoration?.(node)}
          </div>
        );
        return <Fragment key={node.id}>{wrapItem(node, item)}</Fragment>;
      })}
    </div>
  );
}
