import { describe, expect, test } from "bun:test";

import {
  createTexFmt,
  formatEdits,
  formatLatex,
  texFmtConfigKeys,
  type TexFmtOptions,
  texFmtOptionsFromConfig,
} from "./index.js";

const itemize = "\\begin{itemize}\n\\item Hello\n\\end{itemize}\n";
const sentence =
  "Alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau.\n";

async function format(input: string, options: TexFmtOptions) {
  return (await formatLatex(input, options)).output;
}

describe("texFmtOptionsFromConfig", () => {
  test("reads every option under its config name", () => {
    const config = {
      wrap: false,
      wraplen: 100,
      wrapmin: 90,
      tabsize: 4,
      tabchar: "tab",
      "format-tables": true,
      lists: ["steps"],
      verbatims: ["code"],
      "no-indent-envs": ["proof"],
      "wrap-chars": [" ", "-"],
      verbosity: "info",
    } as const;
    const options = texFmtOptionsFromConfig(config);

    expect(Object.keys(options).sort()).toEqual(
      Object.keys(texFmtConfigKeys).sort(),
    );
    expect(options).toMatchObject({
      formatTables: true,
      noIndentEnvs: ["proof"],
      wrapChars: [" ", "-"],
    });
  });

  test("leaves out other keys and unset values", () => {
    expect(
      texFmtOptionsFromConfig({
        check: true,
        formatTables: true,
        wrap: undefined,
        tabsize: 3,
      }),
    ).toEqual({ tabsize: 3 });
  });

  test("formats with options from a config", async () => {
    expect(await format(itemize, texFmtOptionsFromConfig({ tabsize: 4 }))).toBe(
      "\\begin{itemize}\n    \\item Hello\n\\end{itemize}\n",
    );
  });
});

describe("invalid options", () => {
  test.each<[TexFmtOptions, RegExp]>([
    [{ tabsize: 256 }, /tabsize/],
    [{ tabsize: 1.5 }, /tabsize/],
    [{ wraplen: -1 }, /wraplen/],
    [{ wrapmin: 2 ** 32 }, /wrapmin/],
    [{ wrapChars: ["ab"] }, /wrapChars/],
    [{ wrapChars: [""] }, /wrapChars/],
    [{ tabchar: "tabs" as "tab" }, /tabchar/],
    [{ verbosity: "debug" as "warn" }, /verbosity/],
    [{ lists: "itemize" as unknown as string[] }, /lists/],
  ])("rejects %j", async (options, message) => {
    await expect(formatLatex("x", options)).rejects.toThrow(message);
    await expect(formatEdits("x", options)).rejects.toThrow(RangeError);
  });
});

describe("each option takes effect", () => {
  test("defaults", async () => {
    expect(await format(itemize, {})).toBe(
      "\\begin{itemize}\n  \\item Hello\n\\end{itemize}\n",
    );
  });

  test("wrap", async () => {
    expect(await format(sentence, { wrap: false })).toBe(sentence);
    expect(await format(sentence, { wrap: true })).not.toBe(sentence);
  });

  test("wraplen", async () => {
    const output = await format(sentence, { wraplen: 40 });
    for (const line of output.trimEnd().split("\n")) {
      expect(line.length).toBeLessThanOrEqual(40);
    }
  });

  test("wrapmin", async () => {
    expect(await format(sentence, { wraplen: 40, wrapmin: 20 })).toBe(
      "Alpha beta gamma\ndelta epsilon zeta\neta theta iota\nkappa lambda mu nu\nxi omicron pi rho sigma tau.\n",
    );
    expect(await format(sentence, { wraplen: 40, wrapmin: 30 })).not.toBe(
      await format(sentence, { wraplen: 40, wrapmin: 20 }),
    );
  });

  test("tabsize", async () => {
    expect(await format(itemize, { tabsize: 4 })).toBe(
      "\\begin{itemize}\n    \\item Hello\n\\end{itemize}\n",
    );
  });

  test("tabchar", async () => {
    expect(await format(itemize, { tabchar: "tab", tabsize: 1 })).toBe(
      "\\begin{itemize}\n\t\\item Hello\n\\end{itemize}\n",
    );
  });

  test("formatTables", async () => {
    const table =
      "\\begin{tabular}{ll}\na & bbb \\\\\ncccc & d \\\\\n\\end{tabular}\n";

    expect(await format(table, { formatTables: false })).toBe(
      "\\begin{tabular}{ll}\n  a & bbb \\\\\n  cccc & d \\\\\n\\end{tabular}\n",
    );
    expect(await format(table, { formatTables: true })).toContain(
      "  a    & bbb \\\\\n  cccc & d \\\\\n",
    );
  });

  test("lists", async () => {
    const list = "\\begin{steps}\n\\item One\nmore\n\\item Two\n\\end{steps}\n";

    expect(await format(list, {})).toBe(
      "\\begin{steps}\n\\item One\n  more\n\\item Two\n\\end{steps}\n",
    );
    expect(await format(list, { lists: ["steps"] })).toBe(
      "\\begin{steps}\n  \\item One\n    more\n  \\item Two\n\\end{steps}\n",
    );
  });

  test("verbatims", async () => {
    const block = "\\begin{code}\n   x   y\n\\end{code}\n";

    expect(await format(block, {})).toBe(
      "\\begin{code}\n  x   y\n\\end{code}\n",
    );
    expect(await format(block, { verbatims: ["code"] })).toBe(block);
  });

  test("noIndentEnvs", async () => {
    const block = "\\begin{flat}\nx\n\\end{flat}\n";

    expect(await format(block, {})).toBe("\\begin{flat}\n  x\n\\end{flat}\n");
    expect(await format(block, { noIndentEnvs: ["flat"] })).toBe(block);
  });

  test("wrapChars", async () => {
    const csv = `${Array.from({ length: 30 }, (_, i) => `item${i}`).join(",")}\n`;

    expect(await format(csv, { wraplen: 40 })).toBe(csv);

    const output = await format(csv, { wraplen: 40, wrapChars: [","] });

    expect(output).not.toBe(csv);
    expect(output.split("\n")[0]).toEndWith(",");
  });

  test("verbosity", async () => {
    const unbalanced = "\\begin{itemize}\n\\item a\n\\end{itemize}\n}\n";

    expect((await formatLatex(unbalanced, {})).logs).toBe(
      "Line 4: Indentation goes below zero: more environments or brackets close than open.",
    );
    expect((await formatLatex(unbalanced, { verbosity: "info" })).logs).toBe(
      (await formatLatex(unbalanced, {})).logs,
    );
    expect((await formatLatex(unbalanced, { verbosity: "error" })).logs).toBe(
      "",
    );
  });
});

describe("formatEdits", () => {
  test("replaces only what changes, in UTF-16 offsets", async () => {
    const input = "😀 é\n\\begin{itemize}\n\\item Hello   \n\\end{itemize}";
    const { edits, logs } = await formatEdits(input);

    expect(logs).toBe("");
    expect(edits).toEqual([
      // Indent \item: after the emoji (2 units), space, é, newline.
      { from: 21, to: 21, insert: "  " },
      { from: 32, to: 35, insert: "" },
      { from: 49, to: 49, insert: "\n" },
    ]);

    let output = input;
    for (const { from, to, insert } of [...edits].reverse()) {
      output = output.slice(0, from) + insert + output.slice(to);
    }

    expect(output).toBe(await format(input, {}));
  });

  test("returns no edits for formatted input", async () => {
    expect((await formatEdits(itemize, { tabsize: 0 })).edits).toEqual([]);
  });
});

test("createTexFmt formats with its own loader", async () => {
  const formatter = createTexFmt();
  await formatter.init();

  expect((await formatter.format(itemize, { tabsize: 3 })).output).toBe(
    "\\begin{itemize}\n   \\item Hello\n\\end{itemize}\n",
  );
  expect((await formatter.formatEdits(itemize, { tabsize: 3 })).edits).toEqual([
    { from: 16, to: 16, insert: "   " },
  ]);
});
