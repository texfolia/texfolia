import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { lazy, type ReactNode, Suspense } from "react";

import { previewType } from "#/lib/storage";

import { ImagePreview } from "./image-preview";

const PdfViewer = lazy(() => import("./pdf-preview"));

/** Shows an image or PDF source file, or `fallback` for any other file. */
export function BinaryPreview({
  url,
  name,
  version = "",
  fallback,
}: {
  url: string;
  name: string;
  /** Changes when the file does. */
  version?: string;
  fallback: ReactNode;
}) {
  const type = previewType(name);
  // The last copy stays until the next version arrives.
  const { data: file, error } = useQuery({
    queryKey: ["source-file", url, name, version],
    enabled: Boolean(type),
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      const response = await fetch(url, { signal });
      if (!response.ok)
        throw new Error("Could not open this file. Reopen it to try again.");
      return new File([await response.blob()], name, { type });
    },
  });
  if (!type) return fallback;
  if (error)
    return (
      <p role="alert" className="text-destructive p-3 text-sm">
        {error.message || "Could not open this file."}
      </p>
    );
  if (!file)
    return (
      <p role="status" className="p-3 text-sm">
        Loading file…
      </p>
    );
  if (type.startsWith("image/")) return <ImagePreview file={file} />;
  return (
    <Suspense fallback={<p className="p-3 text-sm">Loading PDF viewer…</p>}>
      <PdfViewer file={file} filename={name} />
    </Suspense>
  );
}
