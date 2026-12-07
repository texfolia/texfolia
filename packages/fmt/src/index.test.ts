import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import {
  buildTexFmtConfig,
  createTexFmt,
  formatLatex,
  texFmtConfigKeys,
  type TexFmtOptions,
  texFmtOptionsFromConfig,
} from "./index.js";
import upstream from "./wasm/config-keys.json";

// Keys that only tell the command-line tool what to do with files. The
// WebAssembly entry point ignores them, so the wrapper doesn't offer them.
const cliOnlyKeys = ["check", "fail-on-change", "print", "stdin"];

const itemize = "\\begin{itemize}\n\\item Hello\n\\end{itemize}\n";
const sentence =
  "Alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau.\n";

async function format(input: string, options: TexFmtOptions) {
  return (await formatLatex(input, options)).output;
}

describe("upstream config keys", () => {
  test("the wrapper covers every key of the pinned tex-fmt version", () => {
    // config-keys.json is written by scripts/Dockerfile.wasm from upstream's
    // config parser. When a rebuild adds, removes, or renames a key, update
    // TexFmtOptions and texFmtConfigKeys to match.
    const wrapped = Object.values(texFmtConfigKeys);

    expect([...wrapped, ...cliOnlyKeys].sort()).toEqual(upstream.keys);
  });

  test("the WebAssembly was built from the version the Dockerfile pins", () => {
    const dockerfile = readFileSync(
      new URL("../scripts/Dockerfile.wasm", import.meta.url),
      "utf8",
    );

    expect(dockerfile).toContain(`ARG TEX_FMT_VERSION=${upstream.version}\n`);
  });

  test("command-line-only keys don't change the output", async () => {
    const input = "\\begin{itemize}\n\\item a\n\\end{itemize}\n";
    const { initTexFmt } = await import("./index.js");
    await initTexFmt();
    const { main } = await import("./wasm/tex_fmt.js");
    const config = cliOnlyKeys.map((key) => `${key} = true`).join("\n");

    expect(main(input, config).output).toBe(main(input, "").output);
  });
});

describe("texFmtOptionsFromConfig", () => {
  test("reads every option under its tex-fmt.toml name", () => {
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

  test("leaves out keys tex-fmt doesn't read and unset values", () => {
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

describe("buildTexFmtConfig", () => {
  test("serializes every option under its upstream key", () => {
    expect(
      buildTexFmtConfig({
        wrap: true,
        wraplen: 100,
        wrapmin: 90,
        tabsize: 4,
        tabchar: "tab",
        formatTables: true,
        lists: ["myitemize"],
        verbatims: ["myverbatim"],
        noIndentEnvs: ["mydocument"],
        wrapChars: [" ", "。"],
        verbosity: "info",
      }),
    ).toBe(
      [
        "wrap = true",
        "wraplen = 100",
        "wrapmin = 90",
        "tabsize = 4",
        'tabchar = "tab"',
        "format-tables = true",
        'lists = ["myitemize"]',
        'verbatims = ["myverbatim"]',
        'no-indent-envs = ["mydocument"]',
        'wrap-chars = [" ", "。"]',
        'verbosity = "info"',
      ].join("\n"),
    );
  });

  test("leaves out unset options and empty lists", () => {
    expect(buildTexFmtConfig({ lists: [], wrapChars: [] })).toBe("");
  });

  test("escapes environment names", () => {
    expect(buildTexFmtConfig({ verbatims: ['a"b\\c'] })).toBe(
      'verbatims = ["a\\"b\\\\c"]',
    );
  });

  test.each<[TexFmtOptions, RegExp]>([
    [{ tabsize: 256 }, /tabsize/],
    [{ tabsize: 1.5 }, /tabsize/],
    [{ wraplen: -1 }, /wraplen/],
    [{ wrapmin: 2 ** 32 }, /wrapmin/],
    [{ wrapChars: ["ab"] }, /wrapChars/],
    [{ wrapChars: [""] }, /wrapChars/],
    [{ tabchar: "tabs" as "tab" }, /tabchar/],
    [{ verbosity: "debug" as "warn" }, /verbosity/],
  ])("rejects %j, which tex-fmt can't read", (options, message) => {
    expect(() => buildTexFmtConfig(options)).toThrow(message);
  });

  test("formatLatex rejects invalid options without formatting", async () => {
    await expect(formatLatex("x", { tabsize: -1 })).rejects.toThrow(RangeError);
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
    const warn = (await formatLatex(unbalanced, {})).logs;

    expect(warn).toContain("Indent is negative.");
    expect(warn).not.toContain("Formatting started.");
    expect(
      (await formatLatex(unbalanced, { verbosity: "info" })).logs,
    ).toContain("Formatting started.");
    expect((await formatLatex(unbalanced, { verbosity: "error" })).logs).toBe(
      "",
    );
  });
});

test("createTexFmt formats with its own loader", async () => {
  const formatter = createTexFmt();
  await formatter.init();

  expect((await formatter.format(itemize, { tabsize: 3 })).output).toBe(
    "\\begin{itemize}\n   \\item Hello\n\\end{itemize}\n",
  );
});
