import { expect, test } from "bun:test";

import { formatLatex } from "@texfolia/fmt";

import { defaultFormatSettings, withFmtConfig } from "./format";
import { texFmtOptions } from "./format-options";

test("without a config, the formatter gets the project's settings and spaces", () => {
  expect(withFmtConfig(defaultFormatSettings, undefined)).toBe(
    defaultFormatSettings,
  );
  expect(texFmtOptions({ indent: 4, wrap: false, width: 100 })).toEqual({
    tabsize: 4,
    wrap: false,
    wraplen: 100,
    tabchar: "space",
  });
});

test("each [fmt] key texfolia.toml sets wins over the project's settings", () => {
  const settings = withFmtConfig(
    { indent: 4, wrap: true, width: 100 },
    { wraplen: 60, tabchar: "tab", "format-tables": true },
  );

  expect(settings).toMatchObject({ indent: 4, wrap: true, width: 60 });
  expect(texFmtOptions(settings)).toEqual({
    tabsize: 4,
    wrap: true,
    wraplen: 60,
    tabchar: "tab",
    formatTables: true,
  });
});

test("tabsize sets the editor's indent, except 0, which only formats", () => {
  expect(withFmtConfig(defaultFormatSettings, { tabsize: 3 }).indent).toBe(3);

  const none = withFmtConfig(defaultFormatSettings, { tabsize: 0 });

  expect(none.indent).toBe(2);
  expect(texFmtOptions(none).tabsize).toBe(0);
});

test("the format worker's options format like the config says", async () => {
  const settings = withFmtConfig(defaultFormatSettings, {
    "no-indent-envs": ["proof"],
  });
  const { output } = await formatLatex(
    "\\begin{proof}\n\\begin{itemize}\n\\item a\n\\end{itemize}\n\\end{proof}\n",
    texFmtOptions(settings),
  );

  expect(output).toBe(
    "\\begin{proof}\n\\begin{itemize}\n  \\item a\n\\end{itemize}\n\\end{proof}\n",
  );
});
