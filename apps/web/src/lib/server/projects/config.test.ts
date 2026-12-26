import { describe, expect, test } from "bun:test";

import { applyConfigEdit, editConfig } from "@texfolia/latex";

import { parseProjectConfigText } from "./config";

describe("authoritative texfolia.toml round trips", () => {
  test("parses and edits [compile] settings while preserving comments", async () => {
    const initial = `# Project toolchain config\n[compile]\nmain = "main.tex"\nengine = "pdflatex"\n`;
    const parsed = await parseProjectConfigText(initial);
    expect(parsed.config).toBeDefined();
    expect(parsed.config?.compile?.engine).toBe("pdflatex");
    expect(parsed.config?.compile?.main).toBe("main.tex");

    let updated = applyConfigEdit(
      initial,
      editConfig(initial, ["compile", "engine"], "xelatex"),
    );
    updated = applyConfigEdit(
      updated,
      editConfig(updated, ["compile", "main"], "paper/root.tex"),
    );

    expect(updated).toContain("# Project toolchain config");
    const reparsed = await parseProjectConfigText(updated);
    expect(reparsed.config).toBeDefined();
    expect(reparsed.config?.compile?.engine).toBe("xelatex");
    expect(reparsed.config?.compile?.main).toBe("paper/root.tex");
  });

  test("rejects invalid texfolia.toml", async () => {
    const invalid = `[compile]\nengine = "nonexistent-engine"\n`;
    const parsed = await parseProjectConfigText(invalid);
    expect(parsed.config).toBeUndefined();
    expect(parsed.diagnostics.length).toBeGreaterThan(0);
  });
});
