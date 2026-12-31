import {
  File02Icon,
  FileArchiveIcon,
  FileBracesIcon,
  FileCodeIcon,
  FileCogIcon,
  FileEmpty02Icon,
  FileImageIcon,
  FileSlidersIcon,
  FileSpreadsheetIcon,
  FileTerminalIcon,
  FileTextIcon,
  FileTypeIcon,
  Folder01Icon,
  FolderOpenIcon,
  JavaScriptIcon,
  LayoutTemplateIcon,
  LibraryBigIcon,
  NotebookIcon,
  PaintBrush01Icon,
  Pdf01Icon,
  PythonIcon,
  QuotesIcon,
  TextFontIcon,
  Typescript01Icon,
} from "@hugeicons/core-free-icons";
import * as TreePrimitive from "@ui-sdk/react/tree";
import { cn } from "cn";
import type { ComponentProps } from "react";

import { Icon, type IconSvgElement } from "#components/ui/icon.tsx";
import { extensionOf, imageType } from "#lib/source-files.ts";

import styles from "./tree.module.css";

export { TreeGroup, TreeItem } from "@ui-sdk/react/tree";

export function Tree({ className, ...props }: TreePrimitive.TreeProps) {
  return (
    <TreePrimitive.Tree className={cn(styles.tree, className)} {...props} />
  );
}

export function TreeItemLabel({
  className,
  ...props
}: ComponentProps<typeof TreePrimitive.TreeItemLabel>) {
  return (
    <TreePrimitive.TreeItemLabel
      className={cn(styles.row, className)}
      {...props}
    />
  );
}

export function TreeItemIndicator({
  className,
  ...props
}: ComponentProps<typeof TreePrimitive.TreeItemIndicator>) {
  return (
    <TreePrimitive.TreeItemIndicator
      className={cn(styles.indicator, className)}
      {...props}
    />
  );
}

const kinds: [IconSvgElement, string][] = [
  [FileTypeIcon, "tex ltx latex tikz pgf"],
  [LayoutTemplateIcon, "cls clo"],
  [PaintBrush01Icon, "sty css"],
  [LibraryBigIcon, "bib bbl"],
  [QuotesIcon, "bst bbx cbx lbx csl"],
  [Pdf01Icon, "pdf"],
  [FileImageIcon, "eps ps tif tiff"],
  [FileSpreadsheetIcon, "csv tsv dat xls xlsx ods"],
  [FileTextIcon, "md markdown doc docx"],
  [File02Icon, "txt"],
  [FileBracesIcon, "json yaml yml xml"],
  [FileSlidersIcon, "toml ini"],
  [FileCogIcon, "def cfg latexmkrc"],
  [FileTerminalIcon, "log blg sh"],
  [PythonIcon, "py"],
  [NotebookIcon, "ipynb"],
  [JavaScriptIcon, "js"],
  [Typescript01Icon, "ts"],
  [FileCodeIcon, "r jl lua m c cpp h java html"],
  [FileArchiveIcon, "zip gz tar"],
  [TextFontIcon, "ttf otf woff woff2"],
];
const icons = new Map(
  kinds.flatMap(([icon, extensions]) =>
    extensions.split(" ").map((extension) => [extension, icon] as const),
  ),
);

/** What kind of file a name is of. */
export function FileIcon({
  name,
  ...props
}: Omit<ComponentProps<typeof Icon>, "icon"> & { name: string }) {
  const icon =
    icons.get(extensionOf(name)) ??
    (imageType(name) ? FileImageIcon : FileEmpty02Icon);
  return <Icon icon={icon} {...props} />;
}

export function FolderIcon({ open }: { open: boolean }) {
  return <Icon icon={open ? FolderOpenIcon : Folder01Icon} />;
}
