import { previewType } from "#lib/source-files.ts";

const BINARY_FILE =
  /\.(png|jpe?g|gif|webp|avif|bmp|ico|pdf|eps|ttf|otf|woff2?|zip|tar|gz)$/i;

export const isBinaryName = (name: string) => BINARY_FILE.test(name);

/**
 * Tells text from binary content. Text that is not valid UTF-8 stays binary,
 * because decoding it would lose what it says.
 */
export function sourceContent(
  name: string,
  bytes: Uint8Array,
):
  | { kind: "text"; content: string; contentType?: string }
  | { kind: "binary"; content: Uint8Array; contentType?: string } {
  if (!isBinaryName(name)) {
    try {
      const content = new TextDecoder("utf-8", {
        fatal: true,
        ignoreBOM: true,
      }).decode(bytes);
      if (!content.includes("\0")) return { kind: "text", content };
    } catch {
      // Not UTF-8.
    }
  }
  return { kind: "binary", content: bytes, contentType: previewType(name) };
}

/** Reads a file from a form as the text or binary file it becomes. */
export async function readUpload(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return { path: file.name, ...sourceContent(file.name, bytes) };
}
