import { type TexFmtOptions, texFmtOptionsFromConfig } from "@texfolia/tex-fmt";

import type { FormatSettings } from "./format";

/**
 * What tex-fmt formats with: the editor's settings, then every key of the
 * project's texfolia.toml `[fmt]`. Only the format worker imports this, so the
 * page doesn't load tex-fmt.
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
