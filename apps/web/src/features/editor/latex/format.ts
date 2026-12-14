import type { FmtConfig } from "@texfolia/latex";

import type { CollaborativeFile } from "~/features/collaboration/file";

import type { LatexFormatter } from "./formatter";

export type FormatSettings = {
  indent: number;
  wrap: boolean;
  width: number;
  /** `[fmt]` from the project's texfolia.toml. Its keys win over the rest. */
  fmt?: FmtConfig;
};
export const defaultFormatSettings: FormatSettings = {
  indent: 2,
  wrap: true,
  width: 80,
};
/**
 * The project's settings with each key its texfolia.toml `[fmt]` sets applied
 * on top. The editor indents with `indent` spaces, so a `tabsize` of 0 only
 * changes formatting.
 */
export function withFmtConfig(
  settings: FormatSettings,
  fmt: FmtConfig | undefined,
): FormatSettings {
  if (!fmt) return settings;
  return {
    indent: fmt.tabsize || settings.indent,
    wrap: fmt.wrap ?? settings.wrap,
    width: fmt.wraplen ?? settings.width,
    fmt,
  };
}

export type FormatChange = { from: number; to: number; insert: string };
export type FormatRequest = {
  id: number;
  source: string;
  settings: FormatSettings;
};
export type FormatResponse = { id: number } & (
  | { changes: FormatChange[] }
  | { error: string }
);

type SaveDocument = {
  getStatus: () => { ready: boolean; canWrite: boolean };
  text: { toString(): string };
  applyEdits: CollaborativeFile["applyEdits"];
};

export async function formatOnSave(
  current: () => SaveDocument | undefined,
  fmt: FmtConfig | undefined,
  format: LatexFormatter = async (source, settings) => {
    const { browserLatexFormatter } = await import("./formatter");
    return browserLatexFormatter()(source, settings);
  },
) {
  const file = current();
  if (!file) return;
  const { ready, canWrite } = file.getStatus();
  if (!ready || !canWrite) return;
  const source = file.text.toString();
  const edits = await format(source, withFmtConfig(defaultFormatSettings, fmt));
  if (
    edits.length &&
    current() === file &&
    file.text.toString() === source &&
    file.getStatus().canWrite
  )
    file.applyEdits(edits);
}
