import type { FmtConfig } from "@texfolia/latex";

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
