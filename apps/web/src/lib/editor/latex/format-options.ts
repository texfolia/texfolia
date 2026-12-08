import { type TexFmtOptions, texFmtOptionsFromConfig } from "@texfolia/fmt";

import type { FormatSettings } from "./format";

/**
 * What the formatter formats with: the editor's settings, then every key of
 * the project's texfolia.toml `[fmt]`. Only the format worker imports this, so
 * the page doesn't load the formatter.
 */
export function texFmtOptions({
  indent,
  wrap,
  width,
  fmt,
}: FormatSettings): TexFmtOptions {
  return {
    tabsize: indent,
    wrap,
    wraplen: width,
    // The editor indents with spaces unless the project's config says tabs.
    tabchar: "space",
    ...texFmtOptionsFromConfig(fmt ?? {}),
  };
}
