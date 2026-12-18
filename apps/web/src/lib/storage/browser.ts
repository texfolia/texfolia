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
  signal?: AbortSignal,
) {
  const response = await fetch(sourceUrl(projectId, nodeId, objectKey), {
    signal,
  });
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
