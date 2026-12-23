import { type ChangeObject, diffLines } from "diff";
import * as v from "valibot";

const path = v.string();
const editSchema = v.object({
  path,
  edits: v.array(v.object({ oldText: v.string(), newText: v.string() })),
});
const contentSchema = v.object({
  path,
  content: v.string(),
  encoding: v.optional(v.picklist(["utf8", "base64"]), "utf8"),
  revision: v.optional(v.string()),
});

export type ApprovalChange = {
  path?: string;
  /** The revision that a whole-file replacement was written against. */
  revision?: string;
  /** What changes, one list per passage. */
  passages: ChangeObject<string>[][];
  /** Every input that the passages do not already show. */
  details: [name: string, value: string][];
};

/**
 * Describes exactly what a paused tool call will do. `current` is the text of
 * the file that a whole-file replacement would overwrite.
 */
export function approvalChange(
  toolName: string,
  input: unknown,
  current = "",
): ApprovalChange {
  if (toolName === "edit_file") {
    const edit = v.safeParse(editSchema, input);
    if (edit.success)
      return {
        path: edit.output.path,
        passages: edit.output.edits.map(({ oldText, newText }) =>
          diffLines(oldText, newText),
        ),
        details: [],
      };
  }
  if (toolName === "create_file" || toolName === "replace_file") {
    const file = v.safeParse(contentSchema, input);
    if (file.success && file.output.encoding === "utf8")
      return {
        path: file.output.path,
        revision: file.output.revision,
        passages: [diffLines(current, file.output.content)],
        details: [],
      };
  }
  const { path: target, ...rest } = v.parse(
    v.looseObject({ path: v.optional(path) }),
    input ?? {},
  );
  return {
    path: target,
    passages: [],
    details: Object.entries(rest).map(([name, value]) => [
      name,
      typeof value === "string" ? value : JSON.stringify(value),
    ]),
  };
}
