const TEXT_FILE = /\.(tex|bib|sty|cls|bst|txt|md|json|toml|yaml|yml|csv)$/i;

/** Reads a file from a form as the text or binary file it becomes. */
export async function readUpload(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const isText = TEXT_FILE.test(file.name) || file.type.startsWith("text/");
  return {
    kind: isText ? ("text" as const) : ("binary" as const),
    content: isText ? new TextDecoder().decode(bytes) : bytes,
    contentType: file.type || undefined,
  };
}
