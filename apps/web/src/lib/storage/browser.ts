export type DroppedFile = { path: string[]; file: File };

/**
 * A stored source's URL. `objectKey`, the version the caller expects, lets
 * the browser cache it for good: storage keys never change.
 */
export function sourceUrl(
  projectId: string,
  nodeId: string,
  objectKey?: string | null,
) {
  const url = `/api/sources/${projectId}/${nodeId}`;
  return objectKey ? `${url}?v=${encodeURIComponent(objectKey)}` : url;
}

/** A project file's stored source. Rejects with `Could not load <label>`. */
export async function fetchSource(
  projectId: string,
  nodeId: string,
  label: string,
  objectKey?: string | null,
) {
  const response = await fetch(sourceUrl(projectId, nodeId, objectKey));
  if (!response.ok) throw new Error(`Could not load ${label}`);
  return response;
}

export function downloadFile(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Entries must be taken during the drop event; DataTransfer empties once the handler returns.
export function droppedEntries(data: DataTransfer) {
  const entries = [...data.items]
    .filter((item) => item.kind === "file")
    .map((item) => item.webkitGetAsEntry?.() ?? item.getAsFile());
  return entries.filter((entry) => entry !== null);
}

export async function readDroppedFiles(
  entries: Array<FileSystemEntry | File>,
): Promise<DroppedFile[]> {
  const result: DroppedFile[] = [];
  async function visit(entry: FileSystemEntry, path: string[]) {
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) =>
        (entry as FileSystemFileEntry).file(resolve, reject),
      );
      result.push({ path: [...path, entry.name], file });
      return;
    }
    if (!entry.isDirectory) return;
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    // readEntries returns batches until it yields an empty one.
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
        reader.readEntries(resolve, reject),
      );
      if (!batch.length) break;
      for (const child of batch) await visit(child, [...path, entry.name]);
    }
  }
  for (const entry of entries)
    if (entry instanceof File) result.push({ path: [entry.name], file: entry });
    else await visit(entry, []);
  return result;
}
