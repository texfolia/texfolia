import { parsePatch } from "diff";

export type DiffLine =
  | { kind: "gap"; text: string }
  | {
      kind: "added" | "removed" | "same";
      before?: number;
      after?: number;
      text: string;
    };

export type FileChanges = {
  path: string;
  added: number;
  removed: number;
  /** Null for a file that is not text. */
  lines: DiffLine[] | null;
};

const binary = /^Binary file changed: (.+)$/gm;

const nameOf = (name = "") => name.replace(/^[ab]\//, "");

/** Reads the text of the Git `diff` operation, one entry to a file. */
export function readPatch(patch: string): FileChanges[] {
  const binaries = Array.from(patch.matchAll(binary), ([, path]) => ({
    path: path!,
    added: 0,
    removed: 0,
    lines: null,
  }));
  const text = patch.replace(binary, "");
  const files = text.trim() ? parsePatch(text) : [];
  return [
    ...files.map(({ oldFileName, newFileName, hunks }) => {
      const lines: DiffLine[] = [];
      let added = 0;
      let removed = 0;
      for (const hunk of hunks) {
        let before = hunk.oldStart;
        let after = hunk.newStart;
        if (before > 1 || after > 1)
          lines.push({ kind: "gap", text: `Line ${after}` });
        for (const line of hunk.lines) {
          const text = line.slice(1);
          if (line.startsWith("+")) {
            lines.push({ kind: "added", after: after++, text });
            added++;
          } else if (line.startsWith("-")) {
            lines.push({ kind: "removed", before: before++, text });
            removed++;
          } else if (line.startsWith(" "))
            lines.push({
              kind: "same",
              before: before++,
              after: after++,
              text,
            });
        }
      }
      const path = nameOf(
        newFileName === "/dev/null" ? oldFileName : newFileName,
      );
      return { path, added, removed, lines };
    }),
    ...binaries,
  ];
}
